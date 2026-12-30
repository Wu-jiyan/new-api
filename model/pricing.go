package model

import (
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/pkg/billingexpr"
	"github.com/QuantumNous/new-api/pkg/jsplugin"
	"github.com/QuantumNous/new-api/relaykit/dto"
	"github.com/QuantumNous/new-api/setting/billing_setting"
	"github.com/QuantumNous/new-api/setting/ratio_setting"
	"github.com/QuantumNous/new-api/types"
)

type PricingPluginVariant struct {
	PluginKey            string                               `json:"plugin_key"`
	PluginName           string                               `json:"plugin_name"`
	Icon                 string                               `json:"icon,omitempty"`
	BillingExpr          string                               `json:"billing_expr"`
	BillingMode          string                               `json:"billing_mode"`
	BillingUsageSchema   map[string]jsplugin.UsageFieldSchema `json:"billing_usage_schema"`
	BillingUsageExamples []jsplugin.UsageExample              `json:"billing_usage_examples,omitempty"`
}

type Pricing struct {
	BillingPluginVariants  []PricingPluginVariant               `json:"billing_plugin_variants,omitempty"`
	ModelName              string                               `json:"model_name"`
	Description            string                               `json:"description,omitempty"`
	Icon                   string                               `json:"icon,omitempty"`
	Tags                   string                               `json:"tags,omitempty"`
	VendorID               int                                  `json:"vendor_id,omitempty"`
	QuotaType              int                                  `json:"quota_type"`
	ModelRatio             float64                              `json:"model_ratio"`
	ModelPrice             float64                              `json:"model_price"`
	OwnerBy                string                               `json:"owner_by"`
	CompletionRatio        float64                              `json:"completion_ratio"`
	CacheRatio             *float64                             `json:"cache_ratio,omitempty"`
	CreateCacheRatio       *float64                             `json:"create_cache_ratio,omitempty"`
	ImageRatio             *float64                             `json:"image_ratio,omitempty"`
	AudioRatio             *float64                             `json:"audio_ratio,omitempty"`
	AudioCompletionRatio   *float64                             `json:"audio_completion_ratio,omitempty"`
	EnableGroup            []string                             `json:"enable_groups"`
	SupportedEndpointTypes []constant.EndpointType              `json:"supported_endpoint_types"`
	BillingMode            string                               `json:"billing_mode,omitempty"`
	BillingExpr            string                               `json:"billing_expr,omitempty"`
	BillingUsageSchema     map[string]jsplugin.UsageFieldSchema `json:"billing_usage_schema,omitempty"`
	BillingUsageExamples   []jsplugin.UsageExample              `json:"billing_usage_examples,omitempty"`
	PricingVersion         string                               `json:"pricing_version,omitempty"`
	// OrdinaryPricing reports that requests outside the plugin variants still
	// pay the model-level price: chat requests to a plugin relaying the model,
	// or requests to ordinary channels.
	OrdinaryPricing      bool    `json:"ordinary_pricing,omitempty"`
	Rating               string  `json:"rating,omitempty"`       // 稀有度档位 N / R / SR / SSR / UR（DeepSWE 维度）
	RatingScore          float64 `json:"rating_score,omitempty"` // DeepSWE 分数
	AAIntelligenceScore  float64 `json:"aa_intelligence_score,omitempty"`
	AAIntelligenceRating string  `json:"aa_intelligence_rating,omitempty"`
	AASource             string  `json:"aa_source,omitempty"`
	// VariantOf 是该模型所属变体家族的主模型名（只读展示，不参与计费）。
	VariantOf string `json:"variant_of,omitempty"`
	// AAEloScores 是 AA 图片/视频榜单的 Elo 分数（维度 -> {elo, ci_95}）；无上榜
	// 数据的模型是空 map。它独立于 aa_intelligence_score 与 aa_source。
	AAEloScores      map[string]AAEloScore `json:"aa_elo_scores"`
	ContextLength    int                   `json:"context_length,omitempty"`
	MaxInputTokens   int                   `json:"max_input_tokens,omitempty"`
	MaxOutputTokens  int                   `json:"max_output_tokens,omitempty"`
	InputModalities  []string              `json:"input_modalities,omitempty"`
	OutputModalities []string              `json:"output_modalities,omitempty"`
	// OriginalPrice 是管理员配置的官方标价基准，仅用于展示原价与折扣；
	// 未配置时为 nil。
	OriginalPrice *PricingOriginalPrice `json:"original_price,omitempty"`
}

type PricingVendor struct {
	ID          int    `json:"id"`
	Name        string `json:"name"`
	Description string `json:"description,omitempty"`
	Icon        string `json:"icon,omitempty"`
}

// PricingOriginalPrice 是模型的官方标价（展示基准）。金额单位由 Currency 决定，
// token 相关金额按每 100 万 token 计，Request 是每次请求的价格。
// 这里刻意保留配置币种、不做任何换算：换算需要市场汇率，由前端按展示币种
// 统一处理，后端不重复兜一份可能与设置页不一样的汇率。
type PricingOriginalPrice struct {
	Currency   string  `json:"currency"`
	Input      float64 `json:"input,omitempty"`
	Output     float64 `json:"output,omitempty"`
	CacheRead  float64 `json:"cache_read,omitempty"`
	CacheWrite float64 `json:"cache_write,omitempty"`
	Request    float64 `json:"request,omitempty"`
	// Expr 是管理员配置的官方价表达式（billingexpr 引擎，金额单位同 Currency）。
	// 存在时前端优先按表达式解析各档官方价与折扣，固定字段保留作为兼容回退。
	Expr string `json:"expr,omitempty"`
	// OffPeak 是分时定价模型（DeepSeek 的峰谷价）的非高峰官方价。只有配置了
	// 才出现；档位落到非高峰档时前端改用这组价格比较折扣。
	OffPeak *PricingOriginalPriceOffPeak `json:"off_peak,omitempty"`
}

type PricingOriginalPriceOffPeak struct {
	Input     float64 `json:"input,omitempty"`
	Output    float64 `json:"output,omitempty"`
	CacheRead float64 `json:"cache_read,omitempty"`
}

// buildPricingOriginalPrice 把元信息里的原价字段转成前端契约；未配置时返回 nil，
// 让 JSON 里干脆没有 original_price，前端不需要判断「全 0」。
func buildPricingOriginalPrice(meta *Model) *PricingOriginalPrice {
	if meta.OriginalPriceCurrency == "" {
		return nil
	}
	original := &PricingOriginalPrice{
		Currency:   meta.OriginalPriceCurrency,
		Input:      meta.OriginalPriceInput,
		Output:     meta.OriginalPriceOutput,
		CacheRead:  meta.OriginalPriceCache,
		CacheWrite: meta.OriginalPriceCacheWrite,
		Request:    meta.OriginalPriceRequest,
		Expr:       strings.TrimSpace(meta.OriginalPriceExpr),
	}
	if meta.OriginalPriceInputOffPeak > 0 || meta.OriginalPriceOutputOffPeak > 0 || meta.OriginalPriceCacheOffPeak > 0 {
		original.OffPeak = &PricingOriginalPriceOffPeak{
			Input:     meta.OriginalPriceInputOffPeak,
			Output:    meta.OriginalPriceOutputOffPeak,
			CacheRead: meta.OriginalPriceCacheOffPeak,
		}
	}
	if original.Input == 0 && original.Output == 0 && original.CacheRead == 0 &&
		original.CacheWrite == 0 && original.Request == 0 && original.Expr == "" {
		return nil
	}
	return original
}

var (
	updatePricingLock sync.Mutex

	// 缓存映射：模型名 -> 启用分组 / 计费类型
	modelEnableGroups     = make(map[string][]string)
	modelQuotaTypeMap     = make(map[string]int)
	modelEnableGroupsLock = sync.RWMutex{}
)

// pricingCacheSnapshot 是定价接口的不可变读取快照。更新时整体构建并原子发布，
// 读者无需获取写侧互斥锁，也不会观察到半构建状态。
type pricingCacheSnapshot struct {
	pricing            []Pricing
	vendors            []PricingVendor
	supportedEndpoints map[string]common.EndpointInfo
	refreshedAt        time.Time
}

var pricingCache atomic.Pointer[pricingCacheSnapshot]

var (
	modelSupportEndpointTypes = make(map[string][]constant.EndpointType)
	modelSupportEndpointsLock = sync.RWMutex{}
)

func pricingCacheStale(snapshot *pricingCacheSnapshot) bool {
	return snapshot == nil || len(snapshot.pricing) == 0 || time.Since(snapshot.refreshedAt) > time.Minute
}

func GetPricing() []Pricing {
	if snapshot := pricingCache.Load(); !pricingCacheStale(snapshot) {
		return snapshot.pricing
	}
	updatePricingLock.Lock()
	defer updatePricingLock.Unlock()
	// Double check after acquiring the lock
	if pricingCacheStale(pricingCache.Load()) {
		modelSupportEndpointsLock.Lock()
		defer modelSupportEndpointsLock.Unlock()
		updatePricing()
	}
	snapshot := pricingCache.Load()
	if snapshot == nil {
		return nil
	}
	return snapshot.pricing
}

func InvalidatePricingCache() {
	updatePricingLock.Lock()
	defer updatePricingLock.Unlock()

	pricingCache.Store(nil)
}

// GetVendors 返回当前定价接口使用到的供应商信息
func GetVendors() []PricingVendor {
	if pricingCacheStale(pricingCache.Load()) {
		// 保证先刷新一次
		GetPricing()
	}
	snapshot := pricingCache.Load()
	if snapshot == nil {
		return nil
	}
	return snapshot.vendors
}

// GetGroupVendorNames maps every billing group to the vendors whose models it
// serves. The console uses it to classify groups by provider: a group that
// serves several vendors appears under each of them.
func GetGroupVendorNames() map[string][]string {
	GetPricing()
	snapshot := pricingCache.Load()
	if snapshot == nil {
		return make(map[string][]string)
	}
	pricing := snapshot.pricing
	vendorNames := make(map[int]string, len(snapshot.vendors))
	for _, vendor := range snapshot.vendors {
		vendorNames[vendor.ID] = vendor.Name
	}

	seen := make(map[string]map[string]struct{}, len(pricing))
	result := make(map[string][]string, len(pricing))
	for _, item := range pricing {
		name, ok := vendorNames[item.VendorID]
		if !ok || name == "" {
			continue
		}
		for _, group := range item.EnableGroup {
			if group == "" {
				continue
			}
			groups := seen[group]
			if groups == nil {
				groups = make(map[string]struct{})
				seen[group] = groups
			}
			if _, exists := groups[name]; exists {
				continue
			}
			groups[name] = struct{}{}
			result[group] = append(result[group], name)
		}
	}
	for group := range result {
		slices.Sort(result[group])
	}
	return result
}

// GetVendorIcons maps every vendor name to its configured Lobe icon name. The
// console renders the icon beside a vendor everywhere the vendor is named, so
// it needs the mapping for groups it derives itself, not only for model rows.
func GetVendorIcons() map[string]string {
	snapshot := pricingCache.Load()
	if snapshot == nil {
		return make(map[string]string)
	}
	icons := make(map[string]string, len(snapshot.vendors))
	for _, vendor := range snapshot.vendors {
		if vendor.Icon == "" {
			continue
		}
		icons[vendor.Name] = vendor.Icon
	}
	return icons
}

func GetModelSupportEndpointTypes(model string) []constant.EndpointType {
	if model == "" {
		return make([]constant.EndpointType, 0)
	}
	modelSupportEndpointsLock.RLock()
	defer modelSupportEndpointsLock.RUnlock()
	if endpoints, ok := modelSupportEndpointTypes[model]; ok {
		return endpoints
	}
	return make([]constant.EndpointType, 0)
}

func getPricingEndpointTypesForAbility(ability AbilityWithChannel, advancedCustomConfigs map[int]*dto.AdvancedCustomConfig) []constant.EndpointType {
	if !pricingUsesRelayRoutes(ability.ChannelType) {
		return common.GetEndpointTypesByChannelType(ability.ChannelType, ability.Model)
	}
	if config := advancedCustomConfigs[ability.ChannelId]; config != nil {
		endpoints := config.SupportedEndpointTypesForModel(ability.Model)
		// A task plugin channel also serves the task models of its plugin,
		// which its relay routes may leave out.
		if len(endpoints) > 0 || ability.ChannelType == constant.ChannelTypeAdvancedCustom {
			return endpoints
		}
	}
	return common.GetEndpointTypesByChannelType(ability.ChannelType, ability.Model)
}

// pricingUsesRelayRoutes reports a channel type whose endpoints come from its
// relay routes: Advanced Custom settings, or a task plugin's meta.relay.
func pricingUsesRelayRoutes(channelType int) bool {
	return channelType == constant.ChannelTypeAdvancedCustom || channelType == constant.ChannelTypeTaskPlugin
}

// loadPricingAdvancedCustomConfigs runs inside updatePricing while
// updatePricingLock is held, and nests channelSyncLock.RLock. This defines the
// global lock order updatePricingLock -> channelSyncLock: any code path holding
// channelSyncLock must release it before touching the pricing cache (see
// InitChannelCache / CacheUpdateChannel), otherwise it deadlocks.
// The returned configs are pointers shared with the channel cache; they are
// replaced wholesale on update and never mutated in place, so reading them after
// RUnlock is safe.
func loadPricingAdvancedCustomConfigs(enableAbilities []AbilityWithChannel) map[int]*dto.AdvancedCustomConfig {
	channelIDs := make([]int, 0)
	seen := make(map[int]struct{})
	for _, ability := range enableAbilities {
		if !pricingUsesRelayRoutes(ability.ChannelType) {
			continue
		}
		if _, exists := seen[ability.ChannelId]; exists {
			continue
		}
		seen[ability.ChannelId] = struct{}{}
		channelIDs = append(channelIDs, ability.ChannelId)
	}
	if len(channelIDs) == 0 {
		return nil
	}

	configs := make(map[int]*dto.AdvancedCustomConfig, len(channelIDs))
	if common.MemoryCacheEnabled {
		channelSyncLock.RLock()
		defer channelSyncLock.RUnlock()
		for _, channelID := range channelIDs {
			if config := channel2advancedCustomConfig[channelID]; config != nil {
				configs[channelID] = config
			} else if channel := channelsIDM[channelID]; channel != nil {
				if config := channelRelayConfig(channel); config != nil {
					configs[channelID] = config
				}
			}
		}
		return configs
	}

	for _, channelID := range channelIDs {
		channel, err := CacheGetChannel(channelID)
		if err != nil {
			common.SysLog(common.LogText("load advanced custom channel settings error: channel_id=%d, error=%v", channelID, err))
			continue
		}
		if config := channelRelayConfig(channel); config != nil {
			configs[channelID] = config
			continue
		}
		if channel.Type != constant.ChannelTypeAdvancedCustom {
			continue
		}
		if config := channel.GetOtherSettings().AdvancedCustom; config != nil {
			configs[channelID] = config
		}
	}
	return configs
}

func appendPricingEndpoint(endpoints []string, endpoint string) []string {
	if endpoint == "" || common.StringsContains(endpoints, endpoint) {
		return endpoints
	}
	return append(endpoints, endpoint)
}

func updatePricing() {
	//modelRatios := common.GetModelRatios()
	enableAbilities, err := GetAllEnableAbilityWithChannels()
	if err != nil {
		common.SysLog(common.LogText("GetAllEnableAbilityWithChannels error: %v", err))
		return
	}
	// 预加载模型元数据与供应商一次，避免循环查询
	var allMeta []Model
	_ = DB.Find(&allMeta).Error
	names := make([]string, 0, len(enableAbilities))
	for _, ability := range enableAbilities {
		names = append(names, ability.Model)
	}
	metaMap := resolveModelMetadata(allMeta, names)

	// 预加载供应商
	var vendors []Vendor
	_ = DB.Find(&vendors).Error
	vendorMap := make(map[int]*Vendor)
	for i := range vendors {
		vendorMap[vendors[i].Id] = &vendors[i]
	}

	// 初始化默认供应商映射
	initDefaultVendorMapping(metaMap, vendorMap, enableAbilities)

	// 构建对前端友好的供应商列表
	newVendors := make([]PricingVendor, 0, len(vendorMap))
	for _, v := range vendorMap {
		newVendors = append(newVendors, PricingVendor{
			ID:          v.Id,
			Name:        v.Name,
			Description: v.Description,
			Icon:        v.Icon,
		})
	}

	modelGroupsMap := make(map[string]*types.Set[string])
	pluginGeneration := jsplugin.DefaultRegistry.Generation()
	// Models an ordinary channel serves: neither a task plugin channel nor a
	// legacy channel type that one of the model's plugins claims.
	ordinaryChannelModels := make(map[string]bool)

	for _, ability := range enableAbilities {
		groups, ok := modelGroupsMap[ability.Model]
		if !ok {
			groups = types.NewSet[string]()
			modelGroupsMap[ability.Model] = groups
		}
		groups.Add(ability.Group)
		if ability.ChannelType == constant.ChannelTypeTaskPlugin || ordinaryChannelModels[ability.Model] {
			continue
		}
		claimed := slices.ContainsFunc(pluginGeneration.PluginsByModel(ability.Model), func(plugin *jsplugin.LoadedPlugin) bool {
			return slices.Contains(plugin.Meta.ChannelTypes, ability.ChannelType)
		})
		if !claimed {
			ordinaryChannelModels[ability.Model] = true
		}
	}

	//这里使用切片而不是Set，因为一个模型可能支持多个端点类型，并且第一个端点是优先使用端点
	modelSupportEndpointsStr := make(map[string][]string)
	advancedCustomConfigs := loadPricingAdvancedCustomConfigs(enableAbilities)

	// 先根据已有能力填充原生端点
	for _, ability := range enableAbilities {
		endpoints := modelSupportEndpointsStr[ability.Model]
		channelTypes := getPricingEndpointTypesForAbility(ability, advancedCustomConfigs)
		for _, channelType := range channelTypes {
			if !common.StringsContains(endpoints, string(channelType)) {
				endpoints = append(endpoints, string(channelType))
			}
		}
		modelSupportEndpointsStr[ability.Model] = endpoints
	}

	// 再补充模型自定义端点：若配置有效则追加到已有推断，不再裁剪渠道真实能力
	for modelName, meta := range metaMap {
		if strings.TrimSpace(meta.Endpoints) == "" {
			continue
		}
		var raw map[string]any
		if err := common.Unmarshal([]byte(meta.Endpoints), &raw); err == nil {
			endpoints := modelSupportEndpointsStr[modelName]
			for k, v := range raw {
				switch v.(type) {
				case string, map[string]any:
					endpoints = appendPricingEndpoint(endpoints, k)
				}
			}
			if len(endpoints) > 0 {
				modelSupportEndpointsStr[modelName] = endpoints
			}
		}
	}

	modelSupportEndpointTypes = make(map[string][]constant.EndpointType)
	for model, endpoints := range modelSupportEndpointsStr {
		supportedEndpoints := make([]constant.EndpointType, 0)
		for _, endpointStr := range endpoints {
			endpointType := constant.EndpointType(endpointStr)
			supportedEndpoints = append(supportedEndpoints, endpointType)
		}
		modelSupportEndpointTypes[model] = supportedEndpoints
	}

	// 构建全局 supportedEndpointMap（默认 + 自定义覆盖）
	newSupportedEndpointMap := make(map[string]common.EndpointInfo)
	// 1. 默认端点
	for _, endpoints := range modelSupportEndpointTypes {
		for _, et := range endpoints {
			if info, ok := common.GetDefaultEndpointInfo(et); ok {
				if _, exists := newSupportedEndpointMap[string(et)]; !exists {
					newSupportedEndpointMap[string(et)] = info
				}
			}
		}
	}
	// 2. 自定义端点（models 表）覆盖默认
	for _, meta := range metaMap {
		if strings.TrimSpace(meta.Endpoints) == "" {
			continue
		}
		var raw map[string]any
		if err := common.Unmarshal([]byte(meta.Endpoints), &raw); err == nil {
			for k, v := range raw {
				switch val := v.(type) {
				case string:
					newSupportedEndpointMap[k] = common.EndpointInfo{Path: val, Method: "POST"}
				case map[string]any:
					ep := common.EndpointInfo{Method: "POST"}
					if p, ok := val["path"].(string); ok {
						ep.Path = p
					}
					if m, ok := val["method"].(string); ok {
						ep.Method = strings.ToUpper(m)
					}
					newSupportedEndpointMap[k] = ep
				default:
					// ignore unsupported types
				}
			}
		}
	}

	// AA 档位不入库，按该维度当前分档比例实时推导：先取全体已评分模型的名次，
	// 再按名次给档，因此改了分档比例或榜单漂移都会即时反映。同一 variant_of
	// 家族的变体只按家族最高分占一个名额，家族成员同档。
	aaScores := make(map[string]float64, len(metaMap))
	aaVariantOf := make(map[string]string)
	for name, meta := range metaMap {
		if meta.AAIntelligenceScore > 0 {
			aaScores[name] = meta.AAIntelligenceScore
		}
		if parent := strings.TrimSpace(meta.VariantOf); parent != "" {
			aaVariantOf[name] = parent
		}
	}
	aaGrades := VariantAwareScoreGrades(aaScores, aaVariantOf, RatingPercentilesFor(RatingDimensionAAIntelligence))
	// AA 媒体 Elo 的档位同样不入库：每次构建 pricing 时在原始整榜上按 AA
	// Intelligence 的当前分档比例实时推导，因此运营改阈值后一次刷新即生效。
	// 站内 variant_of 关系让同一家族的多个榜单条目只占一个名额。
	aaModelVariantOf := make(map[string]string)
	for i := range allMeta {
		if parent := strings.TrimSpace(allMeta[i].VariantOf); parent != "" {
			aaModelVariantOf[allMeta[i].ModelName] = parent
		}
	}
	aaEloSnapshot := aaEloScoresWithRatings(loadAAEloSnapshot(), aaModelVariantOf)

	newPricing := make([]Pricing, 0)
	for model, groups := range modelGroupsMap {
		pricing := Pricing{
			ModelName:              model,
			EnableGroup:            groups.Items(),
			SupportedEndpointTypes: modelSupportEndpointTypes[model],
			AAEloScores:            aaEloScoresForModel(model, aaEloSnapshot),
		}

		// 补充模型元数据（描述、标签、供应商、状态）
		if meta, ok := metaMap[model]; ok {
			// 若模型被禁用(status!=1)，则直接跳过，不返回给前端
			if meta.Status != 1 {
				continue
			}
			pricing.Description = meta.Description
			pricing.Icon = meta.Icon
			pricing.Tags = meta.Tags
			pricing.VendorID = meta.VendorID
			pricing.Rating = meta.Rating
			pricing.RatingScore = meta.RatingScore
			pricing.AAIntelligenceScore = meta.AAIntelligenceScore
			pricing.AASource = meta.AASource
			pricing.VariantOf = meta.VariantOf
			pricing.ContextLength = meta.ContextLength
			pricing.MaxInputTokens = meta.MaxInputTokens
			pricing.MaxOutputTokens = meta.MaxOutputTokens
			pricing.InputModalities = ParseModelModalities(meta.InputModalities)
			pricing.OutputModalities = ParseModelModalities(meta.OutputModalities)
			pricing.OriginalPrice = buildPricingOriginalPrice(meta)
			if grade, ok := aaGrades[model]; ok {
				pricing.AAIntelligenceRating = grade
			}
		}
		modelPrice, findPrice := ratio_setting.GetModelPrice(model, false)
		if findPrice {
			pricing.ModelPrice = modelPrice
			pricing.QuotaType = 1
		} else {
			modelRatio, _, _ := ratio_setting.GetModelRatio(model)
			pricing.ModelRatio = modelRatio
			pricing.CompletionRatio = ratio_setting.GetCompletionRatio(model)
			pricing.QuotaType = 0
		}
		if cacheRatio, ok := ratio_setting.GetCacheRatio(model); ok {
			pricing.CacheRatio = &cacheRatio
		}
		if createCacheRatio, ok := ratio_setting.GetCreateCacheRatio(model); ok {
			pricing.CreateCacheRatio = &createCacheRatio
		}
		if imageRatio, ok := ratio_setting.GetImageRatio(model); ok {
			pricing.ImageRatio = &imageRatio
		}
		if ratio_setting.ContainsAudioRatio(model) {
			audioRatio := ratio_setting.GetAudioRatio(model)
			pricing.AudioRatio = &audioRatio
		}
		if ratio_setting.ContainsAudioCompletionRatio(model) {
			audioCompletionRatio := ratio_setting.GetAudioCompletionRatio(model)
			pricing.AudioCompletionRatio = &audioCompletionRatio
		}
		if billingMode := billing_setting.GetBillingMode(model); billingMode == "tiered_expr" {
			if expr, ok := billing_setting.GetBillingExpr(model); ok && strings.TrimSpace(expr) != "" {
				pricing.BillingMode = billingMode
				pricing.BillingExpr = expr
			}
		} else if target, resolved := ResolveTaskModelAlias(pluginGeneration, model); resolved && target.Declared != "" {
			if tailMode := billing_setting.GetBillingMode(target.Declared); tailMode == "tiered_expr" {
				if expr, ok := billing_setting.GetBillingExpr(target.Declared); ok && strings.TrimSpace(expr) != "" {
					pricing.BillingMode = tailMode
					pricing.BillingExpr = expr
				}
			}
		}
		usageModel := model
		plugin, ok := pluginGeneration.GetByModel(model)
		if !ok {
			if target, resolved := ResolveTaskModelAlias(pluginGeneration, model); resolved {
				plugin, ok = pluginGeneration.Get(target.PluginKey)
				usageModel = target.Declared
			}
		}
		if ok && plugin != nil {
			usageSchema, usageExamples := plugin.Meta.UsageForModel(usageModel)
			pricing.BillingUsageSchema = jsplugin.CloneUsageSchema(usageSchema)
			pricing.BillingUsageExamples = jsplugin.CloneUsageExamples(usageExamples)
		}
		providers := pluginGeneration.PluginsByModel(model)
		hasProviderOverride, relayed := false, false
		for _, provider := range providers {
			if _, configured := billing_setting.GetPluginBillingExpr(provider.Meta.Key, model); configured {
				hasProviderOverride = true
			}
			relayed = relayed || provider.Meta.RelaysModel(model)
		}
		// The model-level price may be only a chat price: a provider also
		// relays the model, or the expression reads chat request quantities.
		// List the providers so those whose tasks it cannot price show as
		// unconfigured.
		tieredModel := pricing.BillingMode == billing_setting.BillingModeTieredExpr
		if hasProviderOverride || relayed || tieredModel && (len(providers) >= 2 || billingexpr.UsesChatQuantities(pricing.BillingExpr)) {
			_, defaultPrice := ratio_setting.GetDefaultModelPriceMap()[model]
			perCall := pricing.QuotaType == 1 || defaultPrice
			for _, provider := range providers {
				schema, examples := provider.Meta.UsageForModel(model)
				if schema == nil {
					schema = map[string]jsplugin.UsageFieldSchema{}
				}
				expression, overridden, hasExpression := billing_setting.ResolveTaskBillingExpr(provider.Meta.Key, model, "")
				relaysModel := provider.Meta.RelaysModel(model)
				mode := billing_setting.BillingModeRatio
				// Inherited ratio pricing prices the provider's tasks per call
				// only; with just a token ratio its tasks have no price.
				if hasExpression || billing_setting.GetBillingMode(model) == billing_setting.BillingModeTieredExpr || relaysModel && !perCall {
					mode = billing_setting.BillingModeTieredExpr
				}
				if mode == billing_setting.BillingModeTieredExpr && (!billing_setting.TaskExprCompatible(expression, schema) || !billing_setting.TaskPriceExpr(expression, overridden, relaysModel)) {
					expression = ""
				}
				pricing.BillingPluginVariants = append(pricing.BillingPluginVariants, PricingPluginVariant{
					PluginKey: provider.Meta.Key, PluginName: provider.Meta.Name, Icon: provider.Meta.Icon,
					BillingExpr: expression, BillingMode: mode,
					BillingUsageSchema: jsplugin.CloneUsageSchema(schema), BillingUsageExamples: jsplugin.CloneUsageExamples(examples),
				})
			}
			// An expression reading u() prices tasks only; ordinary requests
			// reject it.
			pricing.OrdinaryPricing = (relayed || ordinaryChannelModels[model]) && !(tieredModel && billingexpr.UsedVars(pricing.BillingExpr)["u"])
		}
		newPricing = append(newPricing, pricing)
	}

	// 防止大更新后数据不通用
	if len(newPricing) > 0 {
		newPricing[0].PricingVersion = "5a90f2b86c08bd983a9a2e6d66c255f4eaef9c4bc934386d2b6ae84ef0ff1f1f"
	}

	// 刷新缓存映射，供高并发快速查询
	modelEnableGroupsLock.Lock()
	modelEnableGroups = make(map[string][]string)
	modelQuotaTypeMap = make(map[string]int)
	for _, p := range newPricing {
		modelEnableGroups[p.ModelName] = p.EnableGroup
		modelQuotaTypeMap[p.ModelName] = p.QuotaType
	}
	modelEnableGroupsLock.Unlock()

	pricingCache.Store(&pricingCacheSnapshot{
		pricing:            newPricing,
		vendors:            newVendors,
		supportedEndpoints: newSupportedEndpointMap,
		refreshedAt:        time.Now(),
	})
}

// GetSupportedEndpointMap 返回全局端点到路径的映射
func GetSupportedEndpointMap() map[string]common.EndpointInfo {
	snapshot := pricingCache.Load()
	if snapshot == nil {
		return nil
	}
	return snapshot.supportedEndpoints
}
