package service

import (
	"context"
	"errors"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/logger"
	"github.com/QuantumNous/new-api/model"

	"github.com/bytedance/gopkg/util/gopool"
)

const (
	modelRatingSyncInterval  = 24 * time.Hour
	gachaCardCleanupInterval = 10 * time.Minute
)

// errAAApiKeyMissing 表示尚未配置 Artificial Analysis API Key。
var errAAApiKeyMissing = errors.New("artificial analysis api key is not configured")

var (
	gachaTaskOnce    sync.Once
	gachaTaskRunning atomic.Bool
	gachaLastSyncAt  atomic.Int64
	gachaSyncCount   atomic.Int64

	aaLastSyncAt atomic.Int64
	aaSyncCount  atomic.Int64
	aaSyncError  atomic.Value
)

// StartGachaTasks 启动抽卡相关后台任务（模型评分同步）。
// 抽卡权益是订阅，过期清理沿用订阅的 ExpireDueSubscriptions 定时任务。
func StartGachaTasks() {
	gachaTaskOnce.Do(func() {
		if !common.IsMasterNode {
			return
		}
		gopool.Go(func() {
			ctx := context.Background()
			logger.LogInfo(ctx, "gacha tasks started")
			syncTicker := time.NewTicker(modelRatingSyncInterval)
			defer syncTicker.Stop()
			runGachaRatingSyncOnce(ctx)
			runAARatingSyncOnce(ctx)
			for {
				select {
				case <-syncTicker.C:
					runGachaRatingSyncOnce(ctx)
					runAARatingSyncOnce(ctx)
				case <-ctx.Done():
					return
				}
			}
		})
	})
}

func runGachaRatingSyncOnce(ctx context.Context) {
	if !gachaTaskRunning.CompareAndSwap(false, true) {
		return
	}
	defer gachaTaskRunning.Store(false)
	scores, err := model.FetchDeepSweLeaderboard()
	if err != nil {
		logger.LogWarn(ctx, "deepswe sync failed: "+err.Error())
		return
	}
	n, err := model.ApplyDeepSweScores(scores)
	if err != nil {
		logger.LogWarn(ctx, "deepswe apply failed: "+err.Error())
		return
	}
	gachaLastSyncAt.Store(time.Now().Unix())
	gachaSyncCount.Store(int64(n))
	logger.LogInfo(ctx, "deepswe rating sync done")
}

// runAARatingSyncOnce 在同一个同步轮次里同步 Artificial Analysis 综合指数与
// 图片/视频 Elo 快照。未配置 API key 时直接跳过，不作为故障处理；两部分互相
// 独立，任一部分失败只记录，不影响另一部分，也不会破坏已有的媒体旧快照。
func runAARatingSyncOnce(ctx context.Context) {
	apiKey := AAApiKey()
	if apiKey == "" {
		logger.LogInfo(ctx, "aa rating sync skipped: api key not configured")
		return
	}
	var failures []string
	intelRes, intelErr := syncAAIntelligence(apiKey)
	if intelErr != nil {
		failures = append(failures, intelErr.Error())
		logger.LogWarn(ctx, "aa intelligence sync failed: "+intelErr.Error())
	} else {
		logger.LogInfo(ctx, "aa rating sync done")
	}
	eloRes, eloFailures := syncAAEloScores(ctx, apiKey)
	failures = append(failures, eloFailures...)
	if len(failures) > 0 {
		aaSyncError.Store(strings.Join(failures, "; "))
	} else {
		aaSyncError.Store("")
	}
	if intelErr == nil {
		aaLastSyncAt.Store(time.Now().Unix())
		aaSyncCount.Store(int64(intelRes.Updated))
	}
	if eloRes.Saved && intelErr != nil {
		// 综合指数没成功时仍保留它上次的更新数量，只推进媒体同步的完成时间。
		aaLastSyncAt.Store(time.Now().Unix())
	}
	if intelErr == nil || eloRes.Saved {
		model.RefreshPricing()
	}
}

// syncAAIntelligence 拉取并写入综合指数。失败由调用方决定如何记录与汇报。
func syncAAIntelligence(apiKey string) (*model.AASyncResult, error) {
	scores, err := model.FetchAAScores(apiKey)
	if err != nil {
		return nil, err
	}
	return model.ApplyAAScores(scores)
}

// syncAAEloScores 拉取并写入媒体 Elo 快照。失败只记录并返回给调用方汇总，
// 不阻断综合指数同步；apiKey 不会进入日志或错误消息。
func syncAAEloScores(ctx context.Context, apiKey string) (*model.AAEloSyncResult, []string) {
	res, err := model.SyncAAEloScores(apiKey)
	if res == nil {
		res = &model.AAEloSyncResult{}
	}
	if err != nil {
		logger.LogWarn(ctx, "aa elo sync failed: "+err.Error())
		return res, []string{err.Error()}
	}
	var failures []string
	for _, dimension := range model.AAEloDimensions {
		if msg, ok := res.Failed[dimension]; ok {
			failures = append(failures, dimension+": "+msg)
			logger.LogWarn(ctx, "aa elo sync failed: "+dimension+": "+msg)
		}
	}
	if res.Saved {
		logger.LogInfo(ctx, "aa elo sync done")
	}
	return res, failures
}

// AAApiKey 读取配置中的 Artificial Analysis API Key。
func AAApiKey() string {
	common.OptionMapRWMutex.RLock()
	defer common.OptionMapRWMutex.RUnlock()
	return strings.TrimSpace(common.OptionMap[common.OptionKeyAAApiKey])
}

// GetGachaRatingSyncStatus 返回同步状态（供管理端展示）。
func GetGachaRatingSyncStatus() (lastSync int64, count int64) {
	return gachaLastSyncAt.Load(), gachaSyncCount.Load()
}

// AARatingSyncStatus 返回 AA 同步状态（供管理端展示）。
// apiKeyConfigured=false 时前端应引导去配置，而不是显示为同步失败。
func AARatingSyncStatus() (lastSync int64, updated int64, apiKeyConfigured bool, lastError string) {
	// atomic.Value 在首次 Store 之前 Load 返回 nil，类型断言必须用两值形式。
	lastErr, _ := aaSyncError.Load().(string)
	return aaLastSyncAt.Load(), aaSyncCount.Load(), AAApiKey() != "", lastErr
}

// SyncDeepSweRatingsNow 手动触发一次同步（管理端按钮），返回同步详情。
func SyncDeepSweRatingsNow() (*model.GachaRatingSyncResult, error) {
	scores, err := model.FetchDeepSweLeaderboard()
	if err != nil {
		return nil, err
	}
	res, err := model.ApplyDeepSweScoresDetailed(scores)
	if err == nil {
		gachaLastSyncAt.Store(time.Now().Unix())
		gachaSyncCount.Store(int64(res.Updated))
	}
	return res, err
}

// SyncAARatingsNow 手动触发一次 AA 同步（管理端按钮），返回同步详情。
func SyncAARatingsNow() (*model.AASyncResult, error) {
	apiKey := AAApiKey()
	if apiKey == "" {
		return nil, errAAApiKeyMissing
	}
	// 综合指数与媒体 Elo 在同一轮里互相独立地尝试：一部分失败不阻止另一部分
	// 更新，媒体失败也不回滚已经写入的综合指数。
	intelRes, intelErr := syncAAIntelligence(apiKey)
	eloRes, failures := syncAAEloScores(context.Background(), apiKey)
	if intelErr != nil {
		failures = append([]string{intelErr.Error()}, failures...)
	}
	if len(failures) > 0 {
		aaSyncError.Store(strings.Join(failures, "; "))
	} else {
		aaSyncError.Store("")
	}
	if intelErr != nil {
		if eloRes.Saved {
			aaLastSyncAt.Store(time.Now().Unix())
			model.RefreshPricing()
		}
		return nil, intelErr
	}
	aaLastSyncAt.Store(time.Now().Unix())
	aaSyncCount.Store(int64(intelRes.Updated))
	intelRes.AAElo = eloRes
	model.RefreshPricing()
	return intelRes, nil
}
