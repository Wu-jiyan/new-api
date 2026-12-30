package model

import (
	"fmt"
	"maps"
	"net/http"
	"slices"
	"strings"
	"sync/atomic"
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

// AAEloScore 是某个维度下 AA 的 Elo 分数、95% 置信区间半宽与字母档位。
// Rating 只在 pricing 投影时按 AA 原始整榜实时计算；持久化快照的 JSON 里
// Rating 为空并被 omitempty 省略，因此保存的快照结构保持不变。
type AAEloScore struct {
	Elo    float64 `json:"elo"`
	CI95   float64 `json:"ci_95"`
	Rating string  `json:"rating,omitempty"`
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

// aaMediaAliases 把系统模型名映射到 AA 媒体榜上的 slug。键使用与
// aaMediaLookupNames 一致的归一化模型名（小写、. 与 _ 转短横线）。
// 只收录已核对与站内模型同款的显式别名，绝不按前缀推导：
// HappyWan 在 AA 四个视频榜上都只写 happywan，站内上架的是
// happywan-480p-gl、happywan-ref-gl 与 happywan-jr；Gemini Nano Banana 与豆包
// Seedream 在站内带厂商前缀，AA 使用去掉前缀后的 slug；muse-video-2.0-gl 对应
// AA 的 muse-video-2-720p。站内模型名已对齐官方风格（如
// doubao-seedance-2-6-mc、kling-4.5-yb、muse-video-2.0-gl、wan3.0-video-jr，
// 归一化后点换成短横线）；别名键使用归一化后的站内名。Seedance 只给同代标准版
// 做显式别名参考：doubao-seedance-2-0-ref-gl 与 doubao-seedance-2-0-mc
// 对应 AA 的 seedance-2-0-1080p，doubao-seedance-2-5-gl 对应
// seedance-2-5-1080p，doubao-seedance-2-6-mc 与 doubao-seedance-2-6-jr 对应
// seedance-2-6-1080p；AA 以 1080p 测评标准版，站内是 720p ref 或更低分辨率的同代
// 标准版，这里引用的是同代标准版官方 Elo 参考。AA 没有 Seedance 2.0 Fast、2.0 Mini、
// 2.6 Flash 的独立行，2.5 Flash 也不是 2.6 Flash，这些型号不做别名，也不回退到
// 旗舰版或其他档位。Kling 4.5 只有 preview 行，kling-4.5-yb 引用它；Kling 4.0 Flash
// 不是 AA 的 kling-4-0 标准版，不做别名。minimax-h3-lz（海螺 3 的 768p 线路）对应 AA 的
// minimax-h3-768p，viduq4-ts 引用 Vidu Q4 唯一发布的 preview 行，Wan 3.0 与
// Grok Imagine 1.5 使用对应的同代 slug。
var aaMediaAliases = map[string][]string{
	"gemini-nano-banana-2-1":       {"nano-banana-2-1"},
	"gemini-nano-banana-3":         {"nano-banana-3"},
	"gemini-nano-banana-2":         {"nano-banana-2"},
	"doubao-seedream-5-5":          {"seedream-5-5"},
	"doubao-seedream-5-0-pro":      {"seedream-5-0-pro"},
	"happywan-480p-gl":             {"happywan"},
	"happywan-ref-gl":              {"happywan"},
	"happywan-jr":                  {"happywan"},
	"muse-video-2-0-gl":            {"muse-video-2-720p"},
	"doubao-seedance-2-0-ref-gl":   {"seedance-2-0-1080p"},
	"doubao-seedance-2-0-mc":       {"seedance-2-0-1080p"},
	"doubao-seedance-2-5-gl":       {"seedance-2-5-1080p"},
	"doubao-seedance-2-6-mc":       {"seedance-2-6-1080p"},
	"doubao-seedance-2-6-jr":       {"seedance-2-6-1080p"},
	"kling-4-5-yb":                 {"kling-4-5-preview"},
	"minimax-h3-lz":                {"minimax-h3-768p"},
	"viduq4-ts":                    {"vidu-q4-preview"},
	"wan3-0-video-jr":              {"wan-3-0"},
	"grok-imagine-video-1-5-ts":    {"grok-imagine-video-1-5"},
	"doubao-seedance-2-0-sx":       {"seedance-2-0-1080p"},
	"doubao-seedance-2-0-ts":       {"seedance-2-0-1080p"},
	"doubao-seedance-2-0-jr":       {"seedance-2-0-1080p"},
	"doubao-seedance-2-5-mc":       {"seedance-2-5-1080p"},
	"doubao-seedance-2-5-sx":       {"seedance-2-5-1080p"},
	"doubao-seedance-2-5-mt":       {"seedance-2-5-1080p"},
	"doubao-seedance-2-5-kk2":      {"seedance-2-5-1080p"},
	"doubao-seedance-2-5-flash-jr": {"seedance-2-5-flash"},
	"doubao-seedance-2-5-flash-mc": {"seedance-2-5-flash"},
	"doubao-seedance-2-5-flash-sx": {"seedance-2-5-flash"},
	"doubao-seedance-2-5-flash-ts": {"seedance-2-5-flash"},
	"doubao-seedance-2-5-flash-hx": {"seedance-2-5-flash"},
	"doubao-seedance-2-6-sy":       {"seedance-2-6-1080p"},
	"doubao-seedance-2-6-ts":       {"seedance-2-6-1080p"},
	"doubao-seedance-2-6-jr2":      {"seedance-2-6-1080p"},
	"kling-4-5-jr":                 {"kling-4-5-preview"},
	"kling-4-5-jr2":                {"kling-4-5-preview"},
	"kling-4-5-ts":                 {"kling-4-5-preview"},
	"kling-4-5-ts2":                {"kling-4-5-preview"},
	"minimax-h3-lz2":               {"minimax-h3-768p"},
	"minimax-h3-ts":                {"minimax-h3-768p"},
	"minimax-h3-wb":                {"minimax-h3-768p"},
	"minimax-h3-yb":                {"minimax-h3-768p"},
	"happywan-mc":                  {"happywan"},
	"happywan-sy":                  {"happywan"},
	"magi-2-kk":                    {"magi-2"},
	"magi-2-sy":                    {"magi-2"},
	"magi-2-yb":                    {"magi-2"},
	"muse-video-2-0-fb":            {"muse-video-2-720p"},
	"muse-video-2-0-jr":            {"muse-video-2-720p"},
	"wan3-0-video-hx":              {"wan-3-0"},
	"wan3-0-video-ts":              {"wan-3-0"},
	"wan3-0-video-yb3":             {"wan-3-0"},
	"gemini-omni-flash-1-2":        {"gemini-omni-flash-1-2"},
	"gemini-omni-flash-1-2-extend": {"gemini-omni-flash-1-2"},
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

// aaEloScoresWithRatings 返回补齐字母档位的快照副本：每个维度都在 AA 原始整榜
// （该维度返回的全部行）上按 Elo 计算名次，并以 AA Intelligence 当前的分档比例
// 映射为档位，与文本 AA 档位同源；同分同名次沿用 PercentileRanks。
// modelVariantOf 把站内模型名映射到 variant_of 父模型名：当某个榜单 slug 能匹配
// 到站内模型时，同一变体家族在榜单上的多个条目只按最高 Elo 占一个名额，家族
// 成员得到同一档位；匹配不到站内模型的原榜条目仍每一条单独计。
// 入参快照不被修改，持久化快照的 JSON 结构不因投影而变动；空榜单没有可评级
// 条目，保持缺省。
func aaEloScoresWithRatings(snapshot AAEloSnapshot, modelVariantOf map[string]string) AAEloSnapshot {
	percentiles := RatingPercentilesFor(RatingDimensionAAIntelligence)
	rated := make(AAEloSnapshot, len(snapshot))
	for _, dimension := range AAEloDimensions {
		rows := snapshot[dimension]
		if len(rows) == 0 {
			continue
		}
		eloScores := make(map[string]float64, len(rows))
		for slug, score := range rows {
			eloScores[slug] = score.Elo
		}
		// 只把能匹配到站内模型的原榜 slug 归入家族；无法匹配的原榜条目不在
		// slugVariantOf 里，自然各自成为独立家族、每条占一个名额。
		grades := VariantAwareScoreGrades(eloScores, aaEloSlugVariantOf(rows, modelVariantOf), percentiles)
		ratedRows := make(map[string]AAEloScore, len(rows))
		for slug, score := range rows {
			score.Rating = grades[slug]
			ratedRows[slug] = score
		}
		rated[dimension] = ratedRows
	}
	return rated
}

const aaEloVariantRootPrefix = "\x00variant-root:"

// aaEloSlugVariantOf 把站内 variant_of 关系翻译成某个 AA 榜单维度上的
// 「slug -> 合成家族根」映射。一个站内模型在该维度只认它第一个命中的 slug
// （与 aaEloScoresForModel 的投影顺序一致）；该 slug 指向父模型名派生的合成根，
// 同一父模型的多个 slug 会得到同一个根。没有参与变体关系的模型不在这里重映射，
// 对应榜单条目按独立家族计。
func aaEloSlugVariantOf(rows map[string]AAEloScore, modelVariantOf map[string]string) map[string]string {
	if len(rows) == 0 || len(modelVariantOf) == 0 {
		return nil
	}
	roots := ModelVariantRoots(modelVariantOf)
	slugVariantOf := make(map[string]string)
	modelNames := make([]string, 0, len(roots))
	for modelName := range roots {
		modelNames = append(modelNames, modelName)
	}
	slices.Sort(modelNames)
	for _, modelName := range modelNames {
		root := roots[modelName]
		for _, name := range aaMediaLookupNames(modelName) {
			if name == "" {
				continue
			}
			if _, ok := rows[name]; !ok {
				continue
			}
			if _, exists := slugVariantOf[name]; !exists {
				slugVariantOf[name] = aaEloVariantRootPrefix + root
			}
			break
		}
	}
	if len(slugVariantOf) == 0 {
		return nil
	}
	return slugVariantOf
}

// aaEloScoresForModel 按六个固定维度投影某模型的 Elo 分数（快照需先经
// aaEloScoresWithRatings 补齐档位）。无匹配时返回空 map（非 nil），让
// /api/pricing 的每个模型都稳定带上 aa_elo_scores 字段。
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

// AAEloScoresForModels projects the current media Elo snapshot with live
// grades for the requested metadata model names. Ranking and variant-family
// deduplication use the same full-board inputs as /api/pricing. Models that
// are not on any board get an empty map.
func AAEloScoresForModels(modelNames []string) (map[string]map[string]AAEloScore, error) {
	scores := make(map[string]map[string]AAEloScore, len(modelNames))
	if len(modelNames) == 0 {
		return scores, nil
	}
	var allMeta []Model
	if err := DB.Find(&allMeta).Error; err != nil {
		return nil, err
	}
	variantOf := make(map[string]string)
	for i := range allMeta {
		if parent := strings.TrimSpace(allMeta[i].VariantOf); parent != "" {
			variantOf[allMeta[i].ModelName] = parent
		}
	}
	rated := aaEloScoresWithRatings(loadAAEloSnapshot(), variantOf)
	for _, name := range modelNames {
		scores[name] = aaEloScoresForModel(name, rated)
	}
	return scores, nil
}

// aaEloSnapshotState 包装不可变快照，整体替换而不原地修改，使读者可以无锁加载。
type aaEloSnapshotState struct {
	snapshot AAEloSnapshot
}

var aaEloSnapshotValue atomic.Pointer[aaEloSnapshotState]

func storeAAEloSnapshot(snapshot AAEloSnapshot) {
	aaEloSnapshotValue.Store(&aaEloSnapshotState{snapshot: snapshot})
}

// storeAAEloSnapshotFromRaw 在写入 OptionMap 的执行路径上发布新快照。
func storeAAEloSnapshotFromRaw(raw string) {
	storeAAEloSnapshot(parseAAEloSnapshot(raw))
}

func parseAAEloSnapshot(raw string) AAEloSnapshot {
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

func loadAAEloSnapshot() AAEloSnapshot {
	if state := aaEloSnapshotValue.Load(); state != nil {
		return state.snapshot
	}
	return nil
}

func cloneAAEloSnapshot(snapshot AAEloSnapshot) AAEloSnapshot {
	if snapshot == nil {
		return nil
	}
	cloned := make(AAEloSnapshot, len(snapshot))
	for dimension, rows := range snapshot {
		if rows == nil {
			cloned[dimension] = nil
			continue
		}
		copied := make(map[string]AAEloScore, len(rows))
		maps.Copy(copied, rows)
		cloned[dimension] = copied
	}
	return cloned
}

// GetAAEloSnapshot 返回当前生效的媒体 Elo 快照。快照在 option 更新时发布为
// 不可变值，这里无需读取 OptionMap 锁，返回独立副本供调用方安全修改。
// 重启时 InitOptionMap / LoadOptionsFromDatabase 会把它恢复；内容缺失或损坏时
// 返回 nil，定价构建按「该模型没有 Elo」处理，不影响其他字段。
func GetAAEloSnapshot() AAEloSnapshot {
	return cloneAAEloSnapshot(loadAAEloSnapshot())
}

// ApplyAAEloSnapshot 把本轮抓到的维度合并进现有快照：本轮出现过的维度整体替换
// （已从榜单移除的旧 slug 被清理），未出现的维度保留旧值，这样单个端点失败或
// 整轮失败都不会破坏上一次的完整榜单。快照整体写入单个 DB option，不触碰 models 表。
func ApplyAAEloSnapshot(snapshot AAEloSnapshot) error {
	merged := make(AAEloSnapshot)
	existing := loadAAEloSnapshot()
	for _, dimension := range AAEloDimensions {
		rows, ok := existing[dimension]
		if !ok {
			continue
		}
		persisted := make(map[string]AAEloScore, len(rows))
		for slug, score := range rows {
			score.Rating = ""
			persisted[slug] = score
		}
		merged[dimension] = persisted
	}
	applied := 0
	for _, dimension := range AAEloDimensions {
		rows, ok := snapshot[dimension]
		if !ok {
			continue
		}
		persisted := make(map[string]AAEloScore, len(rows))
		for slug, score := range rows {
			score.Rating = ""
			persisted[slug] = score
		}
		merged[dimension] = persisted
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
