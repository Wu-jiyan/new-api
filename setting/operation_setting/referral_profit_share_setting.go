package operation_setting

import (
	"math"
	"strconv"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/setting/config"
)

const (
	ReferralProfitShareRatioOptionKey       = "referral_profit_share_setting.ratio"
	ReferralProfitShareDisplayModeOptionKey = "referral_profit_share_setting.display_mode"
	ReferralProfitShareBaseModeOptionKey    = "referral_profit_share_setting.base_mode"

	// ReferralProfitShareDisplayVague tells the inviter only that a share of
	// the platform's profit is paid out, without publishing the rate.
	ReferralProfitShareDisplayVague = "vague"
	// ReferralProfitShareDisplayPercent publishes the configured rate.
	ReferralProfitShareDisplayPercent = "percent"

	// maxReferralProfitShareRatio keeps the payout inside the profit: sharing
	// more than 100% would pay the inviter more than the platform earned.
	maxReferralProfitShareRatio = 100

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
