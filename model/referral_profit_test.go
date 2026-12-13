package model

import (
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/relaykit/dto"
	"github.com/QuantumNous/new-api/setting/operation_setting"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestReferralCommissionQuota(t *testing.T) {
	// One USD is QuotaPerUnit (500000) quota, so whole-quota rounding loses at
	// most half a quota per request.
	assert.Equal(t, 753, referralCommissionQuota(2509, 30))
	assert.Equal(t, int(500*common.QuotaPerUnit), referralCommissionQuota(1000*common.QuotaPerUnit, 50))
	assert.Zero(t, referralCommissionQuota(0, 30), "a request that earned nothing pays nothing")
	assert.Zero(t, referralCommissionQuota(-10, 30), "a loss pays nothing")
	assert.Zero(t, referralCommissionQuota(1000, 0), "a zero rate pays nothing")
	assert.Zero(t, referralCommissionQuota(1000, -5), "a negative rate pays nothing")
	assert.Zero(t, referralCommissionQuota(0.4, 50), "a commission rounding below one quota pays nothing")
}

func setReferralProfitShare(t *testing.T, enabled bool, ratio float64, mode string) {
	t.Helper()
	setting := operation_setting.GetReferralProfitShareSetting()
	previous := *setting
	*setting = operation_setting.ReferralProfitShareSetting{
		Enabled:     enabled,
		Ratio:       ratio,
		DisplayMode: mode,
	}
	t.Cleanup(func() { *setting = previous })
}

func setupReferralTestState(t *testing.T) {
	t.Helper()
	truncateTables(t)
	require.NoError(t, DB.Exec("DELETE FROM users").Error)
}

func createReferralUsers(t *testing.T) (User, User) {
	t.Helper()
	inviter := User{Username: "ref-inviter", Status: common.UserStatusEnabled, Group: "default", AffCode: "ref-inviter"}
	require.NoError(t, DB.Create(&inviter).Error)
	consumer := User{
		Username:  "ref-consumer",
		Status:    common.UserStatusEnabled,
		Group:     "default",
		AffCode:   "ref-consumer",
		InviterId: inviter.Id,
	}
	require.NoError(t, DB.Create(&consumer).Error)
	require.NoError(t, DB.Model(&User{}).Where("id = ?", inviter.Id).Update("inviter_id", 0).Error)
	inviter.InviterId = 0
	return inviter, consumer
}

func referralAffBalances(t *testing.T, userId int) (int, int) {
	t.Helper()
	var user User
	require.NoError(t, DB.First(&user, userId).Error)
	return user.AffQuota, user.AffHistoryQuota
}

func TestSettleReferralProfitShareCreditsInviter(t *testing.T) {
	setupReferralTestState(t)
	setReferralProfitShare(t, true, 30, operation_setting.ReferralProfitShareDisplayPercent)
	inviter, consumer := createReferralUsers(t)

	other := NewLogOther()
	// 用户实扣 2509 quota，渠道成本 2007.2 quota，毛利 501.8 → 提成 30% ≈ 150.54 → 151。
	attachChannelCost(other, &dto.ChannelCostSettings{Enabled: true, Mode: dto.ChannelCostModeDiscount, Discount: 0.8}, 2509, 2007.2)
	settleReferralProfitShare(consumer.Id, 2509, 2007.2, other)

	pending, lifetime := referralAffBalances(t, inviter.Id)
	assert.Equal(t, 151, pending)
	assert.Equal(t, 151, lifetime)
}

func TestSettleReferralProfitShareGuards(t *testing.T) {
	setupReferralTestState(t)
	inviter, consumer := createReferralUsers(t)

	tracked := NewLogOther()
	attachChannelCost(tracked, &dto.ChannelCostSettings{Enabled: true, Mode: dto.ChannelCostModeDiscount, Discount: 0.8}, 2509, 2007.2)
	untracked := NewLogOther()
	gacha := NewLogOther()
	attachChannelCost(gacha, &dto.ChannelCostSettings{Enabled: true, Mode: dto.ChannelCostModeDiscount, Discount: 0.8}, 2509, 2007.2)
	gacha.SetPublic("gacha_source", true)
	violation := NewLogOther()
	attachChannelCost(violation, &dto.ChannelCostSettings{Enabled: true, Mode: dto.ChannelCostModeDiscount, Discount: 0.8}, 2509, 2007.2)
	violation.SetPublic("violation_fee", true)

	t.Run("disabled setting pays nothing", func(t *testing.T) {
		setReferralProfitShare(t, false, 30, operation_setting.ReferralProfitShareDisplayVague)
		settleReferralProfitShare(consumer.Id, 2509, 2007.2, tracked)
		pending, lifetime := referralAffBalances(t, inviter.Id)
		assert.Zero(t, pending)
		assert.Zero(t, lifetime)
	})

	t.Run("an unconfigured channel has no known profit", func(t *testing.T) {
		setReferralProfitShare(t, true, 30, operation_setting.ReferralProfitShareDisplayVague)
		settleReferralProfitShare(consumer.Id, 2509, 0, untracked)
		pending, lifetime := referralAffBalances(t, inviter.Id)
		assert.Zero(t, pending)
		assert.Zero(t, lifetime)
	})

	t.Run("gacha spends already counted their revenue at purchase", func(t *testing.T) {
		setReferralProfitShare(t, true, 30, operation_setting.ReferralProfitShareDisplayVague)
		settleReferralProfitShare(consumer.Id, 2509, 2007.2, gacha)
		pending, lifetime := referralAffBalances(t, inviter.Id)
		assert.Zero(t, pending)
		assert.Zero(t, lifetime)
	})

	t.Run("a violation fee is a penalty, not earned margin", func(t *testing.T) {
		setReferralProfitShare(t, true, 30, operation_setting.ReferralProfitShareDisplayVague)
		settleReferralProfitShare(consumer.Id, 2509, 2007.2, violation)
		pending, lifetime := referralAffBalances(t, inviter.Id)
		assert.Zero(t, pending)
		assert.Zero(t, lifetime)
	})

	t.Run("a loss pays nothing", func(t *testing.T) {
		setReferralProfitShare(t, true, 30, operation_setting.ReferralProfitShareDisplayVague)
		settleReferralProfitShare(consumer.Id, 1000, 2007.2, tracked)
		pending, lifetime := referralAffBalances(t, inviter.Id)
		assert.Zero(t, pending)
		assert.Zero(t, lifetime)
	})

	t.Run("an invited user without an inviter pays nothing", func(t *testing.T) {
		setReferralProfitShare(t, true, 30, operation_setting.ReferralProfitShareDisplayVague)
		settleReferralProfitShare(999999, 2509, 2007.2, tracked)
		pending, lifetime := referralAffBalances(t, inviter.Id)
		assert.Zero(t, pending)
		assert.Zero(t, lifetime)
	})

	t.Run("a self-invited user pays nothing", func(t *testing.T) {
		setReferralProfitShare(t, true, 30, operation_setting.ReferralProfitShareDisplayVague)
		require.NoError(t, DB.Model(&User{}).Where("id = ?", consumer.Id).Update("inviter_id", consumer.Id).Error)
		settleReferralProfitShare(consumer.Id, 2509, 2007.2, tracked)
		pending, lifetime := referralAffBalances(t, consumer.Id)
		assert.Zero(t, pending)
		assert.Zero(t, lifetime)
	})
}

func TestReferralProfitShareOptionValidation(t *testing.T) {
	assert.NoError(t, operation_setting.ValidateReferralProfitShareRatio("0"))
	assert.NoError(t, operation_setting.ValidateReferralProfitShareRatio("30"))
	assert.NoError(t, operation_setting.ValidateReferralProfitShareRatio("100"))
	assert.Error(t, operation_setting.ValidateReferralProfitShareRatio("-1"))
	assert.Error(t, operation_setting.ValidateReferralProfitShareRatio("100.5"))
	assert.Error(t, operation_setting.ValidateReferralProfitShareRatio("abc"))
	assert.NoError(t, operation_setting.ValidateReferralProfitShareDisplayMode(operation_setting.ReferralProfitShareDisplayVague))
	assert.NoError(t, operation_setting.ValidateReferralProfitShareDisplayMode(operation_setting.ReferralProfitShareDisplayPercent))
	assert.Error(t, operation_setting.ValidateReferralProfitShareDisplayMode("exact"))
}

// The settlement reads the inviter through the user cache, so a cache write
// that drops the field would silently pay nothing on a Redis deployment.
func TestUserCacheCarriesInviterIdThroughRedis(t *testing.T) {
	useUserCacheMiniRedis(t)
	inviter := User{Username: "cache-inviter", Status: common.UserStatusEnabled, Group: "default", AffCode: "cache-inviter"}
	require.NoError(t, DB.Create(&inviter).Error)
	user := User{
		Username:    "cache-consumer",
		Status:      common.UserStatusEnabled,
		Group:       "default",
		AffCode:     "cache-consumer",
		InviterId:   inviter.Id,
		AuthVersion: 1,
	}
	require.NoError(t, DB.Create(&user).Error)
	require.NoError(t, populateUserCache(user))

	// cacheGetUserBase is the strict round-trip: the write must land every
	// field, or the MAC check rejects the hash and every read falls back to the
	// database. GetUserCache would hide that behind its fallback.
	cached, err := cacheGetUserBase(user.Id)
	require.NoError(t, err)
	assert.Equal(t, inviter.Id, cached.InviterId)

	fallback, err := GetUserCache(user.Id)
	require.NoError(t, err)
	assert.Equal(t, inviter.Id, fallback.InviterId)
}
