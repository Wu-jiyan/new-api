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

// gptQualityTestNow freezes the clock so the 24h run window is deterministic.
var gptQualityTestNow = time.Date(2026, 12, 29, 6, 0, 0, 0, time.UTC)

// gptQualityTestIntelligenceJSON is a minimal upstream feed: four published
// targets, one ignored target, one run outside the 24h window, one run whose
// artwork points at a foreign host, and one running / one failed run.
const gptQualityTestIntelligenceJSON = `{"code":0,"message":"ok","data":{
  "server_time":"2026-12-29T05:28:26Z",
  "config":{"enabled":true,"interval_minutes":60},
  "upstream_meta":{"target_model":"gpt-6.3-astra"},
  "targets":[
    {"id":"codex-pro","display_name":"Codex-pro","model":"gpt-6.3-astra","stats":{"pelican_passed":16,"pelican_total":16,"pelican_avg_score":18.2,"grade_label":"单科待补"}},
    {"id":"codex-enterprise","display_name":"Codex-pro-企业","model":"gpt-6.3-astra","stats":{"pelican_passed":60,"pelican_total":60,"pelican_avg_score":18.2,"grade_label":"单科待补"}},
    {"id":"codex-discount","display_name":"Codex-不降智特惠","model":"gpt-6.3-astra","stats":{"pelican_passed":58,"pelican_total":58,"pelican_avg_score":18.1,"grade_label":"观测中"}},
    {"id":"codex-","display_name":"Codex-稳定分组","model":"gpt-6.3-astra","stats":{"pelican_passed":60,"pelican_total":60,"pelican_avg_score":18.1,"grade_label":"单科待补"}},
    {"id":"codex-unknown","display_name":"Codex-未知","model":"gpt-6.3-astra"}
  ],
  "results":[
    {"id":"codex-pro_20261229_1300_pelican","target_id":"codex-pro","slot_key":"2026-12-29 13:00","slot_at":"2026-12-29T05:00:00+00:00","benchmark":"pelican","model":"gpt-6.3-astra","status":"passed","ttft_ms":96920,"duration_ms":310534,"output_tokens":36900,"has_svg":true,"has_thumb":true,"judge_score":18,"judge_confidence":91,"judge_status":"passed","judge_reason":"构图稳定","judge_model":"gpt-6.2-sol","artwork_url":"/api/v1/hetu/intelligence/artworks/codex-pro_20261229_1300_pelican.svg?v=abc","thumb_url":"/api/v1/hetu/intelligence/thumbs/codex-pro_20261229_1300_pelican.png?v=abc"},
    {"id":"codex-pro_20261229_1200_pelican","target_id":"codex-pro","slot_key":"2026-12-29 12:00","slot_at":"2026-12-29T04:00:00+00:00","model":"gpt-6.3-astra","status":"passed","ttft_ms":1200,"duration_ms":3000,"output_tokens":100,"has_svg":true,"has_thumb":false,"artwork_url":"/api/v1/hetu/intelligence/artworks/codex-pro_20261229_1200_pelican.svg"},
    {"id":"codex-pro_20261228_1300_pelican","target_id":"codex-pro","slot_key":"2026-12-28 13:00","slot_at":"2026-12-28T05:00:00+00:00","model":"gpt-6.3-astra","status":"passed","has_svg":true,"artwork_url":"/api/v1/hetu/intelligence/artworks/old.svg"},
    {"id":"codex-enterprise_20261229_1100_pelican","target_id":"codex-enterprise","slot_key":"2026-12-29 11:00","slot_at":"2026-12-29T03:00:00+00:00","model":"gpt-6.3-astra","status":"running","has_svg":false},
    {"id":"codex-discount_20261229_1000_pelican","target_id":"codex-discount","slot_key":"2026-12-29 10:00","slot_at":"2026-12-29T02:00:00+00:00","model":"gpt-6.3-astra","status":"failed","has_svg":false},
    {"id":"codex-_20261229_0900_pelican","target_id":"codex-","slot_key":"2026-12-29 09:00","slot_at":"2026-12-29T01:00:00+00:00","model":"gpt-6.3-astra","status":"passed","has_svg":true,"artwork_url":"https://evil.example.com/api/v1/hetu/intelligence/artworks/evil.svg"},
    {"id":"codex-_20261229_0800_pelican","target_id":"codex-","slot_key":"2026-12-29 08:00","slot_at":"2026-12-29T00:00:00+00:00","model":"gpt-6.3-astra","status":"passed","has_svg":true,"has_thumb":true,"artwork_url":"/api/v1/hetu/intelligence/artworks/stable.svg?v=2","thumb_url":"/api/v1/hetu/intelligence/thumbs/stable.png?v=2"},
    {"id":"codex-unknown_20261229_1330_pelican","target_id":"codex-unknown","slot_key":"2026-12-29 13:30","slot_at":"2026-12-29T05:30:00+00:00","model":"gpt-6.3-astra","status":"passed","has_svg":true,"artwork_url":"/api/v1/hetu/intelligence/artworks/unknown.svg"}
  ]
}}`

type gptQualityTestUpstream struct {
	mu   sync.Mutex
	fail bool
}

func (u *gptQualityTestUpstream) setFail(fail bool) {
	u.mu.Lock()
	defer u.mu.Unlock()
	u.fail = fail
}

func (u *gptQualityTestUpstream) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	u.mu.Lock()
	fail := u.fail
	u.mu.Unlock()
	if fail {
		w.WriteHeader(http.StatusInternalServerError)
		return
	}
	switch {
	case r.URL.Path == gptQualityIntelligencePath:
		w.Header().Set("Content-Type", "application/json")
		_, _ = io.WriteString(w, gptQualityTestIntelligenceJSON)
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
// package cache and clock.
func setupGptQualityTest(t *testing.T) (*gptQualityTestUpstream, *gin.Engine) {
	t.Helper()
	gin.SetMode(gin.TestMode)
	upstream := &gptQualityTestUpstream{}
	server := httptest.NewServer(upstream)
	previousBase, previousCache, previousClock := gptQualityUpstreamBaseURL, gptQualityCache, gptQualityClock
	gptQualityUpstreamBaseURL = server.URL
	gptQualityCache = &gptQualityCacheStore{}
	gptQualityClock = func() time.Time { return gptQualityTestNow }
	t.Cleanup(func() {
		gptQualityUpstreamBaseURL, gptQualityCache, gptQualityClock = previousBase, previousCache, previousClock
		server.Close()
	})

	router := gin.New()
	router.GET("/api/quality/gpt", GetGptQuality)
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

func gptQualityTestDecode(t *testing.T, recorder *httptest.ResponseRecorder) gptQualityPayload {
	t.Helper()
	var envelope struct {
		Success bool              `json:"success"`
		Data    gptQualityPayload `json:"data"`
	}
	require.NoError(t, common.Unmarshal(recorder.Body.Bytes(), &envelope))
	require.True(t, envelope.Success)
	return envelope.Data
}

func TestGptQualityGroups(t *testing.T) {
	_, router := setupGptQualityTest(t)
	recorder := gptQualityTestGet(t, router, "/api/quality/gpt")
	require.Equal(t, http.StatusOK, recorder.Code)
	payload := gptQualityTestDecode(t, recorder)

	assert.Equal(t, "2026-12-29T05:28:26Z", payload.UpdatedAt)
	assert.Equal(t, "gpt-6.3-astra", payload.Model)
	assert.Equal(t, 60, payload.IntervalMinutes)
	assert.True(t, payload.ConfigEnabled)

	expected := []struct {
		id       string
		name     string
		subtitle string
	}{
		{"gpt-pro", "GPT Pro #1", ""},
		{"gpt-enterprise", "GPT 企业", "Fast / UltraFast"},
		{"gpt-discount", "GPT 不降智特惠", ""},
		{"gpt-stable", "GPT 稳定", ""},
	}
	require.Len(t, payload.Groups, len(expected))
	for i, want := range expected {
		group := payload.Groups[i]
		assert.Equal(t, want.id, group.ID)
		assert.Equal(t, want.name, group.Name)
		assert.Equal(t, want.subtitle, group.Subtitle)
		assert.Equal(t, "gpt-6.3-astra", group.Model)
	}

	pro := payload.Groups[0]
	assert.Equal(t, gptQualityStats{Passed: 16, Total: 16, AvgScore: 18.2, GradeLabel: "单科待补"}, pro.Stats)
	require.NotEmpty(t, pro.Runs)
	run := pro.Runs[0]
	assert.Equal(t, "gpt-pro_20261229_1300", run.ID)
	assert.Equal(t, "success", run.Status)
	assert.True(t, run.HasResult)
	assert.Equal(t, "svg", run.Format)
	assert.Equal(t, int64(96920), run.TTFTMs)
	assert.Equal(t, int64(310534), run.DurationMs)
	assert.Equal(t, int64(36900), run.OutputTokens)
	assert.Equal(t, "/api/quality/gpt/runs/gpt-pro_20261229_1300/artwork", run.ArtworkURL)
	assert.Equal(t, "/api/quality/gpt/runs/gpt-pro_20261229_1300/thumb", run.ThumbURL)
	require.NotNil(t, run.Judge)
	assert.Equal(t, gptQualityJudge{Score: 18, Confidence: 91, Status: "passed", Reason: "构图稳定", Model: "gpt-6.2-sol"}, *run.Judge)

	assert.Equal(t, "running", payload.Groups[1].Runs[0].Status)
	assert.False(t, payload.Groups[1].Runs[0].HasResult)
	assert.Empty(t, payload.Groups[1].Runs[0].ArtworkURL)
	assert.Equal(t, "gpt-enterprise_20261229_1100", payload.Groups[1].Runs[0].ID)

	assert.Equal(t, "failed", payload.Groups[2].Runs[0].Status)
	assert.False(t, payload.Groups[2].Runs[0].HasResult)
	assert.Equal(t, "gpt-discount_20261229_1000", payload.Groups[2].Runs[0].ID)

	// The upstream result for the unknown target must not appear anywhere.
	assert.Equal(t, 2, len(payload.Groups[3].Runs))
}

func TestGptQualityRunWindow(t *testing.T) {
	_, router := setupGptQualityTest(t)
	payload := gptQualityTestDecode(t, gptQualityTestGet(t, router, "/api/quality/gpt"))

	proRuns := payload.Groups[0].Runs
	require.Len(t, proRuns, 2, "runs older than 24h must be dropped")
	assert.Equal(t, "gpt-pro_20261229_1300", proRuns[0].ID)
	assert.Equal(t, "gpt-pro_20261229_1200", proRuns[1].ID)
	assert.Equal(t, "2026-12-29T05:00:00Z", proRuns[0].CreatedAt)
	assert.Equal(t, "2026-12-30T05:00:00Z", proRuns[0].ExpiresAt)
	assert.Equal(t, "2026-12-29T04:00:00Z", proRuns[1].CreatedAt)
	assert.Equal(t, "2026-12-30T04:00:00Z", proRuns[1].ExpiresAt)

	stableRuns := payload.Groups[3].Runs
	require.Len(t, stableRuns, 2)
	assert.Equal(t, "gpt-stable_20261229_0900", stableRuns[0].ID)
	assert.Equal(t, "gpt-stable_20261229_0800", stableRuns[1].ID)

	// A foreign artwork host is dropped instead of being proxied.
	assert.Empty(t, stableRuns[0].ArtworkURL)
	assert.False(t, stableRuns[0].HasResult)
	assert.Equal(t, "/api/quality/gpt/runs/gpt-stable_20261229_0800/artwork", stableRuns[1].ArtworkURL)
}

func TestGptQualityDoesNotLeakUpstreamNaming(t *testing.T) {
	_, router := setupGptQualityTest(t)
	body := strings.ToLower(gptQualityTestGet(t, router, "/api/quality/gpt").Body.String())

	for _, leaked := range []string{"hetune", "codex", "api.hetune.top", "河图", "judge_display_name"} {
		assert.NotContains(t, body, leaked)
	}
	assert.Contains(t, body, "/api/quality/gpt/runs/")
}

func TestGptQualityMediaProxy(t *testing.T) {
	_, router := setupGptQualityTest(t)

	artwork := gptQualityTestGet(t, router, "/api/quality/gpt/runs/gpt-pro_20261229_1300/artwork")
	require.Equal(t, http.StatusOK, artwork.Code)
	assert.Contains(t, artwork.Body.String(), "<svg")
	assert.Equal(t, "image/svg+xml; charset=utf-8", artwork.Header().Get("Content-Type"))
	assert.Equal(t, "public, max-age=600", artwork.Header().Get("Cache-Control"))
	assert.Equal(t, "nosniff", artwork.Header().Get("X-Content-Type-Options"))
	assert.Contains(t, artwork.Header().Get("Content-Security-Policy"), "default-src 'none'")

	thumb := gptQualityTestGet(t, router, "/api/quality/gpt/runs/gpt-pro_20261229_1300/thumb")
	require.Equal(t, http.StatusOK, thumb.Code)
	assert.Equal(t, "image/png", thumb.Header().Get("Content-Type"))

	// Rejected sources: unknown run, upstream-host artwork, invalid id charset.
	for _, path := range []string{
		"/api/quality/gpt/runs/gpt-pro_20261229_9999/artwork",
		"/api/quality/gpt/runs/gpt-stable_20261229_0900/artwork",
		"/api/quality/gpt/runs/bad.id/artwork",
	} {
		assert.Equal(t, http.StatusNotFound, gptQualityTestGet(t, router, path).Code, path)
	}
}

func TestGptQualityUpstreamFailure(t *testing.T) {
	t.Run("no cache returns gateway error", func(t *testing.T) {
		upstream, router := setupGptQualityTest(t)
		upstream.setFail(true)

		recorder := gptQualityTestGet(t, router, "/api/quality/gpt")
		assert.Equal(t, http.StatusBadGateway, recorder.Code)
		var envelope struct {
			Success bool   `json:"success"`
			Message string `json:"message"`
		}
		require.NoError(t, common.Unmarshal(recorder.Body.Bytes(), &envelope))
		assert.False(t, envelope.Success)
		assert.NotContains(t, strings.ToLower(envelope.Message), "hetune")
	})

	t.Run("cached snapshot is served while upstream fails", func(t *testing.T) {
		upstream, router := setupGptQualityTest(t)
		require.Equal(t, http.StatusOK, gptQualityTestGet(t, router, "/api/quality/gpt").Code)

		upstream.setFail(true)
		gptQualityClock = func() time.Time { return gptQualityTestNow.Add(2 * time.Minute) }

		recorder := gptQualityTestGet(t, router, "/api/quality/gpt")
		require.Equal(t, http.StatusOK, recorder.Code)
		payload := gptQualityTestDecode(t, recorder)
		assert.Equal(t, "2026-12-29T05:28:26Z", payload.UpdatedAt)
		assert.Len(t, payload.Groups, 4)

		// Media cannot be refreshed without the upstream feed.
		assert.Equal(t, http.StatusBadGateway, gptQualityTestGet(t, router, "/api/quality/gpt/runs/gpt-pro_20261229_1300/artwork").Code)
	})
}
