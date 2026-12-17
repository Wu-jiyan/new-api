package model

import (
	"fmt"
	"slices"

	"github.com/QuantumNous/new-api/common"
)

// RatingDimension 模型评分维度。DeepSWE 是编码维度的独立榜单，AA 综合指数
// 来自 Artificial Analysis 的 Intelligence Index。
type RatingDimension string

const (
	RatingDimensionDeepSwe        RatingDimension = "deepswe"
	RatingDimensionAAIntelligence RatingDimension = "aa_intelligence"
)

// RatingDimensions 全部评分维度，顺序即前端选择器顺序。
var RatingDimensions = []RatingDimension{
	RatingDimensionDeepSwe,
	RatingDimensionAAIntelligence,
}

// RatingGrades 模型档位，从低到高。EX 是"爆表"档，对应旧梯队的 UR。
var RatingGrades = []string{"D", "C", "B", "A", "S", "SS", "SSS", "EX"}

// RatingGradeRank 档位优先级（数字越大越强）。
var RatingGradeRank = map[string]int{
	"D": 0, "C": 1, "B": 2, "A": 3, "S": 4, "SS": 5, "SSS": 6, "EX": 7,
}

// gachaRarityForGrade 把模型档位折算成抽卡卡面稀有度。抽卡是游戏玩法，
// 卡面沿用 N/R/SR/SSR/UR 那套；模型分级改名后由这里做映射，抽卡池里已存的
// 权重、保底档位因此不需要迁移。
var gachaRarityForGrade = map[string]string{
	"EX":  "UR",
	"SSS": "SSR",
	"SS":  "SR",
	"S":   "R",
	"A":   "N",
	"B":   "N",
	"C":   "N",
	"D":   "N",
}

// GachaRarityForGrade 返回模型档位对应的抽卡卡面稀有度（未知档位按 N）。
// 旧数据里 rating 列仍可能存着 N/R/SR/SSR/UR，这类值原样透传，避免重算
// 之前抽卡把存量模型全部当成 N。
func GachaRarityForGrade(grade string) string {
	switch grade {
	case "N", "R", "SR", "SSR", "UR":
		return grade
	}
	if rarity, ok := gachaRarityForGrade[grade]; ok {
		return rarity
	}
	return "N"
}

// RatingPercentiles 单个维度的分档百分比（累计、从上往下）。
// 例：EX=3 表示分数最高的 3% 模型为 EX，SSS=10 表示随后到 10% 为 SSS。
// 分档按分数在全体已评分模型中的排名给出，不依赖绝对分数，所以榜单整体
// 漂移时档位分布保持稳定。
type RatingPercentiles struct {
	EX  float64 `json:"ex"`
	SSS float64 `json:"sss"`
	SS  float64 `json:"ss"`
	S   float64 `json:"s"`
	A   float64 `json:"a"`
	B   float64 `json:"b"`
	C   float64 `json:"c"`
}

// Valid 百分比必须严格递增且落在 (0,100) 内。
func (p RatingPercentiles) Valid() bool {
	values := []float64{p.EX, p.SSS, p.SS, p.S, p.A, p.B, p.C}
	if values[0] <= 0 || values[len(values)-1] >= 100 {
		return false
	}
	for i := 1; i < len(values); i++ {
		if values[i] <= values[i-1] {
			return false
		}
	}
	return true
}

// ratingPercentilesDefault 各维度默认分档比例（累计百分比，从上往下）。
// 目标分布是一条严格越往上越窄的曲线：EX 前 1%、SSS 1-5%、SS 5-12%、
// S 12-22%、A 22-35%、B 35-52%、C 52-74%，其余 26% 为 D。档位越高模型越少，
// D 是最宽的一档，避免出现「SS 比 C、D 还多」这种中间胖、两头瘦的分布。
// 同分模型共享名次，因此相邻档位在分数并列处可能人数相同（例如榜首两个
// 同名次），这是并列本身决定的，不是比例写错。
// 两个维度都是名次口径，因此共用一套比例。
var ratingPercentilesDefault = map[RatingDimension]RatingPercentiles{
	RatingDimensionDeepSwe:        {EX: 1, SSS: 5, SS: 12, S: 22, A: 35, B: 52, C: 74},
	RatingDimensionAAIntelligence: {EX: 1, SSS: 5, SS: 12, S: 22, A: 35, B: 52, C: 74},
}

// modelRatingPercentiles 当前各维度分档比例，由 ReloadModelRatingPercentiles 加载。
var modelRatingPercentiles = cloneRatingPercentiles(ratingPercentilesDefault)

func cloneRatingPercentiles(src map[RatingDimension]RatingPercentiles) map[RatingDimension]RatingPercentiles {
	out := make(map[RatingDimension]RatingPercentiles, len(src))
	for dim, p := range src {
		out[dim] = p
	}
	return out
}

// RatingPercentilesFor 返回指定维度的分档比例；未知维度回落到 DeepSWE 默认值。
func RatingPercentilesFor(dim RatingDimension) RatingPercentiles {
	if p, ok := modelRatingPercentiles[dim]; ok {
		return p
	}
	return ratingPercentilesDefault[RatingDimensionDeepSwe]
}

// RatingGradeForPercentile 把「从上往下累计的百分比」(0 为最强) 映射为档位。
func RatingGradeForPercentile(percentile float64, p RatingPercentiles) string {
	switch {
	case percentile < p.EX:
		return "EX"
	case percentile < p.SSS:
		return "SSS"
	case percentile < p.SS:
		return "SS"
	case percentile < p.S:
		return "S"
	case percentile < p.A:
		return "A"
	case percentile < p.B:
		return "B"
	case percentile < p.C:
		return "C"
	default:
		return "D"
	}
}

// PercentileRanks 把「名字 -> 分数」换算成「名字 -> 名次百分比」。
// 百分比是严格高于该分数的模型占比（0 表示全榜第一），同分模型名次相同，
// 因此档位不会因为并列分数被随机拆开。
func PercentileRanks(scores map[string]float64) map[string]float64 {
	total := len(scores)
	if total == 0 {
		return map[string]float64{}
	}
	values := make([]float64, 0, total)
	for _, score := range scores {
		values = append(values, score)
	}
	slices.SortFunc(values, func(a, b float64) int {
		switch {
		case a > b:
			return -1
		case a < b:
			return 1
		default:
			return 0
		}
	})
	// 每个分值的名次 = 严格高于它的模型数。
	rankOf := make(map[float64]float64, total)
	for i, value := range values {
		if _, done := rankOf[value]; done {
			continue
		}
		rankOf[value] = float64(i) / float64(total) * 100
	}
	ranks := make(map[string]float64, total)
	for name, score := range scores {
		ranks[name] = rankOf[score]
	}
	return ranks
}

// MapScoreToRatingWith 按给定分档比例把「名字 -> 分数」映射为档位。
func MapScoreToRatingWith(scores map[string]float64, p RatingPercentiles) map[string]string {
	ranks := PercentileRanks(scores)
	grades := make(map[string]string, len(scores))
	for name, percentile := range ranks {
		grades[name] = RatingGradeForPercentile(percentile, p)
	}
	return grades
}

// SetModelRatingPercentiles 覆盖全部维度的分档比例并落库。非法取值被忽略。
func SetModelRatingPercentiles(next map[RatingDimension]RatingPercentiles) error {
	merged := cloneRatingPercentiles(modelRatingPercentiles)
	for dim, p := range next {
		if !p.Valid() {
			continue
		}
		merged[dim] = p
	}
	encoded, err := common.Marshal(map[RatingDimension]RatingPercentiles(merged))
	if err != nil {
		return err
	}
	if err := UpdateOption(common.OptionKeyModelRatingThresholds, string(encoded)); err != nil {
		return err
	}
	modelRatingPercentiles = merged
	return nil
}

// ReloadModelRatingPercentiles 从选项表重新加载全部维度的分档比例。
// 旧版本存的是绝对分数阈值（ur/ssr/sr/r），语义已变，这里一律忽略并回落到
// 默认比例，避免把分数当成百分比读进来把全部分档压到 D。
func ReloadModelRatingPercentiles() {
	common.OptionMapRWMutex.RLock()
	raw, hasNew := common.OptionMap[common.OptionKeyModelRatingThresholds]
	common.OptionMapRWMutex.RUnlock()

	loaded := cloneRatingPercentiles(ratingPercentilesDefault)
	if hasNew && raw != "" {
		var stored map[RatingDimension]RatingPercentiles
		if err := common.Unmarshal([]byte(raw), &stored); err == nil {
			for dim, p := range stored {
				if _, known := loaded[dim]; known && p.Valid() {
					loaded[dim] = p
				}
			}
			modelRatingPercentiles = loaded
			return
		}
	}
	modelRatingPercentiles = loaded
}

// ModelSquareSortKeys 模型广场可选的排序方式，取值与前端 SORT_OPTIONS 一致。
var ModelSquareSortKeys = []string{"name", "price-low", "price-high", "score-high"}

// ModelSquareDefaults 模型广场的默认展示方式。这是运营侧的站点配置，
// 匿名访客也能读取，因此只影响未指定 URL 参数时的初始状态，用户在页面上
// 切换维度或排序仍会写入 URL 并优先生效。
type ModelSquareDefaults struct {
	Sort      string          `json:"sort"`
	Dimension RatingDimension `json:"dimension"`
}

// DefaultModelSquareDefaults 默认按名称排序、DeepSWE 维度。选 DeepSWE 是因为
// AA 综合指数的覆盖比 DeepSWE 稀疏得多（同一份目录里通常只有三分之一模型有分），
// 默认维度用满覆盖的那个更合适。
var DefaultModelSquareDefaults = ModelSquareDefaults{Sort: "name", Dimension: RatingDimensionDeepSwe}

var modelSquareDefaults = DefaultModelSquareDefaults

// GetModelSquareDefaults 返回当前生效的模型广场默认展示方式。
func GetModelSquareDefaults() ModelSquareDefaults {
	return modelSquareDefaults
}

// SetModelSquareDefaults 校验并保存模型广场默认展示方式。非法取值被忽略并返回错误。
func SetModelSquareDefaults(next ModelSquareDefaults) error {
	if !slices.Contains(ModelSquareSortKeys, next.Sort) {
		return fmt.Errorf("unknown sort option %q", next.Sort)
	}
	if !slices.Contains(RatingDimensions, next.Dimension) {
		return fmt.Errorf("unknown rating dimension %q", next.Dimension)
	}
	encoded, err := common.Marshal(next)
	if err != nil {
		return err
	}
	if err := UpdateOption(common.OptionKeyModelSquareDefaults, string(encoded)); err != nil {
		return err
	}
	modelSquareDefaults = next
	return nil
}

// ReloadModelSquareDefaults 从选项表重新加载模型广场默认展示方式。
func ReloadModelSquareDefaults() {
	common.OptionMapRWMutex.RLock()
	raw := common.OptionMap[common.OptionKeyModelSquareDefaults]
	common.OptionMapRWMutex.RUnlock()

	loaded := DefaultModelSquareDefaults
	if raw != "" {
		var stored ModelSquareDefaults
		if err := common.Unmarshal([]byte(raw), &stored); err == nil &&
			slices.Contains(ModelSquareSortKeys, stored.Sort) &&
			slices.Contains(RatingDimensions, stored.Dimension) {
			loaded = stored
		}
	}
	modelSquareDefaults = loaded
}

// ModelSquareFilter 模型广场筛选侧栏的折叠显示配置。与 ModelSquareDefaults 一样
// 是运营侧的站点配置，匿名访客也能读，只影响初始呈现，不改变筛选语义。
//
// VisibleOptions 统计的是「可见筛选项个数」而不是视觉行数：侧栏是 flex-wrap 的
// chip 列表，一行能放几个随标签宽度变化，行数无法在 CSS 里稳定计数。
type ModelSquareFilter struct {
	Collapsible    bool `json:"collapsible"`
	VisibleOptions int  `json:"visible_options"`
}

const (
	// 默认每个筛选组先显示 8 个选项。这是运营侧可调的展示默认值，不是从外部
	// 数据派生的阈值；上下界只保证它既能真的收起，也不会退化成一次显示一个。
	defaultModelSquareFilterVisibleOptions = 8
	minModelSquareFilterVisibleOptions     = 1
	maxModelSquareFilterVisibleOptions     = 50
)

// DefaultModelSquareFilter 默认开启折叠，每个筛选组先显示 8 个选项。
var DefaultModelSquareFilter = ModelSquareFilter{
	Collapsible:    true,
	VisibleOptions: defaultModelSquareFilterVisibleOptions,
}

var modelSquareFilter = DefaultModelSquareFilter

// GetModelSquareFilter 返回当前生效的筛选侧栏折叠配置。
func GetModelSquareFilter() ModelSquareFilter {
	return modelSquareFilter
}

// SetModelSquareFilter 校验并保存筛选侧栏折叠配置。选项个数越界时返回错误。
func SetModelSquareFilter(next ModelSquareFilter) error {
	if next.VisibleOptions < minModelSquareFilterVisibleOptions || next.VisibleOptions > maxModelSquareFilterVisibleOptions {
		return fmt.Errorf("visible options must be between %d and %d", minModelSquareFilterVisibleOptions, maxModelSquareFilterVisibleOptions)
	}
	encoded, err := common.Marshal(next)
	if err != nil {
		return err
	}
	if err := UpdateOption(common.OptionKeyModelSquareFilter, string(encoded)); err != nil {
		return err
	}
	modelSquareFilter = next
	return nil
}

// ReloadModelSquareFilter 从选项表重新加载筛选侧栏折叠配置。缺失或越界时回落到默认。
func ReloadModelSquareFilter() {
	common.OptionMapRWMutex.RLock()
	raw := common.OptionMap[common.OptionKeyModelSquareFilter]
	common.OptionMapRWMutex.RUnlock()

	loaded := DefaultModelSquareFilter
	if raw != "" {
		var stored ModelSquareFilter
		if err := common.Unmarshal([]byte(raw), &stored); err == nil &&
			stored.VisibleOptions >= minModelSquareFilterVisibleOptions &&
			stored.VisibleOptions <= maxModelSquareFilterVisibleOptions {
			loaded = stored
		}
	}
	modelSquareFilter = loaded
}
