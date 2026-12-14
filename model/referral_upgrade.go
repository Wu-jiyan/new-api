package model

import (
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/QuantumNous/new-api/setting/ratio_setting"
)

// ReferralUpgradeRuleProgress is one configured milestone with the user's
// current value, so the card can show what it takes to reach the next group.
type ReferralUpgradeRuleProgress struct {
	Metric    string  `json:"metric"`
	Threshold float64 `json:"threshold"`
	Group     string  `json:"group"`
	Current   float64 `json:"current"`
	Reached   bool    `json:"reached"`
}

// ReferralUpgradeProgress describes where the user stands against the referral
// tiers.
type ReferralUpgradeProgress struct {
	Enabled      bool                          `json:"enabled"`
	CurrentGroup string                        `json:"current_group"`
	TopupTotal   float64                       `json:"topup_total"`
	EarnedTotal  float64                       `json:"earned_total"`
	Rules        []ReferralUpgradeRuleProgress `json:"rules"`
	Next         *ReferralUpgradeRuleProgress  `json:"next"`
}

func referralTopupTotalUsd(userId int) (float64, error) {
	var total float64
	err := DB.Model(&TopUp{}).
		Where("user_id = ? AND status = ?", userId, common.TopUpStatusSuccess).
		Select("COALESCE(SUM(money), 0)").
		Scan(&total).Error
	return total, err
}

// referralMetricValue reads the metric a rule measures.
func referralMetricValue(metric string, topupTotal float64, earnedTotal float64) float64 {
	if metric == operation_setting.ReferralUpgradeMetricTopup {
		return topupTotal
	}
	return earnedTotal
}

// GetReferralUpgradeProgress reports the user's tier progress. Rules keep their
// configured order, which is also the tier order.
func GetReferralUpgradeProgress(userId int) (*ReferralUpgradeProgress, error) {
	rules := operation_setting.ReferralUpgradeRules()
	progress := &ReferralUpgradeProgress{Enabled: len(rules) > 0, Rules: make([]ReferralUpgradeRuleProgress, 0, len(rules))}
	if userId <= 0 {
		return progress, nil
	}

	var user User
	if err := DB.Select("id", "username", "group", "aff_history").First(&user, userId).Error; err != nil {
		return nil, err
	}
	progress.CurrentGroup = user.Group

	topupTotal, err := referralTopupTotalUsd(userId)
	if err != nil {
		return nil, err
	}
	earnedTotal := float64(user.AffHistoryQuota) / common.QuotaPerUnit
	progress.TopupTotal = topupTotal
	progress.EarnedTotal = earnedTotal

	for _, rule := range rules {
		current := referralMetricValue(rule.Metric, topupTotal, earnedTotal)
		progress.Rules = append(progress.Rules, ReferralUpgradeRuleProgress{
			Metric:    rule.Metric,
			Threshold: rule.Threshold,
			Group:     rule.Group,
			Current:   current,
			Reached:   current >= rule.Threshold,
		})
	}
	if !progress.Enabled {
		progress.Rules = nil
		return progress, nil
	}
	// The next milestone is the first unreached rule in tier order.
	for index := range progress.Rules {
		if !progress.Rules[index].Reached {
			next := progress.Rules[index]
			progress.Next = &next
			break
		}
	}
	return progress, nil
}

// evaluateReferralUpgrade promotes the user to the highest tier their totals
// already satisfy. It only ever moves forward: a user keeps the highest group
// the rules ever granted, and the compare uses the rule order as tier order.
func evaluateReferralUpgrade(userId int) {
	if userId <= 0 || len(operation_setting.ReferralUpgradeRules()) == 0 {
		return
	}
	progress, err := GetReferralUpgradeProgress(userId)
	if err != nil {
		common.SysError(common.LogText("failed to evaluate the referral upgrade of user %d: %s", userId, err.Error()))
		return
	}
	target := referralUpgradeTargetGroup(progress)
	if target == "" || target == progress.CurrentGroup {
		return
	}
	if !referralUpgradeMovesForward(progress.CurrentGroup, target, progress.Rules) {
		return
	}
	if err := DB.Model(&User{}).Where("id = ?", userId).Update("group", target).Error; err != nil {
		common.SysError(common.LogText("failed to promote user %d to group %s: %s", userId, target, err.Error()))
		return
	}
	if err := RefreshUserGroupCache(userId); err != nil {
		common.SysError(common.LogText("failed to refresh the group cache of user %d after promotion: %s", userId, err.Error()))
	}
}

// referralUpgradeTargetGroup returns the group of the last reached rule, which
// is the highest tier the user satisfies.
func referralUpgradeTargetGroup(progress *ReferralUpgradeProgress) string {
	target := ""
	for _, rule := range progress.Rules {
		if rule.Reached {
			target = rule.Group
		}
	}
	return target
}

// referralUpgradeMovesForward keeps a promotion from sending a user to a lower
// tier: the current group's position in the rule list must be below the target.
func referralUpgradeMovesForward(currentGroup string, targetGroup string, rules []ReferralUpgradeRuleProgress) bool {
	currentIndex := -1
	targetIndex := -1
	for index, rule := range rules {
		if rule.Group == currentGroup {
			currentIndex = index
		}
		if rule.Group == targetGroup {
			targetIndex = index
		}
	}
	// A group outside the configured tiers is a baseline the promotion may leave.
	if currentIndex < 0 {
		return true
	}
	return targetIndex > currentIndex
}

// referralGroupMultiplierFor looks up the inviter's group multiplier. The
// inviter's own group decides the rate, mirroring how group ratios work
// elsewhere.
func referralGroupMultiplierFor(inviterId int) float64 {
	user, err := GetUserCache(inviterId)
	if err != nil {
		return 1
	}
	return operation_setting.ReferralProfitShareMultiplier(strings.TrimSpace(user.Group))
}

// validateReferralGroupNames rejects an option value that names a user group the
// platform does not define. The settings packages cannot reach the group list
// (import cycle), so the existence check lives here where ratio_setting is
// already used.
func validateReferralGroupNames(value string) error {
	multipliers := make(map[string]float64)
	if err := common.UnmarshalJsonStr(value, &multipliers); err == nil {
		for group := range multipliers {
			if !referralGroupExists(group) {
				return common.NewMessage("Referral setting references an unknown user group: {{group}}", map[string]any{"group": group})
			}
		}
		return nil
	}
	rules := make([]struct {
		Group string `json:"group"`
	}, 0)
	if err := common.UnmarshalJsonStr(value, &rules); err != nil {
		return nil
	}
	for _, rule := range rules {
		if !referralGroupExists(strings.TrimSpace(rule.Group)) {
			return common.NewMessage("Referral setting references an unknown user group: {{group}}", map[string]any{"group": rule.Group})
		}
	}
	return nil
}

func referralGroupExists(group string) bool {
	if group == "" {
		return false
	}
	_, ok := ratio_setting.GetGroupRatioCopy()[group]
	return ok
}
