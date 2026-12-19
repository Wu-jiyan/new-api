package model

import (
	"fmt"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/common"

	"github.com/stretchr/testify/require"
)

// AA 名字带推理档位后缀，必须剥掉后与系统模型名匹配；同名多档取最高分；
// null 表示未测量，不能当成 0 分。
func TestParseAAPages(t *testing.T) {
	page1 := []byte(`{
	  "pagination": {"page": 1, "has_more": true},
	  "data": [
	    {"name": "gpt-5-6-sol (high)", "slug": "gpt-5-6-sol",
	     "evaluations": {"artificial_analysis_intelligence_index": 55.1,
	                     "artificial_analysis_coding_index": 41.0}}
	  ]
	}`)
	page2 := []byte(`{
	  "pagination": {"page": 2, "has_more": false},
	  "data": [
	    {"name": "gpt-5-6-sol (low)", "slug": "gpt-5-6-sol",
	     "evaluations": {"artificial_analysis_intelligence_index": 50.0}},
	    {"name": "null-scored model", "slug": "null-scored-model",
	     "evaluations": {"artificial_analysis_intelligence_index": null}},
	    {"name": "deepseek v4 pro", "slug": "deepseek-v4-pro",
	     "evaluations": {"artificial_analysis_intelligence_index": 48.0}}
	  ]
	}`)

	scores, err := ParseAAPages([][]byte{page1, page2})
	require.NoError(t, err)

	// 同模型多档取最高
	require.Equal(t, 55.1, scores.Intelligence["gpt-5-6-sol"])
	// null 表示未测量：不应产生任何条目
	require.NotContains(t, scores.Intelligence, "null-scored-model")
	// 归一化后 system 模型名可命中 AA 的 slug
	require.Equal(t, 48.0, scores.Intelligence["deepseek-v4-pro"])
}

// AA 的检查点 slug 带日期后缀时（deepseek-v4-1-flash-1017），系统里不带日期的
// 模型名（deepseek-v4.1-flash）必须命中它，而不是只拿到旧检查点的基础分；
// 不带日期后缀的型号名（-non-reasoning）不能被当成检查点别名。
func TestAAPagesMatchCheckpointDate(t *testing.T) {
	page := []byte(`{
	  "pagination": {"page": 1, "has_more": false},
	  "data": [
	    {"name": "DeepSeek V4.1 Flash 1017 (Max)", "slug": "deepseek-v4-1-flash-1017",
	     "evaluations": {"artificial_analysis_intelligence_index": 45.1}},
	    {"name": "DeepSeek V4.1 Flash (Max)", "slug": "deepseek-v4-1-flash",
	     "evaluations": {"artificial_analysis_intelligence_index": 39.5}},
	    {"name": "DeepSeek V4.1 Flash (Non-reasoning)", "slug": "deepseek-v4-1-flash-non-reasoning",
	     "evaluations": {"artificial_analysis_intelligence_index": 24.7}}
	  ]
	}`)

	scores, err := ParseAAPages([][]byte{page})
	require.NoError(t, err)

	// 不带日期的系统模型名命中最新检查点（1017），而不是旧检查点的 39.5
	score, ok := matchDeepSweScore("deepseek-v4.1-flash", scores.Intelligence)
	require.True(t, ok)
	require.Equal(t, 45.1, score)

	// 带日期的完整名仍然精确命中自己的分
	score, ok = matchDeepSweScore("deepseek-v4-1-flash-1017", scores.Intelligence)
	require.True(t, ok)
	require.Equal(t, 45.1, score)

	// 推理档位不是日期后缀，不能被剥成别名
	require.Equal(t, 24.7, scores.Intelligence["deepseek-v4-1-flash-non-reasoning"])
	require.NotContains(t, scores.Intelligence, "deepseek-v4-1-flash-non")
}

// 分档按名次给出，因此同一份分数在两个维度落到同一档；量纲差异不再影响档位。
func TestRatingGradeIsRankBasedPerDimension(t *testing.T) {
	scores := map[string]float64{}
	for i := range 100 {
		scores[fmt.Sprintf("m%02d", i)] = float64(100 - i)
	}
	for _, dim := range RatingDimensions {
		grades := MapScoreToRatingWith(scores, ratingPercentilesDefault[dim])
		require.Equal(t, "EX", grades["m00"])
		require.Equal(t, "D", grades["m99"])
	}
}

// 默认比例必须严格递增，且最低档留在榜尾，否则会有模型永远拿不到 D。
func TestDefaultPercentilesAreStrictlyIncreasing(t *testing.T) {
	for _, dim := range RatingDimensions {
		p := ratingPercentilesDefault[dim]
		require.True(t, p.Valid(), "%s: 默认分档比例非法", dim)
		require.Less(t, p.EX, p.SSS)
		require.Less(t, p.C, 100.0, "%s: 最高累计比例必须小于 100，D 才有人", dim)
	}
}

// 分档比例写入后按维度生效，且非法比例被拒绝。
func TestSetModelRatingPercentiles(t *testing.T) {
	require.NoError(t, DB.AutoMigrate(&Option{}))
	original := modelRatingPercentiles
	t.Cleanup(func() { modelRatingPercentiles = original })

	prev := common.OptionMap
	common.OptionMap = map[string]string{}
	t.Cleanup(func() { common.OptionMap = prev })

	next := RatingPercentiles{EX: 1, SSS: 5, SS: 15, S: 35, A: 60, B: 85, C: 95}
	require.NoError(t, SetModelRatingPercentiles(map[RatingDimension]RatingPercentiles{
		RatingDimensionAAIntelligence: next,
	}))
	require.Equal(t, next, RatingPercentilesFor(RatingDimensionAAIntelligence))
	// 未指定维度保持原值
	require.Equal(t, ratingPercentilesDefault[RatingDimensionDeepSwe], RatingPercentilesFor(RatingDimensionDeepSwe))

	// 非递增非法，应被忽略而不是写入
	invalid := RatingPercentiles{EX: 10, SSS: 5, SS: 15, S: 35, A: 60, B: 85, C: 95}
	require.NoError(t, SetModelRatingPercentiles(map[RatingDimension]RatingPercentiles{
		RatingDimensionAAIntelligence: invalid,
	}))
	require.Equal(t, next, RatingPercentilesFor(RatingDimensionAAIntelligence))

	// 重新加载后能读回已保存的维度
	ReloadModelRatingPercentiles()
	require.Equal(t, next, RatingPercentilesFor(RatingDimensionAAIntelligence))
}

// 旧版本存的是绝对分数阈值，语义已变：必须被忽略并回落到默认比例，
// 否则会把「分数 70」当成「前 70%」读进来，把全部分档压到 D。
func TestReloadIgnoresLegacyAbsoluteThresholds(t *testing.T) {
	require.NoError(t, DB.AutoMigrate(&Option{}))
	original := modelRatingPercentiles
	t.Cleanup(func() { modelRatingPercentiles = original })

	prev := common.OptionMap
	common.OptionMap = map[string]string{
		common.OptionKeyModelRatingThresholds: `{"deepswe":{"ur":65,"ssr":55,"sr":45,"r":30}}`,
		common.OptionKeyGachaRatingThresholds: `{"ur":70,"ssr":60,"sr":50,"r":40}`,
	}
	t.Cleanup(func() { common.OptionMap = prev })

	ReloadModelRatingPercentiles()
	require.Equal(t, ratingPercentilesDefault[RatingDimensionDeepSwe], RatingPercentilesFor(RatingDimensionDeepSwe))
	require.Equal(t, ratingPercentilesDefault[RatingDimensionAAIntelligence], RatingPercentilesFor(RatingDimensionAAIntelligence))
}

// AA 同步写入综合指数；手动填写过的模型整体跳过；重复同步幂等。
func TestApplyAAScores(t *testing.T) {
	require.NoError(t, DB.AutoMigrate(&Model{}, &Option{}))
	// 后缀模型名靠最长前缀匹配命中榜单基础名；unknown-model 没有任何前缀可命中。
	names := []string{"gpt-5.6-sol-aa", "deepseek-v4-pro-aa", "claude-opus-4-6-aa", "unknown-model-aa", "deepseek-flash"}
	for _, name := range names {
		require.NoError(t, DB.Where("model_name = ?", name).Unscoped().Delete(&Model{}).Error)
		require.NoError(t, DB.Create(&Model{ModelName: name, Status: 1}).Error)
		t.Cleanup(func() { require.NoError(t, DB.Where("model_name = ?", name).Unscoped().Delete(&Model{}).Error) })
	}
	// 人工填写过 AA 分数的模型不应被同步覆盖
	require.NoError(t, DB.Model(&Model{}).Where("model_name = ?", "claude-opus-4-6-aa").
		Updates(map[string]any{"aa_intelligence_score": 12.0, "aa_source": "manual"}).Error)

	scores := &AAScores{
		Intelligence: map[string]float64{
			"gpt-5-6-sol": 55.1, "deepseek-v4-pro": 48.0, "claude-opus-4-6": 61.0,
			// AA 按快照命名，deepseek-flash 靠别名跟随最新快照
			"deepseek-v4-1-flash": 41,
		},
	}
	res, err := ApplyAAScores(scores)
	require.NoError(t, err)
	require.Equal(t, 3, res.Updated)
	require.Equal(t, 1, res.SkippedManual)
	require.Equal(t, 1, res.Unmatched)
	// 手动模型在匹配前就被跳过，因此不计入命中数
	require.Equal(t, 3, res.MatchedCount[string(RatingDimensionAAIntelligence)])

	var got Model
	require.NoError(t, DB.Where("model_name = ?", "gpt-5.6-sol-aa").First(&got).Error)
	require.Equal(t, 55.1, got.AAIntelligenceScore)
	require.Equal(t, aaSourceRating, got.AASource)

	// 裸名别名：deepseek-flash 拿到 AA 最新快照的分，而不是靠字面匹配漏空
	var flash Model
	require.NoError(t, DB.Where("model_name = ?", "deepseek-flash").First(&flash).Error)
	require.Equal(t, 41.0, flash.AAIntelligenceScore)
	require.Equal(t, aaSourceRating, flash.AASource)

	// DeepSWE 维度不受 AA 同步影响
	require.Empty(t, got.Rating)
	require.Zero(t, got.RatingScore)

	var manual Model
	require.NoError(t, DB.Where("model_name = ?", "claude-opus-4-6-aa").First(&manual).Error)
	require.Equal(t, 12.0, manual.AAIntelligenceScore)
	require.Equal(t, "manual", manual.AASource)
	require.Equal(t, 1, res.SkippedManual)

	// 幂等：再次同步全部无变化
	res, err = ApplyAAScores(scores)
	require.NoError(t, err)
	require.Equal(t, 0, res.Updated)
	require.Equal(t, 3, res.Unchanged)

	// 清空后可被同步重新覆盖
	var ids []int
	require.NoError(t, DB.Model(&Model{}).
		Where("model_name IN ?", []string{"gpt-5.6-sol-aa", "deepseek-v4-pro-aa"}).
		Pluck("id", &ids).Error)
	n, err := ResetModelAAScores(ids)
	require.NoError(t, err)
	require.Equal(t, int64(2), n)
	require.NoError(t, DB.Where("model_name = ?", "gpt-5.6-sol-aa").First(&got).Error)
	require.Zero(t, got.AAIntelligenceScore)
	require.Empty(t, got.AASource)

	res, err = ApplyAAScores(scores)
	require.NoError(t, err)
	require.Equal(t, 2, res.Updated)
}

// 榜单不再收录、但库里还留着旧分数的模型，必须在一次完整抓取后被清空；
// 人工分数与残缺抓取都不受影响。
func TestApplyAAScoresClearsStaleMachineScores(t *testing.T) {
	require.NoError(t, DB.AutoMigrate(&Model{}, &Option{}))
	names := []string{"stale-auto-aa", "stale-manual-aa", "fresh-auto-aa"}
	for _, name := range names {
		require.NoError(t, DB.Where("model_name = ?", name).Unscoped().Delete(&Model{}).Error)
		require.NoError(t, DB.Create(&Model{ModelName: name, Status: 1}).Error)
		t.Cleanup(func() { require.NoError(t, DB.Where("model_name = ?", name).Unscoped().Delete(&Model{}).Error) })
	}
	require.NoError(t, DB.Model(&Model{}).Where("model_name = ?", "stale-auto-aa").
		Updates(map[string]any{"aa_intelligence_score": 62.0, "aa_source": aaSourceRating}).Error)
	require.NoError(t, DB.Model(&Model{}).Where("model_name = ?", "stale-manual-aa").
		Updates(map[string]any{"aa_intelligence_score": 55.0, "aa_source": "manual"}).Error)

	// 名单里只提供 fresh-auto-aa，另外两个就是「榜单已不再收录」。
	big := map[string]float64{"fresh-auto-aa": 61}
	for i := range aaStaleClearMinFeed {
		big[fmt.Sprintf("filler-%03d", i)] = 10
	}
	res, err := ApplyAAScores(&AAScores{Intelligence: big})
	require.NoError(t, err)
	require.Equal(t, 1, res.Cleared)

	var stale Model
	require.NoError(t, DB.Where("model_name = ?", "stale-auto-aa").First(&stale).Error)
	require.Zero(t, stale.AAIntelligenceScore, "旧机器分数必须清空")
	require.Empty(t, stale.AASource)

	var manual Model
	require.NoError(t, DB.Where("model_name = ?", "stale-manual-aa").First(&manual).Error)
	require.Equal(t, 55.0, manual.AAIntelligenceScore, "人工分数不动")

	var fresh Model
	require.NoError(t, DB.Where("model_name = ?", "fresh-auto-aa").First(&fresh).Error)
	require.Equal(t, 61.0, fresh.AAIntelligenceScore)

	// 残缺抓取（数量低于阈值）不得清理任何东西。
	res, err = ApplyAAScores(&AAScores{Intelligence: map[string]float64{"other-model": 20}})
	require.NoError(t, err)
	require.Zero(t, res.Cleared)
}

func TestModelSquareDefaultsValidation(t *testing.T) {
	require.NoError(t, DB.AutoMigrate(&Option{}))
	original := modelSquareDefaults
	t.Cleanup(func() { modelSquareDefaults = original })
	prev := common.OptionMap
	common.OptionMap = map[string]string{}
	t.Cleanup(func() { common.OptionMap = prev })

	next := ModelSquareDefaults{Sort: "score-high", Dimension: RatingDimensionAAIntelligence}
	require.NoError(t, SetModelSquareDefaults(next))
	require.Equal(t, next, GetModelSquareDefaults())

	// 非法排序与未知维度必须被拒绝，不能写进配置后靠前端静默回退
	require.Error(t, SetModelSquareDefaults(ModelSquareDefaults{
		Sort: "not-a-sort", Dimension: RatingDimensionDeepSwe,
	}))
	require.Error(t, SetModelSquareDefaults(ModelSquareDefaults{
		Sort: "name", Dimension: RatingDimension("nope"),
	}))
	// 被拒绝的写入不应改变已生效的值
	require.Equal(t, next, GetModelSquareDefaults())

	ReloadModelSquareDefaults()
	require.Equal(t, next, GetModelSquareDefaults())
}

func TestReloadModelSquareDefaultsIgnoresCorruptOption(t *testing.T) {
	original := modelSquareDefaults
	t.Cleanup(func() { modelSquareDefaults = original })
	prev := common.OptionMap
	t.Cleanup(func() { common.OptionMap = prev })

	// 旧配置里存过的无效排序不能让广场拿到非法值
	common.OptionMap = map[string]string{
		common.OptionKeyModelSquareDefaults: `{"sort":"legacy-sort","dimension":"deepswe"}`,
	}
	ReloadModelSquareDefaults()
	require.Equal(t, DefaultModelSquareDefaults, GetModelSquareDefaults())
}

func TestModelSquareFilterValidation(t *testing.T) {
	require.NoError(t, DB.AutoMigrate(&Option{}))
	original := modelSquareFilter
	t.Cleanup(func() { modelSquareFilter = original })
	prev := common.OptionMap
	common.OptionMap = map[string]string{}
	t.Cleanup(func() { common.OptionMap = prev })

	next := ModelSquareFilter{Collapsible: false, VisibleOptions: 12}
	require.NoError(t, SetModelSquareFilter(next))
	require.Equal(t, next, GetModelSquareFilter())

	// 越界数量必须被拒绝，不能写进配置后靠前端静默回退
	require.Error(t, SetModelSquareFilter(ModelSquareFilter{Collapsible: true, VisibleOptions: 0}))
	require.Error(t, SetModelSquareFilter(ModelSquareFilter{
		Collapsible: true, VisibleOptions: maxModelSquareFilterVisibleOptions + 1,
	}))
	// 被拒绝的写入不应改变已生效的值
	require.Equal(t, next, GetModelSquareFilter())

	ReloadModelSquareFilter()
	require.Equal(t, next, GetModelSquareFilter())
}

func TestReloadModelSquareFilterFallsBackOnCorruptOption(t *testing.T) {
	original := modelSquareFilter
	t.Cleanup(func() { modelSquareFilter = original })
	prev := common.OptionMap
	t.Cleanup(func() { common.OptionMap = prev })

	// 缺失、乱码与越界都不能让广场拿到非法配置
	for _, raw := range []string{
		"",
		"not json",
		`{"collapsible":true,"visible_options":0}`,
		`{"collapsible":true,"visible_options":999}`,
	} {
		common.OptionMap = map[string]string{
			common.OptionKeyModelSquareFilter: raw,
		}
		ReloadModelSquareFilter()
		require.Equal(t, DefaultModelSquareFilter, GetModelSquareFilter(), "raw=%q", raw)
	}
}

// 模型分级列表只应列出能上模型广场的模型：光有元信息、没有启用渠道的模型
// 不该出现在评分列表里——给不会上架的模型打分没有意义。
func TestFilterSquareVisibleModels(t *testing.T) {
	require.NoError(t, DB.AutoMigrate(&Model{}, &Channel{}, &Ability{}))

	enabled := Channel{Type: 1, Key: "sk-sq-on", Status: common.ChannelStatusEnabled,
		Name: "sq-enabled", Models: "sq-visible,sq-meta-disabled", Group: "default"}
	off := Channel{Type: 1, Key: "sk-sq-off", Status: common.ChannelStatusManuallyDisabled,
		Name: "sq-disabled", Models: "sq-channel-disabled", Group: "default"}
	require.NoError(t, DB.Create(&enabled).Error)
	require.NoError(t, DB.Create(&off).Error)
	t.Cleanup(func() {
		DB.Where("channel_id IN ?", []int{enabled.Id, off.Id}).Delete(&Ability{})
		DB.Unscoped().Delete(&enabled)
		DB.Unscoped().Delete(&off)
	})
	for _, ch := range []Channel{enabled, off} {
		for _, name := range strings.Split(ch.Models, ",") {
			require.NoError(t, DB.Create(&Ability{Group: "default", Model: name, ChannelId: ch.Id, Enabled: true}).Error)
		}
	}

	rows := []*Model{
		{ModelName: "sq-visible", Status: 1},          // 启用渠道提供，元信息启用
		{ModelName: "sq-meta-only", Status: 1},        // 只有元信息，没有任何渠道
		{ModelName: "sq-meta-disabled", Status: 0},    // 渠道启用，但元信息把它禁用了
		{ModelName: "sq-channel-disabled", Status: 1}, // 只有被手动停用的渠道
	}
	for _, row := range rows {
		require.NoError(t, DB.Create(row).Error)
	}
	t.Cleanup(func() { DB.Unscoped().Where("model_name LIKE 'sq-%'").Delete(&Model{}) })
	// models.status 带 gorm:"default:1"，零值会在插入时被默认值顶掉，
	// 因此「元信息禁用」这一档必须显式写回 0，否则测的其实是启用状态。
	require.NoError(t, DB.Model(&Model{}).Where("model_name = ?", "sq-meta-disabled").
		Update("status", 0).Error)

	visible, err := FilterSquareVisibleModels(rows)
	require.NoError(t, err)

	names := make([]string, 0, len(visible))
	for _, row := range visible {
		names = append(names, row.ModelName)
	}
	require.Equal(t, []string{"sq-visible"}, names)
}
