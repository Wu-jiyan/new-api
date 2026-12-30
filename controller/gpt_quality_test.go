package controller

import (
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// gptQualityTestNow freezes the clock so cache TTLs are deterministic.
var gptQualityTestNow = time.Date(2026, 12, 29, 9, 0, 0, 0, time.UTC)

// gptQualityTestIntelligenceJSON is a minimal compact upstream feed: the four
// published targets plus one unknown target, an old result outside 24h (which
// must still be republished), a running and a failed result, a foreign-host
// artwork URL, a second benchmark in the same slot and full round history.
const gptQualityTestIntelligenceJSON = `{"code":0,"message":"ok","data":{
  "server_time":"2026-12-29T08:00:00Z","timezone":"Asia/Shanghai","current_slot":"2026-12-29 16:00","next_run_at":"2026-12-29T09:00:00.000Z","running":true,
  "active_target_ids":["codex-pro","codex-discount","codex-ghost"],
  "is_admin":true,
  "config":{"enabled":true,"interval_minutes":60,"retention_rounds":60,"immediate_retries":3,"retry_interval_seconds":300,"hide_unpassed_pelican":true,"judge_model":"gpt-6.2-sol","judge_display_name":"河图独立视觉与逻辑裁判 · gpt-6.2-sol","judge_version":"hetu-judge-v2"},
  "pelican_prompt":"画一只骑自行车的鹈鹕",
  "candy_prompts":{"default":"糖果题"},
  "candy_proofs":{"default":"证明"},
  "next_candy_preview":{"title":"下轮预告"},
  "candy_question_count":24,
  "upstream_meta":{"target_model":"gpt-6.3-astra","reasoning_effort":"medium","jev_label":"jev焚决检测","jev_enabled":true,"jev_threshold":0.6,"jev_interval_min":10,"candy_enabled":true,"candy_expected_answer":"21","candy_interval_min":10,"dubias_enabled":true,"dubias_expected_model":"gpt-6.3-astra","dubias_min_prob":0.35,"dubias_interval_min":10,"synced_at":"2026-12-29T07:59:00Z"},
  "targets":[
    {"id":"codex-pro","display_name":"Codex-pro","family":"OpenAI","platform":"openai","group_id":9,"model":"gpt-6.3-astra","enabled":true,"sort_order":1,
     "stats":{"pelican_passed":16,"pelican_total":16,"pelican_avg_score":18.2,"grade_label":"单科待补"},
     "upstream_sync":{"group_id":9,"group_name":"Codex-pro","platform":"openai","synced":true,"auto_schedule_active":true,"status":"healthy","last_checked_at":"2026-12-29T07:50:00Z","latest_round_token":"tok-pro-1",
       "jev":{"label":"jev焚决检测","score":1,"threshold":0.6,"passed":true,"round_token":"tok-pro-1","summary":"通过"},
       "candy":{"label":"糖果逻辑检测","passed":true,"answer":"21","expected":"21","confidence":0.99,"round_token":"tok-pro-1","summary":"通过"},
       "dubias":{"label":"指纹检测","passed":true,"detected_model":"gpt-6.3-astra","expected_model":"gpt-6.3-astra","probability":0.81,"min_prob":0.35,"used_outputs":3,"round_token":"tok-pro-1","summary":"通过"},
       "rounds":[
         {"round_token":"tok-pro-1","checked_at":"2026-12-29T07:30:00Z","tile_status":"green","fail_count":0,"jev":{"passed":true,"score":1,"threshold":0.6,"latency_ms":13046,"summary":"jev ok"},"candy":{"passed":true,"answer":"21","expected":"21","confidence":0.99,"latency_ms":16209,"summary":"candy ok"},"dubias":{"passed":true,"detected_model":"gpt-6.3-astra","expected_model":"gpt-6.3-astra","probability":0.81,"min_prob":0.35,"used_outputs":3,"latency_ms":27980,"summary":"dubias ok"}},
         {"round_token":"tok-pro-2","checked_at":"2026-12-29T06:30:00Z","tile_status":"yellow","fail_count":1,"jev":{"passed":false,"score":0.4,"threshold":0.6,"latency_ms":13000,"summary":"jev weak"},"candy":{"passed":true,"answer":"21","expected":"21","confidence":0.9,"latency_ms":15000,"summary":"candy ok"},"dubias":{"passed":true,"detected_model":"gpt-6.3-astra","expected_model":"gpt-6.3-astra","probability":0.5,"min_prob":0.35,"used_outputs":3,"latency_ms":27000,"summary":"dubias ok"}}
       ]}},
    {"id":"codex-enterprise","display_name":"Codex-pro-企业","family":"OpenAI","platform":"openai","group_id":10,"model":"gpt-6.3-astra","enabled":true,"sort_order":2,
     "stats":{"pelican_passed":60,"pelican_total":60,"pelican_avg_score":18.2,"grade_label":"单科待补"},
     "upstream_sync":{"group_id":10,"group_name":"Codex-pro-企业","platform":"openai","synced":true,"auto_schedule_active":false,"status":"healthy","last_checked_at":"2026-12-29T07:20:00Z","latest_round_token":"tok-ent-1","jev":{"passed":true},"candy":{"passed":true},"dubias":{"passed":true},"rounds":[{"round_token":"tok-ent-1","checked_at":"2026-12-29T07:20:00Z","tile_status":"green","fail_count":0,"jev":{"passed":true,"score":1,"threshold":0.6,"latency_ms":11000,"summary":"jev ok"},"candy":{"passed":true,"answer":"21","expected":"21","confidence":0.97,"latency_ms":17000,"summary":"candy ok"},"dubias":{"passed":true,"detected_model":"gpt-6.3-astra","expected_model":"gpt-6.3-astra","probability":0.8,"min_prob":0.35,"used_outputs":3,"latency_ms":25000,"summary":"dubias ok"}}]}},
    {"id":"codex-discount","display_name":"Codex-不降智特惠","family":"OpenAI","platform":"openai","group_id":44,"model":"gpt-6.3-astra","enabled":true,"sort_order":3,
     "stats":{"pelican_passed":58,"pelican_total":58,"pelican_avg_score":18.1,"grade_label":"观测中"},
     "upstream_sync":{"group_id":44,"group_name":"Codex-不降智特惠","platform":"openai","synced":true,"auto_schedule_active":false,"status":"healthy","last_checked_at":"2026-12-29T07:10:00Z","latest_round_token":"tok-disc-1","jev":{"passed":true},"candy":{"passed":true},"dubias":{"passed":true},"rounds":[]}},
    {"id":"codex-","display_name":"Codex-稳定分组","family":"OpenAI","platform":"openai","group_id":410,"model":"gpt-6.3-astra","enabled":true,"sort_order":6,
     "stats":{"pelican_passed":60,"pelican_total":60,"pelican_avg_score":18.1,"grade_label":"单科待补"},
     "upstream_sync":{"group_id":410,"group_name":"Codex-稳定分组","platform":"openai","synced":true,"auto_schedule_active":true,"status":"healthy","last_checked_at":"2026-12-29T07:00:00Z","latest_round_token":"tok-stable-1","jev":{"passed":true},"candy":{"passed":true},"dubias":{"passed":true},"rounds":[{"round_token":"tok-stable-1","checked_at":"2026-12-29T07:00:00Z","tile_status":"green","fail_count":0,"jev":{"passed":true,"score":1,"threshold":0.6,"latency_ms":12000,"summary":"jev ok"},"candy":{"passed":true,"answer":"21","expected":"21","confidence":0.99,"latency_ms":14000,"summary":"candy ok"},"dubias":{"passed":true,"detected_model":"gpt-6.3-astra","expected_model":"gpt-6.3-astra","probability":0.82,"min_prob":0.35,"used_outputs":3,"latency_ms":26000,"summary":"dubias ok"}}]}},
    {"id":"codex-ghost","display_name":"Codex-幽灵","family":"OpenAI","platform":"openai","group_id":999,"model":"gpt-6.3-astra","enabled":true,"sort_order":9,"stats":{},"upstream_sync":{"group_id":999,"group_name":"Codex-幽灵","rounds":[]}}
  ],
  "results":[
    {"id":"codex-pro_20261229_1600_pelican","target_id":"codex-pro","slot_key":"2026-12-29 16:00","slot_at":"2026-12-29T08:00:00+00:00","benchmark":"pelican","model":"gpt-6.3-astra","status":"passed","ttft_ms":96920,"duration_ms":310534,"output_tokens":36900,"attempts":1,"error_message":"","question_id":"pelican-bike","question_title":"骑自行车的鹈鹕","expected_answer":null,"model_answer":null,"model_reason":"","prompt_text":"","svg_hash":"abc","has_svg":true,"has_thumb":true,"judge_status":"passed","judge_score":18,"judge_confidence":91,"judge_scores":{"polish":4,"bicycle":4},"judge_defects":[],"judge_reason":"构图稳定","judge_model":"gpt-6.2-sol","judge_version":"hetu-judge-v2","reviewed_at":"2026-12-29T08:10:00Z","started_at":"2026-12-29T08:00:01Z","completed_at":"2026-12-29T08:05:00Z","official_proof":"","question_category":"painting","artwork_url":"/api/v1/hetu/intelligence/artworks/codex-pro_20261229_1600_pelican.svg?v=abc","thumb_url":"/api/v1/hetu/intelligence/thumbs/codex-pro_20261229_1600_pelican.png?v=abc"},
    {"id":"codex-pro_20261228_1500_pelican","target_id":"codex-pro","slot_key":"2026-12-28 15:00","slot_at":"2026-12-28T07:00:00+00:00","benchmark":"pelican","model":"gpt-6.3-astra","status":"passed","ttft_ms":1000,"duration_ms":2000,"output_tokens":100,"has_svg":true,"has_thumb":false,"artwork_url":"/api/v1/hetu/intelligence/artworks/old.svg"},
    {"id":"codex-enterprise_20261229_1500_pelican","target_id":"codex-enterprise","slot_key":"2026-12-29 15:00","slot_at":"2026-12-29T07:00:00+00:00","benchmark":"pelican","model":"gpt-6.3-astra","status":"running","has_svg":false,"artwork_url":"","thumb_url":null},
    {"id":"codex-discount_20261229_1400_pelican","target_id":"codex-discount","slot_key":"2026-12-29 14:00","slot_at":"2026-12-29T06:00:00+00:00","benchmark":"pelican","model":"gpt-6.3-astra","status":"failed","has_svg":false,"error_message":"upstream timeout"},
    {"id":"codex-_20261229_1300_pelican","target_id":"codex-","slot_key":"2026-12-29 13:00","slot_at":"2026-12-29T05:00:00+00:00","benchmark":"pelican","model":"gpt-6.3-astra","status":"passed","has_svg":true,"artwork_url":"https://evil.example.com/api/v1/hetu/intelligence/artworks/evil.svg"},
    {"id":"codex-_20261229_1200_pelican","target_id":"codex-","slot_key":"2026-12-29 12:00","slot_at":"2026-12-29T04:00:00+00:00","benchmark":"pelican","model":"gpt-6.3-astra","status":"passed","has_svg":true,"has_thumb":true,"artwork_url":"/api/v1/hetu/intelligence/artworks/stable.svg?v=2","thumb_url":"/api/v1/hetu/intelligence/thumbs/stable.png?v=2"},
    {"id":"codex-_20261229_1200_candy","target_id":"codex-","slot_key":"2026-12-29 12:00","slot_at":"2026-12-29T04:00:00+00:00","benchmark":"candy","model":"gpt-6.3-astra","status":"passed","has_svg":false},
    {"id":"codex-ghost_20261229_1600_pelican","target_id":"codex-ghost","slot_key":"2026-12-29 16:00","slot_at":"2026-12-29T08:00:00+00:00","benchmark":"pelican","model":"gpt-6.3-astra","status":"passed","has_svg":true,"artwork_url":"/api/v1/hetu/intelligence/artworks/ghost.svg"}
  ]
}}`

const gptQualityTestRoundDetailJSON = `{"code":0,"message":"ok","data":{
  "round_token":"tok-pro-1","group_id":9,"group_name":"Codex-pro","platform":"openai","auto_schedule_active":true,
  "target_model":"gpt-6.3-astra","reasoning_effort":"medium","checked_at":"2026-12-29T07:30:00Z","tile_status":"green","fail_count":0,
  "jev":{"label":"jev焚决检测","passed":true,"score":1,"threshold":0.6,"judge_model":"jev-1.14.0","judge_version":"hetu-judge-v2","latency_ms":13046,"checked_at":"2026-12-29T07:30:00Z","summary":"综合得分 1.00 分 · 通过"},
  "candy":{"label":"糖果逻辑检测","passed":true,"answer":"21","expected":"21","confidence":0.99,"clarity":0.98,"judge_model":"jev-1.14.0","judge_version":"hetu-judge-v2","latency_ms":13422,"checked_at":"2026-12-29T07:30:00Z","summary":"模型作答 21","question":"糖果题原文","reasoning":"推理过程"},
  "dubias":{"label":"指纹检测","passed":true,"detected_model":"gpt-6.3-astra","prediction_id":"gpt-6.3-astra","expected_model":"gpt-6.3-astra","probability":0.9965,"min_prob":0.35,"decision":"scored","family_name":"GPT","used_outputs":3,"built_at":"2026-12-20T00:00:00Z","top_candidates":[{"model":"gpt-6.3-astra","probability":0.9965}],"diagnostics":[{"name":"logprob","value":1}],"samples":[{"text":"sample"}],"sequence":{"tokens":[1,2,3]},"evidence_reason":"分布集中"}
}}`

const gptQualityTestBankJSON = `{"code":0,"message":"ok","data":{
  "pelican_prompt":"画一只骑自行车的鹈鹕",
  "candy_bank":[
    {"id":"candy-shape-pair-01","category":"形状口味配对","title":"糖果题 · 01","answer":11,"prompt":"题目原文","proof":"证明过程","judge_version":"hetu-judge-v2"},
    {"id":"candy-shape-pair-02","category":"形状口味配对","title":"糖果题 · 02","answer":11,"prompt":"题目原文二","proof":"证明过程二"}
  ],
  "is_admin":true
}}`

type gptQualityTestUpstream struct {
	mu           sync.Mutex
	fail         bool
	intelQueries []string
}

func (u *gptQualityTestUpstream) setFail(fail bool) {
	u.mu.Lock()
	defer u.mu.Unlock()
	u.fail = fail
}

func (u *gptQualityTestUpstream) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	u.mu.Lock()
	fail := u.fail
	if r.URL.Path == gptQualityIntelligencePath {
		u.intelQueries = append(u.intelQueries, r.URL.RawQuery)
	}
	u.mu.Unlock()
	if fail {
		w.WriteHeader(http.StatusInternalServerError)
		return
	}

	switch {
	case r.URL.Path == gptQualityIntelligencePath:
		_, _ = io.WriteString(w, gptQualityTestIntelligenceJSON)
	case r.URL.Path == gptQualityRoundDetailPath:
		if r.URL.Query().Get("token") == "unknowntoken" {
			w.WriteHeader(http.StatusBadRequest)
			_, _ = io.WriteString(w, `{"code":400,"message":"invalid token"}`)
			return
		}
		_, _ = io.WriteString(w, gptQualityTestRoundDetailJSON)
	case r.URL.Path == gptQualityBankPath:
		_, _ = io.WriteString(w, gptQualityTestBankJSON)
	case strings.HasPrefix(r.URL.Path, gptQualityArtworkPathPrefix):
		w.Header().Set("Content-Type", "image/svg+xml")
		_, _ = io.WriteString(w, `<svg xmlns="http://www.w3.org/2000/svg"><rect width="4" height="4"/></svg>`)
	case strings.HasPrefix(r.URL.Path, gptQualityThumbPathPrefix):
		w.Header().Set("Content-Type", "image/png")
		_, _ = w.Write([]byte{0x89, 'P', 'N', 'G'})
	default:
		w.WriteHeader(http.StatusNotFound)
	}
}

// setupGptQualityTest points the controller at a mock upstream and resets the
// package caches and clock.
func setupGptQualityTest(t *testing.T) (*gptQualityTestUpstream, *gin.Engine) {
	t.Helper()
	gin.SetMode(gin.TestMode)
	upstream := &gptQualityTestUpstream{}
	server := httptest.NewServer(upstream)
	previousBase := gptQualityUpstreamBaseURL
	previousSnapshot, previousDetails, previousBank := gptQualitySnapshot, gptQualityRoundDetails, gptQualityBank
	previousClock := gptQualityClock
	gptQualityUpstreamBaseURL = server.URL
	gptQualitySnapshot = &gptQualitySnapshotStore{}
	gptQualityRoundDetails = newGptQualityJSONCache(gptQualityRoundDetailTTL, gptQualityRoundDetailLimit)
	gptQualityBank = newGptQualityJSONCache(gptQualityBankTTL, 1)
	gptQualityClock = func() time.Time { return gptQualityTestNow }
	t.Cleanup(func() {
		gptQualityUpstreamBaseURL = previousBase
		gptQualitySnapshot, gptQualityRoundDetails, gptQualityBank = previousSnapshot, previousDetails, previousBank
		gptQualityClock = previousClock
		server.Close()
	})

	router := gin.New()
	router.GET("/api/quality/gpt", GetGptQuality)
	router.GET("/api/quality/gpt/round-detail", GetGptQualityRoundDetail)
	router.GET("/api/quality/gpt/bank", GetGptQualityBank)
	router.GET("/api/quality/gpt/runs/:id/artwork", GetGptQualityRunArtwork)
	router.GET("/api/quality/gpt/runs/:id/thumb", GetGptQualityRunThumb)
	return upstream, router
}

func gptQualityTestGet(t *testing.T, router *gin.Engine, path string) *httptest.ResponseRecorder {
	t.Helper()
	recorder := httptest.NewRecorder()
	router.ServeHTTP(recorder, httptest.NewRequest(http.MethodGet, path, nil))
	return recorder
}

// gptQualityTestDecodeData unwraps a successful {success,data} envelope.
func gptQualityTestDecodeData(t *testing.T, recorder *httptest.ResponseRecorder) map[string]any {
	t.Helper()
	var envelope struct {
		Success bool           `json:"success"`
		Message string         `json:"message"`
		Data    map[string]any `json:"data"`
	}
	require.NoError(t, common.Unmarshal(recorder.Body.Bytes(), &envelope))
	require.True(t, envelope.Success, envelope.Message)
	return envelope.Data
}

func gptQualityTestMap(t *testing.T, value any) map[string]any {
	t.Helper()
	typed, ok := value.(map[string]any)
	require.True(t, ok, "expected JSON object, got %T", value)
	return typed
}

func gptQualityTestList(t *testing.T, value any) []any {
	t.Helper()
	typed, ok := value.([]any)
	require.True(t, ok, "expected JSON array, got %T", value)
	return typed
}

func TestGptQualitySnapshot(t *testing.T) {
	upstream, router := setupGptQualityTest(t)
	recorder := gptQualityTestGet(t, router, "/api/quality/gpt")
	require.Equal(t, http.StatusOK, recorder.Code)
	data := gptQualityTestDecodeData(t, recorder)

	assert.Equal(t, []string{"compact=1"}, upstream.intelQueries, "the compact feed is the only intelligence request")
	assert.Equal(t, "2026-12-29T08:00:00Z", data["server_time"])
	assert.Equal(t, "Asia/Shanghai", data["timezone"])
	assert.Equal(t, "2026-12-29 16:00", data["current_slot"])
	assert.Equal(t, "2026-12-29T09:00:00.000Z", data["next_run_at"])
	assert.Equal(t, true, data["running"])
	assert.Equal(t, false, data["is_admin"], "is_admin is never republished")
	assert.Equal(t, "画一只骑自行车的鹈鹕", data["pelican_prompt"])
	assert.Equal(t, map[string]any{"default": "糖果题"}, data["candy_prompts"])
	assert.Equal(t, map[string]any{"default": "证明"}, data["candy_proofs"])
	assert.Equal(t, map[string]any{"title": "下轮预告"}, data["next_candy_preview"])
	assert.Equal(t, float64(24), data["candy_question_count"])

	config := gptQualityTestMap(t, data["config"])
	assert.Equal(t, true, config["enabled"])
	assert.Equal(t, float64(60), config["interval_minutes"])
	assert.Equal(t, float64(60), config["retention_rounds"])
	assert.Equal(t, true, config["hide_unpassed_pelican"])
	assert.Equal(t, float64(3), config["immediate_retries"])
	assert.Equal(t, float64(300), config["retry_interval_seconds"])
	assert.Equal(t, "gpt-6.2-sol", config["judge_model"])
	_, hasJudgeDisplayName := config["judge_display_name"]
	assert.False(t, hasJudgeDisplayName)
	_, hasJudgeVersion := config["judge_version"]
	assert.False(t, hasJudgeVersion, "internal judge_version is never republished")

	meta := gptQualityTestMap(t, data["upstream_meta"])
	assert.Equal(t, "gpt-6.3-astra", meta["target_model"])
	assert.Equal(t, "jev焚决检测", meta["jev_label"])

	assert.Equal(t, []any{"gpt-pro", "gpt-discount"}, data["active_target_ids"])

	expected := []struct {
		id       string
		name     string
		subtitle string
		groupID  float64
		rounds   int
	}{
		{"gpt-pro", "GPT Pro", "", 9, 2},
		{"gpt-enterprise", "GPT 企业", "Fast / UltraFast", 10, 1},
		{"gpt-discount", "GPT 不降智特惠", "", 44, 0},
		{"gpt-stable", "GPT 稳定", "", 410, 1},
	}
	targets := gptQualityTestList(t, data["targets"])
	require.Len(t, targets, len(expected))
	for i, want := range expected {
		target := gptQualityTestMap(t, targets[i])
		assert.Equal(t, want.id, target["id"])
		assert.Equal(t, want.name, target["display_name"])
		assert.Equal(t, want.subtitle, target["subtitle"])
		assert.Equal(t, want.groupID, target["group_id"])
		assert.Equal(t, "gpt-6.3-astra", target["model"])

		sync := gptQualityTestMap(t, target["upstream_sync"])
		assert.Equal(t, want.name, sync["group_name"])
		_, hasGroupID := sync["group_id"]
		assert.False(t, hasGroupID)
		assert.Equal(t, true, sync["synced"], "original upstream_sync fields are kept")
		assert.Equal(t, "healthy", sync["status"])
		rounds := gptQualityTestList(t, sync["rounds"])
		require.Len(t, rounds, want.rounds, "round history is preserved")
	}

	pro := gptQualityTestMap(t, targets[0])
	assert.Equal(t, map[string]any{"pelican_passed": float64(16), "pelican_total": float64(16), "pelican_avg_score": 18.2, "grade_label": "单科待补"}, pro["stats"])
	proSync := gptQualityTestMap(t, pro["upstream_sync"])
	assert.Equal(t, "tok-pro-1", proSync["latest_round_token"])
	assert.Equal(t, true, proSync["auto_schedule_active"])
	assert.Equal(t, "2026-12-29T07:50:00Z", proSync["last_checked_at"])
	proJev := gptQualityTestMap(t, proSync["jev"])
	assert.Equal(t, "jev焚决检测", proJev["label"])
	assert.Equal(t, true, proJev["passed"])
	proRounds := gptQualityTestList(t, proSync["rounds"])
	firstRound := gptQualityTestMap(t, proRounds[0])
	assert.Equal(t, "tok-pro-1", firstRound["round_token"])
	assert.Equal(t, "2026-12-29T07:30:00Z", firstRound["checked_at"])
	assert.Equal(t, "green", firstRound["tile_status"])
	assert.Equal(t, float64(0), firstRound["fail_count"])
	assert.Equal(t, true, gptQualityTestMap(t, firstRound["jev"])["passed"])
	assert.Equal(t, float64(0.99), gptQualityTestMap(t, firstRound["candy"])["confidence"])
	assert.Equal(t, float64(0.81), gptQualityTestMap(t, firstRound["dubias"])["probability"])
	secondRound := gptQualityTestMap(t, proRounds[1])
	assert.Equal(t, "yellow", secondRound["tile_status"])
	assert.Equal(t, float64(1), secondRound["fail_count"])
	assert.Equal(t, "jev weak", gptQualityTestMap(t, secondRound["jev"])["summary"])

	// Results: all compact results of mapped targets, upstream order, with
	// local ids and local target ids; the 44h-old result is still present.
	results := gptQualityTestList(t, data["results"])
	require.Len(t, results, 7)
	expectedRuns := []struct{ id, targetID string }{
		{"gpt-pro_20261229_1600_pelican", "gpt-pro"},
		{"gpt-pro_20261228_1500_pelican", "gpt-pro"},
		{"gpt-enterprise_20261229_1500_pelican", "gpt-enterprise"},
		{"gpt-discount_20261229_1400_pelican", "gpt-discount"},
		{"gpt-stable_20261229_1300_pelican", "gpt-stable"},
		{"gpt-stable_20261229_1200_pelican", "gpt-stable"},
		{"gpt-stable_20261229_1200_candy", "gpt-stable"},
	}
	for i, want := range expectedRuns {
		result := gptQualityTestMap(t, results[i])
		assert.Equal(t, want.id, result["id"])
		assert.Equal(t, want.targetID, result["target_id"])
		_, hasJudgeVersion := result["judge_version"]
		assert.False(t, hasJudgeVersion, "result judge_version is never republished")
	}

	latest := gptQualityTestMap(t, results[0])
	assert.Equal(t, "pelican", latest["benchmark"])
	assert.Equal(t, "2026-12-29 16:00", latest["slot_key"])
	assert.Equal(t, "2026-12-29T08:00:00+00:00", latest["slot_at"])
	assert.Equal(t, "gpt-6.3-astra", latest["model"])
	assert.Equal(t, "passed", latest["status"])
	assert.Equal(t, float64(96920), latest["ttft_ms"])
	assert.Equal(t, float64(310534), latest["duration_ms"])
	assert.Equal(t, float64(36900), latest["output_tokens"])
	assert.Equal(t, float64(1), latest["attempts"])
	assert.Equal(t, "pelican-bike", latest["question_id"])
	assert.Equal(t, "骑自行车的鹈鹕", latest["question_title"])
	assert.Equal(t, "painting", latest["question_category"])
	assert.Equal(t, "abc", latest["svg_hash"])
	assert.Equal(t, true, latest["has_svg"])
	assert.Equal(t, true, latest["has_thumb"])
	assert.Equal(t, "passed", latest["judge_status"])
	assert.Equal(t, float64(18), latest["judge_score"])
	assert.Equal(t, float64(91), latest["judge_confidence"])
	assert.Equal(t, map[string]any{"polish": float64(4), "bicycle": float64(4)}, latest["judge_scores"])
	assert.Equal(t, []any{}, latest["judge_defects"])
	assert.Equal(t, "构图稳定", latest["judge_reason"])
	assert.Equal(t, "gpt-6.2-sol", latest["judge_model"])
	assert.Equal(t, "2026-12-29T08:10:00Z", latest["reviewed_at"])
	assert.Equal(t, "/api/quality/gpt/runs/gpt-pro_20261229_1600_pelican/artwork", latest["artwork_url"])
	assert.Equal(t, "/api/quality/gpt/runs/gpt-pro_20261229_1600_pelican/thumb", latest["thumb_url"])

	running := gptQualityTestMap(t, results[2])
	assert.Equal(t, "running", running["status"])
	assert.Equal(t, "", running["artwork_url"])
	assert.Equal(t, "", running["thumb_url"])

	failed := gptQualityTestMap(t, results[3])
	assert.Equal(t, "failed", failed["status"])
	assert.Equal(t, "upstream timeout", failed["error_message"])
	assert.Equal(t, "", failed["artwork_url"])

	// A foreign artwork host is never proxied.
	foreign := gptQualityTestMap(t, results[4])
	assert.Equal(t, "", foreign["artwork_url"])

	stable := gptQualityTestMap(t, results[5])
	assert.Equal(t, "/api/quality/gpt/runs/gpt-stable_20261229_1200_pelican/artwork", stable["artwork_url"])
	assert.Equal(t, "/api/quality/gpt/runs/gpt-stable_20261229_1200_pelican/thumb", stable["thumb_url"])
	candy := gptQualityTestMap(t, results[6])
	assert.Equal(t, "candy", candy["benchmark"])
	assert.Equal(t, "", candy["artwork_url"])
}

func TestGptQualityDoesNotLeakUpstreamNaming(t *testing.T) {
	_, router := setupGptQualityTest(t)

	paths := []string{
		"/api/quality/gpt",
		"/api/quality/gpt?compact=1",
		"/api/quality/gpt/round-detail?token=tok-pro-1",
		"/api/quality/gpt/bank",
	}
	banned := []string{"hetune", "hetu-judge", "codex", "api.hetune.top", "河图", "judge_display_name", "judge_version"}
	for _, path := range paths {
		recorder := gptQualityTestGet(t, router, path)
		require.Equal(t, http.StatusOK, recorder.Code, path)
		body := strings.ToLower(recorder.Body.String())
		for _, leaked := range banned {
			assert.NotContains(t, body, leaked, path)
		}
	}

	roundBody := gptQualityTestGet(t, router, paths[2]).Body.String()
	assert.Contains(t, roundBody, "GPT Pro")
	assert.Contains(t, roundBody, "gpt-6.3-astra")
}

func TestGptQualityMediaProxy(t *testing.T) {
	_, router := setupGptQualityTest(t)

	artwork := gptQualityTestGet(t, router, "/api/quality/gpt/runs/gpt-pro_20261229_1600_pelican/artwork")
	require.Equal(t, http.StatusOK, artwork.Code)
	assert.Contains(t, artwork.Body.String(), "<svg")
	assert.Equal(t, "image/svg+xml; charset=utf-8", artwork.Header().Get("Content-Type"))
	assert.Equal(t, []string{"public, max-age=600"}, artwork.Header().Values("Cache-Control"))
	assert.Equal(t, "nosniff", artwork.Header().Get("X-Content-Type-Options"))
	assert.Contains(t, artwork.Header().Get("Content-Security-Policy"), "default-src 'none'")

	thumb := gptQualityTestGet(t, router, "/api/quality/gpt/runs/gpt-pro_20261229_1600_pelican/thumb")
	require.Equal(t, http.StatusOK, thumb.Code)
	assert.Equal(t, "image/png", thumb.Header().Get("Content-Type"))

	// The local id derived from the slot and benchmark is the only key.
	stable := gptQualityTestGet(t, router, "/api/quality/gpt/runs/gpt-stable_20261229_1200_pelican/artwork")
	require.Equal(t, http.StatusOK, stable.Code)

	// Rejected: old upstream-shaped id, unknown run, foreign artwork host,
	// invalid id charset, result without artwork.
	for _, path := range []string{
		"/api/quality/gpt/runs/codex-pro_20261229_1600_pelican/artwork",
		"/api/quality/gpt/runs/gpt-pro_20261229_9999_pelican/artwork",
		"/api/quality/gpt/runs/gpt-stable_20261229_1300_pelican/artwork",
		"/api/quality/gpt/runs/bad.id/artwork",
		"/api/quality/gpt/runs/gpt-stable_20261229_1200_candy/artwork",
		"/api/quality/gpt/runs/gpt-enterprise_20261229_1500_pelican/thumb",
	} {
		assert.Equal(t, http.StatusNotFound, gptQualityTestGet(t, router, path).Code, path)
	}
}

func TestGptQualityRoundDetail(t *testing.T) {
	_, router := setupGptQualityTest(t)

	recorder := gptQualityTestGet(t, router, "/api/quality/gpt/round-detail?token=tok-pro-1")
	require.Equal(t, http.StatusOK, recorder.Code)
	data := gptQualityTestDecodeData(t, recorder)

	assert.Equal(t, "tok-pro-1", data["round_token"])
	assert.Equal(t, float64(9), data["group_id"])
	assert.Equal(t, "GPT Pro", data["group_name"])
	assert.Equal(t, "openai", data["platform"])
	assert.Equal(t, true, data["auto_schedule_active"])
	assert.Equal(t, "gpt-6.3-astra", data["target_model"])
	assert.Equal(t, "medium", data["reasoning_effort"])
	assert.Equal(t, "2026-12-29T07:30:00Z", data["checked_at"])
	assert.Equal(t, "green", data["tile_status"])

	candy := gptQualityTestMap(t, data["candy"])
	assert.Equal(t, "糖果题原文", candy["question"])
	assert.Equal(t, "推理过程", candy["reasoning"])
	assert.Equal(t, float64(0.99), candy["confidence"])
	_, hasJudgeVersion := gptQualityTestMap(t, data["jev"])["judge_version"]
	assert.False(t, hasJudgeVersion, "round-detail judge_version is never republished")
	_, hasJudgeVersion = candy["judge_version"]
	assert.False(t, hasJudgeVersion, "round-detail judge_version is never republished")

	dubias := gptQualityTestMap(t, data["dubias"])
	assert.Equal(t, "scored", dubias["decision"])
	assert.Equal(t, "2026-12-20T00:00:00Z", dubias["built_at"])
	assert.Equal(t, "分布集中", dubias["evidence_reason"])
	assert.Len(t, gptQualityTestList(t, dubias["top_candidates"]), 1)
	assert.Len(t, gptQualityTestList(t, dubias["diagnostics"]), 1)
	assert.Len(t, gptQualityTestList(t, dubias["samples"]), 1)
	assert.NotNil(t, dubias["sequence"])

	// A syntactically invalid token never reaches the upstream.
	for _, path := range []string{
		"/api/quality/gpt/round-detail",
		"/api/quality/gpt/round-detail?token=",
		"/api/quality/gpt/round-detail?token=bad%20token",
		"/api/quality/gpt/round-detail?token=bad.token",
		"/api/quality/gpt/round-detail?token=" + strings.Repeat("a", 101),
	} {
		assert.Equal(t, http.StatusBadRequest, gptQualityTestGet(t, router, path).Code, path)
	}

	// Upstream refuses an unknown token.
	assert.Equal(t, http.StatusNotFound, gptQualityTestGet(t, router, "/api/quality/gpt/round-detail?token=unknowntoken").Code)
}

func TestGptQualityBank(t *testing.T) {
	_, router := setupGptQualityTest(t)
	recorder := gptQualityTestGet(t, router, "/api/quality/gpt/bank")
	require.Equal(t, http.StatusOK, recorder.Code)
	data := gptQualityTestDecodeData(t, recorder)

	require.Len(t, data, 2, "only the public prompt bank is republished")
	assert.Equal(t, "画一只骑自行车的鹈鹕", data["pelican_prompt"])
	bank := gptQualityTestList(t, data["candy_bank"])
	require.Len(t, bank, 2)
	first := gptQualityTestMap(t, bank[0])
	assert.Equal(t, map[string]any{
		"id":       "candy-shape-pair-01",
		"category": "形状口味配对",
		"title":    "糖果题 · 01",
		"answer":   float64(11),
		"prompt":   "题目原文",
		"proof":    "证明过程",
	}, first)
}

func TestGptQualityUpstreamFailure(t *testing.T) {
	t.Run("no cache returns gateway errors", func(t *testing.T) {
		upstream, router := setupGptQualityTest(t)
		upstream.setFail(true)

		for _, path := range []string{
			"/api/quality/gpt",
			"/api/quality/gpt/round-detail?token=tok-pro-1",
			"/api/quality/gpt/bank",
		} {
			recorder := gptQualityTestGet(t, router, path)
			assert.Equal(t, http.StatusBadGateway, recorder.Code, path)
			var envelope struct {
				Success bool   `json:"success"`
				Message string `json:"message"`
			}
			require.NoError(t, common.Unmarshal(recorder.Body.Bytes(), &envelope), path)
			assert.False(t, envelope.Success, path)
			assert.NotContains(t, strings.ToLower(envelope.Message), "hetune", path)
		}
	})

	t.Run("cached documents are served while upstream fails", func(t *testing.T) {
		upstream, router := setupGptQualityTest(t)
		require.Equal(t, http.StatusOK, gptQualityTestGet(t, router, "/api/quality/gpt").Code)
		require.Equal(t, http.StatusOK, gptQualityTestGet(t, router, "/api/quality/gpt/round-detail?token=tok-pro-1").Code)
		require.Equal(t, http.StatusOK, gptQualityTestGet(t, router, "/api/quality/gpt/bank").Code)

		upstream.setFail(true)
		gptQualityClock = func() time.Time { return gptQualityTestNow.Add(11 * time.Minute) }

		snapshot := gptQualityTestGet(t, router, "/api/quality/gpt")
		require.Equal(t, http.StatusOK, snapshot.Code)
		assert.Equal(t, "2026-12-29T08:00:00Z", gptQualityTestDecodeData(t, snapshot)["server_time"])

		detail := gptQualityTestGet(t, router, "/api/quality/gpt/round-detail?token=tok-pro-1")
		require.Equal(t, http.StatusOK, detail.Code)
		assert.Equal(t, "GPT Pro", gptQualityTestDecodeData(t, detail)["group_name"])

		bank := gptQualityTestGet(t, router, "/api/quality/gpt/bank")
		require.Equal(t, http.StatusOK, bank.Code)
		assert.Len(t, gptQualityTestDecodeData(t, bank)["candy_bank"], 2)

		// Media still needs the upstream and fails with a gateway error.
		assert.Equal(t, http.StatusBadGateway, gptQualityTestGet(t, router, "/api/quality/gpt/runs/gpt-pro_20261229_1600_pelican/artwork").Code)
	})
}
