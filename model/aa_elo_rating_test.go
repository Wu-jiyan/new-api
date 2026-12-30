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
	previousSnapshot := loadAAEloSnapshot()
	common.OptionMap = map[string]string{}
	storeAAEloSnapshot(nil)
	t.Cleanup(func() {
		common.OptionMap = previous
		storeAAEloSnapshot(previousSnapshot)
	})
}

func TestOptionMapUpdatesPublishImmutableAAEloSnapshot(t *testing.T) {
	previousOptionMap := common.OptionMap
	previousSnapshot := loadAAEloSnapshot()
	t.Cleanup(func() {
		common.OptionMap = previousOptionMap
		storeAAEloSnapshot(previousSnapshot)
	})

	storeAAEloSnapshot(AAEloSnapshot{AAEloDimensionImageTextToImage: {"stale": {Elo: 1}}})
	resetAAEloOptionMap(t)
	assert.Nil(t, GetAAEloSnapshot(), "重置 OptionMap 必须同时清空已发布快照")

	raw := `{"aa_image_text_to_image":{"probe-a":{"elo":1200,"ci_95":10}}}`
	require.NoError(t, updateOptionMap(common.OptionKeyAAEloScores, raw))
	want := AAEloSnapshot{
		AAEloDimensionImageTextToImage: {"probe-a": {Elo: 1200, CI95: 10}},
	}
	assert.Equal(t, want, loadAAEloSnapshot())

	got := GetAAEloSnapshot()
	require.Equal(t, want, got)
	got[AAEloDimensionImageTextToImage]["probe-a"] = AAEloScore{Elo: 1}
	got[AAEloDimensionImageTextToImage]["mutated-by-caller"] = AAEloScore{Elo: 2}
	assert.Equal(t, want, loadAAEloSnapshot(), "调用方修改返回值不得污染共享快照")
	assert.Equal(t, want, GetAAEloSnapshot())

	require.NoError(t, updateOptionMap(common.OptionKeyAAEloScores, "not-json"))
	assert.Nil(t, loadAAEloSnapshot())
	assert.Nil(t, GetAAEloSnapshot())

	require.NoError(t, updateOptionMap(common.OptionKeyAAEloScores, raw))
	assert.Equal(t, want, GetAAEloSnapshot())
}

func TestLoadOptionsFromDatabasePublishesAAEloSnapshot(t *testing.T) {
	setupCharacterChatModelDB(t)
	require.NoError(t, DB.AutoMigrate(&Option{}))
	raw := `{"aa_video_text_to_video":{"db-probe":{"elo":1300,"ci_95":8}}}`
	require.NoError(t, DB.Create(&Option{Key: common.OptionKeyAAEloScores, Value: raw}).Error)
	resetAAEloOptionMap(t)

	require.NoError(t, LoadOptionsFromDatabase())
	assert.Equal(t, AAEloSnapshot{
		AAEloDimensionVideoTextToVideo: {"db-probe": {Elo: 1300, CI95: 8}},
	}, GetAAEloSnapshot())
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

// 新增媒体模型只通过已核对的显式别名命中 AA 榜单：模型名中的点先归一化为
// 短横线，绝不跨型号做前缀/后缀匹配；HappyWan 新旧站内名都保留，Seedance
// 只有同代标准版引用 AA 的官方 Elo 参考分，Fast/Mini/2.6 Flash 不得套用
// 其它档位或 2.5 Flash 的分数，Kling 4.0 Flash 不得套用 Kling 4.0 标准版，
// midjourney 不在快照中，均不得拿到分数。
func TestAAEloScoresExplicitMediaAliases(t *testing.T) {
	nano21 := AAEloScore{Elo: 1281, CI95: 11}
	nano3 := AAEloScore{Elo: 1295, CI95: 10}
	nano2 := AAEloScore{Elo: 1240, CI95: 12}
	seedream55 := AAEloScore{Elo: 1260, CI95: 13}
	seedream50Pro := AAEloScore{Elo: 1215, CI95: 14}
	happyWan := AAEloScore{Elo: 1195, CI95: 16}
	museVideo := AAEloScore{Elo: 1235, CI95: 15}
	nanoPro := AAEloScore{Elo: 1275, CI95: 12}
	grokImage := AAEloScore{Elo: 1250, CI95: 13}
	imageBoard := map[string]AAEloScore{
		"nano-banana-2":          nano2,
		"nano-banana-2-1":        nano21,
		"nano-banana-3":          nano3,
		"seedream-5-0-pro":       seedream50Pro,
		"seedream-5-5":           seedream55,
		"gemini-nano-banana-pro": nanoPro,
		"grok-imagine-image":     grokImage,
	}
	videoBoard := map[string]AAEloScore{
		"happywan":               happyWan,
		"muse-video-2-720p":      museVideo,
		"seedance-2-0-1080p":     {Elo: 1180, CI95: 12},
		"seedance-2-5-1080p":     {Elo: 1210, CI95: 12},
		"seedance-2-5-flash":     {Elo: 1150, CI95: 13},
		"seedance-2-6-1080p":     {Elo: 1240, CI95: 11},
		"kling-4-5-preview":      {Elo: 1239, CI95: 15},
		"minimax-h3-768p":        {Elo: 1127, CI95: 13},
		"vidu-q4-preview":        {Elo: 990, CI95: 13},
		"wan-3-0":                {Elo: 1138, CI95: 13},
		"grok-imagine-video-1-5": {Elo: 1043, CI95: 13},
		"magi-2":                 {Elo: 1139, CI95: 13},
		"gemini-omni-flash-1-2":  {Elo: 1109, CI95: 14},
	}
	snapshot := AAEloSnapshot{
		AAEloDimensionImageTextToImage:       imageBoard,
		AAEloDimensionImageEditing:           imageBoard,
		AAEloDimensionVideoTextToVideo:       videoBoard,
		AAEloDimensionVideoTextToVideoAudio:  videoBoard,
		AAEloDimensionVideoImageToVideo:      videoBoard,
		AAEloDimensionVideoImageToVideoAudio: videoBoard,
	}
	happyWanAll := map[string]AAEloScore{
		AAEloDimensionVideoTextToVideo:       happyWan,
		AAEloDimensionVideoTextToVideoAudio:  happyWan,
		AAEloDimensionVideoImageToVideo:      happyWan,
		AAEloDimensionVideoImageToVideoAudio: happyWan,
	}
	museVideoAll := map[string]AAEloScore{
		AAEloDimensionVideoTextToVideo:       museVideo,
		AAEloDimensionVideoTextToVideoAudio:  museVideo,
		AAEloDimensionVideoImageToVideo:      museVideo,
		AAEloDimensionVideoImageToVideoAudio: museVideo,
	}
	seedance20 := videoBoard["seedance-2-0-1080p"]
	seedance25 := videoBoard["seedance-2-5-1080p"]
	seedance20All := map[string]AAEloScore{
		AAEloDimensionVideoTextToVideo:       seedance20,
		AAEloDimensionVideoTextToVideoAudio:  seedance20,
		AAEloDimensionVideoImageToVideo:      seedance20,
		AAEloDimensionVideoImageToVideoAudio: seedance20,
	}
	seedance25All := map[string]AAEloScore{
		AAEloDimensionVideoTextToVideo:       seedance25,
		AAEloDimensionVideoTextToVideoAudio:  seedance25,
		AAEloDimensionVideoImageToVideo:      seedance25,
		AAEloDimensionVideoImageToVideoAudio: seedance25,
	}
	videoScoreAll := func(score AAEloScore) map[string]AAEloScore {
		return map[string]AAEloScore{
			AAEloDimensionVideoTextToVideo:       score,
			AAEloDimensionVideoTextToVideoAudio:  score,
			AAEloDimensionVideoImageToVideo:      score,
			AAEloDimensionVideoImageToVideoAudio: score,
		}
	}
	cases := []struct {
		name      string
		modelName string
		want      map[string]AAEloScore
	}{
		{
			name:      "gemini nano banana 2.1 maps to nano-banana-2-1",
			modelName: "gemini-nano-banana-2.1",
			want: map[string]AAEloScore{
				AAEloDimensionImageTextToImage: nano21,
				AAEloDimensionImageEditing:     nano21,
			},
		},
		{
			name:      "gemini nano banana 3 maps to nano-banana-3",
			modelName: "gemini-nano-banana-3",
			want: map[string]AAEloScore{
				AAEloDimensionImageTextToImage: nano3,
				AAEloDimensionImageEditing:     nano3,
			},
		},
		{
			name:      "gemini nano banana 2 maps to nano-banana-2",
			modelName: "gemini-nano-banana-2",
			want: map[string]AAEloScore{
				AAEloDimensionImageTextToImage: nano2,
				AAEloDimensionImageEditing:     nano2,
			},
		},
		{
			name:      "doubao seedream 5.5 maps to seedream-5-5",
			modelName: "doubao-seedream-5-5",
			want: map[string]AAEloScore{
				AAEloDimensionImageTextToImage: seedream55,
				AAEloDimensionImageEditing:     seedream55,
			},
		},
		{
			name:      "doubao seedream 5.0 pro maps to seedream-5-0-pro",
			modelName: "doubao-seedream-5-0-pro",
			want: map[string]AAEloScore{
				AAEloDimensionImageTextToImage: seedream50Pro,
				AAEloDimensionImageEditing:     seedream50Pro,
			},
		},
		{
			name:      "happywan 720p alias gets all four video boards",
			modelName: "happywan-ref-gl",
			want:      happyWanAll,
		},
		{
			name:      "legacy happywan 480p alias still works",
			modelName: "happywan-480p-gl",
			want:      happyWanAll,
		},
		{
			name:      "muse-video-2.0-gl maps to muse-video-2-720p on four video boards",
			modelName: "muse-video-2.0-gl",
			want:      museVideoAll,
		},
		{
			name:      "existing exact slug model keeps its score",
			modelName: "gemini-nano-banana-pro",
			want: map[string]AAEloScore{
				AAEloDimensionImageTextToImage: nanoPro,
				AAEloDimensionImageEditing:     nanoPro,
			},
		},
		{
			name:      "existing exact grok model keeps its score",
			modelName: "grok-imagine-image",
			want: map[string]AAEloScore{
				AAEloDimensionImageTextToImage: grokImage,
				AAEloDimensionImageEditing:     grokImage,
			},
		},
		{
			name:      "AA slug itself also matches directly",
			modelName: "nano-banana-2",
			want: map[string]AAEloScore{
				AAEloDimensionImageTextToImage: nano2,
				AAEloDimensionImageEditing:     nano2,
			},
		},
		{
			name:      "gemini nano banana 2.1 pro is not a prefix match",
			modelName: "gemini-nano-banana-2.1-pro",
			want:      map[string]AAEloScore{},
		},
		{
			name:      "doubao seedream 5.5 pro is not a prefix match",
			modelName: "doubao-seedream-5-5-pro",
			want:      map[string]AAEloScore{},
		},
		{
			name:      "doubao seedream 5.0 bare name does not inherit pro",
			modelName: "doubao-seedream-5-0",
			want:      map[string]AAEloScore{},
		},
		{
			name:      "happywan 720p bare name is not a prefix match",
			modelName: "happywan-720p",
			want:      map[string]AAEloScore{},
		},
		{
			name:      "muse-video-2.0-gl pro is not a prefix match",
			modelName: "muse-video-2.0-gl-pro",
			want:      map[string]AAEloScore{},
		},
		{
			name:      "seedance 2.0 standard 720p ref uses seedance-2-0-1080p reference score",
			modelName: "doubao-seedance-2-0-ref-gl",
			want:      seedance20All,
		},
		{
			name:      "seedance 2.5 standard 720p uses seedance-2-5-1080p reference score",
			modelName: "doubao-seedance-2-5-gl",
			want:      seedance25All,
		},
		{
			name:      "seedance 2.0 fast is not aliased to seedance 2.0 standard",
			modelName: "doubao-seedance-2-0-fast-ref-gl",
			want:      map[string]AAEloScore{},
		},
		{
			name:      "seedance 2.0 mini is not aliased to seedance 2.0 standard",
			modelName: "doubao-seedance-2-0-mini-ref-gl",
			want:      map[string]AAEloScore{},
		},
		{
			name:      "seedance 2.6 flash 480p is not aliased to 2.5 flash or 2.6 flagship",
			modelName: "doubao-seedance-2-6-flash-ref-gl",
			want:      map[string]AAEloScore{},
		},
		{
			name:      "seedance 2.6 flash 720p call is not aliased to 2.5 flash or 2.6 flagship",
			modelName: "doubao-seedance-2-6-flash-ref-call-gl",
			want:      map[string]AAEloScore{},
		},
		{
			name:      "seedance 2.6 standard mc uses the 2.6 standard reference score",
			modelName: "doubao-seedance-2-6-mc",
			want:      videoScoreAll(videoBoard["seedance-2-6-1080p"]),
		},
		{
			name:      "seedance 2.6 standard jr uses the 2.6 standard reference score",
			modelName: "doubao-seedance-2-6-jr",
			want:      videoScoreAll(videoBoard["seedance-2-6-1080p"]),
		},
		{
			name:      "seedance 2.0 standard mc uses the 2.0 standard reference score",
			modelName: "doubao-seedance-2-0-mc",
			want:      seedance20All,
		},
		{
			name:      "kling 4.5 yb uses the kling 4.5 preview reference score",
			modelName: "kling-4.5-yb",
			want:      videoScoreAll(videoBoard["kling-4-5-preview"]),
		},
		{
			name:      "hailuo 3 lz uses the minimax h3 768p reference score",
			modelName: "minimax-h3-lz",
			want:      videoScoreAll(videoBoard["minimax-h3-768p"]),
		},
		{
			name:      "happywan jr uses the happywan reference score",
			modelName: "happywan-jr",
			want:      happyWanAll,
		},
		{
			name:      "vidu q4 ts uses the vidu q4 preview reference score",
			modelName: "viduq4-ts",
			want:      videoScoreAll(videoBoard["vidu-q4-preview"]),
		},
		{
			name:      "wan 3.0 jr uses the wan 3.0 reference score",
			modelName: "wan3.0-video-jr",
			want:      videoScoreAll(videoBoard["wan-3-0"]),
		},
		{
			name:      "grok imagine 1.5 ts uses the standard 1.5 reference score",
			modelName: "grok-imagine-video-1.5-ts",
			want:      videoScoreAll(videoBoard["grok-imagine-video-1-5"]),
		},
		{
			name:      "seedance 2.6 flash mc is not aliased to 2.6 standard",
			modelName: "doubao-seedance-2-6-flash-mc",
			want:      map[string]AAEloScore{},
		},
		{
			name:      "seedance 2.6 flash ts is not aliased to 2.6 standard",
			modelName: "doubao-seedance-2-6-flash-ts",
			want:      map[string]AAEloScore{},
		},
		{
			name:      "kling 4.0 flash is not aliased to kling 4.0 standard",
			modelName: "kling-4.0-flash-kk",
			want:      map[string]AAEloScore{},
		},
		{
			name:      "batch2 alias doubao-seedance-2-0-sx",
			modelName: "doubao-seedance-2-0-sx",
			want:      videoScoreAll(videoBoard["seedance-2-0-1080p"]),
		},
		{
			name:      "batch2 alias doubao-seedance-2-0-ts",
			modelName: "doubao-seedance-2-0-ts",
			want:      videoScoreAll(videoBoard["seedance-2-0-1080p"]),
		},
		{
			name:      "batch2 alias doubao-seedance-2-0-jr",
			modelName: "doubao-seedance-2-0-jr",
			want:      videoScoreAll(videoBoard["seedance-2-0-1080p"]),
		},
		{
			name:      "batch2 alias doubao-seedance-2-5-mc",
			modelName: "doubao-seedance-2-5-mc",
			want:      videoScoreAll(videoBoard["seedance-2-5-1080p"]),
		},
		{
			name:      "batch2 alias doubao-seedance-2-5-sx",
			modelName: "doubao-seedance-2-5-sx",
			want:      videoScoreAll(videoBoard["seedance-2-5-1080p"]),
		},
		{
			name:      "batch2 alias doubao-seedance-2-5-mt",
			modelName: "doubao-seedance-2-5-mt",
			want:      videoScoreAll(videoBoard["seedance-2-5-1080p"]),
		},
		{
			name:      "batch2 alias doubao-seedance-2-5-kk2",
			modelName: "doubao-seedance-2-5-kk2",
			want:      videoScoreAll(videoBoard["seedance-2-5-1080p"]),
		},
		{
			name:      "batch2 alias doubao-seedance-2-5-flash-jr",
			modelName: "doubao-seedance-2-5-flash-jr",
			want:      videoScoreAll(videoBoard["seedance-2-5-flash"]),
		},
		{
			name:      "batch2 alias doubao-seedance-2-5-flash-mc",
			modelName: "doubao-seedance-2-5-flash-mc",
			want:      videoScoreAll(videoBoard["seedance-2-5-flash"]),
		},
		{
			name:      "batch2 alias doubao-seedance-2-5-flash-sx",
			modelName: "doubao-seedance-2-5-flash-sx",
			want:      videoScoreAll(videoBoard["seedance-2-5-flash"]),
		},
		{
			name:      "batch2 alias doubao-seedance-2-5-flash-ts",
			modelName: "doubao-seedance-2-5-flash-ts",
			want:      videoScoreAll(videoBoard["seedance-2-5-flash"]),
		},
		{
			name:      "batch2 alias doubao-seedance-2-5-flash-hx",
			modelName: "doubao-seedance-2-5-flash-hx",
			want:      videoScoreAll(videoBoard["seedance-2-5-flash"]),
		},
		{
			name:      "batch2 alias doubao-seedance-2-6-sy",
			modelName: "doubao-seedance-2-6-sy",
			want:      videoScoreAll(videoBoard["seedance-2-6-1080p"]),
		},
		{
			name:      "batch2 alias doubao-seedance-2-6-ts",
			modelName: "doubao-seedance-2-6-ts",
			want:      videoScoreAll(videoBoard["seedance-2-6-1080p"]),
		},
		{
			name:      "batch2 alias doubao-seedance-2-6-jr2",
			modelName: "doubao-seedance-2-6-jr2",
			want:      videoScoreAll(videoBoard["seedance-2-6-1080p"]),
		},
		{
			name:      "batch2 alias kling-4.5-jr",
			modelName: "kling-4.5-jr",
			want:      videoScoreAll(videoBoard["kling-4-5-preview"]),
		},
		{
			name:      "batch2 alias kling-4.5-jr2",
			modelName: "kling-4.5-jr2",
			want:      videoScoreAll(videoBoard["kling-4-5-preview"]),
		},
		{
			name:      "batch2 alias kling-4.5-ts",
			modelName: "kling-4.5-ts",
			want:      videoScoreAll(videoBoard["kling-4-5-preview"]),
		},
		{
			name:      "batch2 alias kling-4.5-ts2",
			modelName: "kling-4.5-ts2",
			want:      videoScoreAll(videoBoard["kling-4-5-preview"]),
		},
		{
			name:      "batch2 alias minimax-h3-lz2",
			modelName: "minimax-h3-lz2",
			want:      videoScoreAll(videoBoard["minimax-h3-768p"]),
		},
		{
			name:      "batch2 alias minimax-h3-ts",
			modelName: "minimax-h3-ts",
			want:      videoScoreAll(videoBoard["minimax-h3-768p"]),
		},
		{
			name:      "batch2 alias minimax-h3-wb",
			modelName: "minimax-h3-wb",
			want:      videoScoreAll(videoBoard["minimax-h3-768p"]),
		},
		{
			name:      "batch2 alias minimax-h3-yb",
			modelName: "minimax-h3-yb",
			want:      videoScoreAll(videoBoard["minimax-h3-768p"]),
		},
		{
			name:      "batch2 alias happywan-mc",
			modelName: "happywan-mc",
			want:      videoScoreAll(videoBoard["happywan"]),
		},
		{
			name:      "batch2 alias happywan-sy",
			modelName: "happywan-sy",
			want:      videoScoreAll(videoBoard["happywan"]),
		},
		{
			name:      "batch2 alias magi-2-kk",
			modelName: "magi-2-kk",
			want:      videoScoreAll(videoBoard["magi-2"]),
		},
		{
			name:      "batch2 alias magi-2-sy",
			modelName: "magi-2-sy",
			want:      videoScoreAll(videoBoard["magi-2"]),
		},
		{
			name:      "batch2 alias magi-2-yb",
			modelName: "magi-2-yb",
			want:      videoScoreAll(videoBoard["magi-2"]),
		},
		{
			name:      "batch2 alias muse-video-2.0-fb",
			modelName: "muse-video-2.0-fb",
			want:      videoScoreAll(videoBoard["muse-video-2-720p"]),
		},
		{
			name:      "batch2 alias muse-video-2.0-jr",
			modelName: "muse-video-2.0-jr",
			want:      videoScoreAll(videoBoard["muse-video-2-720p"]),
		},
		{
			name:      "batch2 alias wan3.0-video-hx",
			modelName: "wan3.0-video-hx",
			want:      videoScoreAll(videoBoard["wan-3-0"]),
		},
		{
			name:      "batch2 alias wan3.0-video-ts",
			modelName: "wan3.0-video-ts",
			want:      videoScoreAll(videoBoard["wan-3-0"]),
		},
		{
			name:      "batch2 alias wan3.0-video-yb3",
			modelName: "wan3.0-video-yb3",
			want:      videoScoreAll(videoBoard["wan-3-0"]),
		},
		{
			name:      "batch2 alias gemini-omni-flash-1.2",
			modelName: "gemini-omni-flash-1.2",
			want:      videoScoreAll(videoBoard["gemini-omni-flash-1-2"]),
		},
		{
			name:      "batch2 alias gemini-omni-flash-1.2-extend",
			modelName: "gemini-omni-flash-1.2-extend",
			want:      videoScoreAll(videoBoard["gemini-omni-flash-1-2"]),
		},
		{
			name:      "grok pro has no AA pro row and must not inherit standard 1.5",
			modelName: "grok-imagine-video-1.5-pro-fb",
			want:      map[string]AAEloScore{},
		},
		{
			name:      "kling 4.0 flash ts is not aliased to kling 4.0 standard",
			modelName: "kling-4.0-flash-ts",
			want:      map[string]AAEloScore{},
		},
		{
			name:      "midjourney has no board entry",
			modelName: "midjourney",
			want:      map[string]AAEloScore{},
		},
		{
			name:      "midjourney niji8 has no board entry",
			modelName: "midjourney-niji8",
			want:      map[string]AAEloScore{},
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got := aaEloScoresForModel(tc.modelName, snapshot)
			require.NotNil(t, got)
			assert.Equal(t, tc.want, got)
		})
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

	// rating 是 pricing 投影时实时推导的，即使调用方带入也绝不写进持久化快照。
	require.NoError(t, ApplyAAEloSnapshot(AAEloSnapshot{
		AAEloDimensionImageTextToImage: {
			"rated-slug": {Elo: 1500, CI95: 7, Rating: "EX"},
		},
	}))
	assert.Equal(t, map[string]AAEloScore{
		"rated-slug": {Elo: 1500, CI95: 7},
	}, GetAAEloSnapshot()[AAEloDimensionImageTextToImage])
	require.NoError(t, DB.Where(&Option{Key: common.OptionKeyAAEloScores}).First(&stored).Error)
	assert.NotContains(t, stored.Value, `"rating"`)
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

// Elo 档位按 AA 原始整榜（不是站内上架子集）用 AA Intelligence 当前分档比例计算：
// 同分同名次；未上榜的模型/空维度没有档位；评分不修改持久化快照。
func TestAAEloRatingsUseFullBoardPercentiles(t *testing.T) {
	previousPercentiles := cloneRatingPercentiles(modelRatingPercentiles)
	modelRatingPercentiles = cloneRatingPercentiles(ratingPercentilesDefault)
	t.Cleanup(func() { modelRatingPercentiles = previousPercentiles })

	board := map[string]AAEloScore{
		"top":       {Elo: 2000, CI95: 5},
		"tie-a":     {Elo: 1800, CI95: 5},
		"tie-b":     {Elo: 1800, CI95: 5},
		"upper-mid": {Elo: 1700, CI95: 5},
		"mid":       {Elo: 1600, CI95: 5},
		"low-mid":   {Elo: 1500, CI95: 5},
		"lower":     {Elo: 1400, CI95: 5},
		"low":       {Elo: 1300, CI95: 5},
		"bottom":    {Elo: 1200, CI95: 5},
		"lowest":    {Elo: 1100, CI95: 5},
	}
	snapshot := AAEloSnapshot{
		AAEloDimensionImageTextToImage: board,
		AAEloDimensionImageEditing:     {},
	}
	rated := aaEloScoresWithRatings(snapshot, nil)
	want := map[string]string{
		"top": "EX", "tie-a": "SS", "tie-b": "SS", "upper-mid": "A",
		"mid": "B", "low-mid": "B", "lower": "C", "low": "C",
		"bottom": "D", "lowest": "D",
	}
	require.Len(t, rated[AAEloDimensionImageTextToImage], len(want))
	for slug, rating := range want {
		got := rated[AAEloDimensionImageTextToImage][slug]
		assert.Equal(t, rating, got.Rating, slug)
		assert.Equal(t, board[slug].Elo, got.Elo, slug)
		assert.Equal(t, board[slug].CI95, got.CI95, slug)
	}
	assert.NotContains(t, rated, AAEloDimensionImageEditing, "空榜单没有可评级条目")

	// 入参（即持久化快照）不被评分过程修改，JSON 中也不会带 rating。
	for slug := range want {
		assert.Empty(t, board[slug].Rating, slug)
	}
	encodedSnapshot, err := common.Marshal(snapshot)
	require.NoError(t, err)
	assert.NotContains(t, string(encodedSnapshot), `"rating"`)

	// 模型投影带档位：这里站内只上架了榜单里的 upper-mid（第 4/10 名，30%），
	// 按全榜分位是 A；若误按站内子集评级，唯一上架模型会变成 EX。
	listed := aaEloScoresForModel("upper-mid", rated)
	assert.Equal(t, map[string]AAEloScore{
		AAEloDimensionImageTextToImage: {Elo: 1700, CI95: 5, Rating: "A"},
	}, listed)

	// 缺分不评级：没上榜的模型没有任何维度的条目。
	unlisted := aaEloScoresForModel("not-on-board", rated)
	require.NotNil(t, unlisted)
	assert.Empty(t, unlisted)

	// 同分同名次：tie-a / tie-b 落在同一名次，档位相同。
	assert.Equal(t, "SS", rated[AAEloDimensionImageTextToImage]["tie-a"].Rating)
	assert.Equal(t, rated[AAEloDimensionImageTextToImage]["tie-a"].Rating, rated[AAEloDimensionImageTextToImage]["tie-b"].Rating)
}

// /api/pricing 的每个模型都带 aa_elo_scores；只有精确命中的模型拿到分数。Elo
// 不写入 aa_intelligence_score，也不改 aa_source；成功后 RefreshPricing 立即
// 生效。档位取当前 AA Intelligence 分档比例，改阈值后一次刷新即变化。
func TestPricingProjectsAAEloScoresWithoutTouchingIntelligence(t *testing.T) {
	setupCharacterChatModelDB(t)
	require.NoError(t, DB.AutoMigrate(&Model{}, &Channel{}, &Ability{}, &Vendor{}, &Option{}, &SystemTask{}))
	InvalidatePricingCache()
	t.Cleanup(InvalidatePricingCache)
	resetAAEloOptionMap(t)
	// 固定使用默认分档比例做断言，避免依赖此前测试留下的全局阈值。
	previousPercentiles := cloneRatingPercentiles(modelRatingPercentiles)
	modelRatingPercentiles = cloneRatingPercentiles(ratingPercentilesDefault)
	t.Cleanup(func() { modelRatingPercentiles = previousPercentiles })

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
	var storedBefore Option
	require.NoError(t, DB.Where(&Option{Key: common.OptionKeyAAEloScores}).First(&storedBefore).Error)
	assert.NotContains(t, storedBefore.Value, `"rating"`, "落库快照不应保存 rating")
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

	// 精确命中 2.5-sunburst 的两个图片维度：text-to-image 榜 3 行中它排第 2（33.3%），
	// 档位 A；image-editing 榜只有它一行，排第 1（0%），档位 EX。
	assert.Equal(t, map[string]AAEloScore{
		AAEloDimensionImageTextToImage: {Elo: 1188, CI95: 14, Rating: "A"},
		AAEloDimensionImageEditing:     {Elo: 1240, CI95: 12, Rating: "EX"},
	}, priced["gpt-image-2.5-sunburst"].AAEloScores)
	// Elo 不写进综合指数，也不产生 AA 档位或 manual 来源。
	assert.Zero(t, priced["gpt-image-2.5-sunburst"].AAIntelligenceScore)
	assert.Empty(t, priced["gpt-image-2.5-sunburst"].AAIntelligenceRating)
	assert.Empty(t, priced["gpt-image-2.5-sunburst"].AASource)

	// HappyWan 别名命中四个视频榜，图片维度不能混入；原综合指数与来源不变。
	// 每个视频榜当前只有 HappyWan 一行，均为 0% 名次，档位 EX。
	assert.Equal(t, map[string]AAEloScore{
		AAEloDimensionVideoTextToVideo:       {Elo: 1195, CI95: 16, Rating: "EX"},
		AAEloDimensionVideoTextToVideoAudio:  {Elo: 1197, CI95: 14, Rating: "EX"},
		AAEloDimensionVideoImageToVideo:      {Elo: 1185, CI95: 16, Rating: "EX"},
		AAEloDimensionVideoImageToVideoAudio: {Elo: 1184, CI95: 15, Rating: "EX"},
	}, priced["happywan-480p-gl"].AAEloScores)
	assert.Equal(t, 33.5, priced["happywan-480p-gl"].AAIntelligenceScore)
	assert.Equal(t, aaSourceRating, priced["happywan-480p-gl"].AASource)

	assert.Empty(t, priced["plain-model"].AAEloScores)

	// 改 AA Intelligence 的当前分档比例并刷新 pricing：媒体档位随之变化，不需要
	// 重新同步或改写快照。text-to-image 榜：1265（0%）仍 EX；1188（33.3%）由
	// A 变为 SS；1000（66.7%，未上架）由 C 变为 B；单行的 image-editing 仍 EX。
	require.NoError(t, SetModelRatingPercentiles(map[RatingDimension]RatingPercentiles{
		RatingDimensionAAIntelligence: {EX: 20, SSS: 30, SS: 40, S: 50, A: 60, B: 70, C: 80},
	}))
	RefreshPricing()
	repriced := pricingByModel(GetPricing())
	assert.Equal(t, map[string]AAEloScore{
		AAEloDimensionImageTextToImage: {Elo: 1188, CI95: 14, Rating: "SS"},
		AAEloDimensionImageEditing:     {Elo: 1240, CI95: 12, Rating: "EX"},
	}, repriced["gpt-image-2.5-sunburst"].AAEloScores)
	assert.Equal(t, map[string]AAEloScore{
		AAEloDimensionVideoTextToVideo:       {Elo: 1195, CI95: 16, Rating: "EX"},
		AAEloDimensionVideoTextToVideoAudio:  {Elo: 1197, CI95: 14, Rating: "EX"},
		AAEloDimensionVideoImageToVideo:      {Elo: 1185, CI95: 16, Rating: "EX"},
		AAEloDimensionVideoImageToVideoAudio: {Elo: 1184, CI95: 15, Rating: "EX"},
	}, repriced["happywan-480p-gl"].AAEloScores)

	// 整个分档过程只读快照：options 表里的 Elo JSON 与同步后保持一致，没有 rating。
	var storedAfter Option
	require.NoError(t, DB.Where(&Option{Key: common.OptionKeyAAEloScores}).First(&storedAfter).Error)
	assert.Equal(t, storedBefore.Value, storedAfter.Value)
	assert.NotContains(t, storedAfter.Value, `"rating"`)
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
