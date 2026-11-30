package model

import (
	"time"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

// PerfMetric stores aggregated relay performance metrics for the model square.
type PerfMetric struct {
	Id             int    `json:"id" gorm:"primaryKey"`
	ModelName      string `json:"model_name" gorm:"size:128;uniqueIndex:idx_perf_model_group_bucket,priority:1"`
	Group          string `json:"group" gorm:"column:group;size:64;uniqueIndex:idx_perf_model_group_bucket,priority:2"`
	BucketTs       int64  `json:"bucket_ts" gorm:"uniqueIndex:idx_perf_model_group_bucket,priority:3;index:idx_perf_bucket_ts"`
	RequestCount   int64  `json:"-" gorm:"default:0"`
	SuccessCount   int64  `json:"-" gorm:"default:0"`
	TotalLatencyMs int64  `json:"-" gorm:"default:0"`
	TtftSumMs      int64  `json:"-" gorm:"default:0"`
	TtftCount      int64  `json:"-" gorm:"default:0"`
	OutputTokens   int64  `json:"-" gorm:"default:0"`
	GenerationMs   int64  `json:"-" gorm:"default:0"`
	// PromptTokens is the total input of the sampled requests, cache reads
	// included, and CacheReadTokens the part served from cache. Both feed the
	// model square's cache rate; a provider that reports no cache keeps them 0.
	PromptTokens    int64 `json:"-" gorm:"default:0"`
	CacheReadTokens int64 `json:"-" gorm:"default:0"`
	CacheReqCount   int64 `json:"-" gorm:"default:0"`
	CacheHitCount   int64 `json:"-" gorm:"default:0"`
}

func (PerfMetric) TableName() string {
	return "perf_metrics"
}

func UpsertPerfMetric(metric *PerfMetric) error {
	if metric == nil || metric.RequestCount == 0 {
		return nil
	}
	return DB.Clauses(clause.OnConflict{
		Columns: []clause.Column{
			{Name: "model_name"},
			{Name: "group"},
			{Name: "bucket_ts"},
		},
		DoUpdates: clause.Assignments(map[string]any{
			"request_count":     gorm.Expr("perf_metrics.request_count + ?", metric.RequestCount),
			"success_count":     gorm.Expr("perf_metrics.success_count + ?", metric.SuccessCount),
			"total_latency_ms":  gorm.Expr("perf_metrics.total_latency_ms + ?", metric.TotalLatencyMs),
			"ttft_sum_ms":       gorm.Expr("perf_metrics.ttft_sum_ms + ?", metric.TtftSumMs),
			"ttft_count":        gorm.Expr("perf_metrics.ttft_count + ?", metric.TtftCount),
			"output_tokens":     gorm.Expr("perf_metrics.output_tokens + ?", metric.OutputTokens),
			"generation_ms":     gorm.Expr("perf_metrics.generation_ms + ?", metric.GenerationMs),
			"prompt_tokens":     gorm.Expr("perf_metrics.prompt_tokens + ?", metric.PromptTokens),
			"cache_read_tokens": gorm.Expr("perf_metrics.cache_read_tokens + ?", metric.CacheReadTokens),
			"cache_req_count":   gorm.Expr("perf_metrics.cache_req_count + ?", metric.CacheReqCount),
			"cache_hit_count":   gorm.Expr("perf_metrics.cache_hit_count + ?", metric.CacheHitCount),
		}),
	}).Create(metric).Error
}

func GetPerfMetrics(modelName string, group string, startTs int64, endTs int64) ([]PerfMetric, error) {
	var metrics []PerfMetric
	query := DB.Model(&PerfMetric{}).
		Where("model_name = ? AND bucket_ts >= ? AND bucket_ts <= ?", modelName, startTs, endTs)
	if group != "" {
		query = query.Where(commonGroupCol+" = ?", group)
	}
	err := query.Order("bucket_ts ASC").Find(&metrics).Error
	return metrics, err
}

type PerfMetricSummary struct {
	ModelName      string `json:"model_name"`
	RequestCount   int64  `json:"request_count"`
	SuccessCount   int64  `json:"success_count"`
	TotalLatencyMs int64  `json:"total_latency_ms"`
	OutputTokens   int64  `json:"output_tokens"`
	GenerationMs   int64  `json:"generation_ms"`
}

type PerfMetricSummaryBucket struct {
	ModelName       string `json:"model_name"`
	BucketTs        int64  `json:"bucket_ts"`
	RequestCount    int64  `json:"request_count"`
	SuccessCount    int64  `json:"success_count"`
	TotalLatencyMs  int64  `json:"total_latency_ms"`
	TtftSumMs       int64  `json:"ttft_sum_ms"`
	TtftCount       int64  `json:"ttft_count"`
	OutputTokens    int64  `json:"output_tokens"`
	GenerationMs    int64  `json:"generation_ms"`
	PromptTokens    int64  `json:"prompt_tokens"`
	CacheReadTokens int64  `json:"cache_read_tokens"`
	CacheReqCount   int64  `json:"cache_req_count"`
	CacheHitCount   int64  `json:"cache_hit_count"`
}

func GetPerfMetricsSummaryAll(startTs int64, endTs int64, groups []string) ([]PerfMetricSummary, error) {
	var summaries []PerfMetricSummary
	query := DB.Model(&PerfMetric{}).
		Select("model_name, SUM(request_count) as request_count, SUM(success_count) as success_count, SUM(total_latency_ms) as total_latency_ms, SUM(output_tokens) as output_tokens, SUM(generation_ms) as generation_ms").
		Where("bucket_ts >= ? AND bucket_ts <= ?", startTs, endTs)
	if groups != nil {
		if len(groups) == 0 {
			return summaries, nil
		}
		query = query.Where(commonGroupCol+" IN ?", groups)
	}
	err := query.
		Group("model_name").
		Having("SUM(request_count) > 0").
		Find(&summaries).Error
	return summaries, err
}

func GetPerfMetricsSummaryBucketsAll(startTs int64, endTs int64, groups []string) ([]PerfMetricSummaryBucket, error) {
	var summaries []PerfMetricSummaryBucket
	query := DB.Model(&PerfMetric{}).
		Select("model_name, bucket_ts, SUM(request_count) as request_count, SUM(success_count) as success_count, SUM(total_latency_ms) as total_latency_ms, SUM(ttft_sum_ms) as ttft_sum_ms, SUM(ttft_count) as ttft_count, SUM(output_tokens) as output_tokens, SUM(generation_ms) as generation_ms, SUM(prompt_tokens) as prompt_tokens, SUM(cache_read_tokens) as cache_read_tokens, SUM(cache_req_count) as cache_req_count, SUM(cache_hit_count) as cache_hit_count").
		Where("bucket_ts >= ? AND bucket_ts <= ?", startTs, endTs)
	if groups != nil {
		if len(groups) == 0 {
			return summaries, nil
		}
		query = query.Where(commonGroupCol+" IN ?", groups)
	}
	err := query.
		Group("model_name, bucket_ts").
		Having("SUM(request_count) > 0").
		Order("bucket_ts ASC").
		Find(&summaries).Error
	return summaries, err
}

// GetRecentPerfMetricSuccessBuckets reads the latest nonempty hours within
// the supplied history window, independently of the summary's reporting window.
func GetRecentPerfMetricSuccessBuckets(modelName string, startTs int64, endTs int64, groups []string, limit int) ([]PerfMetricSummaryBucket, error) {
	if modelName == "" || limit <= 0 || (groups != nil && len(groups) == 0) {
		return nil, nil
	}
	const hourBucket = "bucket_ts - (bucket_ts % 3600)"
	query := DB.Model(&PerfMetric{}).
		Select("model_name, "+hourBucket+" AS bucket_ts, SUM(request_count) AS request_count, SUM(success_count) AS success_count").
		Where("model_name = ? AND bucket_ts >= ? AND bucket_ts <= ? AND request_count > 0", modelName, startTs, endTs)
	if groups != nil {
		query = query.Where(commonGroupCol+" IN ?", groups)
	}
	var buckets []PerfMetricSummaryBucket
	err := query.Group("model_name, " + hourBucket).
		Order("bucket_ts DESC").Limit(limit).Find(&buckets).Error
	return buckets, err
}

func DeletePerfMetricsBefore(cutoffTs int64) error {
	if cutoffTs <= 0 {
		return nil
	}
	return DB.Where("bucket_ts < ?", cutoffTs).Delete(&PerfMetric{}).Error
}

func PerfMetricStartTime(hours int) int64 {
	if hours <= 0 {
		hours = 24
	}
	return time.Now().Add(-time.Duration(hours) * time.Hour).Unix()
}

// PerfCacheUserMetric keeps per-user token sums for the cache rate: the model
// square aggregates hit rates per user first and then takes the median, so a
// few cold-start users cannot drag the published figure down.
type PerfCacheUserMetric struct {
	Id              int    `json:"id" gorm:"primaryKey"`
	ModelName       string `json:"model_name" gorm:"size:128;uniqueIndex:idx_perf_cache_user,priority:1"`
	Group           string `json:"group" gorm:"column:group;size:64;uniqueIndex:idx_perf_cache_user,priority:2"`
	BucketTs        int64  `json:"bucket_ts" gorm:"uniqueIndex:idx_perf_cache_user,priority:3;index:idx_perf_cache_user_ts"`
	UserId          int    `json:"user_id" gorm:"uniqueIndex:idx_perf_cache_user,priority:4"`
	PromptTokens    int64  `json:"-" gorm:"default:0"`
	CacheReadTokens int64  `json:"-" gorm:"default:0"`
	RequestCount    int64  `json:"-" gorm:"default:0"`
}

func (PerfCacheUserMetric) TableName() string {
	return "perf_cache_user_metrics"
}

func UpsertPerfCacheUserMetric(metric *PerfCacheUserMetric) error {
	if metric == nil || metric.RequestCount == 0 {
		return nil
	}
	return DB.Clauses(clause.OnConflict{
		Columns: []clause.Column{
			{Name: "model_name"},
			{Name: "group"},
			{Name: "bucket_ts"},
			{Name: "user_id"},
		},
		DoUpdates: clause.Assignments(map[string]any{
			"prompt_tokens":     gorm.Expr("perf_cache_user_metrics.prompt_tokens + ?", metric.PromptTokens),
			"cache_read_tokens": gorm.Expr("perf_cache_user_metrics.cache_read_tokens + ?", metric.CacheReadTokens),
			"request_count":     gorm.Expr("perf_cache_user_metrics.request_count + ?", metric.RequestCount),
		}),
	}).Create(metric).Error
}

// PerfCacheUserRate is one user's token-weighted cache accounting inside a
// query window, already summed over the hour buckets.
type PerfCacheUserRate struct {
	ModelName       string
	Group           string
	UserId          int
	PromptTokens    int64
	CacheReadTokens int64
	RequestCount    int64
}

func GetPerfCacheUserRates(modelName string, startTs int64, endTs int64, groups []string) ([]PerfCacheUserRate, error) {
	var rates []PerfCacheUserRate
	query := DB.Model(&PerfCacheUserMetric{}).
		Select("model_name, "+commonGroupCol+" as \"group\", user_id, SUM(prompt_tokens) as prompt_tokens, SUM(cache_read_tokens) as cache_read_tokens, SUM(request_count) as request_count").
		Where("model_name = ? AND bucket_ts >= ? AND bucket_ts <= ?", modelName, startTs, endTs)
	if groups != nil {
		if len(groups) == 0 {
			return rates, nil
		}
		query = query.Where(commonGroupCol+" IN ?", groups)
	}
	err := query.
		Group("model_name, " + commonGroupCol + ", user_id").
		Having("SUM(request_count) > 0").
		Find(&rates).Error
	return rates, err
}

// GetPerfCacheUserRatesAll is GetPerfCacheUserRates without the model filter;
// the summary endpoint derives every model's figure from this one query.
func GetPerfCacheUserRatesAll(startTs int64, endTs int64, groups []string) ([]PerfCacheUserRate, error) {
	var rates []PerfCacheUserRate
	query := DB.Model(&PerfCacheUserMetric{}).
		Select("model_name, "+commonGroupCol+" as \"group\", user_id, SUM(prompt_tokens) as prompt_tokens, SUM(cache_read_tokens) as cache_read_tokens, SUM(request_count) as request_count").
		Where("bucket_ts >= ? AND bucket_ts <= ?", startTs, endTs)
	if groups != nil {
		if len(groups) == 0 {
			return rates, nil
		}
		query = query.Where(commonGroupCol+" IN ?", groups)
	}
	err := query.
		Group("model_name, " + commonGroupCol + ", user_id").
		Having("SUM(request_count) > 0").
		Find(&rates).Error
	return rates, err
}

func DeletePerfCacheUserMetricsBefore(cutoffTs int64) error {
	if cutoffTs <= 0 {
		return nil
	}
	return DB.Where("bucket_ts < ?", cutoffTs).Delete(&PerfCacheUserMetric{}).Error
}
