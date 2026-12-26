package model

import (
	"fmt"
	"net/http"
	"slices"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
)

// Artificial Analysis 媒体榜单（图片/视频）的维度 key。这些 key 直接作为
// /api/pricing 中 aa_elo_scores 的 map key，前端按固定维度展示。
const (
	AAEloDimensionImageTextToImage       = "aa_image_text_to_image"
	AAEloDimensionImageEditing           = "aa_image_editing"
	AAEloDimensionVideoTextToVideo       = "aa_video_text_to_video"
	AAEloDimensionVideoTextToVideoAudio  = "aa_video_text_to_video_audio"
	AAEloDimensionVideoImageToVideo      = "aa_video_image_to_video"
	AAEloDimensionVideoImageToVideoAudio = "aa_video_image_to_video_audio"
	aaMediaAPIBaseURL                    = "https://artificialanalysis.ai/api/v2/media/"
)

// AAEloDimensions 是媒体榜单的全部维度，顺序与 AA 端点一一对应。
var AAEloDimensions = []string{
	AAEloDimensionImageTextToImage,
	AAEloDimensionImageEditing,
	AAEloDimensionVideoTextToVideo,
	AAEloDimensionVideoTextToVideoAudio,
	AAEloDimensionVideoImageToVideo,
	AAEloDimensionVideoImageToVideoAudio,
}

type aaEloEndpoint struct {
	dimension string
	url       string
}

// aaEloEndpoints 是六个免费媒体端点；它们不接受分页，一次返回整榜。
var aaEloEndpoints = []aaEloEndpoint{
	{AAEloDimensionImageTextToImage, aaMediaAPIBaseURL + "text-to-image/models/free"},
	{AAEloDimensionImageEditing, aaMediaAPIBaseURL + "image-editing/models/free"},
	{AAEloDimensionVideoTextToVideo, aaMediaAPIBaseURL + "text-to-video/models/free"},
	{AAEloDimensionVideoTextToVideoAudio, aaMediaAPIBaseURL + "text-to-video-audio/models/free"},
	{AAEloDimensionVideoImageToVideo, aaMediaAPIBaseURL + "image-to-video/models/free"},
	{AAEloDimensionVideoImageToVideoAudio, aaMediaAPIBaseURL + "image-to-video-audio/models/free"},
}

// AAEloScore 是某个维度下 AA 的 Elo 分数与 95% 置信区间半宽。
type AAEloScore struct {
	Elo  float64 `json:"elo"`
	CI95 float64 `json:"ci_95"`
}

// AAEloSnapshot 是 AA 免费媒体榜的完整快照：维度 -> 规范化 slug -> 分数。
// 它整体存入 DB option，因此榜单移除的旧条目会随成功抓取一起消失。
type AAEloSnapshot map[string]map[string]AAEloScore

// aaMediaModelRow 是免费媒体端点单行中匹配需要的字段。
type aaMediaModelRow struct {
	Slug string   `json:"slug"`
	Elo  *float64 `json:"elo"`
	CI95 *float64 `json:"ci_95"`
}

type aaMediaResponse struct {
	Data []aaMediaModelRow `json:"data"`
}

// ParseAAEloResponse 解析一个免费媒体榜单响应并返回「规范化 slug -> 分数」。
// elo 为 null 表示未测量，跳过该行；slug 按通用模型名规则归一化（小写、. 与 _ 转 -）
// 后作为精确匹配键，不派生任何前缀或日期别名。
func ParseAAEloResponse(body []byte) (map[string]AAEloScore, error) {
	var page aaMediaResponse
	if err := common.Unmarshal(body, &page); err != nil {
		return nil, err
	}
	if page.Data == nil {
		return nil, fmt.Errorf("artificial analysis media response has no data")
	}
	scores := make(map[string]AAEloScore, len(page.Data))
	for _, row := range page.Data {
		if row.Elo == nil {
			continue
		}
		slug := normalizeDeepSweName(strings.TrimSpace(row.Slug))
		if slug == "" {
			continue
		}
		score := AAEloScore{Elo: *row.Elo}
		if row.CI95 != nil {
			score.CI95 = *row.CI95
		}
		// 同一 slug 出现多行时取最高分，与综合指数对同名多档的处理一致。
		if old, ok := scores[slug]; !ok || score.Elo > old.Elo {
			scores[slug] = score
		}
	}
	return scores, nil
}

// aaMediaAliases 把系统模型名映射到 AA 媒体榜上的 slug。HappyWan 在 AA 四个
// 视频榜上都只写 happywan，而站内上架的是 happywan-480p-gl。
var aaMediaAliases = map[string][]string{
	"happywan-480p-gl": {"happywan"},
}

// aaMediaLookupNames 返回模型在媒体榜单上可精确匹配的 slug，依次为归一化后的
// 模型名与显式别名。只做等值查找，绝不使用前缀继承，因此 gpt-image-2.5 /
// gpt-image-2.6 不会误配到榜单里的 gpt-image-2。
func aaMediaLookupNames(modelName string) []string {
	names := []string{normalizeDeepSweName(strings.TrimSpace(modelName))}
	for _, alias := range aaMediaAliases[names[0]] {
		alias = normalizeDeepSweName(alias)
		if alias != "" && !slices.Contains(names, alias) {
			names = append(names, alias)
		}
	}
	return names
}

// aaEloScoresForModel 按六个固定维度投影某模型的 Elo 分数。无匹配时返回空 map
// （非 nil），让 /api/pricing 的每个模型都稳定带上 aa_elo_scores 字段。
func aaEloScoresForModel(modelName string, snapshot AAEloSnapshot) map[string]AAEloScore {
	scores := make(map[string]AAEloScore)
	names := aaMediaLookupNames(modelName)
	for _, dimension := range AAEloDimensions {
		rows := snapshot[dimension]
		if len(rows) == 0 {
			continue
		}
		for _, name := range names {
			if name == "" {
				continue
			}
			if score, ok := rows[name]; ok {
				scores[dimension] = score
				break
			}
		}
	}
	return scores
}

// GetAAEloSnapshot 返回当前生效的媒体 Elo 快照，直接读取 DB option 的进程内副本。
// 重启时 InitOptionMap / LoadOptionsFromDatabase 会把它恢复；内容缺失或损坏时返回
// nil，定价构建按「该模型没有 Elo」处理，不影响其他字段。
func GetAAEloSnapshot() AAEloSnapshot {
	common.OptionMapRWMutex.RLock()
	raw := common.OptionMap[common.OptionKeyAAEloScores]
	common.OptionMapRWMutex.RUnlock()
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return nil
	}
	var snapshot AAEloSnapshot
	if err := common.Unmarshal([]byte(raw), &snapshot); err != nil {
		return nil
	}
	return snapshot
}

// ApplyAAEloSnapshot 把本轮抓到的维度合并进现有快照：本轮出现过的维度整体替换
// （已从榜单移除的旧 slug 被清理），未出现的维度保留旧值，这样单个端点失败或
// 整轮失败都不会破坏上一次的完整榜单。快照整体写入单个 DB option，不触碰 models 表。
func ApplyAAEloSnapshot(snapshot AAEloSnapshot) error {
	merged := make(AAEloSnapshot)
	existing := GetAAEloSnapshot()
	for _, dimension := range AAEloDimensions {
		if rows, ok := existing[dimension]; ok {
			merged[dimension] = rows
		}
	}
	applied := 0
	for _, dimension := range AAEloDimensions {
		rows, ok := snapshot[dimension]
		if !ok {
			continue
		}
		if rows == nil {
			rows = map[string]AAEloScore{}
		}
		merged[dimension] = rows
		applied++
	}
	if applied == 0 {
		return fmt.Errorf("artificial analysis media snapshot has no known dimension")
	}
	encoded, err := common.Marshal(merged)
	if err != nil {
		return err
	}
	return UpdateOption(common.OptionKeyAAEloScores, string(encoded))
}

// AAEloSyncResult 是一次媒体 Elo 同步的统计，挂在 AASyncResult.AAElo 上。
// 新增字段均为增量 JSON 字段，原有综合指数同步字段的形状不变。
type AAEloSyncResult struct {
	FetchedCount map[string]int    `json:"fetched_count"`
	Failed       map[string]string `json:"failed,omitempty"`
	Saved        bool              `json:"saved"`
	Error        string            `json:"error,omitempty"`
}

// SyncAAEloScores 拉取六个免费媒体榜单并把成功抓到的维度写入快照。单个维度失败
// 只记入 Failed，其余维度照常更新；全部失败时不写快照并返回错误，旧快照保持
// 不变。apiKey 只放进请求头，不会进入错误消息或日志。
func SyncAAEloScores(apiKey string) (*AAEloSyncResult, error) {
	result := &AAEloSyncResult{
		FetchedCount: map[string]int{},
		Failed:       map[string]string{},
	}
	apiKey = strings.TrimSpace(apiKey)
	if apiKey == "" {
		result.Error = "artificial analysis api key is not configured"
		return result, fmt.Errorf("%s", result.Error)
	}
	client := &http.Client{Timeout: 30 * time.Second}
	snapshot := make(AAEloSnapshot)
	var failureMessages []string
	for _, endpoint := range aaEloEndpoints {
		rows, err := fetchAAEloRows(client, apiKey, endpoint.url)
		if err != nil {
			result.Failed[endpoint.dimension] = err.Error()
			failureMessages = append(failureMessages, endpoint.dimension+": "+err.Error())
			continue
		}
		result.FetchedCount[endpoint.dimension] = len(rows)
		snapshot[endpoint.dimension] = rows
	}
	if len(snapshot) == 0 {
		result.Error = "artificial analysis media sync failed: " + strings.Join(failureMessages, "; ")
		return result, fmt.Errorf("%s", result.Error)
	}
	if err := ApplyAAEloSnapshot(snapshot); err != nil {
		result.Error = err.Error()
		return result, err
	}
	result.Saved = true
	return result, nil
}

func fetchAAEloRows(client *http.Client, apiKey, url string) (map[string]AAEloScore, error) {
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
		return nil, fmt.Errorf("artificial analysis media http status %d", resp.StatusCode)
	}
	return ParseAAEloResponse(body)
}
