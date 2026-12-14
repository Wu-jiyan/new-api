package model

import (
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/QuantumNous/new-api/setting/ratio_setting"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func setReferralGroupMultipliers(t *testing.T, multipliers map[string]float64) {
	t.Helper()
	setting := operation_setting.GetReferralProfitShareSetting()
	previous := *setting
	setting.GroupMultipliers = multipliers
	t.Cleanup(func() { *setting = previous })
}

func setReferralUpgradeRules(t *testing.T, enabled bool, rules []operation_setting.ReferralUpgradeRule) {
	t.Helper()
	setting := operation_setting.GetReferralUpgradeSetting()
	previous := *setting
	setting.Enabled = enabled
	setting.Rules = rules
	t.Cleanup(func() { *setting = previous })
}

func ensureReferralTestGroups(t *testing.T) {
	t.Helper()
	previous := ratio_setting.GroupRatio2JSONString()
	require.NoError(t, ratio_setting.UpdateGroupRatioByJSONString(`{"default":1,"vip":1,"svip":1}`))
	t.Cleanup(func() {
		require.NoError(t, ratio_setting.UpdateGroupRatioByJSONString(previous))
	})
}

func userGroup(t *testing.T, userId int) string {
	t.Helper()
	var user User
	require.NoError(t, DB.Select("id", "group").First(&user, userId).Error)
	return user.Group
}

func TestReferralGroupMultiplierScalesTheShare(t *testing.T) {
	setupReferralTestState(t)
	ensureReferralTestGroups(t)
	setReferralProfitShare(t, true, 30, operation_setting.ReferralProfitShareDisplayVague)
	inviter, consumer := createReferralUsers(t)

	// No entry for the group keeps the base rate.
	setReferralGroupMultipliers(t, nil)
	settleReferralProfitShare(consumer.Id, 2509, 2007.2, costTrackedOther())
	assert.Equal(t, 150, referralAffBalances(t, inviter.Id).Pending)

	// Reset, then scale the inviter's group by 2.
	require.NoError(t, DB.Model(&User{}).Where("id = ?", inviter.Id).
		Updates(map[string]any{"aff_quota": 0, "aff_history": 0, "aff_share_remainder": 0}).Error)
	require.NoError(t, DB.Model(&User{}).Where("id = ?", inviter.Id).Update("group", "vip").Error)
	require.NoError(t, RefreshUserGroupCache(inviter.Id))
	setReferralGroupMultipliers(t, map[string]float64{"vip": 2})
	settleReferralProfitShare(consumer.Id, 2509, 2007.2, costTrackedOther())
	balances := referralAffBalances(t, inviter.Id)
	assert.Equal(t, 301, balances.Pending, "150.54 quota scaled by 2 credits 301 with the fraction kept")
	assert.Equal(t, 80_000, balances.Remainder)

	// A multiplier of 0 silences that group entirely.
	require.NoError(t, DB.Model(&User{}).Where("id = ?", inviter.Id).
		Updates(map[string]any{"aff_quota": 0, "aff_history": 0, "aff_share_remainder": 0}).Error)
	setReferralGroupMultipliers(t, map[string]float64{"vip": 0})
	settleReferralProfitShare(consumer.Id, 2509, 2007.2, costTrackedOther())
	assert.Zero(t, referralAffBalances(t, inviter.Id).Pending)

	// An out-of-range multiplier must fall back to the base rate.
	require.NoError(t, DB.Model(&User{}).Where("id = ?", inviter.Id).
		Updates(map[string]any{"aff_quota": 0, "aff_history": 0, "aff_share_remainder": 0}).Error)
	setReferralGroupMultipliers(t, map[string]float64{"vip": 100})
	settleReferralProfitShare(consumer.Id, 2509, 2007.2, costTrackedOther())
	assert.Equal(t, 150, referralAffBalances(t, inviter.Id).Pending)
}

func createTopUp(t *testing.T, userId int, money float64) {
	t.Helper()
	require.NoError(t, DB.Create(&TopUp{
		UserId:        userId,
		Amount:        int64(money),
		Money:         money,
		TradeNo:       common.GetRandomString(16),
		PaymentMethod: PaymentMethodStripe,
		Status:        common.TopUpStatusSuccess,
	}).Error)
}

func TestEvaluateReferralUpgradePromotesOnTopupTotal(t *testing.T) {
	setupReferralTestState(t)
	ensureReferralTestGroups(t)
	setReferralUpgradeRules(t, true, []operation_setting.ReferralUpgradeRule{
		{Metric: operation_setting.ReferralUpgradeMetricTopup, Threshold: 100, Group: "vip"},
		{Metric: operation_setting.ReferralUpgradeMetricTopup, Threshold: 500, Group: "svip"},
	})
	inviter, _ := createReferralUsers(t)
	require.Equal(t, "default", userGroup(t, inviter.Id))

	createTopUp(t, inviter.Id, 99)
	evaluateReferralUpgrade(inviter.Id)
	assert.Equal(t, "default", userGroup(t, inviter.Id), "99 USD is below the first tier")

	createTopUp(t, inviter.Id, 1.5)
	evaluateReferralUpgrade(inviter.Id)
	assert.Equal(t, "vip", userGroup(t, inviter.Id), "100.5 USD reaches the vip tier")

	createTopUp(t, inviter.Id, 400)
	evaluateReferralUpgrade(inviter.Id)
	assert.Equal(t, "svip", userGroup(t, inviter.Id))

	// Promotion only moves forward: a later smaller total must not demote.
	require.NoError(t, DB.Model(&TopUp{}).Where("user_id = ?", inviter.Id).Delete(nil).Error)
	evaluateReferralUpgrade(inviter.Id)
	assert.Equal(t, "svip", userGroup(t, inviter.Id))
}

func TestEvaluateReferralUpgradePromotesOnEarnedTotal(t *testing.T) {
	setupReferralTestState(t)
	ensureReferralTestGroups(t)
	setReferralProfitShare(t, true, 30, operation_setting.ReferralProfitShareDisplayVague)
	setReferralUpgradeRules(t, true, []operation_setting.ReferralUpgradeRule{
		{Metric: operation_setting.ReferralUpgradeMetricEarned, Threshold: 0.0012, Group: "vip"},
	})
	inviter, consumer := createReferralUsers(t)

	// 每次毛利 501.8 quota × 30% ≈ 150.54 quota；1 USD = 500000 quota，
	// 所以每次提成 ≈ $0.0003，3 次 = 450 quota = $0.0009 不达标，
	// 第 4 次 = 600 quota = $0.0012 恰好达标。
	other := costTrackedOther()
	for range 3 {
		settleReferralProfitShare(consumer.Id, 2509, 2007.2, other)
	}
	assert.Equal(t, "default", userGroup(t, inviter.Id), "$0.0009 of earned commission is below the tier")

	settleReferralProfitShare(consumer.Id, 2509, 2007.2, other)
	assert.Equal(t, "vip", userGroup(t, inviter.Id), "the fourth settlement crosses $0.0012 and promotes inside the settlement")
}

func TestEvaluateReferralUpgradeIgnoresDisabledOrInvalidRules(t *testing.T) {
	setupReferralTestState(t)
	ensureReferralTestGroups(t)

	t.Run("disabled pays nothing", func(t *testing.T) {
		inviter, _ := createReferralUsers(t)
		setReferralUpgradeRules(t, true, []operation_setting.ReferralUpgradeRule{
			{Metric: operation_setting.ReferralUpgradeMetricTopup, Threshold: 50, Group: "vip"},
		})
		createTopUp(t, inviter.Id, 60)
		setReferralUpgradeRules(t, false, []operation_setting.ReferralUpgradeRule{
			{Metric: operation_setting.ReferralUpgradeMetricTopup, Threshold: 50, Group: "vip"},
		})
		evaluateReferralUpgrade(inviter.Id)
		assert.Equal(t, "default", userGroup(t, inviter.Id))
	})

	t.Run("an unknown target group is dropped at read time", func(t *testing.T) {
		setupReferralTestState(t)
		inviter, _ := createReferralUsers(t)
		setReferralUpgradeRules(t, true, []operation_setting.ReferralUpgradeRule{
			{Metric: operation_setting.ReferralUpgradeMetricTopup, Threshold: 50, Group: "missing"},
			{Metric: operation_setting.ReferralUpgradeMetricTopup, Threshold: 50, Group: "vip"},
		})
		createTopUp(t, inviter.Id, 60)
		evaluateReferralUpgrade(inviter.Id)
		assert.Equal(t, "vip", userGroup(t, inviter.Id))
	})

	t.Run("a non-positive threshold is dropped", func(t *testing.T) {
		setupReferralTestState(t)
		inviter, _ := createReferralUsers(t)
		setReferralUpgradeRules(t, true, []operation_setting.ReferralUpgradeRule{
			{Metric: operation_setting.ReferralUpgradeMetricTopup, Threshold: 0, Group: "vip"},
		})
		createTopUp(t, inviter.Id, 60)
		evaluateReferralUpgrade(inviter.Id)
		assert.Equal(t, "default", userGroup(t, inviter.Id))
	})
}

func TestGetReferralUpgradeProgress(t *testing.T) {
	setupReferralTestState(t)
	ensureReferralTestGroups(t)
	setReferralUpgradeRules(t, true, []operation_setting.ReferralUpgradeRule{
		{Metric: operation_setting.ReferralUpgradeMetricTopup, Threshold: 100, Group: "vip"},
		{Metric: operation_setting.ReferralUpgradeMetricEarned, Threshold: 2, Group: "svip"},
	})
	inviter, _ := createReferralUsers(t)
	createTopUp(t, inviter.Id, 120)
	require.NoError(t, DB.Model(&User{}).Where("id = ?", inviter.Id).
		Update("aff_history", int(0.5*common.QuotaPerUnit)).Error)

	progress, err := GetReferralUpgradeProgress(inviter.Id)
	require.NoError(t, err)
	require.True(t, progress.Enabled)
	assert.Equal(t, "default", progress.CurrentGroup)
	assert.InDelta(t, 120, progress.TopupTotal, 1e-9)
	assert.InDelta(t, 0.5, progress.EarnedTotal, 1e-9)
	require.Len(t, progress.Rules, 2)
	assert.True(t, progress.Rules[0].Reached, "the topup tier is satisfied")
	assert.InDelta(t, 120, progress.Rules[0].Current, 1e-9)
	assert.False(t, progress.Rules[1].Reached)
	require.NotNil(t, progress.Next)
	assert.Equal(t, "svip", progress.Next.Group)
	assert.InDelta(t, 2, progress.Next.Threshold, 1e-9)
}

func TestValidateReferralGroupNames(t *testing.T) {
	ensureReferralTestGroups(t)
	assert.NoError(t, validateReferralGroupNames(`{"vip":2}`))
	assert.Error(t, validateReferralGroupNames(`{"nope":2}`))
	assert.NoError(t, validateReferralGroupNames(`[{"metric":"topup","threshold":1,"group":"vip"}]`))
	assert.Error(t, validateReferralGroupNames(`[{"metric":"topup","threshold":1,"group":"nope"}]`))
}
