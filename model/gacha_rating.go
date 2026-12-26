package model

import (
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"time"
)

const DeepSweLeaderboardURL = "https://deepswe.datacurve.ai/artifacts/v1.1/leaderboard-live.json"

// deepSweLeaderboardRow DeepSWE leaderboard JSON 行结构（只关心需要的字段）。
type deepSweLeaderboardRow struct {
	Model   string  `json:"model"`
	PassAt1 float64 `json:"pass_at_1"`
	Effort  string  `json:"effort"`
}

// ParseDeepSweLeaderboard 解析 DeepSWE leaderboard JSON，返回 模型名 -> 最高 Pass@1（百分比）。
// 真实结构：顶层为 rows 数组，行含 model / pass_at_1（0-1 比例）；同模型多配置取最高分。
func ParseDeepSweLeaderboard(data []byte) (map[string]float64, error) {
	var raw struct {
		Rows []deepSweLeaderboardRow `json:"rows"`
	}
	if err := json.Unmarshal(data, &raw); err != nil {
		return nil, err
	}
	scores := make(map[string]float64, len(raw.Rows))
	for _, m := range raw.Rows {
		score := m.PassAt1 * 100 // 0.73 -> 73
		if m.PassAt1 > 1 {       // 已经是百分比数值
			score = m.PassAt1
		}
		if old, ok := scores[m.Model]; !ok || score > old {
			scores[m.Model] = score
		}
	}
	return scores, nil
}

// FetchDeepSweLeaderboard 拉取 DeepSWE 榜单并解析（带超时与大小限制）。
func FetchDeepSweLeaderboard() (map[string]float64, error) {
	client := &http.Client{Timeout: 30 * time.Second}
	resp, err := client.Get(DeepSweLeaderboardURL)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("deepswe leaderboard http status %d", resp.StatusCode)
	}
	body, err := readLimitedBody(resp, 4<<20)
	if err != nil {
		return nil, err
	}
	return ParseDeepSweLeaderboard(body)
}

// readLimitedBody 读取响应体，超过 limit 时报错，避免异常响应耗尽内存。
func readLimitedBody(resp *http.Response, limit int) ([]byte, error) {
	body := make([]byte, 0, 64*1024)
	buf := make([]byte, 32*1024)
	for {
		n, err := resp.Body.Read(buf)
		body = append(body, buf[:n]...)
		if len(body) > limit {
			return nil, fmt.Errorf("response too large")
		}
		if err != nil {
			break
		}
	}
	return body, nil
}

// GachaRatingSyncItem 同步结果中的单模型明细。
type GachaRatingSyncItem struct {
	ModelName string  `json:"model_name"`
	Rating    string  `json:"rating"`
	Score     float64 `json:"rating_score"`
}

// GachaRatingSyncResult DeepSWE 同步结果统计。
type GachaRatingSyncResult struct {
	Updated       int                   `json:"updated"`
	Unchanged     int                   `json:"unchanged"`
	SkippedManual int                   `json:"skipped_manual"`
	Unmatched     int                   `json:"unmatched"`
	UpdatedModels []GachaRatingSyncItem `json:"updated_models"`
}

// ApplyDeepSweScores 将 DeepSWE 分数写入模型分级。
// 仅覆盖 RatingSource 为空或 "deepswe" 的模型；"manual" 不覆盖。
// 返回更新行数。
func ApplyDeepSweScores(scores map[string]float64) (int, error) {
	res, err := ApplyDeepSweScoresDetailed(scores)
	if err != nil {
		return 0, err
	}
	return res.Updated, nil
}

// ApplyDeepSweScoresDetailed 同 ApplyDeepSweScores，额外返回同步详情
// （更新/无变化/手动跳过/未匹配数量及更新明细），供管理端展示。
func ApplyDeepSweScoresDetailed(scores map[string]float64) (*GachaRatingSyncResult, error) {
	var models []*Model
	if err := DB.Where("deleted_at IS NULL").Find(&models).Error; err != nil {
		return nil, err
	}
	res := &GachaRatingSyncResult{UpdatedModels: []GachaRatingSyncItem{}}
	for _, m := range models {
		if m.RatingSource == "manual" {
			res.SkippedManual++
			continue
		}
		score, ok := matchDeepSweScore(m.ModelName, scores)
		if !ok {
			res.Unmatched++
			continue
		}
		if m.RatingScore == score && m.RatingSource == "deepswe" {
			res.Unchanged++
			continue
		}
		if err := DB.Model(&Model{}).Where("id = ?", m.Id).
			Updates(map[string]interface{}{
				"rating_score":  score,
				"rating_source": "deepswe",
			}).Error; err != nil {
			return res, err
		}
		res.Updated++
		res.UpdatedModels = append(res.UpdatedModels, GachaRatingSyncItem{ModelName: m.ModelName, Score: score})
	}
	// 档位由全体名次决定，写完分数统一重算一次，避免逐个模型按绝对阈值分级。
	if _, err := RetierModelRatingsByPercentile(); err != nil {
		return res, err
	}
	for i := range res.UpdatedModels {
		var stored Model
		if err := DB.Select("rating").Where("model_name = ?", res.UpdatedModels[i].ModelName).First(&stored).Error; err == nil {
			res.UpdatedModels[i].Rating = stored.Rating
		}
	}
	return res, nil
}

// ResetGachaRatings 批量清空模型分级（rating/rating_score/rating_source），
// 清空后该模型可被后续 DeepSWE 同步重新覆盖。返回受影响行数。
func ResetGachaRatings(ids []int) (int64, error) {
	if len(ids) == 0 {
		return 0, nil
	}
	res := DB.Model(&Model{}).Where("id IN ?", ids).
		Updates(map[string]interface{}{"rating": "", "rating_score": 0, "rating_source": ""})
	return res.RowsAffected, res.Error
}

// matchDeepSweScore 按模型名匹配榜单分数：
//  1. 精确 / 归一化（. _ -> -，小写）精确匹配优先；
//  2. 否则做最长前缀匹配：榜单名是系统模型名的真前缀时，优先选择名字更长（更具体）的条目，
//     同长度时取分数更高者。这样带版本后缀的模型（如 deepseek-v4-flash-0731）在有独立行时
//     使用自己的分数；榜单只有基础版时才继承基础版分数。
func matchDeepSweScore(modelName string, scores map[string]float64) (float64, bool) {
	if s, ok := scores[modelName]; ok {
		return s, true
	}
	// 构建归一化名索引（同归一化名冲突时保留最高分）
	normScores := make(map[string]float64, len(scores))
	for name, s := range scores {
		n := normalizeDeepSweName(name)
		if old, ok := normScores[n]; !ok || s > old {
			normScores[n] = s
		}
	}
	normModel := normalizeDeepSweName(modelName)
	if s, ok := normScores[normModel]; ok {
		return s, true
	}
	best := 0.0
	bestLen := -1
	found := false
	for name, s := range normScores {
		if name == "" || len(name) >= len(normModel) {
			continue
		}
		if normModel[:len(name)] != name {
			continue
		}
		if len(name) > bestLen || (len(name) == bestLen && s > best) {
			bestLen = len(name)
			best = s
			found = true
		}
	}
	if !found {
		return 0, false
	}
	return best, true
}

// normalizeDeepSweName 将模型名归一化用于跨命名约定匹配：小写、. _ 统一为 -。
func normalizeDeepSweName(s string) string {
	b := []byte(strings.ToLower(s))
	for i, ch := range b {
		if ch == '.' || ch == '_' {
			b[i] = '-'
		}
	}
	return string(b)
}

// UpdateModelRating 更新指定模型的档位与分数。
func UpdateModelRating(id int, rating string, score float64, source string) error {
	return DB.Model(&Model{}).Where("id = ?", id).
		Updates(map[string]interface{}{
			"rating":        rating,
			"rating_score":  score,
			"rating_source": source,
		}).Error
}

// RetierModelRatingsByPercentile 按当前分档比例重算所有已记录 DeepSWE 分数的
// 模型档位。档位只由分数在全体已评分模型中的名次决定，评分来源
// （manual/deepswe）保持不变。同名模型（多分组）取最高分参与排名；同一
// variant_of 家族的变体合并为一个名额，取家族内最高分代表，家族成员同档。
// 返回档位发生变化的行数。
func RetierModelRatingsByPercentile() (int64, error) {
	var models []*Model
	if err := DB.Where("rating_score > 0").Find(&models).Error; err != nil {
		return 0, err
	}
	best := make(map[string]float64, len(models))
	variantOf := make(map[string]string)
	for _, m := range models {
		if old, ok := best[m.ModelName]; !ok || m.RatingScore > old {
			best[m.ModelName] = m.RatingScore
		}
		if parent := strings.TrimSpace(m.VariantOf); parent != "" {
			variantOf[m.ModelName] = parent
		}
	}
	grades := VariantAwareScoreGrades(best, variantOf, RatingPercentilesFor(RatingDimensionDeepSwe))
	var changed int64
	for _, m := range models {
		rating, ok := grades[m.ModelName]
		if !ok {
			continue
		}
		if m.Rating == rating {
			continue
		}
		if err := DB.Model(&Model{}).Where("id = ?", m.Id).Update("rating", rating).Error; err != nil {
			return changed, err
		}
		changed++
	}
	return changed, nil
}
