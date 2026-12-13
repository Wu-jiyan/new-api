package model

import (
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/logger"
	"github.com/QuantumNous/new-api/pkg/billingexpr"
	"github.com/QuantumNous/new-api/relaykit/dto"
	"github.com/QuantumNous/new-api/setting/ratio_setting"

	"github.com/shopspring/decimal"
	"gorm.io/gorm"
)

// channelCostAdminKey is the admin_info key the per-request cost snapshot is
// written under. The referral profit share keys off the same name to tell a
// cost-tracked channel from an unconfigured one.
const channelCostAdminKey = "channel_cost"

// ChannelProfitSummary 利润聚合汇总。
// Revenue/Cost/Count 为调用侧（含充值日志的收入为 0、成本为让利额度）；
// TopupConcession/TopupCount 单独汇总充值让利（充值本身不产生利润，折扣让利计入成本）。
type ChannelProfitSummary struct {
	Revenue          int64   `json:"revenue" gorm:"column:revenue"`
	Cost             float64 `json:"cost" gorm:"column:cost"`
	Count            int64   `json:"count" gorm:"column:count"`
	TopupConcession  float64 `json:"topup_concession" gorm:"column:topup_concession"`
	TopupCount       int64   `json:"topup_count" gorm:"column:topup_count"`
	GachaRevenue     int64   `json:"gacha_revenue" gorm:"column:gacha_revenue"`           // 抽卡收入（卡包购买）
	GachaConsumeCost float64 `json:"gacha_consume_cost" gorm:"column:gacha_consume_cost"` // 抽卡卡调用成本
}

// ChannelProfitRow 按渠道 / 按模型的利润聚合行。
type ChannelProfitRow struct {
	ChannelID int     `json:"channel_id" gorm:"column:channel_id"`
	ModelName string  `json:"model_name" gorm:"column:model_name"`
	Revenue   int64   `json:"revenue" gorm:"column:revenue"`
	Cost      float64 `json:"cost" gorm:"column:cost"`
	Count     int64   `json:"count" gorm:"column:count"`
}

// ChannelProfitTrend 按时间桶的利润趋势点。
type ChannelProfitTrend struct {
	Bucket  int64   `json:"bucket" gorm:"column:bucket"`
	Revenue int64   `json:"revenue" gorm:"column:revenue"`
	Cost    float64 `json:"cost" gorm:"column:cost"`
	Count   int64   `json:"count" gorm:"column:count"`
}

// SumChannelProfit 从日志聚合利润数据。
// 纳入调用日志（LogTypeConsume）与充值日志（LogTypeTopup）：
//   - 调用日志：quota 为用户实扣（营收），cost_quota 为渠道成本（支出）；
//     仅统计写入成本快照的调用日志，未启用成本渠道的历史收入直接丢弃；
//   - 充值日志：quota 恒为 0（充值本身不产生营收），cost_quota 为折扣让利额度（支出），
//     该让利在用户后续调用时由渠道成本差价赚回，因此计入总成本即可得到真实净利润。
//
// startTimestamp/endTimestamp 为 0 表示不限；channelID 为 0 表示不限；modelName 为空表示不限；
// granularity 为时间桶步长（秒），>0 时返回按桶聚合的利润趋势。
func SumChannelProfit(startTimestamp int64, endTimestamp int64, channelID int, modelName string, granularity int64) (ChannelProfitSummary, []ChannelProfitRow, []ChannelProfitRow, []ChannelProfitTrend, error) {
	build := func() *gorm.DB {
		tx := LOG_DB.Table("logs")
		if startTimestamp != 0 {
			tx = tx.Where("created_at >= ?", startTimestamp)
		}
		if endTimestamp != 0 {
			tx = tx.Where("created_at <= ?", endTimestamp)
		}
		if channelID != 0 {
			tx = tx.Where("channel_id = ?", channelID)
		}
		if modelName != "" {
			tx = tx.Where("model_name = ?", modelName)
		}
		return tx
	}

	// 普通调用收入：含成本快照，且排除抽卡权益消费（额度在买卡时已计收入）
	profitLogs := func() *gorm.DB {
		tx := build()
		return tx.Where("type = ? OR (type = ? AND other LIKE ? AND other NOT LIKE ?)",
			LogTypeTopup, LogTypeConsume, "%\"channel_cost\"%", GachaConsumeLogMarker)
	}
	consumeLogs := func() *gorm.DB {
		tx := build().Where("type = ?", LogTypeConsume)
		return tx.Where("other LIKE ?", "%\"channel_cost\"%").Where("other NOT LIKE ?", GachaConsumeLogMarker)
	}
	// 抽卡权益消费：只计成本与用量，不计收入
	gachaConsumeLogs := func() *gorm.DB {
		return build().Where("type = ?", LogTypeConsume).Where("other LIKE ?", GachaConsumeLogMarker)
	}
	// 抽卡收入：卡包购买（LogTypeGacha）
	gachaRevenueLogs := func() *gorm.DB {
		return build().Where("type = ?", LogTypeGacha)
	}

	var summary ChannelProfitSummary
	if err := profitLogs().Select("COALESCE(SUM(quota), 0) AS revenue, COALESCE(SUM(cost_quota), 0) AS cost, COUNT(*) AS count").Scan(&summary).Error; err != nil {
		return summary, nil, nil, nil, err
	}

	// 抽卡收入累加到营收，卡消费成本累加到总成本
	var gachaRev ChannelProfitSummary
	if err := gachaRevenueLogs().Select("COALESCE(SUM(quota), 0) AS gacha_revenue, COUNT(*) AS count").Scan(&gachaRev).Error; err != nil {
		return summary, nil, nil, nil, err
	}
	var gachaConsume ChannelProfitSummary
	if err := gachaConsumeLogs().Select("COALESCE(SUM(cost_quota), 0) AS gacha_consume_cost").Scan(&gachaConsume).Error; err != nil {
		return summary, nil, nil, nil, err
	}
	summary.GachaRevenue = gachaRev.GachaRevenue
	summary.GachaConsumeCost = gachaConsume.GachaConsumeCost
	summary.Revenue += gachaRev.GachaRevenue
	summary.Cost += gachaConsume.GachaConsumeCost
	summary.Count += gachaRev.Count

	var byChannel []ChannelProfitRow
	if err := profitLogs().Select("channel_id, COALESCE(SUM(quota), 0) AS revenue, COALESCE(SUM(cost_quota), 0) AS cost, COUNT(*) AS count").
		Where("channel_id != 0").Group("channel_id").Scan(&byChannel).Error; err != nil {
		return summary, nil, nil, nil, err
	}

	// 按模型聚合仅统计调用日志（充值日志无模型概念，避免空模型行）。
	var byModel []ChannelProfitRow
	if err := consumeLogs().Select("model_name, COALESCE(SUM(quota), 0) AS revenue, COALESCE(SUM(cost_quota), 0) AS cost, COUNT(*) AS count").
		Group("model_name").Scan(&byModel).Error; err != nil {
		return summary, nil, nil, nil, err
	}

	// 充值让利单独汇总（供"充值让利"卡片与图表"充值"行展示）。
	var topup ChannelProfitSummary
	if err := build().Where("type = ?", LogTypeTopup).Select("COALESCE(SUM(cost_quota), 0) AS topup_concession, COUNT(*) AS topup_count").Scan(&topup).Error; err != nil {
		return summary, nil, nil, nil, err
	}
	summary.TopupConcession = topup.TopupConcession
	summary.TopupCount = topup.TopupCount

	// 调用侧利润趋势（仅写入成本快照的调用日志，按时间桶聚合）。
	var trend []ChannelProfitTrend
	if granularity > 0 {
		if err := consumeLogs().
			Select("(created_at / ?) * ? AS bucket, COALESCE(SUM(quota), 0) AS revenue, COALESCE(SUM(cost_quota), 0) AS cost, COUNT(*) AS count", granularity, granularity).
			Group("bucket").Order("bucket").Scan(&trend).Error; err != nil {
			return summary, nil, nil, nil, err
		}
	}

	return summary, byChannel, byModel, trend, nil
}

// CalculateTopupConcession 计算一笔充值的折扣让利额度（平台因折扣多送出的额度）。
// 充值本身不产生利润：用户实付金额按标准售价 Price 折算出的额度即为应给额度，
// 系统实际给出额度超过应给额度的部分即让利（亏损）；让利 ≤ 0（加价/克扣）时返回 0，
// 充值环节不记录正利润。
// 全程用 decimal 精确计算，避免浮点误差。
func CalculateTopupConcession(money float64, price float64, quotaPerUnit float64, creditedQuota int) float64 {
	if money <= 0 || price <= 0 || quotaPerUnit <= 0 || creditedQuota <= 0 {
		return 0
	}
	paidQuota := decimal.NewFromFloat(money).
		Div(decimal.NewFromFloat(price)).
		Mul(decimal.NewFromFloat(quotaPerUnit))
	concession := decimal.NewFromInt(int64(creditedQuota)).Sub(paidQuota)
	if concession.IsNegative() {
		return 0
	}
	result, _ := concession.Float64()
	return result
}

// CalculateChannelCost 计算一次调用的成本额度（固定模式 / 反推兜底）。
// 固定模式：成本 = FixedPrice × QuotaPerUnit（与用量无关）。
// 反推（折扣模式）：成本 = 模型标价配额 × 折扣系数，其中标价配额 = 用户实付 quota ÷ 分组倍率，
// 全程用 decimal 精确计算并保留小数，避免浮点除法与取整造成精度损失。
func CalculateChannelCost(settings *dto.ChannelCostSettings, quota int, groupRatio float64) float64 {
	if settings == nil || !settings.Enabled {
		return 0
	}
	switch settings.Mode {
	case dto.ChannelCostModeFixed:
		if settings.FixedPrice <= 0 {
			return 0
		}
		return settings.FixedPrice * common.QuotaPerUnit
	case dto.ChannelCostModeDiscount:
		if settings.Discount <= 0 || groupRatio <= 0 {
			return 0
		}
		cost := decimal.NewFromInt(int64(quota)).
			Div(decimal.NewFromFloat(groupRatio)).
			Mul(decimal.NewFromFloat(settings.Discount))
		result, _ := cost.Float64()
		return result
	default:
		return 0
	}
}

// CalculateModelCost 渠道价格表全倍率精确计算（复刻全局计费算法，用渠道自己的 ratio）。
//   - 该模型为 model_price（按次/按图）类型 → model_price × discount（每次调用）
//   - 否则按 ratio 复刻：base(prompt − cache/cc/image/audio 分量) + 各分量×各自倍率 + completion×completion_ratio，
//     再 × model_ratio × discount；Claude 语义下缓存读/写分量不减 base。
//
// other 需携带各计费路径写入的倍率明细（cache_tokens/cache_ratio、cache_creation_tokens[_5m/_1h]、
// image_output/image_ratio、audio_input/audio_output/audio_ratio/audio_completion_ratio、usage_semantic 等）。
func CalculateModelCost(mc dto.ChannelModelCost, discount float64, promptTokens int, completionTokens int, other map[string]interface{}, requestInput *billingexpr.RequestInput) float64 {
	// 上游显式 0 元定价：成本恒为 0，不做任何倍率计算。
	if mc.Free {
		return 0
	}

	// 按次/按图计费：成本 = 模型价格 × 折扣系数（每次调用）
	if mc.ModelPrice > 0 {
		return mc.ModelPrice * discount * common.QuotaPerUnit
	}

	// 上游表达式计价：用上游自己的公式重算一次，得到真实标价成本。
	// 这是上游的真实成本价（与本地计费无关），再乘渠道折扣。
	if mc.BillingExpr != "" {
		if cost, ok := calculateExprModelCost(mc.BillingExpr, discount, promptTokens, completionTokens, other, requestInput); ok {
			return cost
		}
		// 表达式不可求值（编译失败或缺少计费维度）时由调用方回退反推，
		// 这里返回 0 并用 ok=false 表明未算出。
		return 0
	}

	isClaude := readOtherString(other, "usage_semantic") == "anthropic" || readOtherBool(other, "claude")

	dPrompt := decimal.NewFromInt(int64(promptTokens))
	dCompletion := decimal.NewFromInt(int64(completionTokens))
	dModelRatio := decimal.NewFromFloat(mc.ModelRatio)
	dCompletionRatio := decimal.NewFromFloat(mc.CompletionRatio)
	dCacheRatio := decimal.NewFromFloat(mc.CacheRatio)
	dCcRatio := decimal.NewFromFloat(mc.CreateCacheRatio)
	dImageRatio := decimal.NewFromFloat(mc.ImageRatio)
	dAudioRatio := decimal.NewFromFloat(mc.AudioRatio)
	dAudioCompletionRatio := decimal.NewFromFloat(mc.AudioCompletionRatio)
	dDiscount := decimal.NewFromFloat(discount)

	base := dPrompt
	extra := decimal.Zero
	audioSpecialCost := decimal.Zero

	// 缓存读取
	if cacheTokens := readOtherInt(other, "cache_tokens"); cacheTokens > 0 {
		if !isClaude {
			base = base.Sub(decimal.NewFromInt(int64(cacheTokens)))
		}
		extra = extra.Add(decimal.NewFromInt(int64(cacheTokens)).Mul(dCacheRatio))
	}

	// 缓存写入（Claude 5m/1h 拆分）
	cc5m := readOtherInt(other, "cache_creation_tokens_5m")
	cc1h := readOtherInt(other, "cache_creation_tokens_1h")
	ccTokens := readOtherInt(other, "cache_creation_tokens")
	if isClaude {
		if cc5m > 0 {
			extra = extra.Add(decimal.NewFromInt(int64(cc5m)).Mul(decimal.NewFromFloat(readOtherFloat(other, "cache_creation_ratio_5m"))))
		}
		if cc1h > 0 {
			extra = extra.Add(decimal.NewFromInt(int64(cc1h)).Mul(decimal.NewFromFloat(readOtherFloat(other, "cache_creation_ratio_1h"))))
		}
		if ccTokens > 0 {
			remaining := ccTokens - cc5m - cc1h
			if remaining < 0 {
				remaining = 0
			}
			extra = extra.Add(decimal.NewFromInt(int64(remaining)).Mul(dCcRatio))
		}
	} else if ccTokens > 0 {
		base = base.Sub(decimal.NewFromInt(int64(ccTokens)))
		extra = extra.Add(decimal.NewFromInt(int64(ccTokens)).Mul(dCcRatio))
	}

	// 图像
	if imgTokens := readOtherInt(other, "image_output"); imgTokens > 0 {
		base = base.Sub(decimal.NewFromInt(int64(imgTokens)))
		extra = extra.Add(decimal.NewFromInt(int64(imgTokens)).Mul(dImageRatio))
	}

	// 音频（WSS / 音频路径）
	audioInput := readOtherInt(other, "audio_input")
	audioOutput := readOtherInt(other, "audio_output")
	if audioInput > 0 || audioOutput > 0 {
		base = base.Sub(decimal.NewFromInt(int64(audioInput))).Sub(decimal.NewFromInt(int64(audioOutput)))
		extra = extra.Add(decimal.NewFromInt(int64(audioInput)).Mul(dAudioRatio))
		extra = extra.Add(decimal.NewFromInt(int64(audioOutput)).Mul(dAudioRatio).Mul(dAudioCompletionRatio))
	}

	// Gemini 音频特殊独立计价（文本路径）
	if readOtherBool(other, "audio_input_seperate_price") {
		audioInputTokens := readOtherInt(other, "audio_input_token_count")
		audioInputPrice := readOtherFloat(other, "audio_input_price")
		if audioInputTokens > 0 && audioInputPrice > 0 {
			base = base.Sub(decimal.NewFromInt(int64(audioInputTokens)))
			audioSpecialCost = audioSpecialCost.Add(decimal.NewFromFloat(audioInputPrice).
				Div(decimal.NewFromInt(1000000)).
				Mul(decimal.NewFromInt(int64(audioInputTokens))).
				Mul(dDiscount).
				Mul(decimal.NewFromFloat(common.QuotaPerUnit)))
		}
	}

	// OpenAI cache-write usage reports unadjusted prefix counts，叠加可能超出 prompt，钳制为 0。
	if base.IsNegative() {
		base = decimal.Zero
	}

	promptQuota := base.Add(extra)
	completionQuota := dCompletion.Mul(dCompletionRatio)
	total := promptQuota.Add(completionQuota).Mul(dModelRatio).Mul(dDiscount).Add(audioSpecialCost)
	if total.IsNegative() {
		total = decimal.Zero
	}
	result, _ := total.Float64()
	return result
}

// billingTokensFromLog 读取结算时落盘的计费 token 维度。表达式按这些维度计价，
// 因此必须复用结算当时的实际取值，而不是重新按用量推算。
// 落盘缺失时（纯文本表达式不写 billing_tokens）按日志用量明细重建归一化后的维度，
// 规则与 service.BuildTieredTokenParams 一致，见 exprTokenParamsFromLog。
func billingTokensFromLog(expr, exprHash string, other map[string]interface{}, promptTokens, completionTokens int) billingexpr.TokenParams {
	values, ok := other["billing_tokens"].(map[string]float64)
	if !ok {
		// JSON 反序列化后可能是 map[string]any，退化读取。
		if raw, exists := other["billing_tokens"]; exists {
			if converted, convertedOK := raw.(map[string]any); convertedOK {
				for key, value := range converted {
					if number, numberOK := value.(float64); numberOK {
						values[key] = number
					}
				}
				ok = len(values) > 0
			}
		}
	}
	if !ok {
		return exprTokenParamsFromLog(expr, exprHash, other, promptTokens, completionTokens)
	}
	params := billingexpr.TokenParams{
		P:   values["p"],
		C:   values["c"],
		Len: values["len"],
	}
	params.CR = values["cr"]
	params.CC = values["cc"]
	params.CC1h = values["cc1h"]
	params.Img = values["img"]
	params.ImgCR = values["img_cr"]
	params.ImgO = values["img_o"]
	params.AI = values["ai"]
	params.AO = values["ao"]
	return params
}

// exprTokenParamsFromLog 在日志未冻结 billing_tokens 时重建计价维度：表达式引用了某个
// 子类别变量才把它从 p/c 扣除，len 始终是完整输入上下文长度。
//
// 直接把 logs.prompt_tokens 当 p 会把缓存 token 按全价输入计入渠道成本——收入侧按缓存价
// 收费、成本侧按输入价付费，同一请求成本被放大数倍，利润日志显示为负。
// prompt 图片 token（img）在消费日志里没有落盘键，无法重建，保持留在 p 里按输入价计。
func exprTokenParamsFromLog(expr, exprHash string, other map[string]interface{}, promptTokens, completionTokens int) billingexpr.TokenParams {
	usedVars := billingexpr.UsedVarsByHash(expr, exprHash)
	p := float64(promptTokens)
	c := float64(completionTokens)
	cr := float64(readOtherInt(other, "cache_tokens"))
	cc := float64(readOtherInt(other, "cache_creation_tokens"))
	if cc5m := float64(readOtherInt(other, "cache_creation_tokens_5m")); cc5m > 0 {
		cc = cc5m
	}
	cc1h := float64(readOtherInt(other, "cache_creation_tokens_1h"))
	isClaude := readOtherString(other, "usage_semantic") == "anthropic" || readOtherBool(other, "claude")

	inputLen := p
	if isClaude {
		inputLen = p + cr + cc + cc1h
		// Claude 的 input_tokens 不含缓存读取：表达式没给缓存定价时并回输入。
		if !usedVars["cr"] {
			p += cr
		}
	} else {
		if usedVars["cr"] {
			p -= cr
		}
		if usedVars["cc"] {
			p -= cc
		}
		if usedVars["cc1h"] {
			p -= cc1h
		}
		if usedVars["img_cr"] {
			p -= float64(readOtherInt(other, "image_cache_tokens"))
		}
		if usedVars["ai"] {
			p -= float64(readOtherInt(other, "audio_input"))
		}
		if usedVars["img_o"] {
			c -= float64(readOtherInt(other, "image_output"))
		}
		if usedVars["ao"] {
			c -= float64(readOtherInt(other, "audio_output"))
		}
	}
	// OpenAI 的缓存写入回包可能报未扣减的前缀数，cr+cc 会超过 prompt，余量钳到 0。
	if p < 0 {
		p = 0
	}
	if c < 0 {
		c = 0
	}
	return billingexpr.TokenParams{P: p, C: c, Len: inputLen, CR: cr, CC: cc, CC1h: cc1h}
}

// calculateExprModelCost 用上游的表达式计价公式重算一次真实成本。
// 换算走 billingexpr 的权威路径 ComputeTieredQuotaWithRequest，而不是自己
// 除以 1e6：表达式输出的刻度、版本差异与按次固定价的处理都由 pkg/billingexpr
// 的 quotaConversion 决定，在这里复制一份会在表达式版本升级后悄悄分叉。
// GroupRatio 固定为 1：分组倍率属于收入侧，渠道折扣在结果上单独乘。
// 第二个返回值为 false 表示表达式不可求值，调用方需回退反推。
func calculateExprModelCost(expr string, discount float64, promptTokens, completionTokens int, other map[string]interface{}, requestInput *billingexpr.RequestInput) (float64, bool) {
	if strings.TrimSpace(expr) == "" {
		return 0, false
	}
	request := billingexpr.RequestInput{}
	if requestInput != nil {
		// 结算时冻结的请求上下文：header/param/时间窗口的判定才能与当时一致。
		request = *requestInput
	}
	if request.ImageCount == nil {
		if count := readOtherInt(other, "image_count"); count > 0 {
			request.ImageCount = &count
		}
	}
	snap := &billingexpr.BillingSnapshot{
		BillingMode:  "tiered_expr",
		ExprString:   expr,
		ExprHash:     billingexpr.ExprHashString(expr),
		ExprVersion:  billingexpr.ExprVersion(expr),
		QuotaPerUnit: common.QuotaPerUnit,
		GroupRatio:   1,
	}
	result, err := billingexpr.ComputeTieredQuotaWithRequest(
		snap,
		billingTokensFromLog(expr, snap.ExprHash, other, promptTokens, completionTokens),
		request,
	)
	if err != nil {
		// 表达式编译/求值失败时必须让调用方回退反推。吞掉错误并返回 0
		// 会把成本变成 0，等于凭空造出 100% 利润。
		logger.LogWarn(nil, "channel cost expression failed, falling back: %v", err)
		return 0, false
	}
	cost := result.ActualQuotaBeforeGroup
	if cost < 0 {
		return 0, false
	}
	return cost * discount, true
}

// channelModelCostValid 判断一个渠道模型成本配置是否已配置有效定价。
// Free 是上游显式的 0 元定价，属于有效定价；留空（所有定价字段为 0 且未标记）
// 视为未配置，调用时回退全局模型定价。
func channelModelCostValid(mc dto.ChannelModelCost) bool {
	if mc.Free {
		return true
	}
	if strings.TrimSpace(mc.BillingExpr) != "" {
		return true
	}
	return mc.ModelPrice > 0 || mc.ModelRatio > 0 || mc.CompletionRatio > 0 ||
		mc.CacheRatio > 0 || mc.CreateCacheRatio > 0 || mc.ImageRatio > 0 ||
		mc.AudioRatio > 0 || mc.AudioCompletionRatio > 0
}

// readOtherFloat 从日志 Other map 中读取 float64 字段。
func readOtherFloat(other map[string]interface{}, key string) float64 {
	if v, ok := other[key]; ok {
		if f, ok := v.(float64); ok {
			return f
		}
	}
	return 0
}

// readOtherInt 从日志 Other map 中读取 int 字段。
func readOtherInt(other map[string]interface{}, key string) int {
	if v, ok := other[key]; ok {
		switch n := v.(type) {
		case float64:
			return int(n)
		case int:
			return n
		case int64:
			return int(n)
		}
	}
	return 0
}

// readOtherBool 从日志 Other map 中读取 bool 字段。
func readOtherBool(other map[string]interface{}, key string) bool {
	if v, ok := other[key]; ok {
		if b, ok := v.(bool); ok {
			return b
		}
	}
	return false
}

// readOtherString 从日志 Other map 中读取 string 字段。
func readOtherString(other map[string]interface{}, key string) string {
	if v, ok := other[key]; ok {
		if s, ok := v.(string); ok {
			return strings.TrimSpace(s)
		}
	}
	return ""
}

// attachChannelCost 将成本快照写入 other.admin_info.channel_cost（仅管理员可见）。
func attachChannelCost(other *LogOther, settings *dto.ChannelCostSettings, quota int, cost float64) {
	if other == nil {
		return
	}
	other.SetAdmin(channelCostAdminKey, map[string]interface{}{
		"mode":        string(settings.Mode),
		"discount":    settings.Discount,
		"fixed_price": settings.FixedPrice,
		"cost":        cost,
		"profit":      float64(quota) - cost,
	})
}

// resolveChannelCost 计算一次调用的成本额度，并将快照写入 params.Other。
// 决策顺序（折扣模式）：渠道成本价格表含该模型 → 全倍率精确计算；否则反推兜底。
// 未启用成本配置 / 渠道不存在时返回 0。
func resolveChannelCost(params RecordConsumeLogParams) float64 {
	if params.ChannelId <= 0 {
		return 0
	}
	channel, err := CacheGetChannel(params.ChannelId)
	if err != nil {
		return 0
	}
	settings := channel.GetCostSettings()
	if !settings.Enabled {
		return 0
	}

	snapshot := params.Other.Snapshot()
	groupRatio := readOtherFloat(snapshot, "group_ratio")
	if groupRatio <= 0 {
		groupRatio = ratio_setting.GetGroupRatio(params.Group)
	}

	var cost float64
	switch settings.Mode {
	case dto.ChannelCostModeFixed:
		cost = CalculateChannelCost(&settings, params.Quota, groupRatio)
	default:
		// 渠道成本价格表含该模型且已配置定价 → 用渠道价格表全倍率精确计算；
		// 否则（未同步 / 留空未配置）回退全局模型标价 × 渠道折扣系数。
		mc, ok := settings.ModelPrices[params.ModelName]
		if ok && channelModelCostValid(mc) {
			// 表达式计价模型若同步到了上游表达式，就按上游真实公式算成本，
			// 与倍率/按次等其他定价方式同等对待；只有没同步到表达式时才反推。
			isExpression := readOtherString(snapshot, "billing_mode") == "tiered_expr"
			if isExpression && strings.TrimSpace(mc.BillingExpr) == "" {
				cost = CalculateChannelCost(&settings, params.Quota, groupRatio)
			} else if isExpression {
				if exprCost, computed := calculateExprModelCost(mc.BillingExpr, settings.Discount, params.PromptTokens, params.CompletionTokens, snapshot, params.BillingRequestInput); computed {
					cost = exprCost
				} else {
					cost = CalculateChannelCost(&settings, params.Quota, groupRatio)
				}
			} else {
				cost = CalculateModelCost(mc, settings.Discount, params.PromptTokens, params.CompletionTokens, snapshot, params.BillingRequestInput)
			}
		} else {
			// 表达式计价模型在日志里的 model_ratio / model_price 恒为 0（价格存在表达式中），
			// 用全局标价还原必然得到 0，成本会静默变成 0 并把利润虚报成 100%。
			// 必须像上面的在表分支一样反推，否则整个表达式计价的分组都是假利润。
			if readOtherString(snapshot, "billing_mode") == "tiered_expr" {
				cost = CalculateChannelCost(&settings, params.Quota, groupRatio)
			} else {
				// 未同步/留空该模型的渠道成本：以日志中的全局模型标价（乘算）回退，避免从用户费用反推的除法误差。
				// 全局标价与渠道标价同构，成本 = 全局标价 × 渠道折扣系数，与系统计费算法一致。
				mc := globalModelCostFromOther(params.ModelName, snapshot)
				if mc.ModelRatio > 0 || mc.ModelPrice > 0 {
					cost = CalculateModelCost(mc, settings.Discount, params.PromptTokens, params.CompletionTokens, snapshot, nil)
				}
			}
		}
	}

	attachChannelCost(params.Other, &settings, params.Quota, cost)
	return cost
}

// globalModelCostFromOther 从日志 Other 读取全局模型标价（系统模型成本定价），用于未同步模型的成本回退。
func globalModelCostFromOther(modelName string, other map[string]interface{}) dto.ChannelModelCost {
	createCacheRatio := readOtherFloat(other, "cache_creation_ratio")
	if createCacheRatio <= 0 {
		createCacheRatio = readOtherFloat(other, "create_cache_ratio")
	}
	if createCacheRatio <= 0 {
		createCacheRatio, _ = ratio_setting.GetCreateCacheRatio(modelName)
	}
	return dto.ChannelModelCost{
		ModelRatio:           readOtherFloat(other, "model_ratio"),
		ModelPrice:           readOtherFloat(other, "model_price"),
		CompletionRatio:      readOtherFloat(other, "completion_ratio"),
		CacheRatio:           readOtherFloat(other, "cache_ratio"),
		CreateCacheRatio:     createCacheRatio,
		ImageRatio:           readOtherFloat(other, "image_ratio"),
		AudioRatio:           readOtherFloat(other, "audio_ratio"),
		AudioCompletionRatio: readOtherFloat(other, "audio_completion_ratio"),
	}
}
