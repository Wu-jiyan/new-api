package operation_setting

import (
	"math"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/setting/config"
)

const (
	ReferralUpgradeEnabledOptionKey = "referral_upgrade_setting.enabled"
	ReferralUpgradeRulesOptionKey   = "referral_upgrade_setting.rules"

	// ReferralUpgradeMetricTopup measures the money the user paid in, in USD.
	ReferralUpgradeMetricTopup = "topup"
	// ReferralUpgradeMetricEarned measures the commission the user has earned as
	// an inviter, in USD.
	ReferralUpgradeMetricEarned = "referral_earned"
)

// ReferralUpgradeRule promotes a user into Group once the metric reaches
// Threshold. Rules are evaluated in order, and the array order is the tier
// order: the last matching rule wins.
type ReferralUpgradeRule struct {
	Metric    string  `json:"metric"`
	Threshold float64 `json:"threshold"`
	Group     string  `json:"group"`
}

// ReferralUpgradeSetting turns referral milestones into user-group promotion.
type ReferralUpgradeSetting struct {
	Enabled bool                  `json:"enabled"`
	Rules   []ReferralUpgradeRule `json:"rules"`
}

var referralUpgradeSetting = ReferralUpgradeSetting{}

func init() {
	config.GlobalConfig.Register("referral_upgrade_setting", &referralUpgradeSetting)
}

func GetReferralUpgradeSetting() *ReferralUpgradeSetting {
	return &referralUpgradeSetting
}

// ReferralUpgradeRules returns the configured rules, dropping any rule that
// could not be applied so a bad entry can only skip a tier, never promote a
// user with an unbounded target. Group existence is checked by
// model.ValidateOption, which can see the group list.
func ReferralUpgradeRules() []ReferralUpgradeRule {
	setting := referralUpgradeSetting
	if !setting.Enabled {
		return nil
	}
	rules := make([]ReferralUpgradeRule, 0, len(setting.Rules))
	for _, rule := range setting.Rules {
		if !isValidReferralUpgradeMetric(rule.Metric) {
			continue
		}
		if math.IsNaN(rule.Threshold) || math.IsInf(rule.Threshold, 0) || rule.Threshold <= 0 {
			continue
		}
		group := strings.TrimSpace(rule.Group)
		if group == "" {
			continue
		}
		rules = append(rules, ReferralUpgradeRule{Metric: rule.Metric, Threshold: rule.Threshold, Group: group})
	}
	return rules
}

func isValidReferralUpgradeMetric(metric string) bool {
	return metric == ReferralUpgradeMetricTopup || metric == ReferralUpgradeMetricEarned
}

// ValidateReferralUpgradeRules rejects a rule list the promotion cannot apply.
func ValidateReferralUpgradeRules(value string) error {
	rules := make([]ReferralUpgradeRule, 0)
	if err := common.UnmarshalJsonStr(value, &rules); err != nil {
		return common.NewMessage("Referral upgrade rules must be a JSON array")
	}
	for _, rule := range rules {
		if !isValidReferralUpgradeMetric(rule.Metric) {
			return common.NewMessage("Referral upgrade metric must be topup or referral_earned")
		}
		if math.IsNaN(rule.Threshold) || math.IsInf(rule.Threshold, 0) || rule.Threshold <= 0 {
			return common.NewMessage("Referral upgrade threshold must be a positive number")
		}
		group := strings.TrimSpace(rule.Group)
		if group == "" {
			return common.NewMessage("Referral upgrade rule must name a target user group")
		}
	}
	return nil
}
