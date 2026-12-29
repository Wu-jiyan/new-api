package controller

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/logger"
	"github.com/gin-gonic/gin"
)

// Public GPT quality observation API.
//
// The data is read from an upstream public intelligence feed that needs no
// credentials. Everything upstream-specific (host, target ids, display names
// and media URLs) stays on this side: the public JSON carries only our own
// group names and our own media proxy routes.
const (
	gptQualityUpstreamHost      = "api.hetune.top"
	gptQualityIntelligencePath  = "/api/v1/hetu/intelligence"
	gptQualityArtworkPathPrefix = "/api/v1/hetu/intelligence/artworks/"
	gptQualityThumbPathPrefix   = "/api/v1/hetu/intelligence/thumbs/"

	gptQualityCacheTTL        = 60 * time.Second
	gptQualityRunWindow       = 24 * time.Hour
	gptQualityUpstreamTimeout = 15 * time.Second
	gptQualityMaxBodyBytes    = 4 << 20
)

var (
	// gptQualityUpstreamBaseURL is a variable so tests can point it at a mock.
	gptQualityUpstreamBaseURL = "https://" + gptQualityUpstreamHost
	gptQualityHTTPClient      = &http.Client{Timeout: gptQualityUpstreamTimeout}
	gptQualityClock           = time.Now
	gptQualityCache           = &gptQualityCacheStore{}
	gptQualityRunIDPattern    = regexp.MustCompile(`^[A-Za-z0-9_-]{1,200}$`)
	gptQualityDisplayZone     = time.FixedZone("UTC+8", 8*60*60)

	// gptQualityGroupMappings fixes the published group order, names and the
	// upstream target each one stands for.
	gptQualityGroupMappings = []gptQualityGroupMapping{
		{upstreamID: "codex-pro", localID: "gpt-pro", name: "GPT Pro #1"},
		{upstreamID: "codex-enterprise", localID: "gpt-enterprise", name: "GPT 企业", subtitle: "Fast / UltraFast"},
		{upstreamID: "codex-discount", localID: "gpt-discount", name: "GPT 不降智特惠"},
		{upstreamID: "codex-", localID: "gpt-stable", name: "GPT 稳定"},
	}
)

type gptQualityGroupMapping struct {
	upstreamID string
	localID    string
	name       string
	subtitle   string
}

type gptQualityPayload struct {
	UpdatedAt       string            `json:"updated_at"`
	Model           string            `json:"model"`
	IntervalMinutes int               `json:"interval_minutes"`
	ConfigEnabled   bool              `json:"config_enabled"`
	Groups          []gptQualityGroup `json:"groups"`
}

type gptQualityGroup struct {
	ID       string          `json:"id"`
	Name     string          `json:"name"`
	Subtitle string          `json:"subtitle"`
	Model    string          `json:"model"`
	Stats    gptQualityStats `json:"stats"`
	Runs     []gptQualityRun `json:"runs"`
}

type gptQualityStats struct {
	Passed     int     `json:"passed"`
	Total      int     `json:"total"`
	AvgScore   float64 `json:"avg_score"`
	GradeLabel string  `json:"grade_label"`
}

type gptQualityRun struct {
	ID           string           `json:"id"`
	Status       string           `json:"status"`
	HasResult    bool             `json:"has_result"`
	CreatedAt    string           `json:"created_at"`
	ExpiresAt    string           `json:"expires_at"`
	Model        string           `json:"model"`
	TTFTMs       int64            `json:"ttft_ms"`
	DurationMs   int64            `json:"duration_ms"`
	OutputTokens int64            `json:"output_tokens"`
	Format       string           `json:"format,omitempty"`
	ArtworkURL   string           `json:"artwork_url,omitempty"`
	ThumbURL     string           `json:"thumb_url,omitempty"`
	Judge        *gptQualityJudge `json:"judge,omitempty"`
}

type gptQualityJudge struct {
	Score      float64 `json:"score"`
	Confidence float64 `json:"confidence"`
	Status     string  `json:"status,omitempty"`
	Reason     string  `json:"reason,omitempty"`
	Model      string  `json:"model,omitempty"`
}

// Upstream feed shapes: only the fields this API republishes.

type gptQualityUpstreamEnvelope struct {
	Data gptQualityUpstreamData `json:"data"`
}

type gptQualityUpstreamData struct {
	ServerTime   string                     `json:"server_time"`
	Config       gptQualityUpstreamConfig   `json:"config"`
	UpstreamMeta gptQualityUpstreamMeta     `json:"upstream_meta"`
	Targets      []gptQualityUpstreamTarget `json:"targets"`
	Results      []gptQualityUpstreamResult `json:"results"`
}

type gptQualityUpstreamConfig struct {
	Enabled         bool `json:"enabled"`
	IntervalMinutes int  `json:"interval_minutes"`
}

type gptQualityUpstreamMeta struct {
	TargetModel string `json:"target_model"`
}

type gptQualityUpstreamStats struct {
	Passed     int     `json:"pelican_passed"`
	Total      int     `json:"pelican_total"`
	AvgScore   float64 `json:"pelican_avg_score"`
	GradeLabel string  `json:"grade_label"`
}

type gptQualityUpstreamTarget struct {
	ID    string                  `json:"id"`
	Model string                  `json:"model"`
	Stats gptQualityUpstreamStats `json:"stats"`
}

type gptQualityUpstreamResult struct {
	ID              string  `json:"id"`
	TargetID        string  `json:"target_id"`
	SlotKey         string  `json:"slot_key"`
	SlotAt          string  `json:"slot_at"`
	Model           string  `json:"model"`
	Status          string  `json:"status"`
	TTFTMs          int64   `json:"ttft_ms"`
	DurationMs      int64   `json:"duration_ms"`
	OutputTokens    int64   `json:"output_tokens"`
	HasSvg          bool    `json:"has_svg"`
	HasThumb        bool    `json:"has_thumb"`
	JudgeScore      float64 `json:"judge_score"`
	JudgeConfidence float64 `json:"judge_confidence"`
	JudgeStatus     string  `json:"judge_status"`
	JudgeReason     string  `json:"judge_reason"`
	JudgeModel      string  `json:"judge_model"`
	ArtworkURL      string  `json:"artwork_url"`
	ThumbURL        string  `json:"thumb_url"`
}

// gptQualitySlotResult keeps a result together with its parsed slot time so
// runs can be ordered without re-parsing.
type gptQualitySlotResult struct {
	result gptQualityUpstreamResult
	slotAt time.Time
}

// gptQualityRunMedia holds the validated upstream source of a run's artwork and
// thumbnail; only path and query survive validation.
type gptQualityRunMedia struct {
	artwork *url.URL
	thumb   *url.URL
}

type gptQualityCacheStore struct {
	refreshMu sync.Mutex
	mu        sync.RWMutex
	builtAt   time.Time
	payload   *gptQualityPayload
	media     map[string]gptQualityRunMedia
}

func (s *gptQualityCacheStore) snapshot() (*gptQualityPayload, map[string]gptQualityRunMedia, time.Time) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.payload, s.media, s.builtAt
}

func (s *gptQualityCacheStore) freshSnapshot() *gptQualityPayload {
	payload, _, builtAt := s.snapshot()
	if payload == nil || gptQualityClock().Sub(builtAt) >= gptQualityCacheTTL {
		return nil
	}
	return payload
}

func (s *gptQualityCacheStore) store(payload *gptQualityPayload, media map[string]gptQualityRunMedia) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.payload = payload
	s.media = media
	s.builtAt = gptQualityClock()
}

// GetGptQuality publishes the cached quality snapshot, refreshing it from the
// upstream feed when its TTL expired.
func GetGptQuality(c *gin.Context) {
	payload, err := gptQualityPayloadForRequest(c.Request.Context())
	if err != nil {
		common.ApiErrorStatus(c, http.StatusBadGateway, errors.New("Quality observation data is temporarily unavailable, please retry later"))
		return
	}
	common.ApiSuccess(c, payload)
}

// GetGptQualityRunArtwork proxies one run's artwork through this host so the
// public JSON never has to point at the upstream origin.
func GetGptQualityRunArtwork(c *gin.Context) {
	gptQualityServeRunMedia(c, gptQualityArtworkPathPrefix, "image/svg+xml; charset=utf-8")
}

// GetGptQualityRunThumb is the thumbnail counterpart of GetGptQualityRunArtwork.
func GetGptQualityRunThumb(c *gin.Context) {
	gptQualityServeRunMedia(c, gptQualityThumbPathPrefix, "image/png")
}

// gptQualityPayloadForRequest returns a fresh snapshot, rebuilding it when the
// TTL expired. A failed refresh keeps serving the previous snapshot so a short
// upstream outage does not blank the page.
func gptQualityPayloadForRequest(ctx context.Context) (*gptQualityPayload, error) {
	if payload := gptQualityCache.freshSnapshot(); payload != nil {
		return payload, nil
	}

	gptQualityCache.refreshMu.Lock()
	defer gptQualityCache.refreshMu.Unlock()

	// Another request may have refreshed while this one waited for the lock.
	if payload := gptQualityCache.freshSnapshot(); payload != nil {
		return payload, nil
	}

	payload, media, err := gptQualityFetchUpstream(ctx)
	if err != nil {
		logger.LogError(ctx, common.LogText("GPT quality upstream refresh failed: %v", err))
		if stale, _, _ := gptQualityCache.snapshot(); stale != nil {
			return stale, nil
		}
		return nil, err
	}

	gptQualityCache.store(payload, media)
	return payload, nil
}

func gptQualityFetchUpstream(ctx context.Context) (*gptQualityPayload, map[string]gptQualityRunMedia, error) {
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, gptQualityUpstreamBaseURL+gptQualityIntelligencePath, nil)
	if err != nil {
		return nil, nil, err
	}
	response, err := gptQualityHTTPClient.Do(request)
	if err != nil {
		return nil, nil, err
	}
	defer response.Body.Close()

	if response.StatusCode != http.StatusOK {
		return nil, nil, fmt.Errorf("upstream returned status %d", response.StatusCode)
	}
	body, err := io.ReadAll(io.LimitReader(response.Body, gptQualityMaxBodyBytes+1))
	if err != nil {
		return nil, nil, err
	}
	if len(body) > gptQualityMaxBodyBytes {
		return nil, nil, errors.New("upstream response is too large")
	}

	var envelope gptQualityUpstreamEnvelope
	if err := common.Unmarshal(body, &envelope); err != nil {
		return nil, nil, err
	}
	payload, media := gptQualityBuildPayload(envelope.Data)
	return payload, media, nil
}

func gptQualityBuildPayload(data gptQualityUpstreamData) (*gptQualityPayload, map[string]gptQualityRunMedia) {
	now := gptQualityClock().UTC()
	cutoff := now.Add(-gptQualityRunWindow)

	payload := &gptQualityPayload{
		UpdatedAt:       gptQualityUpdatedAt(data.ServerTime, now),
		Model:           data.UpstreamMeta.TargetModel,
		IntervalMinutes: data.Config.IntervalMinutes,
		ConfigEnabled:   data.Config.Enabled,
		Groups:          make([]gptQualityGroup, 0, len(gptQualityGroupMappings)),
	}
	media := make(map[string]gptQualityRunMedia)

	for _, mapping := range gptQualityGroupMappings {
		group := gptQualityGroup{
			ID:       mapping.localID,
			Name:     mapping.name,
			Subtitle: mapping.subtitle,
			Model:    payload.Model,
			Runs:     make([]gptQualityRun, 0, 4),
		}
		for i := range data.Targets {
			target := &data.Targets[i]
			if target.ID != mapping.upstreamID {
				continue
			}
			if target.Model != "" {
				group.Model = target.Model
			}
			group.Stats = gptQualityStats{
				Passed:     target.Stats.Passed,
				Total:      target.Stats.Total,
				AvgScore:   target.Stats.AvgScore,
				GradeLabel: target.Stats.GradeLabel,
			}
		}

		slotResults := make([]gptQualitySlotResult, 0, len(data.Results))
		for _, result := range data.Results {
			if result.TargetID != mapping.upstreamID {
				continue
			}
			slotAt, ok := gptQualitySlotTime(result)
			if !ok || slotAt.Before(cutoff) {
				continue
			}
			slotResults = append(slotResults, gptQualitySlotResult{result: result, slotAt: slotAt})
		}
		slices.SortStableFunc(slotResults, func(a, b gptQualitySlotResult) int {
			return b.slotAt.Compare(a.slotAt)
		})

		usedIDs := make(map[string]bool, len(slotResults))
		for _, slotResult := range slotResults {
			run, runMedia := gptQualityRunFromResult(mapping.localID, slotResult, usedIDs)
			if runMedia.artwork != nil || runMedia.thumb != nil {
				media[run.ID] = runMedia
			}
			group.Runs = append(group.Runs, run)
		}
		payload.Groups = append(payload.Groups, group)
	}

	return payload, media
}

// gptQualityRunFromResult converts one upstream result into a public run. The
// published id is our own local id, never the upstream one.
func gptQualityRunFromResult(groupID string, slotResult gptQualitySlotResult, usedIDs map[string]bool) (gptQualityRun, gptQualityRunMedia) {
	result := slotResult.result
	slotKey := gptQualitySlotKey(result.SlotKey, slotResult.slotAt)
	runID := groupID + "_" + slotKey
	for suffix := 2; usedIDs[runID]; suffix++ {
		runID = groupID + "_" + slotKey + "-" + strconv.Itoa(suffix)
	}
	usedIDs[runID] = true

	runMedia := gptQualityRunMedia{
		artwork: gptQualityMediaSource(result.ArtworkURL, gptQualityArtworkPathPrefix),
		thumb:   gptQualityMediaSource(result.ThumbURL, gptQualityThumbPathPrefix),
	}
	createdAt := slotResult.slotAt.UTC()

	run := gptQualityRun{
		ID:           runID,
		Status:       gptQualityRunStatus(result.Status, result.HasSvg && runMedia.artwork != nil),
		HasResult:    runMedia.artwork != nil,
		CreatedAt:    createdAt.Format(time.RFC3339),
		ExpiresAt:    createdAt.Add(gptQualityRunWindow).Format(time.RFC3339),
		Model:        result.Model,
		TTFTMs:       result.TTFTMs,
		DurationMs:   result.DurationMs,
		OutputTokens: result.OutputTokens,
	}
	if runMedia.artwork != nil {
		run.Format = "svg"
		run.ArtworkURL = "/api/quality/gpt/runs/" + runID + "/artwork"
	}
	if runMedia.thumb != nil {
		run.ThumbURL = "/api/quality/gpt/runs/" + runID + "/thumb"
	}
	if judge := gptQualityJudgeFromResult(result); judge != nil {
		run.Judge = judge
	}
	return run, runMedia
}

func gptQualityJudgeFromResult(result gptQualityUpstreamResult) *gptQualityJudge {
	if result.JudgeScore == 0 && result.JudgeConfidence == 0 && result.JudgeStatus == "" && result.JudgeReason == "" {
		return nil
	}
	return &gptQualityJudge{
		Score:      result.JudgeScore,
		Confidence: result.JudgeConfidence,
		Status:     result.JudgeStatus,
		Reason:     result.JudgeReason,
		Model:      result.JudgeModel,
	}
}

// gptQualityRunStatus follows the upstream lifecycle: a rendered artwork means
// success, otherwise the public status decides.
func gptQualityRunStatus(status string, hasArtwork bool) string {
	if hasArtwork {
		return "success"
	}
	switch strings.ToLower(strings.TrimSpace(status)) {
	case "running", "queued", "pending", "scheduled":
		return "running"
	case "failed", "error", "timeout":
		return "failed"
	}
	return "success"
}

func gptQualitySlotTime(result gptQualityUpstreamResult) (time.Time, bool) {
	if parsed, err := time.Parse(time.RFC3339, strings.TrimSpace(result.SlotAt)); err == nil {
		return parsed, true
	}
	if parsed, err := time.ParseInLocation("2006-01-02 15:04", strings.TrimSpace(result.SlotKey), gptQualityDisplayZone); err == nil {
		return parsed, true
	}
	return time.Time{}, false
}

// gptQualitySlotKey turns an upstream slot label into a stable local id suffix.
func gptQualitySlotKey(slotKey string, slotAt time.Time) string {
	if parsed, err := time.Parse("2006-01-02 15:04", strings.TrimSpace(slotKey)); err == nil {
		return parsed.Format("20060102_1504")
	}
	return slotAt.In(gptQualityDisplayZone).Format("20060102_1504")
}

func gptQualityUpdatedAt(serverTime string, now time.Time) string {
	if parsed, err := time.Parse(time.RFC3339, strings.TrimSpace(serverTime)); err == nil {
		return parsed.UTC().Format(time.RFC3339)
	}
	return now.Format(time.RFC3339)
}

// gptQualityMediaSource validates an upstream media URL and reduces it to path
// and query. Anything outside the allowlisted host and path prefix is refused,
// so a compromised feed cannot turn the proxy into an SSRF primitive.
func gptQualityMediaSource(rawURL, pathPrefix string) *url.URL {
	rawURL = strings.TrimSpace(rawURL)
	if rawURL == "" {
		return nil
	}
	parsed, err := url.Parse(rawURL)
	if err != nil {
		return nil
	}
	if parsed.Scheme != "" && !strings.EqualFold(parsed.Scheme, "https") {
		return nil
	}
	if parsed.Host != "" && !strings.EqualFold(parsed.Host, gptQualityUpstreamHost) {
		return nil
	}
	if !strings.HasPrefix(parsed.Path, pathPrefix) || strings.Contains(parsed.Path, "..") {
		return nil
	}
	return &url.URL{Path: parsed.Path, RawQuery: parsed.RawQuery}
}

func gptQualityServeRunMedia(c *gin.Context, pathPrefix, contentType string) {
	runID := c.Param("id")
	if !gptQualityRunIDPattern.MatchString(runID) {
		common.ApiErrorStatus(c, http.StatusNotFound, errors.New("run not found"))
		return
	}

	_, media, _ := gptQualityCache.snapshot()
	if media == nil {
		// Media may be requested before the list call populated the cache.
		if _, err := gptQualityPayloadForRequest(c.Request.Context()); err != nil {
			common.ApiErrorStatus(c, http.StatusNotFound, errors.New("run not found"))
			return
		}
		_, media, _ = gptQualityCache.snapshot()
	}

	runMedia := media[runID]
	source := runMedia.artwork
	if pathPrefix == gptQualityThumbPathPrefix {
		source = runMedia.thumb
	}
	if source == nil {
		common.ApiErrorStatus(c, http.StatusNotFound, errors.New("run not found"))
		return
	}

	base, err := url.Parse(gptQualityUpstreamBaseURL)
	if err != nil {
		common.ApiErrorStatus(c, http.StatusBadGateway, errors.New("Quality media is temporarily unavailable"))
		return
	}
	request, err := http.NewRequestWithContext(c.Request.Context(), http.MethodGet, (&url.URL{
		Scheme:   base.Scheme,
		Host:     base.Host,
		Path:     source.Path,
		RawQuery: source.RawQuery,
	}).String(), nil)
	if err != nil {
		common.ApiErrorStatus(c, http.StatusBadGateway, errors.New("Quality media is temporarily unavailable"))
		return
	}

	response, err := gptQualityHTTPClient.Do(request)
	if err != nil {
		common.ApiErrorStatus(c, http.StatusBadGateway, errors.New("Quality media is temporarily unavailable"))
		return
	}
	defer response.Body.Close()

	if response.StatusCode == http.StatusNotFound {
		common.ApiErrorStatus(c, http.StatusNotFound, errors.New("run not found"))
		return
	}
	if response.StatusCode != http.StatusOK {
		common.ApiErrorStatus(c, http.StatusBadGateway, errors.New("Quality media is temporarily unavailable"))
		return
	}

	body, err := io.ReadAll(io.LimitReader(response.Body, gptQualityMaxBodyBytes+1))
	if err != nil || len(body) > gptQualityMaxBodyBytes {
		common.ApiErrorStatus(c, http.StatusBadGateway, errors.New("Quality media is temporarily unavailable"))
		return
	}

	c.Header("Cache-Control", "public, max-age=600")
	c.Header("X-Content-Type-Options", "nosniff")
	if pathPrefix == gptQualityArtworkPathPrefix {
		// SVG is served from our own origin, so scripts must stay disabled.
		c.Header("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; img-src data:")
	}
	c.Data(http.StatusOK, contentType, body)
}
