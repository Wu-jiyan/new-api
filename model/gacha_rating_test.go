package model

import (
	"fmt"
	"testing"

	"github.com/stretchr/testify/require"
)

// 档位按名次给出：默认比例下 100 个互不相同分数的分布必须是越往上越窄
// （EX 1 / SSS 4 / SS 7 / S 10 / A 13 / B 17 / C 22 / D 26）。
func TestMapScoreToRatingWithPercentileCohort(t *testing.T) {
	scores := make(map[string]float64, 100)
	for i := range 100 {
		scores[fmt.Sprintf("m%02d", i)] = float64(100 - i)
	}
	grades := MapScoreToRatingWith(scores, ratingPercentilesDefault[RatingDimensionDeepSwe])
	counts := map[string]int{}
	for _, grade := range grades {
		counts[grade]++
	}
	require.Equal(t, 1, counts["EX"])
	require.Equal(t, 4, counts["SSS"])
	require.Equal(t, 7, counts["SS"])
	require.Equal(t, 10, counts["S"])
	require.Equal(t, 13, counts["A"])
	require.Equal(t, 17, counts["B"])
	require.Equal(t, 22, counts["C"])
	require.Equal(t, 26, counts["D"])
	// 越往上越窄：D 必须是最宽的一档，任何高档都不能比低档人多。
	require.Greater(t, counts["D"], counts["C"])
	require.Greater(t, counts["C"], counts["B"])
	require.Greater(t, counts["B"], counts["A"])
	require.Greater(t, counts["A"], counts["S"])
	require.Greater(t, counts["S"], counts["SS"])
	require.Greater(t, counts["SS"], counts["SSS"])
	require.Greater(t, counts["SSS"], counts["EX"])
	require.Equal(t, "EX", grades["m00"], "全榜第一必须是最高档")
	require.Equal(t, "D", grades["m99"])
}

// 同分模型名次相同，不会被并列拆成两个档位。
func TestPercentileRanksTieScoresShareGrade(t *testing.T) {
	scores := map[string]float64{"a": 90, "b": 80, "c": 80, "d": 80, "e": 10}
	ranks := PercentileRanks(scores)
	require.Equal(t, 0.0, ranks["a"])
	require.Equal(t, ranks["b"], ranks["c"])
	require.Equal(t, ranks["b"], ranks["d"])
	require.Equal(t, 20.0, ranks["b"], "并列分值取第一次出现的名次")
}

// 与真实 leaderboard-live.json 结构一致的样本：顶层为 rows 数组。
func TestParseDeepSweLeaderboard(t *testing.T) {
	jsonData := []byte(`{
	  "scope": "test",
	  "rows": [
	    {"model": "gpt-5-6-sol", "harness": "mini-swe-agent", "reasoning_effort": "max", "pass_at_1": 0.73},
	    {"model": "gpt-5-6-sol", "harness": "mini-swe-agent", "reasoning_effort": "medium", "pass_at_1": 0.60},
	    {"model": "deepseek-v4-pro", "harness": "mini-swe-agent", "reasoning_effort": "max", "pass_at_1": 0.63}
	  ]
	}`)
	scores, err := ParseDeepSweLeaderboard(jsonData)
	if err != nil {
		t.Fatal(err)
	}
	if scores["gpt-5-6-sol"] != 73 { // 同模型取最高分（比例转百分比）
		t.Fatalf("gpt-5-6-sol = %v, want 73", scores["gpt-5-6-sol"])
	}
	if scores["deepseek-v4-pro"] != 63 {
		t.Fatalf("deepseek-v4-pro = %v, want 63", scores["deepseek-v4-pro"])
	}
}

func TestMatchDeepSweScoreNormalized(t *testing.T) {
	scores := map[string]float64{
		"gpt-5-6-sol": 73,
		"claude-opus": 68,
	}
	// 系统模型名使用点分隔，应能归一化匹配 DeepSWE 的连字符分隔
	if s, ok := matchDeepSweScore("gpt-5.6-sol", scores); !ok || s != 73 {
		t.Fatalf("normalized match gpt-5.6-sol = %v/%v, want 73/true", s, ok)
	}
	if _, ok := matchDeepSweScore("unknown-model", scores); ok {
		t.Fatal("unknown model should not match")
	}
}

func TestMatchDeepSweScorePreferLongestPrefix(t *testing.T) {
	// 榜单同时存在基础版与版本号：版本模型优先匹配自己（更长）的行，而非基础版
	scores := map[string]float64{
		"deepseek-v4-flash":      53,
		"deepseek-v4-flash-0731": 78,
	}
	if s, ok := matchDeepSweScore("deepseek-v4-flash-0731", scores); !ok || s != 78 {
		t.Fatalf("versioned model should prefer its own score, got %v/%v, want 78/true", s, ok)
	}
	if s, ok := matchDeepSweScore("deepseek-v4-flash", scores); !ok || s != 53 {
		t.Fatalf("base model = %v/%v, want 53/true", s, ok)
	}
	// 即使版本行分数更低，也应使用版本行（更长 = 更具体），而不是分数更高的基础行
	lower := map[string]float64{
		"deepseek-v4-flash":      53,
		"deepseek-v4-flash-0731": 40,
	}
	if s, ok := matchDeepSweScore("deepseek-v4-flash-0731", lower); !ok || s != 40 {
		t.Fatalf("versioned model should pick longest prefix regardless of score, got %v/%v, want 40/true", s, ok)
	}
	// 榜单只有基础版时，版本模型继承基础版分数（保证同步不再为 0）
	baseOnly := map[string]float64{"deepseek-v4-flash": 53}
	if s, ok := matchDeepSweScore("deepseek-v4-flash-0731", baseOnly); !ok || s != 53 {
		t.Fatalf("versioned model should inherit base score, got %v/%v, want 53/true", s, ok)
	}
}

// 分档比例变化后按名次重算档位：只有记录过分数的模型参与，评分来源保持不变。
func TestRetierModelRatingsByPercentile(t *testing.T) {
	require.NoError(t, DB.AutoMigrate(&Model{}))
	original := modelRatingPercentiles
	t.Cleanup(func() { modelRatingPercentiles = original })

	names := []string{"retier-a", "retier-b", "retier-none"}
	for _, name := range names {
		require.NoError(t, DB.Where("model_name = ?", name).Unscoped().Delete(&Model{}).Error)
		t.Cleanup(func() { require.NoError(t, DB.Where("model_name = ?", name).Unscoped().Delete(&Model{}).Error) })
	}
	a := &Model{ModelName: "retier-a", Status: 1, Rating: "C", RatingScore: 60, RatingSource: "manual"}
	b := &Model{ModelName: "retier-b", Status: 1, Rating: "EX", RatingScore: 30, RatingSource: "deepswe"}
	unscored := &Model{ModelName: "retier-none", Status: 1, Rating: "S"}
	require.NoError(t, DB.Create(a).Error)
	require.NoError(t, DB.Create(b).Error)
	require.NoError(t, DB.Create(unscored).Error)

	modelRatingPercentiles = cloneRatingPercentiles(ratingPercentilesDefault)
	changed, err := RetierModelRatingsByPercentile()
	require.NoError(t, err)
	require.Greater(t, changed, int64(0))

	require.NoError(t, DB.First(a, a.Id).Error)
	require.Equal(t, "manual", a.RatingSource)
	require.Equal(t, 60.0, a.RatingScore)
	require.NoError(t, DB.First(b, b.Id).Error)
	require.Equal(t, "deepswe", b.RatingSource)
	// 分数更高的模型档位必须不低于分数更低的那个（并列名次的边界除外）。
	require.GreaterOrEqual(t, RatingGradeRank[a.Rating], RatingGradeRank[b.Rating])
	// 没有分数的模型不参与重算
	require.NoError(t, DB.First(unscored, unscored.Id).Error)
	require.Equal(t, "S", unscored.Rating)

	// 幂等：档位已与分数一致时不再写入
	changed, err = RetierModelRatingsByPercentile()
	require.NoError(t, err)
	require.EqualValues(t, 0, changed)
}

// 端到端：真实榜单结构 + 归一化匹配 -> ApplyDeepSweScores 写入模型分级。
func TestApplyDeepSweScoresRealistic(t *testing.T) {
	require.NoError(t, DB.AutoMigrate(&Model{}))
	require.NoError(t, DB.Where("model_name = ?", "gpt-5.6-sol").Unscoped().Delete(&Model{}).Error)
	t.Cleanup(func() {
		require.NoError(t, DB.Where("model_name = ?", "gpt-5.6-sol").Unscoped().Delete(&Model{}).Error)
	})
	m := &Model{ModelName: "gpt-5.6-sol", Status: 1}
	require.NoError(t, DB.Create(m).Error)

	n, err := ApplyDeepSweScores(map[string]float64{"gpt-5-6-sol": 73.6})
	require.NoError(t, err)
	require.Equal(t, 1, n)

	var got Model
	require.NoError(t, DB.First(&got, m.Id).Error)
	require.Equal(t, "EX", got.Rating)
	require.Equal(t, 73.6, got.RatingScore)
	require.Equal(t, "deepswe", got.RatingSource)

	// 重复同步应不再更新（幂等）
	n, err = ApplyDeepSweScores(map[string]float64{"gpt-5-6-sol": 73.6})
	require.NoError(t, err)
	require.Equal(t, 0, n)
}

func TestApplyDeepSweScoresDetailedAndReset(t *testing.T) {
	require.NoError(t, DB.AutoMigrate(&Model{}))
	names := []string{"gpt-5-6-sol", "deepseek-v4-flash-0731", "claude-opus-9", "manual-model"}
	for _, name := range names {
		require.NoError(t, DB.Where("model_name = ?", name).Unscoped().Delete(&Model{}).Error)
		require.NoError(t, DB.Create(&Model{ModelName: name, Status: 1}).Error)
		t.Cleanup(func() { require.NoError(t, DB.Where("model_name = ?", name).Unscoped().Delete(&Model{}).Error) })
	}
	// manual 模型应被同步跳过
	require.NoError(t, DB.Model(&Model{}).Where("model_name = ?", "manual-model").
		Updates(map[string]interface{}{"rating": "UR", "rating_score": 90, "rating_source": "manual"}).Error)

	scores := map[string]float64{"gpt-5-6-sol": 73.6, "deepseek-v4-flash": 53}
	res, err := ApplyDeepSweScoresDetailed(scores)
	require.NoError(t, err)
	require.Equal(t, 2, res.Updated) // 精确匹配 + 版本模型继承基础分
	require.Equal(t, 0, res.Unchanged)
	require.Equal(t, 1, res.SkippedManual)
	require.Equal(t, 1, res.Unmatched) // claude-opus-9
	require.Len(t, res.UpdatedModels, 2)

	// 幂等：再次同步全部无变化
	res2, err := ApplyDeepSweScoresDetailed(scores)
	require.NoError(t, err)
	require.Equal(t, 0, res2.Updated)
	require.Equal(t, 2, res2.Unchanged)

	// 重置为空后评分/来源清空，可再次被同步覆盖
	var ids []int
	require.NoError(t, DB.Model(&Model{}).
		Where("model_name IN ?", []string{"gpt-5-6-sol", "deepseek-v4-flash-0731"}).Pluck("id", &ids).Error)
	n, err := ResetGachaRatings(ids)
	require.NoError(t, err)
	require.Equal(t, int64(2), n)
	var m Model
	require.NoError(t, DB.Where("model_name = ?", "gpt-5-6-sol").First(&m).Error)
	require.Empty(t, m.Rating)
	require.Empty(t, m.RatingSource)
	require.Zero(t, m.RatingScore)

	res3, err := ApplyDeepSweScoresDetailed(scores)
	require.NoError(t, err)
	require.Equal(t, 2, res3.Updated)
}

// PUT /api/models 把请求体绑定到一个全新的 Model 上，而管理员表单从不提交评分字段。
// 评分列只要留在 Model.Update 的 Select 白名单里，保存元信息就会用零值覆盖它们 ——
// 现象就是「改了模型元信息，模型分级的分数全丢了」。元信息更新不得触碰评分列，
// 评分只能由 model-rating 的专用写入路径修改。
func TestModelUpdatePreservesRatingScores(t *testing.T) {
	setupCharacterChatModelDB(t)
	require.NoError(t, DB.AutoMigrate(&Model{}, &Option{}))

	scored := &Model{
		ModelName:           "metadata-edit-keeps-scores",
		Status:              1,
		Rating:              "SSR",
		RatingScore:         61.5,
		RatingSource:        "manual",
		AAIntelligenceScore: 48,
		AASource:            "manual",
	}
	require.NoError(t, DB.Create(scored).Error)

	// 完全对齐 PUT /api/models 的形状：一个没有从数据库读过的 Model，
	// 除元信息外全部是零值。
	edit := &Model{
		Id:              scored.Id,
		ModelName:       scored.ModelName,
		Status:          1,
		ContextLength:   200000,
		MaxOutputTokens: 8192,
		InputModalities: `["text","image"]`,
	}
	require.NoError(t, edit.Update())

	var got Model
	require.NoError(t, DB.First(&got, scored.Id).Error)
	require.Equal(t, "SSR", got.Rating)
	require.Equal(t, 61.5, got.RatingScore)
	require.Equal(t, "manual", got.RatingSource)
	require.Equal(t, 48.0, got.AAIntelligenceScore)
	require.Equal(t, "manual", got.AASource)
	// 元信息本身照常写入：修复不能把这条路径一起废掉。
	require.Equal(t, 200000, got.ContextLength)
	require.Equal(t, 8192, got.MaxOutputTokens)
	require.Equal(t, []string{"text", "image"}, ParseModelModalities(got.InputModalities))
}
