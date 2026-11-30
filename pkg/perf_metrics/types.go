package perfmetrics

import "sync/atomic"

type Store interface {
	Record(sample Sample)
	Query(params QueryParams) (QueryResult, error)
}

type Sample struct {
	Model        string
	Group        string
	UserId       int
	LatencyMs    int64
	TtftMs       int64
	HasTtft      bool
	Success      bool
	OutputTokens int64
	GenerationMs int64
	// PromptTokens is the request's total input with cache reads included, and
	// CacheReadTokens the part served from cache. Both stay 0 when the sample
	// carries no usage, which keeps it out of the cache rate.
	PromptTokens    int64
	CacheReadTokens int64
}

type QueryParams struct {
	Model string
	Group string
	Hours int
	// AllowedGroups restricts both the per-group results and the model summary;
	// nil allows every group.
	AllowedGroups []string
	// SummaryGroups restricts only the model summary and its series; nil falls
	// back to AllowedGroups so existing callers keep their behaviour. Groups
	// outside this set still appear in Groups, which is what makes a per-group
	// breakdown possible while the overall figure ignores them.
	SummaryGroups []string
}

// CacheRate is the published cache hit rate of a model or of one group. The
// rate is the median of per-user token-weighted hit rates, so a few
// cold-start users cannot drag the figure; Known=false means there is no
// qualifying data and the UI shows an em dash instead of a zero.
type CacheRate struct {
	Rate     float64 `json:"rate"`
	Users    int64   `json:"users"`
	Requests int64   `json:"requests"`
	Known    bool    `json:"known"`
}

// Summary is the request-weighted aggregate over every bucket in the window.
type Summary struct {
	AvgLatencyMs int64     `json:"avg_latency_ms"`
	AvgTtftMs    int64     `json:"avg_ttft_ms"`
	SuccessRate  float64   `json:"success_rate"`
	AvgTps       float64   `json:"avg_tps"`
	Cache        CacheRate `json:"cache"`
}

type BucketPoint struct {
	Ts           int64   `json:"ts"`
	AvgTtftMs    int64   `json:"avg_ttft_ms"`
	AvgLatencyMs int64   `json:"avg_latency_ms"`
	SuccessRate  float64 `json:"success_rate"`
	AvgTps       float64 `json:"avg_tps"`
}

type GroupResult struct {
	Group        string        `json:"group"`
	AvgTtftMs    int64         `json:"avg_ttft_ms"`
	AvgLatencyMs int64         `json:"avg_latency_ms"`
	SuccessRate  float64       `json:"success_rate"`
	AvgTps       float64       `json:"avg_tps"`
	Cache        CacheRate     `json:"cache"`
	Series       []BucketPoint `json:"series"`
}

type QueryResult struct {
	ModelName    string        `json:"model_name"`
	SeriesSchema string        `json:"series_schema"`
	Summary      *Summary      `json:"summary"`
	Series       []BucketPoint `json:"series"`
	WindowStart  int64         `json:"window_start"`
	WindowEnd    int64         `json:"window_end"`
	Groups       []GroupResult `json:"groups"`
}

type SuccessRatePoint struct {
	Ts          int64   `json:"ts"`
	SuccessRate float64 `json:"success_rate"`
}

type ModelSummary struct {
	ModelName           string             `json:"model_name"`
	AvgLatencyMs        int64              `json:"avg_latency_ms"`
	AvgTtftMs           int64              `json:"avg_ttft_ms"`
	SuccessRate         float64            `json:"success_rate"`
	AvgTps              float64            `json:"avg_tps"`
	Cache               CacheRate          `json:"cache"`
	RecentSuccessSeries []SuccessRatePoint `json:"recent_success_series,omitempty"`
	RequestCount        int64              `json:"-"`
}

type SummaryAllResult struct {
	Summary     *Summary       `json:"summary"`
	WindowStart int64          `json:"window_start"`
	WindowEnd   int64          `json:"window_end"`
	Models      []ModelSummary `json:"models"`
	// RecentSuccessSeries contains up to 24 nonempty hours from the last 7 days,
	// including requested models with no traffic in the summary window.
	RecentSuccessSeries map[string][]SuccessRatePoint `json:"recent_success_series,omitempty"`
}

type bucketKey struct {
	model    string
	group    string
	bucketTs int64
}

type counters struct {
	requestCount   int64
	successCount   int64
	totalLatencyMs int64
	ttftSumMs      int64
	ttftCount      int64
	outputTokens   int64
	generationMs   int64
	promptTokens   int64
	cacheRead      int64
	cacheReqCount  int64
	cacheHitCount  int64
}

type atomicBucket struct {
	requestCount   atomic.Int64
	successCount   atomic.Int64
	totalLatencyMs atomic.Int64
	ttftSumMs      atomic.Int64
	ttftCount      atomic.Int64
	outputTokens   atomic.Int64
	generationMs   atomic.Int64
	promptTokens   atomic.Int64
	cacheRead      atomic.Int64
	cacheReqCount  atomic.Int64
	cacheHitCount  atomic.Int64
}

func (b *atomicBucket) add(sample Sample) {
	b.requestCount.Add(1)
	if sample.Success {
		b.successCount.Add(1)
	}
	if sample.LatencyMs > 0 {
		b.totalLatencyMs.Add(sample.LatencyMs)
	}
	if sample.HasTtft && sample.TtftMs >= 0 {
		b.ttftSumMs.Add(sample.TtftMs)
		b.ttftCount.Add(1)
	}
	if sample.OutputTokens > 0 && sample.GenerationMs > 0 {
		b.outputTokens.Add(sample.OutputTokens)
		b.generationMs.Add(sample.GenerationMs)
	}
	if sample.PromptTokens > 0 {
		b.promptTokens.Add(sample.PromptTokens)
		b.cacheRead.Add(sample.CacheReadTokens)
		b.cacheReqCount.Add(1)
		if sample.CacheReadTokens > 0 {
			b.cacheHitCount.Add(1)
		}
	}
}

func (b *atomicBucket) snapshot() counters {
	return counters{
		requestCount:   b.requestCount.Load(),
		successCount:   b.successCount.Load(),
		totalLatencyMs: b.totalLatencyMs.Load(),
		ttftSumMs:      b.ttftSumMs.Load(),
		ttftCount:      b.ttftCount.Load(),
		outputTokens:   b.outputTokens.Load(),
		generationMs:   b.generationMs.Load(),
		promptTokens:   b.promptTokens.Load(),
		cacheRead:      b.cacheRead.Load(),
		cacheReqCount:  b.cacheReqCount.Load(),
		cacheHitCount:  b.cacheHitCount.Load(),
	}
}

func (b *atomicBucket) drain() counters {
	return counters{
		requestCount:   b.requestCount.Swap(0),
		successCount:   b.successCount.Swap(0),
		totalLatencyMs: b.totalLatencyMs.Swap(0),
		ttftSumMs:      b.ttftSumMs.Swap(0),
		ttftCount:      b.ttftCount.Swap(0),
		outputTokens:   b.outputTokens.Swap(0),
		generationMs:   b.generationMs.Swap(0),
		promptTokens:   b.promptTokens.Swap(0),
		cacheRead:      b.cacheRead.Swap(0),
		cacheReqCount:  b.cacheReqCount.Swap(0),
		cacheHitCount:  b.cacheHitCount.Swap(0),
	}
}

func (b *atomicBucket) addCounters(c counters) {
	if c.requestCount != 0 {
		b.requestCount.Add(c.requestCount)
	}
	if c.successCount != 0 {
		b.successCount.Add(c.successCount)
	}
	if c.totalLatencyMs != 0 {
		b.totalLatencyMs.Add(c.totalLatencyMs)
	}
	if c.ttftSumMs != 0 {
		b.ttftSumMs.Add(c.ttftSumMs)
	}
	if c.ttftCount != 0 {
		b.ttftCount.Add(c.ttftCount)
	}
	if c.outputTokens != 0 {
		b.outputTokens.Add(c.outputTokens)
	}
	if c.generationMs != 0 {
		b.generationMs.Add(c.generationMs)
	}
	if c.promptTokens != 0 {
		b.promptTokens.Add(c.promptTokens)
	}
	if c.cacheRead != 0 {
		b.cacheRead.Add(c.cacheRead)
	}
	if c.cacheReqCount != 0 {
		b.cacheReqCount.Add(c.cacheReqCount)
	}
	if c.cacheHitCount != 0 {
		b.cacheHitCount.Add(c.cacheHitCount)
	}
}
