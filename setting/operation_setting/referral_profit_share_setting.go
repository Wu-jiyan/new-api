package operation_setting

import (
	"math"
	"strconv"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/setting/config"
)

const (
	ReferralProfitShareRatioOptionKey       = "referral_profit_share_setting.ratio"
	ReferralProfitShareDisplayModeOptionKey = "referral_profit_share_setting.display_mode"
	ReferralProfitShareBaseModeOptionKey    = "referral_profit_share_setting.base_mode"
	ReferralProfitShareMultipliersOptionKey = "referral_profit_share_setting.group_multipliers"

	// ReferralProfitShareDisplayVague tells the inviter only that a share of
	// the platform's profit is paid out, without publishing the rate.
	ReferralProfitShareDisplayVague = "vague"
	// ReferralProfitShareDisplayPercent publishes the configured rate.
	ReferralProfitShareDisplayPercent = "percent"

	// maxReferralProfitShareRatio keeps the payout inside the profit: sharing
	// more than 100% would pay the inviter more than the platform earned.
	maxReferralProfitShareRatio = 100
	// maxReferralGroupMultiplier keeps one mistyped group entry from paying an
	// unbounded multiple of the configured rate.
	maxReferralGroupMultiplier = 10

	// ReferralProfitShareBaseProfit pays from the platform margin of each
	// request (what the user paid minus the channel cost).
	ReferralProfitShareBaseProfit = "profit"
	// ReferralProfitShareBaseTopup pays a share of the money an invited user
	// actually tops up.
	ReferralProfitShareBaseTopup = "topup"
)

// ReferralProfitShareSetting pays an inviter a share of the platform's profit
// on every request the invited user consumes, on top of the fixed bonus granted
// at registration.
type ReferralProfitShareSetting struct {
	// Enabled turns the profit share on. Off pays nothing.
	Enabled bool `json:"enabled"`
	// Ratio is the percentage of the platform's profit paid to the inviter.
	Ratio float64 `json:"ratio"`
	// DisplayMode decides what the inviter sees: the wording only, or the rate.
	DisplayMode string `json:"display_mode"`
	// BaseMode decides what the share is computed from: request profit, or the
	// amount an invited user tops up.
	BaseMode string `json:"base_mode"`
	// GroupMultipliers scales the rate for an inviter in a given user group, so
	// a high-tier group can earn more from the same referral. A group absent
	// from the map keeps the base rate (multiplier 1).
	GroupMultipliers map[string]float64 `json:"group_multipliers"`
}

var referralProfitShareSetting = ReferralProfitShareSetting{
	DisplayMode: ReferralProfitShareDisplayVague,
	BaseMode:    ReferralProfitShareBaseProfit,
}

func init() {
	config.GlobalConfig.Register("referral_profit_share_setting", &referralProfitShareSetting)
}

func GetReferralProfitShareSetting() *ReferralProfitShareSetting {
	return &referralProfitShareSetting
}

// ReferralProfitShareRatioPercent is the rate the settlement applies. It is 0
// whenever the share is off or the rate is unusable, so a bad value can only
// ever pay nothing instead of paying an unbounded amount.
func ReferralProfitShareRatioPercent() float64 {
	setting := referralProfitShareSetting
	if !setting.Enabled {
		return 0
	}
	ratio := setting.Ratio
	if math.IsNaN(ratio) || math.IsInf(ratio, 0) || ratio <= 0 {
		return 0
	}
	return math.Min(ratio, maxReferralProfitShareRatio)
}

// ReferralProfitShareDisplayMode returns the configured mode, falling back to
// the vague wording for any value the admin form did not write.
func ReferralProfitShareDisplayMode() string {
	if referralProfitShareSetting.DisplayMode == ReferralProfitShareDisplayPercent {
		return ReferralProfitShareDisplayPercent
	}
	return ReferralProfitShareDisplayVague
}

// ReferralProfitShareBaseMode returns the configured base, falling back to the
// request-profit base for any value the admin form did not write.
func ReferralProfitShareBaseMode() string {
	if referralProfitShareSetting.BaseMode == ReferralProfitShareBaseTopup {
		return ReferralProfitShareBaseTopup
	}
	return ReferralProfitShareBaseProfit
}

// ReferralProfitShareMultiplier returns the rate multiplier for the inviter's
// user group. Out-of-range values fall back to 1 so a bad admin entry can only
// ever pay the normal rate, never an unbounded multiple of it.
func ReferralProfitShareMultiplier(userGroup string) float64 {
	multiplier, ok := referralProfitShareSetting.GroupMultipliers[userGroup]
	if !ok {
		return 1
	}
	if math.IsNaN(multiplier) || math.IsInf(multiplier, 0) || multiplier < 0 || multiplier > maxReferralGroupMultiplier {
		return 1
	}
	return multiplier
}

// ValidateReferralProfitShareRatio rejects a rate that is not a number or that
// would pay out more than the platform earned.
func ValidateReferralProfitShareRatio(value string) error {
	ratio, err := strconv.ParseFloat(value, 64)
	if err != nil {
		return common.NewMessage("Profit share ratio must be a number")
	}
	if math.IsNaN(ratio) || math.IsInf(ratio, 0) || ratio < 0 || ratio > maxReferralProfitShareRatio {
		return common.NewMessage("Profit share ratio must be between 0 and 100")
	}
	return nil
}

// ValidateReferralProfitShareDisplayMode rejects a mode the user-side card
// cannot render.
func ValidateReferralProfitShareDisplayMode(value string) error {
	switch value {
	case ReferralProfitShareDisplayVague, ReferralProfitShareDisplayPercent:
		return nil
	default:
		return common.NewMessage("Profit share display mode must be vague or percent")
	}
}

// ValidateReferralProfitShareBaseMode rejects a base the settlement cannot pay.
func ValidateReferralProfitShareBaseMode(value string) error {
	switch value {
	case ReferralProfitShareBaseProfit, ReferralProfitShareBaseTopup:
		return nil
	default:
		return common.NewMessage("Profit share base must be profit or topup")
	}
}

// ValidateReferralProfitShareMultipliers rejects a JSON map that is not an
// object of group names to numbers, or a multiplier outside the allowed range.
// Existence of the named groups is checked where the group list is available
// (model.ValidateOption), because this package cannot import ratio_setting.
func ValidateReferralProfitShareMultipliers(value string) error {
	multipliers := make(map[string]float64)
	if err := common.UnmarshalJsonStr(value, &multipliers); err != nil {
		return common.NewMessage("Profit share multipliers must be a JSON object of group names to numbers")
	}
	for group, multiplier := range multipliers {
		if strings.TrimSpace(group) == "" {
			return common.NewMessage("Profit share multipliers must name a user group")
		}
		if math.IsNaN(multiplier) || math.IsInf(multiplier, 0) || multiplier < 0 || multiplier > maxReferralGroupMultiplier {
			return common.NewMessage("Profit share multiplier must be between 0 and 10")
		}
	}
	return nil
}
