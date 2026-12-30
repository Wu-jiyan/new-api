package controller

import (
	"context"
	"errors"
	"fmt"
	"io"
	"maps"
	"net/http"
	"net/url"
	"regexp"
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
// Data comes from an upstream public intelligence feed that needs no
// credentials. Everything upstream-specific — host, target ids, display names
// and media URLs — stays on this side: the public JSON is the same shape as
// the upstream compact feed, but carries only our own group names, our own run
// ids and our own media proxy routes.
const (
	gptQualityUpstreamHost      = "api.hetune.top"
	gptQualityIntelligencePath  = "/api/v1/hetu/intelligence"
	gptQualityCompactQuery      = "compact=1"
	gptQualityRoundDetailPath   = "/api/v1/hetu/intelligence/round-detail"
	gptQualityBankPath          = "/api/v1/hetu/intelligence/bank"
	gptQualityArtworkPathPrefix = "/api/v1/hetu/intelligence/artworks/"
	gptQualityThumbPathPrefix   = "/api/v1/hetu/intelligence/thumbs/"

	gptQualitySnapshotTTL      = 60 * time.Second
	gptQualityRoundDetailTTL   = 5 * time.Minute
	gptQualityBankTTL          = 10 * time.Minute
	gptQualityRoundDetailLimit = 128
	gptQualityUpstreamTimeout  = 15 * time.Second
	gptQualityMaxBodyBytes     = 4 << 20

	gptQualitySnapshotUnavailable    = "Quality observation data is temporarily unavailable, please retry later"
	gptQualityRoundDetailUnavailable = "Round detail is temporarily unavailable, please retry later"
	gptQualityBankUnavailable        = "Quality question bank is temporarily unavailable, please retry later"
	gptQualityMediaUnavailable       = "Quality media is temporarily unavailable, please retry later"
)

var (
	// gptQualityUpstreamBaseURL is a variable so tests can point it at a mock.
	gptQualityUpstreamBaseURL   = "https://" + gptQualityUpstreamHost
	gptQualityHTTPClient        = &http.Client{Timeout: gptQualityUpstreamTimeout}
	gptQualityClock             = time.Now
	gptQualityRunIDPattern      = regexp.MustCompile(`^[A-Za-z0-9_-]{1,200}$`)
	gptQualityRoundTokenPattern = regexp.MustCompile(`^[A-Za-z0-9_-]{1,100}$`)
	gptQualityIDPattern         = regexp.MustCompile(`[^A-Za-z0-9_-]+`)
	gptQualityDisplayZone       = time.FixedZone("UTC+8", 8*60*60)

	gptQualitySnapshot     = &gptQualitySnapshotStore{}
	gptQualityRoundDetails = newGptQualityJSONCache(gptQualityRoundDetailTTL, gptQualityRoundDetailLimit)
	gptQualityBank         = newGptQualityJSONCache(gptQualityBankTTL, 1)

	// gptQualityGroupMappings fixes the published group order, names and the
	// upstream target each one stands for.
	gptQualityGroupMappings = []gptQualityGroupMapping{
		{upstreamID: "codex-pro", localID: "gpt-pro", name: "GPT Pro", groupID: 9},
		{upstreamID: "codex-enterprise", localID: "gpt-enterprise", name: "GPT 企业", subtitle: "Fast / UltraFast", groupID: 10},
		{upstreamID: "codex-discount", localID: "gpt-discount", name: "GPT 不降智特惠", groupID: 44},
		{upstreamID: "codex-", localID: "gpt-stable", name: "GPT 稳定", groupID: 410},
	}
	// gptQualityLocalNamesByGroupID names the group a round belongs to.
	gptQualityLocalNamesByGroupID = map[int]string{
		9:   "GPT Pro",
		10:  "GPT 企业",
		44:  "GPT 不降智特惠",
		410: "GPT 稳定",
	}

	gptQualitySanitizePattern = regexp.MustCompile(`(?i)codex-enterprise|codex-discount|codex-pro|codex-|codex|hetune|河图`)
	// gptQualitySanitizeReplacements is a last-resort scrub for upstream
	// wording that slips past the field-level remapping below.
	gptQualitySanitizeReplacements = map[string]string{
		"codex-enterprise": "gpt-enterprise",
		"codex-discount":   "gpt-discount",
		"codex-pro":        "gpt-pro",
		"codex-":           "",
		"codex":            "gpt",
		"hetune":           "",
		"河图":               "裁判",
	}

	errGptQualityNotFound = errors.New("upstream resource not found")
)

type gptQualityGroupMapping struct {
	upstreamID string
	localID    string
	name       string
	subtitle   string
	groupID    int
}

// gptQualityRunMedia holds the validated upstream source of a run's artwork and
// thumbnail; only path and query survive validation.
type gptQualityRunMedia struct {
	artwork *url.URL
	thumb   *url.URL
}

type gptQualitySnapshotStore struct {
	refreshMu sync.Mutex
	mu        sync.RWMutex
	builtAt   time.Time
	data      map[string]any
	media     map[string]gptQualityRunMedia
}

func (s *gptQualitySnapshotStore) snapshot() (map[string]any, map[string]gptQualityRunMedia, time.Time) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.data, s.media, s.builtAt
}

func (s *gptQualitySnapshotStore) freshSnapshot() map[string]any {
	data, _, builtAt := s.snapshot()
	if data == nil || gptQualityClock().Sub(builtAt) >= gptQualitySnapshotTTL {
		return nil
	}
	return data
}

func (s *gptQualitySnapshotStore) store(data map[string]any, media map[string]gptQualityRunMedia) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.data = data
	s.media = media
	s.builtAt = gptQualityClock()
}

type gptQualityJSONEntry struct {
	builtAt time.Time
	data    map[string]any
}

// gptQualityJSONCache is a small TTL cache for one JSON document per key. It
// bounds its entry count so arbitrary round tokens cannot grow it without
// limit.
type gptQualityJSONCache struct {
	ttl       time.Duration
	max       int
	refreshMu sync.Mutex
	mu        sync.RWMutex
	entries   map[string]gptQualityJSONEntry
}

func newGptQualityJSONCache(ttl time.Duration, max int) *gptQualityJSONCache {
	return &gptQualityJSONCache{ttl: ttl, max: max, entries: make(map[string]gptQualityJSONEntry)}
}

func (c *gptQualityJSONCache) fresh(key string) map[string]any {
	c.mu.RLock()
	entry, ok := c.entries[key]
	c.mu.RUnlock()
	if !ok || gptQualityClock().Sub(entry.builtAt) >= c.ttl {
		return nil
	}
	return entry.data
}

func (c *gptQualityJSONCache) stale(key string) map[string]any {
	c.mu.RLock()
	defer c.mu.RUnlock()
	return c.entries[key].data
}

func (c *gptQualityJSONCache) put(key string, data map[string]any) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if _, exists := c.entries[key]; !exists {
		for len(c.entries) >= c.max {
			oldestKey, oldestAt := "", time.Time{}
			for candidate, entry := range c.entries {
				if oldestKey == "" || entry.builtAt.Before(oldestAt) {
					oldestKey, oldestAt = candidate, entry.builtAt
				}
			}
			delete(c.entries, oldestKey)
		}
	}
	c.entries[key] = gptQualityJSONEntry{builtAt: gptQualityClock(), data: data}
}

// GetGptQuality publishes the cached compact quality feed, rebuilding it from
// the upstream feed when its TTL expired.
func GetGptQuality(c *gin.Context) {
	data, err := gptQualitySnapshotForRequest(c.Request.Context())
	if err != nil {
		common.ApiErrorStatus(c, http.StatusBadGateway, errors.New(gptQualitySnapshotUnavailable))
		return
	}
	common.ApiSuccess(c, data)
}

// GetGptQualityRoundDetail proxies the drill-down of one check round (green
// bar tile) with its Jev / candy / model-fingerprint evidence.
func GetGptQualityRoundDetail(c *gin.Context) {
	token := c.Query("token")
	if !gptQualityRoundTokenPattern.MatchString(token) {
		common.ApiErrorStatus(c, http.StatusBadRequest, errors.New("Invalid round token"))
		return
	}
	data, err := gptQualityCachedJSON(c.Request.Context(), gptQualityRoundDetails, token,
		gptQualityRoundDetailPath+"?token="+url.QueryEscape(token), gptQualitySanitizeRoundDetail)
	if err != nil {
		if errors.Is(err, errGptQualityNotFound) {
			common.ApiErrorStatus(c, http.StatusNotFound, errors.New("Round detail not found"))
			return
		}
		common.ApiErrorStatus(c, http.StatusBadGateway, errors.New(gptQualityRoundDetailUnavailable))
		return
	}
	common.ApiSuccess(c, data)
}

// GetGptQualityBank proxies the public prompt / question bank.
func GetGptQualityBank(c *gin.Context) {
	data, err := gptQualityCachedJSON(c.Request.Context(), gptQualityBank, "", gptQualityBankPath, gptQualitySanitizeBank)
	if err != nil {
		common.ApiErrorStatus(c, http.StatusBadGateway, errors.New(gptQualityBankUnavailable))
		return
	}
	common.ApiSuccess(c, data)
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

// gptQualitySnapshotForRequest returns a fresh snapshot, rebuilding it when the
// TTL expired. A failed refresh keeps serving the previous snapshot so a short
// upstream outage does not blank the page.
func gptQualitySnapshotForRequest(ctx context.Context) (map[string]any, error) {
	if data := gptQualitySnapshot.freshSnapshot(); data != nil {
		return data, nil
	}

	gptQualitySnapshot.refreshMu.Lock()
	defer gptQualitySnapshot.refreshMu.Unlock()

	// Another request may have refreshed while this one waited for the lock.
	if data := gptQualitySnapshot.freshSnapshot(); data != nil {
		return data, nil
	}

	data, err := gptQualityFetchJSON(ctx, gptQualityIntelligencePath+"?"+gptQualityCompactQuery)
	if err != nil {
		logger.LogError(ctx, common.LogText("GPT quality upstream refresh failed: %v", err))
		if stale, _, _ := gptQualitySnapshot.snapshot(); stale != nil {
			return stale, nil
		}
		return nil, err
	}

	sanitized, media := gptQualitySanitizeSnapshot(data)
	gptQualitySnapshot.store(sanitized, media)
	return sanitized, nil
}

// gptQualityCachedJSON returns the cached document for key, rebuilding it from
// the upstream path when the TTL expired. A failed refresh keeps serving the
// previous document for that key.
func gptQualityCachedJSON(ctx context.Context, cache *gptQualityJSONCache, key, upstreamPath string, sanitize func(map[string]any) map[string]any) (map[string]any, error) {
	if data := cache.fresh(key); data != nil {
		return data, nil
	}

	cache.refreshMu.Lock()
	defer cache.refreshMu.Unlock()
	if data := cache.fresh(key); data != nil {
		return data, nil
	}

	data, err := gptQualityFetchJSON(ctx, upstreamPath)
	if err != nil {
		logger.LogError(ctx, common.LogText("GPT quality upstream refresh failed: %v", err))
		if stale := cache.stale(key); stale != nil {
			return stale, nil
		}
		return nil, err
	}

	sanitized := sanitize(data)
	cache.put(key, sanitized)
	return sanitized, nil
}

func gptQualityFetchJSON(ctx context.Context, upstreamPath string) (map[string]any, error) {
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, gptQualityUpstreamBaseURL+upstreamPath, nil)
	if err != nil {
		return nil, err
	}
	request.Header.Set("Accept", "application/json")
	response, err := gptQualityHTTPClient.Do(request)
	if err != nil {
		return nil, err
	}
	defer response.Body.Close()

	if response.StatusCode == http.StatusBadRequest || response.StatusCode == http.StatusNotFound {
		return nil, fmt.Errorf("%w: upstream returned status %d", errGptQualityNotFound, response.StatusCode)
	}
	if response.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("upstream returned status %d", response.StatusCode)
	}
	body, err := io.ReadAll(io.LimitReader(response.Body, gptQualityMaxBodyBytes+1))
	if err != nil {
		return nil, err
	}
	if len(body) > gptQualityMaxBodyBytes {
		return nil, errors.New("upstream response is too large")
	}

	var envelope struct {
		Data map[string]any `json:"data"`
	}
	if err := common.Unmarshal(body, &envelope); err != nil {
		return nil, err
	}
	if envelope.Data == nil {
		return nil, errors.New("upstream response carries no data")
	}
	return envelope.Data, nil
}

// gptQualitySanitizeSnapshot republishes the compact feed in its original
// shape with our own target ids, display names, run ids and media URLs.
func gptQualitySanitizeSnapshot(data map[string]any) (map[string]any, map[string]gptQualityRunMedia) {
	out := maps.Clone(data)
	if config, ok := out["config"].(map[string]any); ok {
		config = maps.Clone(config)
		delete(config, "judge_display_name")
		out["config"] = config
	}
	out["is_admin"] = false

	var upstreamTargets []any
	if targets, ok := data["targets"].([]any); ok {
		upstreamTargets = targets
	}
	targets := make([]any, 0, len(gptQualityGroupMappings))
	for _, mapping := range gptQualityGroupMappings {
		for _, item := range upstreamTargets {
			target, ok := item.(map[string]any)
			if !ok || gptQualityString(target["id"]) != mapping.upstreamID {
				continue
			}
			targets = append(targets, gptQualityLocalTarget(target, mapping))
			break
		}
	}
	out["targets"] = targets

	media := make(map[string]gptQualityRunMedia)
	results := make([]any, 0)
	if upstreamResults, ok := data["results"].([]any); ok {
		usedIDs := make(map[string]bool, len(upstreamResults))
		for _, item := range upstreamResults {
			result, ok := item.(map[string]any)
			if !ok {
				continue
			}
			mapping, ok := gptQualityMappingForUpstreamID(gptQualityString(result["target_id"]))
			if !ok {
				continue
			}
			local, runMedia := gptQualityLocalResult(result, mapping, usedIDs)
			if runMedia.artwork != nil || runMedia.thumb != nil {
				media[gptQualityString(local["id"])] = runMedia
			}
			results = append(results, local)
		}
	}
	out["results"] = results

	active := make([]any, 0)
	if upstreamActive, ok := data["active_target_ids"].([]any); ok {
		for _, item := range upstreamActive {
			if mapping, ok := gptQualityMappingForUpstreamID(gptQualityString(item)); ok {
				active = append(active, mapping.localID)
			}
		}
	}
	out["active_target_ids"] = active

	return gptQualityScrubValue(out).(map[string]any), media
}

func gptQualityLocalTarget(target map[string]any, mapping gptQualityGroupMapping) map[string]any {
	local := maps.Clone(target)
	local["id"] = mapping.localID
	local["display_name"] = mapping.name
	local["subtitle"] = mapping.subtitle
	if sync, ok := target["upstream_sync"].(map[string]any); ok {
		sanitizedSync := maps.Clone(sync)
		delete(sanitizedSync, "group_id")
		sanitizedSync["group_name"] = mapping.name
		local["upstream_sync"] = sanitizedSync
	}
	return local
}

func gptQualityLocalResult(result map[string]any, mapping gptQualityGroupMapping, usedIDs map[string]bool) (map[string]any, gptQualityRunMedia) {
	local := maps.Clone(result)
	localID := gptQualityLocalResultID(result, mapping)
	for suffix := 2; usedIDs[localID]; suffix++ {
		localID = gptQualityLocalResultID(result, mapping) + "-" + strconv.Itoa(suffix)
	}
	usedIDs[localID] = true
	local["id"] = localID
	local["target_id"] = mapping.localID

	runMedia := gptQualityRunMedia{
		artwork: gptQualityMediaSource(gptQualityString(result["artwork_url"]), gptQualityArtworkPathPrefix),
		thumb:   gptQualityMediaSource(gptQualityString(result["thumb_url"]), gptQualityThumbPathPrefix),
	}
	local["artwork_url"] = ""
	local["thumb_url"] = ""
	if runMedia.artwork != nil {
		local["artwork_url"] = "/api/quality/gpt/runs/" + localID + "/artwork"
	}
	if runMedia.thumb != nil {
		local["thumb_url"] = "/api/quality/gpt/runs/" + localID + "/thumb"
	}
	return local, runMedia
}

// gptQualityLocalResultID builds our own run id from the slot label and the
// benchmark, e.g. gpt-pro_20261229_1600_pelican.
func gptQualityLocalResultID(result map[string]any, mapping gptQualityGroupMapping) string {
	parts := []string{mapping.localID}
	if parsed, err := time.Parse("2006-01-02 15:04", strings.TrimSpace(gptQualityString(result["slot_key"]))); err == nil {
		parts = append(parts, parsed.Format("20060102_1504"))
	} else if parsed, err := time.Parse(time.RFC3339, strings.TrimSpace(gptQualityString(result["slot_at"]))); err == nil {
		parts = append(parts, parsed.In(gptQualityDisplayZone).Format("20060102_1504"))
	}
	if benchmark := strings.Trim(gptQualityIDPattern.ReplaceAllString(strings.TrimSpace(gptQualityString(result["benchmark"])), "_"), "_"); benchmark != "" {
		parts = append(parts, benchmark)
	}
	return strings.Join(parts, "_")
}

func gptQualitySanitizeRoundDetail(data map[string]any) map[string]any {
	if groupID, ok := data["group_id"].(float64); ok {
		if name, found := gptQualityLocalNamesByGroupID[int(groupID)]; found {
			data["group_name"] = name
		} else {
			delete(data, "group_name")
		}
	}
	return gptQualityScrubValue(data).(map[string]any)
}

func gptQualitySanitizeBank(data map[string]any) map[string]any {
	out := make(map[string]any, 2)
	for _, key := range []string{"pelican_prompt", "candy_bank"} {
		if value, ok := data[key]; ok {
			out[key] = value
		}
	}
	return gptQualityScrubValue(out).(map[string]any)
}

// gptQualityScrubValue walks a decoded upstream document and rewrites any
// remaining upstream wording in string values, so a future upstream field
// cannot leak the upstream identity into a public response.
func gptQualityScrubValue(value any) any {
	switch typed := value.(type) {
	case map[string]any:
		for key, item := range typed {
			// Internal judge identity (upstream display name and judge build
			// version) is never republished, wherever a future upstream field
			// would place it.
			if strings.EqualFold(key, "judge_display_name") || strings.EqualFold(key, "judge_version") {
				delete(typed, key)
				continue
			}
			typed[key] = gptQualityScrubValue(item)
		}
		return typed
	case []any:
		for i := range typed {
			typed[i] = gptQualityScrubValue(typed[i])
		}
		return typed
	case string:
		if !gptQualitySanitizePattern.MatchString(typed) {
			return typed
		}
		return gptQualitySanitizePattern.ReplaceAllStringFunc(typed, func(match string) string {
			return gptQualitySanitizeReplacements[strings.ToLower(match)]
		})
	}
	return value
}

func gptQualityMappingForUpstreamID(upstreamID string) (gptQualityGroupMapping, bool) {
	for _, mapping := range gptQualityGroupMappings {
		if mapping.upstreamID == upstreamID {
			return mapping, true
		}
	}
	return gptQualityGroupMapping{}, false
}

func gptQualityString(value any) string {
	text, _ := value.(string)
	return text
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

	_, media, _ := gptQualitySnapshot.snapshot()
	if media == nil {
		// Media may be requested before the list call populated the cache.
		if _, err := gptQualitySnapshotForRequest(c.Request.Context()); err != nil {
			common.ApiErrorStatus(c, http.StatusNotFound, errors.New("run not found"))
			return
		}
		_, media, _ = gptQualitySnapshot.snapshot()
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
		common.ApiErrorStatus(c, http.StatusBadGateway, errors.New(gptQualityMediaUnavailable))
		return
	}
	request, err := http.NewRequestWithContext(c.Request.Context(), http.MethodGet, (&url.URL{
		Scheme:   base.Scheme,
		Host:     base.Host,
		Path:     source.Path,
		RawQuery: source.RawQuery,
	}).String(), nil)
	if err != nil {
		common.ApiErrorStatus(c, http.StatusBadGateway, errors.New(gptQualityMediaUnavailable))
		return
	}

	response, err := gptQualityHTTPClient.Do(request)
	if err != nil {
		common.ApiErrorStatus(c, http.StatusBadGateway, errors.New(gptQualityMediaUnavailable))
		return
	}
	defer response.Body.Close()

	if response.StatusCode == http.StatusNotFound {
		common.ApiErrorStatus(c, http.StatusNotFound, errors.New("run not found"))
		return
	}
	if response.StatusCode != http.StatusOK {
		common.ApiErrorStatus(c, http.StatusBadGateway, errors.New(gptQualityMediaUnavailable))
		return
	}

	body, err := io.ReadAll(io.LimitReader(response.Body, gptQualityMaxBodyBytes+1))
	if err != nil || len(body) > gptQualityMaxBodyBytes {
		common.ApiErrorStatus(c, http.StatusBadGateway, errors.New(gptQualityMediaUnavailable))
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
