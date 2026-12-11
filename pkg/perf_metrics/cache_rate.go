package perfmetrics

import (
	"math"
	"slices"
	"sync"
	"sync/atomic"

	"github.com/QuantumNous/new-api/model"
)

// A user needs at least this many requests and input tokens in the window
// before their own hit rate counts towards a published figure: one or two
// requests cannot tell a cold conversation apart from an upstream that never
// caches.
//
// cacheRateMinPromptPerRequest additionally drops users whose average request
// carries almost no input. Prefix caching only pays off on a long, reused
// prefix — a 40-token chat turn has nothing to reuse and reads back ~0% no
// matter how well the upstream caches. Measured over every qualifying user in
// this deployment (2,358 hour buckets, 2026-11-30 .. 2026-12-11): users under
// 256 prompt tokens per request have a 1% median hit rate, and including them
// as voters reported 0.9-1.9% for models that otherwise run above 85%. 1024 is
// the smallest prefix major providers cache, so below it a 0% read is the
// request's own shape, not a verdict on the upstream.
const (
	cacheRateMinRequests         = 5
	cacheRateMinPromptTokens     = 20000
	cacheRateMinPromptPerRequest = 1024
)

// userCacheKey is one user's share of an hour bucket. Keeping the bucket here,
// rather than summing straight into the current hour, lets the flush drain only
// completed buckets exactly like the latency buckets above it.
type userCacheKey struct {
	model    string
	group    string
	bucketTs int64
	userId   int
}

type userCacheBucket struct {
	promptTokens    atomic.Int64
	cacheReadTokens atomic.Int64
	requestCount    atomic.Int64
}

var hotUserBuckets sync.Map

func addUserCacheSample(key bucketKey, sample Sample) {
	actual, _ := hotUserBuckets.LoadOrStore(userCacheKey{
		model:    key.model,
		group:    key.group,
		bucketTs: key.bucketTs,
		userId:   sample.UserId,
	}, &userCacheBucket{})
	bucket := actual.(*userCacheBucket)
	bucket.promptTokens.Add(sample.PromptTokens)
	bucket.cacheReadTokens.Add(sample.CacheReadTokens)
	bucket.requestCount.Add(1)
}

// drainCompletedUserCacheBuckets empties every bucket older than the current
// hour. A flush that fails to persist may add the drained counters back, which
// recreates that bucket for the next attempt.
func drainCompletedUserCacheBuckets(currentBucket int64) []*model.PerfCacheUserMetric {
	var drained []*model.PerfCacheUserMetric
	hotUserBuckets.Range(func(key, value any) bool {
		k := key.(userCacheKey)
		if k.bucketTs >= currentBucket {
			return true
		}
		bucket := value.(*userCacheBucket)
		promptTokens := bucket.promptTokens.Swap(0)
		cacheReadTokens := bucket.cacheReadTokens.Swap(0)
		requestCount := bucket.requestCount.Swap(0)
		if requestCount == 0 {
			if k.bucketTs < bucketStart(currentBucket-24*3600) {
				hotUserBuckets.Delete(key)
			}
			return true
		}
		drained = append(drained, &model.PerfCacheUserMetric{
			ModelName:       k.model,
			Group:           k.group,
			BucketTs:        k.bucketTs,
			UserId:          k.userId,
			PromptTokens:    promptTokens,
			CacheReadTokens: cacheReadTokens,
			RequestCount:    requestCount,
		})
		return true
	})
	return drained
}

func addUserCacheCounters(metric *model.PerfCacheUserMetric) {
	if metric == nil || metric.RequestCount == 0 {
		return
	}
	actual, _ := hotUserBuckets.LoadOrStore(userCacheKey{
		model:    metric.ModelName,
		group:    metric.Group,
		bucketTs: metric.BucketTs,
		userId:   metric.UserId,
	}, &userCacheBucket{})
	bucket := actual.(*userCacheBucket)
	bucket.promptTokens.Add(metric.PromptTokens)
	bucket.cacheReadTokens.Add(metric.CacheReadTokens)
	bucket.requestCount.Add(metric.RequestCount)
}

// userCacheSums is one user's token accounting inside the query window.
type userCacheSums struct {
	promptTokens    int64
	cacheReadTokens int64
	requestCount    int64
}

// medianCacheRate turns per-user token sums into a published figure: every user
// first gets their own token-weighted hit rate, users below the sample
// thresholds are dropped, and the remaining rates reduce to the median.
// Averaging them instead would let a handful of users who always send fresh
// context pull the number down for everybody.
//
// Known stays false when nothing qualifies or when no user ever saw a cache
// hit, so the UI shows an em dash rather than a fabricated 0% for an upstream
// that does not report cache accounting at all.
func medianCacheRate(users []userCacheSums) CacheRate {
	rates := make([]float64, 0, len(users))
	var requests int64
	var cacheRead int64
	for _, user := range users {
		cacheRead += user.cacheReadTokens
		if user.requestCount < cacheRateMinRequests || user.promptTokens < cacheRateMinPromptTokens {
			continue
		}
		if user.promptTokens/user.requestCount < cacheRateMinPromptPerRequest {
			continue
		}
		rates = append(rates, float64(user.cacheReadTokens)/float64(user.promptTokens))
		requests += user.requestCount
	}
	if len(rates) == 0 || cacheRead == 0 {
		return CacheRate{}
	}
	slices.Sort(rates)
	middle := len(rates) / 2
	median := rates[middle]
	if len(rates)%2 == 0 {
		median = (rates[middle-1] + rates[middle]) / 2
	}
	return CacheRate{
		Rate:     math.Round(median*10000) / 10000,
		Users:    int64(len(rates)),
		Requests: requests,
		Known:    true,
	}
}

func groupUserCacheSums(rows []model.PerfCacheUserRate, modelName string, group string) []userCacheSums {
	sums := make([]userCacheSums, 0, len(rows))
	for _, row := range rows {
		if modelName != "" && row.ModelName != modelName {
			continue
		}
		if group != "" && row.Group != group {
			continue
		}
		sums = append(sums, userCacheSums{
			promptTokens:    row.PromptTokens,
			cacheReadTokens: row.CacheReadTokens,
			requestCount:    row.RequestCount,
		})
	}
	return sums
}

// applyQueryCacheRates fills the model summary and every group with the
// per-user median cache rate. The summary counts only users from groups that
// feed it, mirroring how latency and success rate scope their aggregates.
func applyQueryCacheRates(result *QueryResult, rows []model.PerfCacheUserRate, modelName string, summaryGroups map[string]struct{}) {
	for i := range result.Groups {
		result.Groups[i].Cache = medianCacheRate(groupUserCacheSums(rows, modelName, result.Groups[i].Group))
	}
	summaryRows := rows
	if summaryGroups != nil {
		summaryRows = make([]model.PerfCacheUserRate, 0, len(rows))
		for _, row := range rows {
			if _, ok := summaryGroups[row.Group]; ok {
				summaryRows = append(summaryRows, row)
			}
		}
	}
	if result.Summary != nil {
		result.Summary.Cache = medianCacheRate(groupUserCacheSums(summaryRows, modelName, ""))
	}
}
