package model

import (
	"math"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/pkg/billingexpr"
	"github.com/QuantumNous/new-api/relaykit/dto"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// A time-window rule must be evaluated at the request instant, not at the
// moment the consume log is written. Repricing a 10:00 request at 20:00
// would drop the peak multiplier and understate cost by half.
func TestCalculateModelCostExpressionUsesRequestTime(t *testing.T) {
	const expr = `(tier("base", p * 1 + c * 4)) * (hour("Asia/Shanghai") >= 9 && hour("Asia/Shanghai") < 12 ? 2 : 1)`
	mc := dto.ChannelModelCost{BillingExpr: expr}
	tokens := map[string]interface{}{
		"billing_tokens": map[string]float64{"p": 1_000_000, "c": 0, "len": 1_000_000},
	}
	cst := time.FixedZone("CST", 8*60*60)

	peak := CalculateModelCost(mc, 1, 1_000_000, 0, tokens,
		&billingexpr.RequestInput{Now: time.Date(2026, 1, 1, 10, 0, 0, 0, cst)})
	offPeak := CalculateModelCost(mc, 1, 1_000_000, 0, tokens,
		&billingexpr.RequestInput{Now: time.Date(2026, 1, 1, 20, 0, 0, 0, cst)})

	assert.InDelta(t, 2*common.QuotaPerUnit, peak, 1e-6, "10:00 falls in the doubled window")
	assert.InDelta(t, 1*common.QuotaPerUnit, offPeak, 1e-6, "20:00 is outside the doubled window")
}

func TestCalculateChannelCost(t *testing.T) {
	tests := []struct {
		name       string
		settings   *dto.ChannelCostSettings
		quota      int
		groupRatio float64
		want       float64
	}{
		{"nil settings", nil, 1000, 1, 0},
		{"disabled", &dto.ChannelCostSettings{Enabled: false}, 1000, 1, 0},
		{"discount normal", &dto.ChannelCostSettings{Enabled: true, Mode: dto.ChannelCostModeDiscount, Discount: 0.5}, 1000, 2, 250},
		{"discount groupRatio zero", &dto.ChannelCostSettings{Enabled: true, Mode: dto.ChannelCostModeDiscount, Discount: 0.5}, 1000, 0, 0},
		{"discount ratio one", &dto.ChannelCostSettings{Enabled: true, Mode: dto.ChannelCostModeDiscount, Discount: 1}, 500000, 1, 500000},
		{"fixed normal", &dto.ChannelCostSettings{Enabled: true, Mode: dto.ChannelCostModeFixed, FixedPrice: 0.001}, 1000, 1, 0.001 * common.QuotaPerUnit},
		{"fixed five-decimal precision", &dto.ChannelCostSettings{Enabled: true, Mode: dto.ChannelCostModeFixed, FixedPrice: 0.00001}, 1000, 1, 0.00001 * common.QuotaPerUnit},
		{"fixed zero price", &dto.ChannelCostSettings{Enabled: true, Mode: dto.ChannelCostModeFixed, FixedPrice: 0}, 1000, 1, 0},
		{"unknown mode", &dto.ChannelCostSettings{Enabled: true, Mode: "percent", Discount: 0.5}, 1000, 1, 0},
		// 用户场景：quota=19，分组倍率 0.2，渠道折扣 0.1 → 成本应为 9.5（不丢精度）
		{"discount fractional keeps precision", &dto.ChannelCostSettings{Enabled: true, Mode: dto.ChannelCostModeDiscount, Discount: 0.1}, 19, 0.2, 9.5},
		{"discount three-decimal precision", &dto.ChannelCostSettings{Enabled: true, Mode: dto.ChannelCostModeDiscount, Discount: 0.075}, 1000, 1, 75},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := CalculateChannelCost(tt.settings, tt.quota, tt.groupRatio); math.Abs(got-tt.want) > 1e-9 {
				t.Fatalf("CalculateChannelCost() = %v, want %v", got, tt.want)
			}
		})
	}
}

func TestCalculateModelCost(t *testing.T) {
	tests := []struct {
		name       string
		mc         dto.ChannelModelCost
		discount   float64
		prompt     int
		completion int
		other      map[string]interface{}
		want       float64
	}{
		{"per-call price", dto.ChannelModelCost{ModelPrice: 0.001}, 1, 0, 0, nil, 0.001 * common.QuotaPerUnit},
		// Free 覆盖所有倍率：即使带着非零倍率，上游 0 元定价也必须算出 0 成本。
		{"free model ignores ratios", dto.ChannelModelCost{Free: true, ModelRatio: 1, CompletionRatio: 2, CacheRatio: 0.5}, 1, 1000, 100, nil, 0},
		// 上游表达式计价：用结算时落盘的 billing_tokens 重算上游真实标价成本。
		// p=1e6, c=0 → 表达式得 2e6 → /1e6 = $2 → ×折扣0.5 ×QuotaPerUnit。
		{
			name:       "billing expression uses logged billing tokens",
			mc:         dto.ChannelModelCost{BillingExpr: `tier("base", p * 2 + c * 8)`},
			discount:   0.5,
			prompt:     1_000_000,
			completion: 0,
			other: map[string]interface{}{
				"billing_tokens": map[string]float64{"p": 1_000_000, "c": 0, "len": 1_000_000},
			},
			want: 0.5 * 2 * common.QuotaPerUnit,
		},
		{
			// 日志里没有 billing_tokens 时退化为按 prompt/completion 求值。
			name:       "billing expression falls back to prompt and completion",
			mc:         dto.ChannelModelCost{BillingExpr: `tier("base", p * 2 + c * 8)`},
			discount:   1,
			prompt:     1_000_000,
			completion: 0,
			other:      nil,
			want:       2 * common.QuotaPerUnit,
		},
		{
			// 表达式非法：必须回退反推（由调用方处理），不能静默变成 0 成本。
			name:       "invalid billing expression yields zero cost",
			mc:         dto.ChannelModelCost{BillingExpr: `tier("base", p * )`},
			discount:   1,
			prompt:     1_000_000,
			completion: 0,
			other:      nil,
			want:       0,
		},
		{"per-call price with discount", dto.ChannelModelCost{ModelPrice: 0.001}, 0.5, 0, 0, nil, 0.001 * 0.5 * common.QuotaPerUnit},
		{"basic ratio", dto.ChannelModelCost{ModelRatio: 1, CompletionRatio: 2}, 1, 1000, 100, nil, 1200},
		{"ratio with discount", dto.ChannelModelCost{ModelRatio: 1, CompletionRatio: 2}, 0.5, 1000, 100, nil, 600},
		{"cache read", dto.ChannelModelCost{ModelRatio: 1, CompletionRatio: 1, CacheRatio: 0.5}, 1, 1000, 0,
			map[string]interface{}{"cache_tokens": 200, "cache_ratio": 0.5}, 900},
		{"image", dto.ChannelModelCost{ModelRatio: 1, CompletionRatio: 1, ImageRatio: 1.5}, 1, 1000, 0,
			map[string]interface{}{"image_output": 100, "image_ratio": 1.5}, 1050},
		{"claude cache not subtracted", dto.ChannelModelCost{ModelRatio: 1, CompletionRatio: 1, CacheRatio: 0.5}, 1, 1000, 0,
			map[string]interface{}{"usage_semantic": "anthropic", "cache_tokens": 200, "cache_ratio": 0.5}, 1100},
		{"audio", dto.ChannelModelCost{ModelRatio: 1, CompletionRatio: 1, AudioRatio: 2, AudioCompletionRatio: 3}, 1, 1000, 0,
			map[string]interface{}{"audio_input": 100, "audio_output": 50, "audio_ratio": 2, "audio_completion_ratio": 3}, 1350},
		{"zero cost returns zero", dto.ChannelModelCost{ModelRatio: 1, CompletionRatio: 1}, 1, 0, 0, nil, 0},
		{"fractional keeps precision", dto.ChannelModelCost{ModelRatio: 1, CompletionRatio: 1}, 0.5, 19, 0, nil, 9.5},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := CalculateModelCost(tt.mc, tt.discount, tt.prompt, tt.completion, tt.other, nil); math.Abs(got-tt.want) > 1e-9 {
				t.Fatalf("CalculateModelCost() = %v, want %v", got, tt.want)
			}
		})
	}
}

func TestGlobalModelCostFromOtherUsesCacheCreationRatio(t *testing.T) {
	mc := globalModelCostFromOther("gpt-5.6-sol", map[string]interface{}{
		"model_ratio":          1.0,
		"completion_ratio":     1.0,
		"cache_ratio":          0.1,
		"cache_creation_ratio": 1.25,
	})
	if mc.CreateCacheRatio != 1.25 {
		t.Fatalf("CreateCacheRatio = %v, want 1.25", mc.CreateCacheRatio)
	}
	got := CalculateModelCost(mc, 1, 4387, 14, map[string]interface{}{
		"cache_tokens":          3840,
		"cache_creation_tokens": 0,
		"cache_creation_ratio":  1.25,
	}, nil)
	if got != 945 {
		t.Fatalf("cache cost = %v, want 945", got)
	}
}

// 纯文本表达式不会落盘 billing_tokens（只有引用 img_cr 时才写），此时成本必须按
// BuildTieredTokenParams 的规则把缓存从 p 扣除后按 cr 计价。否则收入侧按缓存价收、
// 成本侧按全价输入付，同一请求成本翻数倍，利润日志显示为负。
func TestCalculateModelCostExpressionNormalizesCacheFromLog(t *testing.T) {
	const expr = `tier("base", p * 1 + c * 4 + cr * 0.02)`
	mc := dto.ChannelModelCost{BillingExpr: expr}
	other := map[string]interface{}{"cache_tokens": 84_864}

	// p = 86030-84864 = 1166, c = 273 → 1166 + 1092 + 1697.28 = 3955.28（$/1M 刻度）
	got := CalculateModelCost(mc, 0.1, 86_030, 273, other, nil)
	assert.InDelta(t, 3955.28/1_000_000*common.QuotaPerUnit*0.1, got, 1e-6)

	// 整段 prompt 按输入价计的结果必须远高于拆分后的成本，否则说明缓存没被扣除。
	rawPrompt := CalculateModelCost(mc, 0.1, 86_030, 273, nil, nil)
	assert.Greater(t, rawPrompt, got*10)

	// 表达式没有引用 cr 时缓存留在 p 里按输入价计，两侧口径保持一致。
	noCacheVar := CalculateModelCost(
		dto.ChannelModelCost{BillingExpr: `tier("base", p * 1 + c * 4)`}, 0.1, 86_030, 273, other, nil)
	assert.InDelta(t, (86_030+273*4)/1_000_000.0*common.QuotaPerUnit*0.1, noCacheVar, 1e-6)
}

func TestAttachChannelCostWritesAdminScope(t *testing.T) {
	settings := &dto.ChannelCostSettings{Enabled: true, Mode: dto.ChannelCostModeDiscount, Discount: 0.5}
	other := NewLogOther()
	other.SetPublic("group_ratio", 2.0)

	attachChannelCost(other, settings, 1000, 250)

	snapshot := other.Snapshot()
	if _, ok := snapshot["channel_cost"]; ok {
		t.Fatalf("channel_cost must not leak into the user-visible top level")
	}
	adminInfo, ok := snapshot["admin_info"].(map[string]any)
	if !ok {
		t.Fatalf("admin_info missing from snapshot: %v", snapshot)
	}
	cost, ok := adminInfo["channel_cost"].(map[string]any)
	if !ok {
		t.Fatalf("admin_info.channel_cost missing: %v", adminInfo)
	}
	if cost["cost"] != 250.0 || cost["profit"] != 750.0 {
		t.Fatalf("unexpected cost snapshot: %v", cost)
	}
}

func TestChannelCostSettingsPreservePrecision(t *testing.T) {
	settings := dto.ChannelCostSettings{
		Enabled:    true,
		Mode:       dto.ChannelCostModeDiscount,
		Discount:   0.075,
		FixedPrice: 0.00001,
	}
	require.NoError(t, settings.Validate())

	channel := &Channel{}
	channel.SetCostSettings(settings)
	got := channel.GetCostSettings()
	assert.Equal(t, 0.075, got.Discount)
	assert.Equal(t, 0.00001, got.FixedPrice)

	other := NewLogOther()
	attachChannelCost(other, &got, 1000, 75)
	adminInfo, ok := other.Snapshot()["admin_info"].(map[string]any)
	require.True(t, ok, "admin_info missing from snapshot")
	snapshot, ok := adminInfo[channelCostAdminKey].(map[string]any)
	require.True(t, ok, "admin_info.%s missing from snapshot", channelCostAdminKey)
	assert.Equal(t, 0.075, snapshot["discount"])
	assert.Equal(t, 0.00001, snapshot["fixed_price"])
}
