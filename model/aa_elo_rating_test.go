package model

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/QuantumNous/new-api/common"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// resetAAEloOptionMap 隔离 common.OptionMap 里与媒体 Elo 快照相关的全局状态。
func resetAAEloOptionMap(t *testing.T) {
	t.Helper()
	previous := common.OptionMap
	common.OptionMap = map[string]string{}
	t.Cleanup(func() { common.OptionMap = previous })
}

// 免费媒体端点响应只有 data 数组；elo 为 null 跳过，slug 归一化后作为精确键，
// 同一 slug 多档取最高分，缺失 data 的响应视为失败。
func TestParseAAEloResponseSkipsNullEloAndNormalizesSlug(t *testing.T) {
	body := []byte(`{
	  "tier": "free",
	  "data": [
	    {"id": "1", "name": "GPT Image 2.6 Sunburst (max)", "slug": "gpt-image-2-6-sunburst",
	     "model_creator": {"id": "openai", "name": "OpenAI"}, "elo": 1265, "ci_95": 13},
	    {"id": "2", "name": "GPT Image 2.5 Sunburst", "slug": "GPT_Image.2.5_Sunburst",
	     "model_creator": {}, "elo": 1188.5, "ci_95": 14},
	    {"id": "3", "name": "Unmeasured", "slug": "unmeasured",
	     "model_creator": {}, "elo": null, "ci_95": null},
	    {"id": "4", "name": "No CI", "slug": "no-ci",
	     "model_creator": {}, "elo": 1100, "ci_95": null},
	    {"id": "5", "name": "GPT Image 2.6 Sunburst (low)", "slug": "gpt-image-2-6-sunburst",
	     "model_creator": {}, "elo": 1240, "ci_95": 10},
	    {"id": "6", "name": "Empty slug", "slug": "", "elo": 1000, "ci_95": 5}
	  ]
	}`)

	scores, err := ParseAAEloResponse(body)
	require.NoError(t, err)
	require.Len(t, scores, 3)

	// 同一 slug 多行取最高 Elo，并保留该行的 CI。
	assert.Equal(t, AAEloScore{Elo: 1265, CI95: 13}, scores["gpt-image-2-6-sunburst"])
	// slug 归一化：小写，点与下划线转短横线。
	assert.Equal(t, AAEloScore{Elo: 1188.5, CI95: 14}, scores["gpt-image-2-5-sunburst"])
	// ci_95 缺失时只保留 Elo；elo 为 null 的行完全不产生条目。
	assert.Equal(t, AAEloScore{Elo: 1100, CI95: 0}, scores["no-ci"])
	assert.NotContains(t, scores, "unmeasured")

	// 空数组是权威的空榜单，而不是缺失字段。
	empty, err := ParseAAEloResponse([]byte(`{"tier":"free","data":[]}`))
	require.NoError(t, err)
	require.NotNil(t, empty)
	assert.Empty(t, empty)

	for _, raw := range []string{`not json`, `{"tier":"free"}`, `{"tier":"free","data":null}`} {
		_, err := ParseAAEloResponse([]byte(raw))
		require.Error(t, err, "raw=%s", raw)
	}

	// 没有 API key 时不发请求，也不把 key 写进错误文本。
	res, err := SyncAAEloScores("   ")
	require.Error(t, err)
	require.NotNil(t, res)
	assert.False(t, res.Saved)
	assert.Empty(t, res.FetchedCount)
	assert.Contains(t, res.Error, "api key is not configured")
}

// 只做归一化后的精确 slug 匹配：gpt-image-2.5 / 2.6 不能继承 gpt-image-2 的分；
// HappyWan 显式别名让它命中四个视频榜，且不能反向把任意前缀当成 HappyWan。
func TestAAEloScoresMatchExactSlugsAndHappyWanAlias(t *testing.T) {
	happyWanT2V := AAEloScore{Elo: 1195, CI95: 16}
	happyWanT2VAudio := AAEloScore{Elo: 1197, CI95: 14}
	happyWanI2V := AAEloScore{Elo: 1185, CI95: 16}
	happyWanI2VAudio := AAEloScore{Elo: 1184, CI95: 15}
	snapshot := AAEloSnapshot{
		AAEloDimensionImageTextToImage: {
			"gpt-image-2":            {Elo: 1000, CI95: 10},
			"gpt-image-2-6-sunburst": {Elo: 1265, CI95: 13},
		},
		AAEloDimensionImageEditing: {
			"gpt-image-2-6-sunburst": {Elo: 1250, CI95: 12},
		},
		AAEloDimensionVideoTextToVideo:       {"happywan": happyWanT2V},
		AAEloDimensionVideoTextToVideoAudio:  {"happywan": happyWanT2VAudio},
		AAEloDimensionVideoImageToVideo:      {"happywan": happyWanI2V},
		AAEloDimensionVideoImageToVideoAudio: {"happywan": happyWanI2VAudio},
	}

	happyWanAll := map[string]AAEloScore{
		AAEloDimensionVideoTextToVideo:       happyWanT2V,
		AAEloDimensionVideoTextToVideoAudio:  happyWanT2VAudio,
		AAEloDimensionVideoImageToVideo:      happyWanI2V,
		AAEloDimensionVideoImageToVideoAudio: happyWanI2VAudio,
	}
	cases := []struct {
		name      string
		modelName string
		want      map[string]AAEloScore
	}{
		{
			name:      "exact slug",
			modelName: "gpt-image-2",
			want: map[string]AAEloScore{
				AAEloDimensionImageTextToImage: {Elo: 1000, CI95: 10},
			},
		},
		{
			name:      "dot in model name normalizes to exact slug",
			modelName: "gpt-image-2.6-sunburst",
			want: map[string]AAEloScore{
				AAEloDimensionImageTextToImage: {Elo: 1265, CI95: 13},
				AAEloDimensionImageEditing:     {Elo: 1250, CI95: 12},
			},
		},
		{
			name:      "2.5 bare name does not inherit 2",
			modelName: "gpt-image-2.5",
			want:      map[string]AAEloScore{},
		},
		{
			name:      "2.6 bare name does not inherit 2",
			modelName: "gpt-image-2.6",
			want:      map[string]AAEloScore{},
		},
		{
			name:      "explicit alias gets all four video boards",
			modelName: "happywan-480p-gl",
			want:      happyWanAll,
		},
		{
			name:      "alias is not a prefix rule",
			modelName: "happywan-480p",
			want:      map[string]AAEloScore{},
		},
		{
			name:      "AA slug itself also matches",
			modelName: "happywan",
			want:      happyWanAll,
		},
	}
	for _, tc := range cases {
		got := aaEloScoresForModel(tc.modelName, snapshot)
		require.NotNil(t, got, tc.name)
		assert.Equal(t, tc.want, got, tc.name)
	}
}

// 快照整体写入 DB option：本轮抓到的维度替换旧值并清理榜单已移除的 slug，本轮
// 未抓到的维度保留旧值；空响应不写、不破坏旧快照。
func TestApplyAAEloSnapshotReplacesStaleAndPreservesOldDimensions(t *testing.T) {
	setupCharacterChatModelDB(t)
	require.NoError(t, DB.AutoMigrate(&Option{}, &SystemTask{}))
	resetAAEloOptionMap(t)

	first := AAEloSnapshot{
		AAEloDimensionImageTextToImage: {
			"stale-slug":             {Elo: 1000, CI95: 20},
			"gpt-image-2-6-sunburst": {Elo: 1200, CI95: 14},
		},
		AAEloDimensionImageEditing: {
			"keep-editing": {Elo: 900, CI95: 9},
		},
	}
	require.NoError(t, ApplyAAEloSnapshot(first))
	assert.Equal(t, first, GetAAEloSnapshot())

	// 快照必须真的落到了 options 表，而不是只放在内存里。
	var stored Option
	require.NoError(t, DB.Where(&Option{Key: common.OptionKeyAAEloScores}).First(&stored).Error)
	var fromDB AAEloSnapshot
	require.NoError(t, common.Unmarshal([]byte(stored.Value), &fromDB))
	require.Equal(t, first, fromDB)

	// 第二轮只抓到 text-to-image：该维度整体替换，旧 slug 必须消失；
	// 没抓到的 image-editing 保留上一轮的值。
	second := AAEloSnapshot{
		AAEloDimensionImageTextToImage: {
			"gpt-image-2-6-sunburst": {Elo: 1265, CI95: 13},
			"fresh-slug":             {Elo: 1300, CI95: 10},
		},
	}
	require.NoError(t, ApplyAAEloSnapshot(second))
	got := GetAAEloSnapshot()
	assert.NotContains(t, got[AAEloDimensionImageTextToImage], "stale-slug")
	assert.Equal(t, AAEloScore{Elo: 1265, CI95: 13}, got[AAEloDimensionImageTextToImage]["gpt-image-2-6-sunburst"])
	assert.Equal(t, AAEloScore{Elo: 1300, CI95: 10}, got[AAEloDimensionImageTextToImage]["fresh-slug"])
	assert.Equal(t, first[AAEloDimensionImageEditing], got[AAEloDimensionImageEditing])

	// 某维度返回空榜单是成功结果：清空该维度旧条目，其他维度不受影响。
	require.NoError(t, ApplyAAEloSnapshot(AAEloSnapshot{AAEloDimensionImageEditing: {}}))
	got = GetAAEloSnapshot()
	require.NotNil(t, got[AAEloDimensionImageEditing])
	assert.Empty(t, got[AAEloDimensionImageEditing])
	assert.NotEmpty(t, got[AAEloDimensionImageTextToImage])
	require.NoError(t, DB.Where(&Option{Key: common.OptionKeyAAEloScores}).First(&stored).Error)
	fromDB = nil
	require.NoError(t, common.Unmarshal([]byte(stored.Value), &fromDB))
	require.Equal(t, got, fromDB)

	// 空快照（六个端点全失败）没有可写维度：返回错误且旧快照原样保留。
	require.Error(t, ApplyAAEloSnapshot(AAEloSnapshot{}))
	require.Error(t, ApplyAAEloSnapshot(AAEloSnapshot{"not_a_real_dimension": {"x": {Elo: 1}}}))
	assert.Equal(t, got, GetAAEloSnapshot())
}

// 六个真实免费端点的路径固定且不分页；单个端点失败时其余维度照常落库，失败
// 维度保留旧快照，全失败不写快照。API key 只出现在 x-api-key 请求头里。
func TestSyncAAEloScoresIsolatesEndpointFailures(t *testing.T) {
	setupCharacterChatModelDB(t)
	require.NoError(t, DB.AutoMigrate(&Option{}, &SystemTask{}))
	resetAAEloOptionMap(t)

	wantPaths := []string{
		"text-to-image/models/free",
		"image-editing/models/free",
		"text-to-video/models/free",
		"text-to-video-audio/models/free",
		"image-to-video/models/free",
		"image-to-video-audio/models/free",
	}
	originalEndpoints := aaEloEndpoints
	t.Cleanup(func() { aaEloEndpoints = originalEndpoints })
	require.Len(t, aaEloEndpoints, len(wantPaths))
	for i, endpoint := range aaEloEndpoints {
		require.Equal(t, wantPaths[i], strings.TrimPrefix(endpoint.url, aaMediaAPIBaseURL))
		require.Equal(t, AAEloDimensions[i], endpoint.dimension)
	}

	old := AAEloSnapshot{}
	for i, dimension := range AAEloDimensions {
		old[dimension] = map[string]AAEloScore{"old-slug": {Elo: float64(100 + i), CI95: 5}}
	}
	require.NoError(t, ApplyAAEloSnapshot(old))

	var calls atomic.Int32
	var badKey atomic.Int32
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		if r.Header.Get("x-api-key") != "test-key" {
			badKey.Add(1)
		}
		if r.URL.Path == "/image-editing/models/free" {
			http.Error(w, "boom", http.StatusInternalServerError)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"tier":"free","data":[{"slug":"fresh-slug","elo":1100,"ci_95":12}]}`))
	}))
	t.Cleanup(server.Close)

	aaEloEndpoints = make([]aaEloEndpoint, len(originalEndpoints))
	for i, endpoint := range originalEndpoints {
		aaEloEndpoints[i] = aaEloEndpoint{
			dimension: endpoint.dimension,
			url:       server.URL + "/" + strings.TrimPrefix(endpoint.url, aaMediaAPIBaseURL),
		}
	}

	res, err := SyncAAEloScores("test-key")
	require.NoError(t, err, "一个端点失败时其余维度仍正常同步")
	require.NotNil(t, res)
	assert.True(t, res.Saved)
	assert.Equal(t, int32(len(AAEloDimensions)), calls.Load())
	assert.Zero(t, badKey.Load(), "每个请求都必须带 x-api-key")
	assert.Equal(t, map[string]string{
		AAEloDimensionImageEditing: "artificial analysis media http status 500",
	}, res.Failed)
	assert.NotContains(t, res.FetchedCount, AAEloDimensionImageEditing)
	fresh := AAEloScore{Elo: 1100, CI95: 12}
	got := GetAAEloSnapshot()
	assert.Equal(t, old[AAEloDimensionImageEditing], got[AAEloDimensionImageEditing], "失败维度的旧快照必须保留")
	for _, dimension := range AAEloDimensions {
		if dimension == AAEloDimensionImageEditing {
			continue
		}
		assert.Equal(t, 1, res.FetchedCount[dimension], dimension)
		assert.Equal(t, map[string]AAEloScore{"fresh-slug": fresh}, got[dimension], "成功维度应整体替换旧快照：%s", dimension)
	}

	// 全部端点失败：整轮返回错误且不写快照，旧快照保持上一次的完整内容。
	failing := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.Error(w, "down", http.StatusBadGateway)
	}))
	t.Cleanup(failing.Close)
	for i, endpoint := range originalEndpoints {
		aaEloEndpoints[i].url = failing.URL + "/" + strings.TrimPrefix(endpoint.url, aaMediaAPIBaseURL)
	}
	before := GetAAEloSnapshot()
	res, err = SyncAAEloScores("test-key")
	require.Error(t, err)
	require.NotNil(t, res)
	assert.False(t, res.Saved)
	assert.NotEmpty(t, res.Error)
	assert.NotContains(t, res.Error, "test-key", "错误信息不能泄露 API key")
	for _, msg := range res.Failed {
		assert.NotContains(t, msg, "test-key")
	}
	assert.Equal(t, before, GetAAEloSnapshot(), "全失败不得改动旧快照")
}

// /api/pricing 的每个模型都带 aa_elo_scores；只有精确命中的模型拿到分数。Elo
// 不写入 aa_intelligence_score，也不改 aa_source；成功后 RefreshPricing 立即生效。
func TestPricingProjectsAAEloScoresWithoutTouchingIntelligence(t *testing.T) {
	setupCharacterChatModelDB(t)
	require.NoError(t, DB.AutoMigrate(&Model{}, &Channel{}, &Ability{}, &Vendor{}, &Option{}, &SystemTask{}))
	InvalidatePricingCache()
	t.Cleanup(InvalidatePricingCache)
	resetAAEloOptionMap(t)

	names := []string{"gpt-image-2.6", "gpt-image-2.5-sunburst", "happywan-480p-gl", "plain-model"}
	require.NoError(t, DB.Create(&Channel{
		Id: 1, Type: 1, Key: "sk-aa-elo-test", Name: "aa-elo-channel",
		Models: "gpt-image-2.6,gpt-image-2.5-sunburst,happywan-480p-gl,plain-model",
		Group:  "default", Status: common.ChannelStatusEnabled,
	}).Error)
	for _, name := range names {
		require.NoError(t, DB.Create(&Ability{Group: "default", Model: name, ChannelId: 1, Enabled: true}).Error)
	}
	metas := []Model{
		{ModelName: "gpt-image-2.6", Status: 1, AAIntelligenceScore: 42, AASource: aaSourceRating},
		{ModelName: "gpt-image-2.5-sunburst", Status: 1},
		{ModelName: "happywan-480p-gl", Status: 1, AAIntelligenceScore: 33.5, AASource: aaSourceRating},
		{ModelName: "plain-model", Status: 1},
	}
	for i := range metas {
		require.NoError(t, DB.Create(&metas[i]).Error)
	}

	// 快照写入前，所有模型的 Elo 字段是空 map（字段仍然存在）。
	initial := pricingByModel(GetPricing())
	require.Len(t, initial, len(names))
	for _, name := range names {
		require.Contains(t, initial, name)
		require.NotNil(t, initial[name].AAEloScores, name)
		assert.Empty(t, initial[name].AAEloScores, name)
	}

	snapshot := AAEloSnapshot{
		AAEloDimensionImageTextToImage: {
			"gpt-image-2":            {Elo: 1000, CI95: 10},
			"gpt-image-2-6-sunburst": {Elo: 1265, CI95: 13},
			"gpt-image-2-5-sunburst": {Elo: 1188, CI95: 14},
		},
		AAEloDimensionImageEditing: {
			"gpt-image-2-5-sunburst": {Elo: 1240, CI95: 12},
		},
		AAEloDimensionVideoTextToVideo:       {"happywan": {Elo: 1195, CI95: 16}},
		AAEloDimensionVideoTextToVideoAudio:  {"happywan": {Elo: 1197, CI95: 14}},
		AAEloDimensionVideoImageToVideo:      {"happywan": {Elo: 1185, CI95: 16}},
		AAEloDimensionVideoImageToVideoAudio: {"happywan": {Elo: 1184, CI95: 15}},
	}
	require.NoError(t, ApplyAAEloSnapshot(snapshot))
	RefreshPricing()

	priced := pricingByModel(GetPricing())
	require.Len(t, priced, len(names))
	for name, item := range priced {
		encoded, err := common.Marshal(item)
		require.NoError(t, err)
		assert.Contains(t, string(encoded), `"aa_elo_scores":`, name)
	}

	// 裸名 2.6 不继承 gpt-image-2 的分；综合指数与来源保持原值。
	gpt26 := priced["gpt-image-2.6"]
	assert.Empty(t, gpt26.AAEloScores)
	assert.Equal(t, 42.0, gpt26.AAIntelligenceScore)
	assert.Equal(t, aaSourceRating, gpt26.AASource)

	// 精确命中 2.5-sunburst 的两个图片维度。
	assert.Equal(t, map[string]AAEloScore{
		AAEloDimensionImageTextToImage: {Elo: 1188, CI95: 14},
		AAEloDimensionImageEditing:     {Elo: 1240, CI95: 12},
	}, priced["gpt-image-2.5-sunburst"].AAEloScores)
	// Elo 不写进综合指数，也不产生 AA 档位或 manual 来源。
	assert.Zero(t, priced["gpt-image-2.5-sunburst"].AAIntelligenceScore)
	assert.Empty(t, priced["gpt-image-2.5-sunburst"].AAIntelligenceRating)
	assert.Empty(t, priced["gpt-image-2.5-sunburst"].AASource)

	// HappyWan 别名命中四个视频榜，图片维度不能混入；原综合指数与来源不变。
	assert.Equal(t, map[string]AAEloScore{
		AAEloDimensionVideoTextToVideo:       {Elo: 1195, CI95: 16},
		AAEloDimensionVideoTextToVideoAudio:  {Elo: 1197, CI95: 14},
		AAEloDimensionVideoImageToVideo:      {Elo: 1185, CI95: 16},
		AAEloDimensionVideoImageToVideoAudio: {Elo: 1184, CI95: 15},
	}, priced["happywan-480p-gl"].AAEloScores)
	assert.Equal(t, 33.5, priced["happywan-480p-gl"].AAIntelligenceScore)
	assert.Equal(t, aaSourceRating, priced["happywan-480p-gl"].AASource)

	assert.Empty(t, priced["plain-model"].AAEloScores)
}

// 新增的 aa_elo 字段必须是可选增量字段：旧调用方的 AASyncResult JSON 不变。
func TestAASyncResultAAEloFieldIsOptionalInJSON(t *testing.T) {
	legacy, err := common.Marshal(AASyncResult{Updated: 2, Unchanged: 1})
	require.NoError(t, err)
	assert.NotContains(t, string(legacy), `"aa_elo"`)

	withElo, err := common.Marshal(AASyncResult{
		Updated: 2,
		AAElo: &AAEloSyncResult{
			FetchedCount: map[string]int{AAEloDimensionImageTextToImage: 87},
			Saved:        true,
		},
	})
	require.NoError(t, err)
	assert.Contains(t, string(withElo), `"aa_elo":{`)
	assert.Contains(t, string(withElo), `"saved":true`)
}
