package model

import (
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/relaykit/dto"
	"github.com/QuantumNous/new-api/setting/operation_setting"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

func TestReferralCommissionMicroKeepsFractions(t *testing.T) {
	// 2509 quota of profit at 30% is 752.7 quota; the fraction is carried, not
	// dropped, so the credit later equals the true product exactly.
	assert.Equal(t, int64(752_700_000), referralCommissionMicro(2509, 30))
	// 0.4 quota at 50% is 0.2 quota. Rounding to whole quota would lose it.
	assert.Equal(t, int64(200_000), referralCommissionMicro(0.4, 50))
	assert.Equal(t, int64(0), referralCommissionMicro(0, 30))
	assert.Equal(t, int64(0), referralCommissionMicro(-10, 30))
	assert.Equal(t, int64(0), referralCommissionMicro(1000, 0))
	assert.Equal(t, int64(0), referralCommissionMicro(1000, -5))
}

func setReferralProfitShare(t *testing.T, enabled bool, ratio float64, mode string) {
	t.Helper()
	setting := operation_setting.GetReferralProfitShareSetting()
	previous := *setting
	*setting = operation_setting.ReferralProfitShareSetting{
		Enabled:     enabled,
		Ratio:       ratio,
		DisplayMode: mode,
		BaseMode:    operation_setting.ReferralProfitShareBaseProfit,
	}
	t.Cleanup(func() { *setting = previous })
}

func setReferralBaseMode(t *testing.T, baseMode string) {
	t.Helper()
	setting := operation_setting.GetReferralProfitShareSetting()
	previous := *setting
	*setting = operation_setting.ReferralProfitShareSetting{
		Enabled:     true,
		Ratio:       30,
		DisplayMode: operation_setting.ReferralProfitShareDisplayVague,
		BaseMode:    baseMode,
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

type referralBalances struct {
	Pending   int
	Lifetime  int
	Remainder int
}

func referralAffBalances(t *testing.T, userId int) referralBalances {
	t.Helper()
	var user User
	require.NoError(t, DB.First(&user, userId).Error)
	return referralBalances{
		Pending:   user.AffQuota,
		Lifetime:  user.AffHistoryQuota,
		Remainder: user.AffShareRemainder,
	}
}

func costTrackedOther() *LogOther {
	other := NewLogOther()
	attachChannelCost(other, &dto.ChannelCostSettings{Enabled: true, Mode: dto.ChannelCostModeDiscount, Discount: 0.8}, 2509, 2007.2)
	return other
}

func TestSettleReferralProfitShareCreditsInviter(t *testing.T) {
	setupReferralTestState(t)
	setReferralProfitShare(t, true, 30, operation_setting.ReferralProfitShareDisplayPercent)
	inviter, consumer := createReferralUsers(t)

	// 用户实扣 2509 quota，渠道成本 2007.2，毛利 501.8 → 30% 即 150.54 quota。
	settleReferralProfitShare(consumer.Id, 2509, 2007.2, costTrackedOther())

	balances := referralAffBalances(t, inviter.Id)
	assert.Equal(t, 150, balances.Pending, "only whole quotas are credited")
	assert.Equal(t, 150, balances.Lifetime)
	assert.Equal(t, 540_000, balances.Remainder, "0.54 quota stays pending, it is not lost")

	var invitee User
	require.NoError(t, DB.First(&invitee, consumer.Id).Error)
	assert.Equal(t, 150, invitee.AffContributed)
}

// Repeated small profits must add up to the exact product instead of being
// rounded away one request at a time.
func TestSettleReferralProfitShareAccumulatesFractions(t *testing.T) {
	setupReferralTestState(t)
	setReferralProfitShare(t, true, 50, operation_setting.ReferralProfitShareDisplayVague)
	inviter, consumer := createReferralUsers(t)
	other := costTrackedOther()

	// 每次毛利 0.4 quota × 50% = 0.2 quota。
	for range 4 {
		settleReferralProfitShare(consumer.Id, 1000, 999.6, other)
	}
	after := referralAffBalances(t, inviter.Id)
	assert.Zero(t, after.Pending, "0.8 quota is not a whole quota yet")
	assert.Equal(t, 800_000, after.Remainder)

	settleReferralProfitShare(consumer.Id, 1000, 999.6, other)

	final := referralAffBalances(t, inviter.Id)
	assert.Equal(t, 1, final.Pending, "five 0.2 quota shares make exactly one quota")
	assert.Equal(t, 1, final.Lifetime)
	assert.Zero(t, final.Remainder)
}

func TestSettleReferralProfitShareGuards(t *testing.T) {
	setupReferralTestState(t)
	inviter, consumer := createReferralUsers(t)

	tracked := costTrackedOther()
	untracked := NewLogOther()
	gacha := costTrackedOther()
	gacha.SetPublic("gacha_source", true)
	violation := costTrackedOther()
	violation.SetPublic("violation_fee", true)
	subscription := costTrackedOther()
	subscription.SetPublic("billing_source", referralBillingSourceSubscription)
	wallet := costTrackedOther()
	wallet.SetPublic("billing_source", "wallet")

	t.Run("disabled setting pays nothing", func(t *testing.T) {
		setReferralProfitShare(t, false, 30, operation_setting.ReferralProfitShareDisplayVague)
		settleReferralProfitShare(consumer.Id, 2509, 2007.2, tracked)
		balances := referralAffBalances(t, inviter.Id)
		assert.Zero(t, balances.Pending)
		assert.Zero(t, balances.Lifetime)
	})

	t.Run("an unconfigured channel has no known profit", func(t *testing.T) {
		setReferralProfitShare(t, true, 30, operation_setting.ReferralProfitShareDisplayVague)
		settleReferralProfitShare(consumer.Id, 2509, 0, untracked)
		balances := referralAffBalances(t, inviter.Id)
		assert.Zero(t, balances.Pending)
		assert.Zero(t, balances.Lifetime)
	})

	t.Run("gacha spends already counted their revenue at purchase", func(t *testing.T) {
		setReferralProfitShare(t, true, 30, operation_setting.ReferralProfitShareDisplayVague)
		settleReferralProfitShare(consumer.Id, 2509, 2007.2, gacha)
		balances := referralAffBalances(t, inviter.Id)
		assert.Zero(t, balances.Pending)
		assert.Zero(t, balances.Lifetime)
	})

	t.Run("a violation fee is a penalty, not earned margin", func(t *testing.T) {
		setReferralProfitShare(t, true, 30, operation_setting.ReferralProfitShareDisplayVague)
		settleReferralProfitShare(consumer.Id, 2509, 2007.2, violation)
		balances := referralAffBalances(t, inviter.Id)
		assert.Zero(t, balances.Pending)
		assert.Zero(t, balances.Lifetime)
	})

	t.Run("a subscription call bills a prepaid plan, not new revenue", func(t *testing.T) {
		setReferralProfitShare(t, true, 30, operation_setting.ReferralProfitShareDisplayVague)
		settleReferralProfitShare(consumer.Id, 2509, 2007.2, subscription)
		balances := referralAffBalances(t, inviter.Id)
		assert.Zero(t, balances.Pending)
		assert.Zero(t, balances.Lifetime)
	})

	t.Run("a wallet call still settles", func(t *testing.T) {
		setReferralProfitShare(t, true, 30, operation_setting.ReferralProfitShareDisplayVague)
		settleReferralProfitShare(consumer.Id, 2509, 2007.2, wallet)
		balances := referralAffBalances(t, inviter.Id)
		assert.Equal(t, 150, balances.Pending)
		assert.Equal(t, 150, balances.Lifetime)
		// Reset so later subtests start from a clean balance.
		require.NoError(t, DB.Model(&User{}).Where("id = ?", inviter.Id).
			Updates(map[string]any{"aff_quota": 0, "aff_history": 0, "aff_share_remainder": 0}).Error)
	})

	t.Run("a loss pays nothing", func(t *testing.T) {
		setReferralProfitShare(t, true, 30, operation_setting.ReferralProfitShareDisplayVague)
		settleReferralProfitShare(consumer.Id, 1000, 2007.2, tracked)
		balances := referralAffBalances(t, inviter.Id)
		assert.Zero(t, balances.Pending)
		assert.Zero(t, balances.Lifetime)
	})

	t.Run("an invited user without an inviter pays nothing", func(t *testing.T) {
		setReferralProfitShare(t, true, 30, operation_setting.ReferralProfitShareDisplayVague)
		settleReferralProfitShare(999999, 2509, 2007.2, tracked)
		balances := referralAffBalances(t, inviter.Id)
		assert.Zero(t, balances.Pending)
		assert.Zero(t, balances.Lifetime)
	})

	t.Run("a self-invited user pays nothing", func(t *testing.T) {
		setReferralProfitShare(t, true, 30, operation_setting.ReferralProfitShareDisplayVague)
		require.NoError(t, DB.Model(&User{}).Where("id = ?", consumer.Id).Update("inviter_id", consumer.Id).Error)
		settleReferralProfitShare(consumer.Id, 2509, 2007.2, tracked)
		balances := referralAffBalances(t, consumer.Id)
		assert.Zero(t, balances.Pending)
		assert.Zero(t, balances.Lifetime)
	})

	t.Run("profit mode ignores top-up settlements", func(t *testing.T) {
		setReferralProfitShare(t, true, 30, operation_setting.ReferralProfitShareDisplayVague)
		settleReferralTopupShare(consumer.Id, 100, PaymentMethodStripe)
		balances := referralAffBalances(t, inviter.Id)
		assert.Zero(t, balances.Pending)
		assert.Zero(t, balances.Lifetime)
	})
}

func TestSettleReferralTopupSharePaysShareOfMoney(t *testing.T) {
	setupReferralTestState(t)
	setReferralBaseMode(t, operation_setting.ReferralProfitShareBaseTopup)
	inviter, consumer := createReferralUsers(t)

	// 充值 100 USD，30% 提成 = 30 USD = 30 × QuotaPerUnit quota。
	settleReferralTopupShare(consumer.Id, 100, PaymentMethodStripe)

	expected := int(30 * common.QuotaPerUnit)
	balances := referralAffBalances(t, inviter.Id)
	assert.Equal(t, expected, balances.Pending)
	assert.Equal(t, expected, balances.Lifetime)

	// 余额购买订阅不是新钱，它在充值时已经分成过。
	settleReferralTopupShare(consumer.Id, 50, PaymentMethodBalance)
	balances = referralAffBalances(t, inviter.Id)
	assert.Equal(t, expected, balances.Pending, "balance spending must not pay twice")
}

func TestSettleReferralProfitShareIgnoresTopupMode(t *testing.T) {
	setupReferralTestState(t)
	setReferralBaseMode(t, operation_setting.ReferralProfitShareBaseTopup)
	inviter, consumer := createReferralUsers(t)

	settleReferralProfitShare(consumer.Id, 2509, 2007.2, costTrackedOther())

	balances := referralAffBalances(t, inviter.Id)
	assert.Zero(t, balances.Pending)
	assert.Zero(t, balances.Lifetime)
}

func TestGetInviteeSummaries(t *testing.T) {
	setupReferralTestState(t)
	inviter, consumer := createReferralUsers(t)

	second := User{
		Username:       "ref-consumer-2",
		Status:         common.UserStatusEnabled,
		Group:          "default",
		AffCode:        "ref-consumer-2",
		InviterId:      inviter.Id,
		AffContributed: 700,
	}
	require.NoError(t, DB.Create(&second).Error)
	require.NoError(t, DB.Model(&User{}).Where("id = ?", consumer.Id).
		Update("aff_contributed", gorm.Expr("aff_contributed + ?", 300)).Error)
	require.NoError(t, DB.Model(&User{}).Where("id = ?", consumer.Id).
		Updates(map[string]any{"created_at": 1_700_000_000}).Error)
	require.NoError(t, DB.Model(&User{}).Where("id = ?", second.Id).
		Updates(map[string]any{"created_at": 1_800_000_000}).Error)

	rows, total, err := GetInviteeSummaries(inviter.Id, 0, 10)
	require.NoError(t, err)
	require.EqualValues(t, 2, total)
	require.Len(t, rows, 2)
	// Newest registration first.
	assert.Equal(t, "ref-consumer-2", rows[0].Username)
	assert.EqualValues(t, 1_800_000_000, rows[0].CreatedAt)
	assert.Equal(t, 700, rows[0].Contributed)
	assert.Equal(t, "ref-consumer", rows[1].Username)
	assert.Equal(t, 300, rows[1].Contributed)

	page, total, err := GetInviteeSummaries(inviter.Id, 1, 1)
	require.NoError(t, err)
	require.EqualValues(t, 2, total)
	require.Len(t, page, 1)
	assert.Equal(t, "ref-consumer", page[0].Username)

	none, total, err := GetInviteeSummaries(999999, 0, 10)
	require.NoError(t, err)
	assert.Zero(t, total)
	assert.Empty(t, none)
}

// Moving invited rewards into the balance must stay a pure balance transfer.
// It books no top-up log, so neither commission base (profit or top-up amount)
// can count it a second time.
func TestTransferAffQuotaDoesNotPayCommission(t *testing.T) {
	setupReferralTestState(t)
	setReferralBaseMode(t, operation_setting.ReferralProfitShareBaseTopup)
	inviter, consumer := createReferralUsers(t)

	granted := int(common.QuotaPerUnit) * 100
	require.NoError(t, DB.Model(&User{}).Where("id = ?", inviter.Id).
		Update("aff_quota", granted).Error)
	require.NoError(t, DB.Model(&User{}).Where("id = ?", inviter.Id).
		Update("aff_history", granted).Error)

	var before User
	require.NoError(t, DB.First(&before, inviter.Id).Error)
	require.NoError(t, before.TransferAffQuotaToQuota(granted))

	var after User
	require.NoError(t, DB.First(&after, inviter.Id).Error)
	assert.Zero(t, after.AffQuota, "the pending reward moved out")
	assert.Equal(t, granted+int(common.QuotaPerUnit)*0, after.Quota, "the balance received it")

	var topupLogs int64
	require.NoError(t, DB.Model(&Log{}).Where("type = ?", LogTypeTopup).Count(&topupLogs).Error)
	assert.Zero(t, topupLogs, "a transfer writes no top-up log")

	var receiver User
	require.NoError(t, DB.First(&receiver, consumer.Id).Error)
	assert.Zero(t, receiver.AffContributed)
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
	assert.NoError(t, operation_setting.ValidateReferralProfitShareBaseMode(operation_setting.ReferralProfitShareBaseProfit))
	assert.NoError(t, operation_setting.ValidateReferralProfitShareBaseMode(operation_setting.ReferralProfitShareBaseTopup))
	assert.Error(t, operation_setting.ValidateReferralProfitShareBaseMode("revenue"))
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
