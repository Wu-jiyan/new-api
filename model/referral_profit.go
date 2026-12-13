package model

import (
	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/setting/operation_setting"

	"gorm.io/gorm"
)

// referralCommissionQuota is the quota an inviter earns from one request's
// profit. The base is the platform's margin (what the user paid minus the
// channel cost), so a request that earned nothing pays nothing.
//
// One USD is QuotaPerUnit (500000) quota, so rounding to whole quota loses at
// most half a quota per request — about one millionth of a dollar. That is far
// below the amount worth carrying a fractional remainder for.
func referralCommissionQuota(profitQuota float64, ratioPercent float64) int {
	if profitQuota <= 0 || ratioPercent <= 0 {
		return 0
	}
	commission := common.QuotaRound(profitQuota * ratioPercent / 100)
	if commission <= 0 {
		return 0
	}
	return commission
}

// settleReferralProfitShare credits the inviter's referral balance with the
// configured share of this request's profit.
//
// It settles only when the channel actually attached a cost snapshot: without
// cost settings the cost is 0, which would make the whole charge look like
// profit and hand the inviter a share of revenue instead of margin.
func settleReferralProfitShare(consumerUserId int, quota int, costQuota float64, other *LogOther) {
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
	commission := referralCommissionQuota(float64(quota)-costQuota, ratio)
	if commission <= 0 {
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
	if err := creditReferralCommission(inviterId, commission); err != nil {
		common.SysError(common.LogText("failed to credit the referral profit share of user %d: %s", inviterId, err.Error()))
	}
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

// creditReferralCommission adds to both the pending and the lifetime referral
// balance in one statement, so the two can never disagree.
func creditReferralCommission(inviterId int, commission int) error {
	if inviterId <= 0 || commission <= 0 {
		return nil
	}
	result := DB.Model(&User{}).Where("id = ?", inviterId).Updates(map[string]any{
		"aff_quota":   gorm.Expr("aff_quota + ?", commission),
		"aff_history": gorm.Expr("aff_history + ?", commission),
	})
	if result.Error != nil {
		return result.Error
	}
	if result.RowsAffected == 0 {
		return gorm.ErrRecordNotFound
	}
	return nil
}
