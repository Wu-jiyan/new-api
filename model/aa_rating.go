package model

import (
	"fmt"
	"net/http"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
)

const (
	// AAModelsURL Artificial Analysis 免费档语言模型端点。该端点接受任意有效
	// key（Free/Pro/Commercial），返回形状始终是公开字段子集。2026-11 起该
	// 子集只剩综合指数（coding / agentic 两个指数需要 Pro 订阅的非 free 端点）。
	AAModelsURL = "https://artificialanalysis.ai/api/v2/language/models/free"
	// aaSourceRating AA 综合指数评分的来源标记。
	aaSourceRating = "artificialanalysis"
	// aaScoreColumn AA 综合指数分数所在的列。
	aaScoreColumn = "aa_intelligence_score"
	// aaMaxPages 分页上限，防御性边界：官方语言模型量级远小于该值。
	aaMaxPages = 20
)

// aaModelAliases 把不跟随 AA 命名习惯的模型名映射到 AA 上的条目。
// deepseek-flash 是官方"始终最新"的裸名，AA 那边则按快照命名
// （deepseek-v4-1-flash-1214），两者字面不匹配，靠别名让它跟随最新快照。
// 另外两个是运营侧的别名模型：qwen3.8-flash 就是 AA 的 qwen3-8-flash-next，
// space-bunny 就是 minimax-m3-1-flash，字面同样匹配不上。
var aaModelAliases = map[string][]string{
	"deepseek-flash": {"deepseek-v4-1-flash"},
	"qwen3-8-flash":  {"qwen3-8-flash-next"},
	"space-bunny":    {"minimax-m3-1-flash"},
}

// aaAliasScores 先按别名取分：别名命中就不再走字面前缀匹配，避免拿到
// 语义不对的邻近条目。
func aaAliasScores(modelName string, scores map[string]float64) (float64, bool) {
	for _, alias := range aaModelAliases[normalizeDeepSweName(modelName)] {
		if score, ok := scores[alias]; ok {
			return score, true
		}
		if score, ok := matchDeepSweScore(alias, scores); ok {
			return score, true
		}
	}
	return 0, false
}

// AAModelRow AA 免费端点的单行模型数据（只取匹配与评分需要的字段）。
type AAModelRow struct {
	Name        string `json:"name"`
	Slug        string `json:"slug"`
	Evaluations struct {
		Intelligence *float64 `json:"artificial_analysis_intelligence_index"`
	} `json:"evaluations"`
}

// AAModelsPage AA 免费端点的单页响应。
type AAModelsPage struct {
	Pagination struct {
		HasMore bool `json:"has_more"`
	} `json:"pagination"`
	Data []AAModelRow `json:"data"`
}

// AAScores AA 综合指数的「模型名 -> 分数」。
type AAScores struct {
	Intelligence map[string]float64
}

// aaCheckpointSuffix 匹配 AA 用来标记检查点日期的结尾后缀（-0420 / -1017 / -20241022）。
// AA 的 slug 命名并不统一：有的检查点带日期（deepseek-v4-1-flash-1017），
// 有的基础版反而占用裸名（deepseek-v4-flash），系统里的模型名通常不带日期。
var aaCheckpointSuffix = regexp.MustCompile(`-\d{4}$|-\d{8}$`)

// aaStaleClearMinFeed 是「清理陈旧分数」所需的最小抓取规模。AA 的 Intelligence
// Index 会随版本重排（v5.0.1 升到 v5.1 后同一模型的分会变），榜单也会停止收录
// 旧模型；这两种情况下库里残留的旧值会和当前值混在一起，出现「新模型分更低」
// 这种假象。抓取结果过小说明本次是残缺响应，此时不做任何清理。
const aaStaleClearMinFeed = 50

// aaModelKeys 返回一行 AA 数据可用于匹配的名字，按可靠性排序：
// slug 最干净（gpt-oss-20b），name 带厂商前缀与推理档位（gpt-oss-20B (high)）。
// 括号里的推理档位后缀必须剥掉，否则带 (high) 的条目永远匹配不上系统模型名。
// 带检查点日期的行额外登记一个去掉日期的别名：系统模型名不带日期时
// （deepseek-v4.1-flash）只能命中裸名那条旧检查点，别名让它命中最新检查点。
// 同一分数登记到所有名字下，让精确匹配与归一化匹配都有机会命中。
func aaModelKeys(row AAModelRow) []string {
	var keys []string
	if slug := normalizeDeepSweName(row.Slug); slug != "" {
		keys = append(keys, slug)
	}
	name, _, _ := strings.Cut(row.Name, "(")
	if name = normalizeDeepSweName(strings.TrimSpace(name)); name != "" && !slices.Contains(keys, name) {
		keys = append(keys, name)
	}
	for _, key := range slices.Clone(keys) {
		base := aaCheckpointSuffix.ReplaceAllString(key, "")
		if base != key && base != "" && !slices.Contains(keys, base) {
			keys = append(keys, base)
		}
	}
	return keys
}

// ParseAAPages 解析若干页 AA 响应并合并为综合指数分数表。同名模型取最高分，
// 因为同一模型可能按推理档位拆成多条目。
func ParseAAPages(pages [][]byte) (*AAScores, error) {
	out := &AAScores{Intelligence: map[string]float64{}}
	for _, body := range pages {
		var page AAModelsPage
		if err := common.Unmarshal(body, &page); err != nil {
			return nil, err
		}
		for _, row := range page.Data {
			// null 表示未测量，按数据源约定不能当成 0 分处理。
			if row.Evaluations.Intelligence == nil {
				continue
			}
			score := *row.Evaluations.Intelligence
			for _, key := range aaModelKeys(row) {
				if old, ok := out.Intelligence[key]; !ok || score > old {
					out.Intelligence[key] = score
				}
			}
		}
	}
	return out, nil
}

// FetchAAScores 拉取 AA 免费档全部分页并解析。apiKey 为空时返回明确错误，
// 调用方据此跳过同步而不视为故障。
func FetchAAScores(apiKey string) (*AAScores, error) {
	apiKey = strings.TrimSpace(apiKey)
	if apiKey == "" {
		return nil, fmt.Errorf("artificial analysis api key is not configured")
	}
	client := &http.Client{Timeout: 30 * time.Second}
	var pages [][]byte
	for page := 1; page <= aaMaxPages; page++ {
		url := AAModelsURL + "?page=" + strconv.Itoa(page)
		req, err := http.NewRequest(http.MethodGet, url, nil)
		if err != nil {
			return nil, err
		}
		req.Header.Set("x-api-key", apiKey)
		resp, err := client.Do(req)
		if err != nil {
			return nil, err
		}
		body, readErr := readLimitedBody(resp, 4<<20)
		resp.Body.Close()
		if readErr != nil {
			return nil, readErr
		}
		if resp.StatusCode != http.StatusOK {
			return nil, fmt.Errorf("artificial analysis http status %d", resp.StatusCode)
		}
		var decoded AAModelsPage
		if err := common.Unmarshal(body, &decoded); err != nil {
			return nil, err
		}
		pages = append(pages, body)
		if !decoded.Pagination.HasMore {
			break
		}
	}
	return ParseAAPages(pages)
}

// AASyncItem 单个模型的 AA 分数明细。
type AASyncItem struct {
	ModelName    string  `json:"model_name"`
	Intelligence float64 `json:"aa_intelligence_score"`
}

// AASyncResult AA 同步结果统计。
type AASyncResult struct {
	Updated       int `json:"updated"`
	Unchanged     int `json:"unchanged"`
	SkippedManual int `json:"skipped_manual"`
	Unmatched     int `json:"unmatched"`
	// Cleared 是本次清空的陈旧机器分数数量：这些模型上次的分来自 AA，但
	// 当前榜单已经不再收录它们（或指数换版后没有新分），留着会和新分混排。
	Cleared       int            `json:"cleared"`
	MatchedCount  map[string]int `json:"matched_count"`
	FetchedCount  map[string]int `json:"fetched_count"`
	UpdatedModels []AASyncItem   `json:"updated_models"`
	// AAElo 是同一次同步里拉取图片/视频 Elo 的结果；旧客户端可以忽略这个
	// 新增字段。媒体同步失败不会影响上面的综合指数同步字段。
	AAElo *AAEloSyncResult `json:"aa_elo,omitempty"`
}

// ApplyAAScores 将 AA 综合指数写入模型。人工填写过（aa_source == manual）的模型
// 整体跳过，不会被覆盖；数据源里匹配不到综合指数的模型同样跳过。
func ApplyAAScores(scores *AAScores) (*AASyncResult, error) {
	var models []*Model
	if err := DB.Where("deleted_at IS NULL").Find(&models).Error; err != nil {
		return nil, err
	}
	res := &AASyncResult{
		UpdatedModels: []AASyncItem{},
		MatchedCount:  map[string]int{},
		FetchedCount: map[string]int{
			string(RatingDimensionAAIntelligence): len(scores.Intelligence),
		},
	}
	matchedIDs := make(map[int]struct{}, len(models))
	for _, m := range models {
		if m.AASource == "manual" {
			res.SkippedManual++
			continue
		}
		score, ok := aaAliasScores(m.ModelName, scores.Intelligence)
		if !ok {
			score, ok = matchDeepSweScore(m.ModelName, scores.Intelligence)
		}
		if !ok {
			res.Unmatched++
			continue
		}
		matchedIDs[m.Id] = struct{}{}
		res.MatchedCount[string(RatingDimensionAAIntelligence)]++
		if m.AAIntelligenceScore == score && m.AASource == aaSourceRating {
			res.Unchanged++
			continue
		}
		if err := DB.Model(&Model{}).Where("id = ?", m.Id).Updates(map[string]any{
			aaScoreColumn: score,
			"aa_source":   aaSourceRating,
		}).Error; err != nil {
			return res, err
		}
		res.Updated++
		res.UpdatedModels = append(res.UpdatedModels, AASyncItem{ModelName: m.ModelName, Intelligence: score})
	}
	// 榜单已不再收录、但库里还留着 AA 机器分数的模型：清空，避免旧指数版本
	// 的分与当前分混在一起（例如 GPT-6.2 Astra 的旧 62 让 6.3 的 61 看起来更低）。
	// 抓取规模过小时整轮跳过，防止一次残缺响应清空大量数据。
	if len(scores.Intelligence) >= aaStaleClearMinFeed {
		for _, m := range models {
			if m.AASource != aaSourceRating || m.AAIntelligenceScore <= 0 {
				continue
			}
			if _, ok := matchedIDs[m.Id]; ok {
				continue
			}
			if err := DB.Model(&Model{}).Where("id = ?", m.Id).Updates(map[string]any{
				aaScoreColumn: 0,
				"aa_source":   "",
			}).Error; err != nil {
				return res, err
			}
			res.Cleared++
		}
	}
	return res, nil
}

// ResetModelAAScores 批量清空模型的 AA 综合指数与来源。
func ResetModelAAScores(ids []int) (int64, error) {
	if len(ids) == 0 {
		return 0, nil
	}
	res := DB.Model(&Model{}).Where("id IN ?", ids).
		Updates(map[string]any{aaScoreColumn: 0, "aa_source": ""})
	return res.RowsAffected, res.Error
}

// UpdateModelAAScores 手动写入 AA 综合指数并标记来源为 manual。
func UpdateModelAAScores(id int, intelligence float64) error {
	return DB.Model(&Model{}).Where("id = ?", id).Updates(map[string]any{
		aaScoreColumn: intelligence,
		"aa_source":   "manual",
	}).Error
}
