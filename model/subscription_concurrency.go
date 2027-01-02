package model

import (
	"context"
	"fmt"
	"sync"
	"time"

	"github.com/QuantumNous/new-api/common"
)

const (
	subscriptionConcurrencyRedisNamespace = "subscriptionConcurrency:v1"
	// A slot leaked by a crashed process must not block a subscriber forever.
	// It has to stay well above the longest relay timeout.
	subscriptionConcurrencySlotTTL = 30 * time.Minute
)

// The acquire script is atomic so two gateway replicas cannot both take the
// last slot of a plan. The expiry is refreshed on every acquisition.
const subscriptionConcurrencyAcquireScript = `
local current = redis.call('INCR', KEYS[1])
redis.call('PEXPIRE', KEYS[1], ARGV[2])
if current > tonumber(ARGV[1]) then
  redis.call('DECR', KEYS[1])
  return 0
end
return 1
`

// The release script clamps at zero so a slot whose key already expired cannot
// push the counter negative and hand the subscriber extra slots.
const subscriptionConcurrencyReleaseScript = `
local current = tonumber(redis.call('GET', KEYS[1]) or '0')
if current <= 1 then
  redis.call('DEL', KEYS[1])
  return 0
end
return redis.call('DECR', KEYS[1])
`

// subscriptionConcurrencyMemory counts in-flight requests per plan and user
// for single-instance deployments without Redis. Idle entries are removed.
var subscriptionConcurrencyMemory = struct {
	mu       sync.Mutex
	inFlight map[string]int
}{inFlight: make(map[string]int)}

func subscriptionConcurrencyKey(userID int, planID int) string {
	return fmt.Sprintf("%s:plan:%d:user:%d", subscriptionConcurrencyRedisNamespace, planID, userID)
}

// acquireSubscriptionConcurrencySlot reserves one in-flight slot for the user's
// usage of the plan. The returned release is idempotent. A non-nil error means
// the limiter backend is unusable; callers fail open in that case.
func acquireSubscriptionConcurrencySlot(userID int, planID int, limit int) (release func(), ok bool, err error) {
	if limit <= 0 {
		return func() {}, true, nil
	}
	key := subscriptionConcurrencyKey(userID, planID)
	if common.RedisEnabled && common.RDB != nil {
		return acquireRedisSubscriptionConcurrencySlot(key, limit)
	}
	return acquireMemorySubscriptionConcurrencySlot(key, limit)
}

func acquireRedisSubscriptionConcurrencySlot(key string, limit int) (func(), bool, error) {
	allowed, err := common.RDB.Eval(
		context.Background(),
		subscriptionConcurrencyAcquireScript,
		[]string{key},
		limit,
		subscriptionConcurrencySlotTTL.Milliseconds(),
	).Int64()
	if err != nil {
		return nil, false, err
	}
	if allowed != 1 {
		return nil, false, nil
	}
	return onceSubscriptionConcurrencyRelease(func() {
		if err := common.RDB.Eval(context.Background(), subscriptionConcurrencyReleaseScript, []string{key}).Err(); err != nil {
			common.SysError(common.LogText("failed to release subscription concurrency slot (key=%s): %v", key, err))
		}
	}), true, nil
}

func acquireMemorySubscriptionConcurrencySlot(key string, limit int) (func(), bool, error) {
	subscriptionConcurrencyMemory.mu.Lock()
	defer subscriptionConcurrencyMemory.mu.Unlock()

	if subscriptionConcurrencyMemory.inFlight[key] >= limit {
		return nil, false, nil
	}
	subscriptionConcurrencyMemory.inFlight[key]++
	return onceSubscriptionConcurrencyRelease(func() {
		releaseMemorySubscriptionConcurrencySlot(key)
	}), true, nil
}

func releaseMemorySubscriptionConcurrencySlot(key string) {
	subscriptionConcurrencyMemory.mu.Lock()
	defer subscriptionConcurrencyMemory.mu.Unlock()

	if subscriptionConcurrencyMemory.inFlight[key] <= 1 {
		delete(subscriptionConcurrencyMemory.inFlight, key)
		return
	}
	subscriptionConcurrencyMemory.inFlight[key]--
}

func onceSubscriptionConcurrencyRelease(release func()) func() {
	var once sync.Once
	return func() {
		once.Do(release)
	}
}
