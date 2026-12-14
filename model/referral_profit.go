package model

import (
	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/setting/operation_setting"

	"github.com/shopspring/decimal"
	"gorm.io/gorm"
)

// referralCommissionMicroPerQuota is the unit the commission is carried in:
// one millionth of a quota. A quota is 1/500000 USD, so one micro quota is
// 2e-12 USD — far below any amount worth losing. Each request adds its exact
// share in this unit and only whole quotas are credited; the leftover stays in
// users.aff_share_remainder, so many small requests cannot drift away from the
// true total.
const referralCommissionMicroPerQuota int64 = 1_000_000

// referralBillingSourceSubscription is the log marker service.appendBillingInfo
// writes for a request paid from a subscription plan.
const referralBillingSourceSubscription = "subscription"

// referralCommissionMicro converts a base amount (quota) into the commission
// owed, in millionths of a quota.
func referralCommissionMicro(baseQuota float64, ratioPercent float64) int64 {
	if baseQuota <= 0 || ratioPercent <= 0 {
		return 0
	}
	// The base arrives as a float product (quota minus channel cost), so it
	// carries sub-micro noise such as 0.3999999999999 for 0.4. Round it to whole
	// micro quota first, otherwise every request would silently lose a micro to
	// truncation and the remainder would creep.
	baseMicro := decimal.NewFromFloat(baseQuota).
		Mul(decimal.NewFromInt(referralCommissionMicroPerQuota)).
		Round(0)
	micro := baseMicro.
		Mul(decimal.NewFromFloat(ratioPercent)).
		Div(decimal.NewFromInt(100)).
		Round(0).
		IntPart()
	if micro <= 0 {
		return 0
	}
	return micro
}

// settleReferralProfitShare credits the inviter's referral balance with the
// configured share of this request's profit.
//
// It settles only in profit mode, and only when the channel actually attached a
// cost snapshot: without cost settings the cost is 0, which would make the whole
// charge look like profit and hand the inviter a share of revenue instead of
// margin.
func settleReferralProfitShare(consumerUserId int, quota int, costQuota float64, other *LogOther) {
	if operation_setting.ReferralProfitShareBaseMode() != operation_setting.ReferralProfitShareBaseProfit {
		return
	}
	ratio := operation_setting.ReferralProfitShareRatioPercent()
	if ratio <= 0 || !other.HasChannelCost() {
		return
	}
	// 抽卡权益消费的收入在购买卡包时已经计入（SumChannelProfit 同口径），
	// 每次抽卡再按调用分成会把同一份钱分两次。
	if gacha, _ := other.public["gacha_source"].(bool); gacha {
		return
	}
	// 违规扣费是罚没额度，不是本次调用赚到的毛利；按毛利比例分成会让邀请人
	// 从被邀请人被处罚中获利。
	if violationFee, _ := other.public["violation_fee"].(bool); violationFee {
		return
	}
	// 订阅调用的标价不是真实收入：用户已按套餐预付，日志里的 quota 只是套
	// 餐额度的计价口径，而成本按渠道实际成本记录。把它当毛利分成，等于拿预
	// 付款重复付一次提成，订阅定价偏薄时会直接亏损。订阅调用只贡献订阅收入
	// 本身（记录在充值日志里），不参与按调用利润的分成。
	if billingSource, _ := other.public["billing_source"].(string); billingSource == referralBillingSourceSubscription {
		return
	}
	settleReferralCommission(consumerUserId, referralCommissionMicro(float64(quota)-costQuota, ratio))
}

// settleReferralTopupShare credits a share of the money an invited user tops up.
// Only new money counts: a subscription bought from the existing balance is
// excluded, because that money was already shared when it was topped up.
func settleReferralTopupShare(consumerUserId int, money float64, paymentMethod string) {
	if operation_setting.ReferralProfitShareBaseMode() != operation_setting.ReferralProfitShareBaseTopup {
		return
	}
	ratio := operation_setting.ReferralProfitShareRatioPercent()
	if ratio <= 0 || money <= 0 || paymentMethod == PaymentMethodBalance {
		return
	}
	quotaBase := money * common.QuotaPerUnit
	settleReferralCommission(consumerUserId, referralCommissionMicro(quotaBase, ratio))
}

// settleReferralCommission resolves the inviter and books the commission.
func settleReferralCommission(consumerUserId int, commissionMicro int64) {
	if commissionMicro <= 0 {
		return
	}
	inviterId, err := referralInviterId(consumerUserId)
	if err != nil {
		common.SysError(common.LogText("failed to resolve the inviter of user %d for the referral profit share: %s", consumerUserId, err.Error()))
		return
	}
	// A user can never be their own inviter, but a corrupt inviter_id must not
	// turn into a self-payout loop.
	if inviterId <= 0 || inviterId == consumerUserId {
		return
	}
	// The inviter's user group scales the rate: a higher tier earns a multiple
	// of the configured share on the same referral.
	multiplier := referralGroupMultiplierFor(inviterId)
	if multiplier <= 0 {
		return
	}
	if multiplier != 1 {
		commissionMicro = decimal.NewFromInt(commissionMicro).
			Mul(decimal.NewFromFloat(multiplier)).
			Round(0).
			IntPart()
		if commissionMicro <= 0 {
			return
		}
	}
	if err := creditReferralCommission(inviterId, consumerUserId, commissionMicro); err != nil {
		common.SysError(common.LogText("failed to credit the referral share of user %d: %s", inviterId, err.Error()))
		return
	}
	// Earning commission moves the inviter's own earned total, which can reach a
	// promotion tier.
	evaluateReferralUpgrade(inviterId)
}

// referralInviterId reads the inviter from the user cache so a share on every
// request does not add a database read to the settlement path.
func referralInviterId(consumerUserId int) (int, error) {
	user, err := GetUserCache(consumerUserId)
	if err != nil {
		return 0, err
	}
	return user.InviterId, nil
}

// creditReferralCommission books a commission carried in millionths of a quota.
// It runs in one transaction: the inviter's pending remainder decides how many
// whole quotas to credit, so the read and the write must not interleave with
// another settlement for the same inviter.
func creditReferralCommission(inviterId int, inviteeId int, commissionMicro int64) error {
	if inviterId <= 0 || commissionMicro <= 0 {
		return nil
	}
	return DB.Transaction(func(tx *gorm.DB) error {
		var inviter User
		if err := lockForUpdate(tx).Select("id", "aff_share_remainder").First(&inviter, inviterId).Error; err != nil {
			return err
		}
		total := int64(inviter.AffShareRemainder) + commissionMicro
		credit := total / referralCommissionMicroPerQuota
		remainder := total % referralCommissionMicroPerQuota
		if credit > 0 {
			if err := tx.Model(&User{}).Where("id = ?", inviterId).Updates(map[string]any{
				"aff_quota":           gorm.Expr("aff_quota + ?", credit),
				"aff_history":         gorm.Expr("aff_history + ?", credit),
				"aff_share_remainder": remainder,
			}).Error; err != nil {
				return err
			}
			// The invitee carries what it contributed, so the inviter's
			// downstream list can show a per-user amount without replaying logs.
			if inviteeId > 0 {
				if err := tx.Model(&User{}).Where("id = ?", inviteeId).
					Update("aff_contributed", gorm.Expr("aff_contributed + ?", credit)).Error; err != nil {
					return err
				}
			}
			return nil
		}
		// Nothing whole yet: still persist the remainder, or the fraction is lost.
		return tx.Model(&User{}).Where("id = ?", inviterId).
			Update("aff_share_remainder", remainder).Error
	})
}

// InviteeSummary is one row of the inviter's downstream list.
type InviteeSummary struct {
	Id          int    `json:"id"`
	Username    string `json:"username"`
	CreatedAt   int64  `json:"created_at"`
	Contributed int    `json:"contributed"`
}

// GetInviteeSummaries lists the users who registered with inviterId's code,
// newest first, with the commission each of them has earned the inviter.
func GetInviteeSummaries(inviterId int, offset int, limit int) ([]InviteeSummary, int64, error) {
	if inviterId <= 0 {
		return nil, 0, nil
	}
	var total int64
	if err := DB.Model(&User{}).Where("inviter_id = ?", inviterId).Count(&total).Error; err != nil {
		return nil, 0, err
	}
	rows := make([]InviteeSummary, 0, limit)
	err := DB.Model(&User{}).
		Select("id, username, created_at, aff_contributed AS contributed").
		Where("inviter_id = ?", inviterId).
		Order("created_at DESC, id DESC").
		Limit(limit).
		Offset(offset).
		Scan(&rows).Error
	if err != nil {
		return nil, 0, err
	}
	return rows, total, nil
}
