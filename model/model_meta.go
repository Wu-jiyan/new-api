package model

import (
	"errors"
	"sort"
	"strconv"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/relaykit/match"

	"gorm.io/gorm"
)

const (
	NameRuleExact = iota
	NameRulePrefix
	NameRuleContains
	NameRuleSuffix
)

type ModelSquareState string

const (
	ModelSquareVisible     ModelSquareState = "visible"
	ModelSquareUnavailable ModelSquareState = "unavailable"
	ModelSquareHidden      ModelSquareState = "hidden"
	ModelSquarePartial     ModelSquareState = "partial"
)

type BoundChannel struct {
	Name string `json:"name"`
	Type int    `json:"type"`
}

type Model struct {
	Id                 int            `json:"id"`
	ModelName          string         `json:"model_name" gorm:"size:128;not null;uniqueIndex:uk_model_name_delete_at,priority:1"`
	Description        string         `json:"description,omitempty" gorm:"type:text"`
	Icon               string         `json:"icon,omitempty" gorm:"type:varchar(128)"`
	Tags               string         `json:"tags,omitempty" gorm:"type:varchar(255)"`
	VendorID           int            `json:"vendor_id,omitempty" gorm:"index"`
	Endpoints          string         `json:"endpoints,omitempty" gorm:"type:text"`
	SupportedEndpoints []string       `json:"supported_endpoints,omitempty" gorm:"-"`
	Status             int            `json:"status" gorm:"default:1"`
	SyncOfficial       int            `json:"sync_official" gorm:"default:1"`
	CreatedTime        int64          `json:"created_time" gorm:"bigint"`
	UpdatedTime        int64          `json:"updated_time" gorm:"bigint"`
	DeletedAt          gorm.DeletedAt `json:"-" gorm:"index;uniqueIndex:uk_model_name_delete_at,priority:2"`

	Rating       string  `json:"rating,omitempty" gorm:"size:16;default:''"`        // 档位 D / C / B / A / S / SS / SSS / EX（按名次给出），空 = 未分级（DeepSWE 维度）
	RatingScore  float64 `json:"rating_score,omitempty" gorm:"default:0"`           // DeepSWE Pass@1 分数
	RatingSource string  `json:"rating_source,omitempty" gorm:"size:32;default:''"` // 来源：deepswe / manual

	// Artificial Analysis 综合指数的分数。档位不在此存储，由 pricing 按该维度
	// 阈值实时推导，阈值变化立即生效且无需重算全表。
	AAIntelligenceScore float64 `json:"aa_intelligence_score,omitempty" gorm:"default:0"`
	AASource            string  `json:"aa_source,omitempty" gorm:"size:32;default:''"` // 来源：artificialanalysis / manual
	// VariantOf 指向同一模型家族的主模型名（空 = 独立模型）。它只用于按百分位
	// 分档时把同家族的变体合并成一个名额，不影响路由或计费。
	VariantOf string `json:"variant_of,omitempty" gorm:"size:128;default:''"`
	// 展示用目录字段：只影响前台呈现，不参与计费与转发判定。
	// 模态存 JSON 数组文本（与 Endpoints 同一形态）；token 限额 0 = 未配置。
	ContextLength    int    `json:"context_length,omitempty" gorm:"default:0"`
	MaxInputTokens   int    `json:"max_input_tokens,omitempty" gorm:"default:0"`
	MaxOutputTokens  int    `json:"max_output_tokens,omitempty" gorm:"default:0"`
	InputModalities  string `json:"input_modalities,omitempty" gorm:"type:text"`
	OutputModalities string `json:"output_modalities,omitempty" gorm:"type:text"`

	// 原价（官方标价）基准，同样只影响前台展示：模型广场用它算出「原价」与
	// 「实际折扣」，不参与计费与转发判定。金额单位由 OriginalPriceCurrency
	// 决定（USD / CNY），token 相关字段均按每 100 万 token 计，0 = 未配置。
	OriginalPriceCurrency   string  `json:"original_price_currency,omitempty" gorm:"size:8;default:''"`
	OriginalPriceInput      float64 `json:"original_price_input,omitempty" gorm:"default:0"`
	OriginalPriceOutput     float64 `json:"original_price_output,omitempty" gorm:"default:0"`
	OriginalPriceCache      float64 `json:"original_price_cache,omitempty" gorm:"default:0"`
	OriginalPriceCacheWrite float64 `json:"original_price_cache_write,omitempty" gorm:"default:0"`
	OriginalPriceRequest    float64 `json:"original_price_request,omitempty" gorm:"default:0"`
	// 官方价表达式（可选）。与付费模型价格使用同一套 billingexpr 引擎，金额单位
	// 由 OriginalPriceCurrency 决定；填写后优先于上面的固定字段，用于多档/按秒等
	// 官方价展示。
	OriginalPriceExpr string `json:"original_price_expr,omitempty" gorm:"type:text"`
	// 分时定价模型（如 DeepSeek 的峰谷价）的非高峰官方价。0 = 不分时；档位落到
	// 非高峰档时改用这组价格做比较，避免拿高峰原价去比平峰实付、把折扣算浅。
	OriginalPriceInputOffPeak  float64 `json:"original_price_input_off_peak,omitempty" gorm:"default:0"`
	OriginalPriceOutputOffPeak float64 `json:"original_price_output_off_peak,omitempty" gorm:"default:0"`
	OriginalPriceCacheOffPeak  float64 `json:"original_price_cache_off_peak,omitempty" gorm:"default:0"`

	BoundChannels []BoundChannel `json:"bound_channels,omitempty" gorm:"-"`
	EnableGroups  []string       `json:"enable_groups,omitempty" gorm:"-"`
	QuotaTypes    []int          `json:"quota_types,omitempty" gorm:"-"`
	NameRule      int            `json:"name_rule" gorm:"default:0"`

	MatchedModels []string `json:"matched_models,omitempty" gorm:"-"`
	MatchedCount  int      `json:"matched_count,omitempty" gorm:"-"`

	HasMetadata            bool             `json:"has_metadata" gorm:"-"`
	ConfiguredChannelCount int              `json:"configured_channel_count" gorm:"-"`
	SquareState            ModelSquareState `json:"square_state" gorm:"-"`
}

// MatchesName applies a metadata rule to a concrete channel model name.
func (mi *Model) MatchesName(name string) bool {
	switch mi.NameRule {
	case NameRulePrefix:
		return match.Prefix.Match(name, mi.ModelName)
	case NameRuleSuffix:
		return match.Suffix.Match(name, mi.ModelName)
	case NameRuleContains:
		return match.Contains.Match(name, mi.ModelName)
	default:
		return match.Exact.Match(name, mi.ModelName)
	}
}

// resolveModelMetadata preserves catalog precedence: exact, prefix, suffix,
// then contains. Within a rule type the most specific record wins — the longest
// prefix, suffix, or substring — because a database returns rows in a physical
// order that an insert or an update can silently reshuffle. With row order as
// the tiebreaker, gemini-3.1-pro would take gemini-3.1-pro-preview-* once the
// broader gemini-3.1-pro row happened to be read first.
func resolveModelMetadata(records []Model, names []string) map[string]*Model {
	resolved := make(map[string]*Model)
	for i := range records {
		if records[i].NameRule == NameRuleExact {
			resolved[records[i].ModelName] = &records[i]
		}
	}
	for _, rule := range []int{NameRulePrefix, NameRuleSuffix, NameRuleContains} {
		for _, name := range names {
			if _, exists := resolved[name]; exists {
				continue
			}
			var best *Model
			for i := range records {
				metadata := &records[i]
				if metadata.NameRule != rule || !metadata.MatchesName(name) {
					continue
				}
				if best == nil || len(metadata.ModelName) > len(best.ModelName) ||
					(len(metadata.ModelName) == len(best.ModelName) && metadata.Id < best.Id) {
					best = metadata
				}
			}
			if best != nil {
				resolved[name] = best
			}
		}
	}
	return resolved
}

// FillModelSquareStates applies the same metadata policy as the public catalog
// to live routes, then aggregates concrete models for metadata rule rows.
func FillModelSquareStates(rows []*Model, configured map[string][]int, connections []ModelConnection) error {
	var metadata []Model
	if err := DB.Find(&metadata).Error; err != nil {
		return err
	}
	nameSet := make(map[string]struct{}, len(configured))
	for name := range configured {
		nameSet[name] = struct{}{}
	}
	for _, row := range rows {
		if row != nil && row.NameRule == NameRuleExact {
			nameSet[row.ModelName] = struct{}{}
		}
	}
	names := make([]string, 0, len(nameSet))
	for name := range nameSet {
		names = append(names, name)
	}
	resolved := resolveModelMetadata(metadata, names)
	available := make(map[string]bool)
	for _, connection := range connections {
		available[connection.Model] = true
	}
	states := make(map[string]ModelSquareState, len(names))
	for _, name := range names {
		state := ModelSquareUnavailable
		if policy := resolved[name]; policy != nil && policy.Status != 1 {
			state = ModelSquareHidden
		} else if available[name] {
			state = ModelSquareVisible
		}
		states[name] = state
	}
	for _, row := range rows {
		if row == nil {
			continue
		}
		if row.NameRule == NameRuleExact {
			row.SquareState = states[row.ModelName]
			continue
		}
		total, visible, hidden := 0, 0, 0
		for name := range configured {
			if !row.MatchesName(name) {
				continue
			}
			total++
			switch states[name] {
			case ModelSquareVisible:
				visible++
			case ModelSquareHidden:
				hidden++
			}
		}
		row.SquareState = ModelSquareUnavailable
		switch {
		case total == 0:
			if row.Status != 1 {
				row.SquareState = ModelSquareHidden
			}
		case hidden == total:
			row.SquareState = ModelSquareHidden
		case visible == total:
			row.SquareState = ModelSquareVisible
		case visible > 0:
			row.SquareState = ModelSquarePartial
		}
	}
	return nil
}

// FilterSquareVisibleModels 只保留能在模型广场展示的模型。
// 口径与 GET /api/pricing 一致：模型必须由启用渠道提供启用能力，且没有被元信息
// 禁用。仅填了元信息、却没有渠道的模型不会出现在这里——给它们评分没有意义。
func FilterSquareVisibleModels(rows []*Model) ([]*Model, error) {
	if len(rows) == 0 {
		return rows, nil
	}
	configured, err := GetConfiguredModelChannels()
	if err != nil {
		return nil, err
	}
	connections, err := GetModelConnections()
	if err != nil {
		return nil, err
	}
	if err := FillModelSquareStates(rows, configured, connections); err != nil {
		return nil, err
	}
	visible := make([]*Model, 0, len(rows))
	for _, row := range rows {
		if row != nil && row.SquareState == ModelSquareVisible {
			visible = append(visible, row)
		}
	}
	return visible, nil
}

// GetConfiguredModelChannels includes disabled channels and reads no credentials.
func GetConfiguredModelChannels() (map[string][]int, error) {
	var channels []Channel
	if err := DB.Select("id", "models").Find(&channels).Error; err != nil {
		return nil, err
	}
	configured := make(map[string][]int)
	for _, channel := range channels {
		for _, name := range normalizeLookupValues(channel.GetModels()) {
			configured[name] = append(configured[name], channel.Id)
		}
	}
	return configured, nil
}

// SearchModelsWithChannels augments metadata with concrete configured names.
// Synthetic rows never persist and never affect the public pricing catalog.
func SearchModelsWithChannels(keyword, vendor, status, syncOfficial string, offset, limit int) ([]*Model, int64, error) {
	records, _, err := SearchModels(keyword, vendor, status, syncOfficial, 0, -1)
	if err != nil {
		return nil, 0, err
	}
	_, filterStatus := parseModelStatusFilter(status)
	_, filterSync := parseModelSyncFilter(syncOfficial)
	if !filterStatus && !filterSync && (vendor == "" || vendor == "0") {
		configured, err := GetConfiguredModelChannels()
		if err != nil {
			return nil, 0, err
		}
		var exactNames []string
		if err := DB.Model(&Model{}).Where("name_rule = ?", NameRuleExact).Pluck("model_name", &exactNames).Error; err != nil {
			return nil, 0, err
		}
		for _, name := range exactNames {
			delete(configured, name)
		}
		names := make([]string, 0, len(configured))
		for name := range configured {
			if keyword == "" || strings.Contains(strings.ToLower(name), strings.ToLower(keyword)) {
				names = append(names, name)
			}
		}
		sort.Strings(names)
		for _, name := range names {
			records = append(records, &Model{ModelName: name, NameRule: NameRuleExact})
		}
	}
	total := len(records)
	if offset < 0 {
		offset = 0
	}
	if offset >= total {
		return []*Model{}, int64(total), nil
	}
	end := total
	if limit >= 0 && limit < total-offset {
		end = offset + limit
	}
	return records[offset:end], int64(total), nil
}

func (mi *Model) Insert() error {
	return metadataTransaction(func(tx *gorm.DB) error {
		if err := validateModelVendor(tx, mi.VendorID); err != nil {
			return err
		}
		if err := mi.ValidateCatalogFields(); err != nil {
			return err
		}
		if err := validateModelVariantOf(tx, mi); err != nil {
			return err
		}
		now := common.GetTimestamp()
		mi.CreatedTime, mi.UpdatedTime = now, now
		status, syncOfficial := mi.Status, mi.SyncOfficial
		if err := tx.Create(mi).Error; err != nil {
			return err
		}
		mi.Status, mi.SyncOfficial = status, syncOfficial
		return tx.Model(&Model{}).Where("id = ?", mi.Id).Updates(map[string]any{"status": status, "sync_official": syncOfficial}).Error
	})
}

func IsModelNameDuplicated(id int, name string) (bool, error) {
	if name == "" {
		return false, nil
	}
	var cnt int64
	err := DB.Model(&Model{}).Where("model_name = ? AND id <> ?", name, id).Count(&cnt).Error
	return cnt > 0, err
}

func (mi *Model) Update() error {
	return metadataTransaction(func(tx *gorm.DB) error {
		if err := validateModelVendor(tx, mi.VendorID); err != nil {
			return err
		}
		if err := mi.ValidateCatalogFields(); err != nil {
			return err
		}
		if err := validateModelVariantOf(tx, mi); err != nil {
			return err
		}
		var previous Model
		if err := tx.Select("id", "model_name").Where("id = ?", mi.Id).Limit(1).Find(&previous).Error; err != nil {
			return err
		}
		mi.UpdatedTime = common.GetTimestamp()
		// 使用 Select 强制更新所有字段，包括零值。
		// 评分列（rating / rating_score / rating_source / aa_*）刻意不在列表里：
		// PUT /api/models 把请求体绑定到一个全新的 Model 上，而管理员元信息表单从不
		// 提交评分字段。一旦列进白名单，保存元信息就会用零值覆盖掉这些分数，表现为
		// 「改了元信息，模型分级的分数全丢了」。评分只由 model-rating 的专用写入路径
		// （UpdateModelRating / UpdateModelAAScores）修改。
		if err := tx.Model(&Model{}).Where("id = ?", mi.Id).
			Select("model_name", "description", "icon", "tags", "vendor_id", "endpoints", "status", "sync_official", "name_rule", "variant_of",
				"context_length", "max_input_tokens", "max_output_tokens",
				"input_modalities", "output_modalities",
				"original_price_currency", "original_price_input", "original_price_output",
				"original_price_cache", "original_price_cache_write", "original_price_request",
				"original_price_expr",
				"original_price_input_off_peak", "original_price_output_off_peak", "original_price_cache_off_peak",
				"updated_time").
			Updates(mi).Error; err != nil {
			return err
		}
		// 父模型改名后，仍在引用旧名的变体要同步改到新名，保持家族关系不丢。
		if previous.ModelName != "" && previous.ModelName != mi.ModelName {
			if err := tx.Model(&Model{}).
				Where("variant_of = ? AND id <> ?", previous.ModelName, mi.Id).
				Updates(map[string]any{"variant_of": mi.ModelName, "updated_time": mi.UpdatedTime}).Error; err != nil {
				return err
			}
		}
		return nil
	})
}

// validateModelVariantOf 校验并清理 variant_of：空白去掉；非空必须精确指向另一个
// 存在且未删除的模型名，不能指向自己，也不能指向另一个变体（避免在管理端制造
// 多级链或环）。纯数据层仍会处理历史数据里的链、环与缺失父。
func validateModelVariantOf(tx *gorm.DB, mi *Model) error {
	mi.VariantOf = strings.TrimSpace(mi.VariantOf)
	if mi.VariantOf == "" {
		return nil
	}
	if mi.VariantOf == mi.ModelName {
		return errors.New("variant_of cannot reference the model itself")
	}
	var parent Model
	err := tx.Select("id", "model_name", "variant_of").Where("model_name = ?", mi.VariantOf).First(&parent).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return errors.New("variant_of must reference an existing model")
	}
	if err != nil {
		return err
	}
	// MySQL 的默认排序规则比较字符串时不区分大小写；这里再比对一次原始字面，
	// 保证 variant_of 与父模型名是精确（含大小写）一致。
	if parent.ModelName != mi.VariantOf {
		return errors.New("variant_of must reference an existing model")
	}
	if parent.Id == mi.Id {
		return errors.New("variant_of cannot reference the model itself")
	}
	if strings.TrimSpace(parent.VariantOf) != "" {
		return errors.New("variant_of must reference a main model, not another variant")
	}
	return nil
}

func (mi *Model) Delete() error {
	_, err := DeleteModelMetadata([]int{mi.Id}, false, false)
	return err
}

type ModelDeleteResult struct {
	DeletedCount    int `json:"deleted_count"`
	UpdatedChannels int `json:"updated_channels"`
}

// DeleteModelMetadata optionally removes exact model names from every channel.
// Channel removal requires exact-match metadata records. Pricing removal
// clears the selected names without expanding metadata matching rules.
func DeleteModelMetadata(ids []int, removeFromChannels, removePricing bool) (ModelDeleteResult, error) {
	result := ModelDeleteResult{}
	if len(ids) == 0 || len(ids) > 1000 {
		return result, errors.New("select between 1 and 1000 models")
	}
	selected := make(map[int]struct{}, len(ids))
	for _, id := range ids {
		if id <= 0 {
			return result, errors.New("invalid model ID")
		}
		selected[id] = struct{}{}
	}
	modelIDs := make([]int, 0, len(selected))
	for id := range selected {
		modelIDs = append(modelIDs, id)
	}
	sort.Ints(modelIDs)
	names := make(map[string]struct{}, len(modelIDs))
	deleteRecords := func(tx *gorm.DB) error {
		var records []Model
		if err := lockForUpdate(tx).Where("id IN ?", modelIDs).Order("id").Find(&records).Error; err != nil {
			return err
		}
		if len(records) != len(modelIDs) {
			return errors.New("selected models changed; reload before deleting")
		}
		for _, record := range records {
			if removeFromChannels && record.NameRule != NameRuleExact {
				return errors.New("only exact-match models can be removed from channels")
			}
			names[record.ModelName] = struct{}{}
		}
		if removeFromChannels {
			var channels []Channel
			// Read only routing fields. Lock channels in a consistent order, then
			// update models and abilities in the same transaction as metadata.
			if err := lockForUpdate(tx).Select("id", "models", "status", "group", "priority", "weight", "tag").Order("id").Find(&channels).Error; err != nil {
				return err
			}
			for _, channel := range channels {
				models := channel.GetModels()
				remaining := make([]string, 0, len(models))
				for _, name := range models {
					if _, remove := names[strings.TrimSpace(name)]; !remove {
						remaining = append(remaining, name)
					}
				}
				if len(remaining) == len(models) {
					continue
				}
				channel.Models = strings.Join(remaining, ",")
				if err := tx.Model(&Channel{}).Where("id = ?", channel.Id).Update("models", channel.Models).Error; err != nil {
					return err
				}
				if err := channel.UpdateAbilities(tx); err != nil {
					return err
				}
				result.UpdatedChannels++
			}
		}
		if err := tx.Where("id IN ?", modelIDs).Delete(&Model{}).Error; err != nil {
			return err
		}
		// 父模型被删除后清空仍在引用它的变体，避免指向一个不存在的家族根。
		if len(names) > 0 {
			deletedNames := make([]string, 0, len(names))
			for name := range names {
				deletedNames = append(deletedNames, name)
			}
			if err := tx.Model(&Model{}).Where("variant_of IN ?", deletedNames).
				Updates(map[string]any{"variant_of": "", "updated_time": common.GetTimestamp()}).Error; err != nil {
				return err
			}
		}
		result.DeletedCount = len(records)
		return nil
	}
	var err error
	if removePricing {
		// Use the pricing mutation path so both option persistence and runtime
		// publication stay serialized with ordinary pricing saves. All database
		// writes share one transaction; runtime prices publish only after commit.
		metadataMutationMu.Lock()
		defer metadataMutationMu.Unlock()
		err = mutateModelPricingOptions(func(tx *gorm.DB, values map[string]map[string]any) error {
			if err := lockMetadataMutation(tx); err != nil {
				return err
			}
			if err := deleteRecords(tx); err != nil {
				return err
			}
			for _, entries := range values {
				for name := range names {
					delete(entries, name)
				}
			}
			return nil
		})
	} else {
		err = metadataTransaction(deleteRecords)
	}
	if err != nil {
		return ModelDeleteResult{}, err
	}
	if removePricing {
		// The other path bumps in metadataTransaction.
		BumpSyncTopic(SyncTopicModels)
	}
	if result.UpdatedChannels > 0 {
		InitChannelCache()
		BumpSyncTopic(SyncTopicChannels)
	}
	// 删除模型会改变 DeepSWE 百分位分母，删除父模型时还会清空 children 的
	// variant_of；这两种情况都要立刻重算已存储的档位。
	if _, err := RetierModelRatingsByPercentile(); err != nil {
		return result, err
	}
	RefreshPricing()
	return result, nil
}

func GetVendorModelCounts() (map[int64]int64, error) {
	var stats []struct {
		VendorID int64
		Count    int64
	}
	if err := DB.Model(&Model{}).
		Select("vendor_id as vendor_id, count(*) as count").
		Group("vendor_id").
		Scan(&stats).Error; err != nil {
		return nil, err
	}
	m := make(map[int64]int64, len(stats))
	for _, s := range stats {
		m[s.VendorID] = s.Count
	}
	return m, nil
}

func GetAllModels(offset int, limit int) ([]*Model, error) {
	models, _, err := SearchModels("", "", "", "", offset, limit)
	return models, err
}

// ModelConnection describes an enabled route independently of catalog visibility or price.
type ModelConnection struct {
	AbilityWithChannel
	ChannelName string `json:"channel_name"`
}

func GetModelConnections() ([]ModelConnection, error) {
	var connections []ModelConnection
	err := DB.Table("abilities").
		Select("abilities.*, channels.type as channel_type, channels.name as channel_name").
		Joins("JOIN channels ON abilities.channel_id = channels.id").
		Where("abilities.enabled = ? AND channels.status = ?", true, common.ChannelStatusEnabled).
		Order("abilities.model, abilities.channel_id").
		Scan(&connections).Error
	return connections, err
}

func normalizeLookupValues(values []string) []string {
	seen := make(map[string]struct{}, len(values))
	normalized := make([]string, 0, len(values))
	for _, value := range values {
		value = strings.TrimSpace(value)
		if value == "" {
			continue
		}
		if _, ok := seen[value]; ok {
			continue
		}
		seen[value] = struct{}{}
		normalized = append(normalized, value)
	}
	return normalized
}

func GetPreferredModelOwnerChannelTypes(modelNames []string, groups []string) (map[string]int, error) {
	result := make(map[string]int)
	modelNames = normalizeLookupValues(modelNames)
	if len(modelNames) == 0 {
		return result, nil
	}

	type row struct {
		Model       string
		ChannelType int
	}
	var rows []row

	query := DB.Table("abilities").
		Select("abilities.model as model, channels.type as channel_type").
		Joins("JOIN channels ON abilities.channel_id = channels.id").
		Where("abilities.model IN ? AND abilities.enabled = ? AND channels.status = ?", modelNames, true, common.ChannelStatusEnabled).
		Order("COALESCE(abilities.priority, 0) DESC").
		Order("abilities.weight DESC").
		Order("abilities.channel_id ASC")

	groups = normalizeLookupValues(groups)
	if len(groups) > 0 {
		query = query.Where("abilities."+commonGroupCol+" IN ?", groups)
	}

	if err := query.Scan(&rows).Error; err != nil {
		return nil, err
	}

	for _, r := range rows {
		if _, ok := result[r.Model]; ok {
			continue
		}
		result[r.Model] = r.ChannelType
	}
	return result, nil
}

func SearchModels(keyword string, vendor string, status string, syncOfficial string, offset int, limit int) ([]*Model, int64, error) {
	var models []*Model
	db := DB.Model(&Model{})
	if keyword != "" {
		like := "%" + keyword + "%"
		db = db.Where("model_name LIKE ? OR description LIKE ? OR tags LIKE ?", like, like, like)
	}
	if vendor != "" {
		if vid, err := strconv.Atoi(vendor); err == nil {
			db = db.Where("models.vendor_id = ?", vid)
		} else {
			db = db.Joins("JOIN vendors ON vendors.id = models.vendor_id").Where("vendors.name LIKE ?", "%"+vendor+"%")
		}
	}
	if statusValue, ok := parseModelStatusFilter(status); ok {
		db = db.Where("models.status = ?", statusValue)
	}
	if syncValue, ok := parseModelSyncFilter(syncOfficial); ok {
		db = db.Where("models.sync_official = ?", syncValue)
	}
	var total int64
	if err := db.Count(&total).Error; err != nil {
		return nil, 0, err
	}
	if err := db.Order("models.id DESC").Offset(offset).Limit(limit).Find(&models).Error; err != nil {
		return nil, 0, err
	}
	return models, total, nil
}

// parseModelStatusFilter maps UI/API status values to the models.status column.
// Returns ok=false when no status filter should be applied.
func parseModelStatusFilter(status string) (value int, ok bool) {
	switch strings.ToLower(strings.TrimSpace(status)) {
	case "", "all":
		return 0, false
	case "enabled", "1":
		return 1, true
	case "disabled", "0":
		return 0, true
	default:
		n, err := strconv.Atoi(status)
		if err != nil {
			return 0, false
		}
		return n, true
	}
}

// parseModelSyncFilter maps UI/API sync values to the models.sync_official column.
// Returns ok=false when no sync filter should be applied.
func parseModelSyncFilter(syncOfficial string) (value int, ok bool) {
	switch strings.ToLower(strings.TrimSpace(syncOfficial)) {
	case "", "all":
		return 0, false
	case "yes", "1":
		return 1, true
	case "no", "0":
		return 0, true
	default:
		n, err := strconv.Atoi(syncOfficial)
		if err != nil {
			return 0, false
		}
		return n, true
	}
}
