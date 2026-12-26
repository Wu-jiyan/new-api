package model

import (
	"testing"

	"github.com/QuantumNous/new-api/common"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// useDefaultVariantTestPercentiles 固定使用默认分档比例，避免依赖其他测试留下的全局阈值。
func useDefaultVariantTestPercentiles(t *testing.T) {
	t.Helper()
	previous := cloneRatingPercentiles(modelRatingPercentiles)
	modelRatingPercentiles = cloneRatingPercentiles(ratingPercentilesDefault)
	t.Cleanup(func() { modelRatingPercentiles = previous })
}

// 同一家族只占一个名额、代表分取家族最高分、所有有分成员同档；纯辅助函数不写库。
func TestVariantAwareScoreGradesDeduplicatesFamilies(t *testing.T) {
	percentiles := ratingPercentilesDefault[RatingDimensionAAIntelligence]

	t.Run("one slot per family and highest score represents it", func(t *testing.T) {
		scores := map[string]float64{
			"main":           80,
			"main-highspeed": 90, // 家族最高分
			"main-prime":     85,
			"anchor":         70,
			"tail":           60,
		}
		variantOf := map[string]string{
			"main-highspeed": "main",
			"main-prime":     "main",
		}
		got := VariantAwareScoreGrades(scores, variantOf, percentiles)
		// 家族名额：main 家族(90)、anchor(70)、tail(60)，共 3 个名额。
		// main 虽然只有 80，也按家族最高分 90 拿到 EX；不合并名额时 anchor 会是 C、tail 会是 D。
		assert.Equal(t, map[string]string{
			"main":           "EX",
			"main-highspeed": "EX",
			"main-prime":     "EX",
			"anchor":         "A",
			"tail":           "C",
		}, got)
	})

	t.Run("missing parent still groups siblings under that name", func(t *testing.T) {
		scores := map[string]float64{"orphan-a": 90, "orphan-b": 80, "anchor": 70}
		variantOf := map[string]string{"orphan-a": "ghost", "orphan-b": "ghost"}
		roots := ModelVariantRoots(variantOf)
		assert.Equal(t, "ghost", roots["orphan-a"])
		assert.Equal(t, "ghost", roots["orphan-b"])
		got := VariantAwareScoreGrades(scores, variantOf, percentiles)
		// ghost 家族占一个名额(最高 90)，anchor(70) 是另一个名额，1/2 名次为 B。
		assert.Equal(t, map[string]string{
			"orphan-a": "EX",
			"orphan-b": "EX",
			"anchor":   "B",
		}, got)
	})

	t.Run("chain follows to the root", func(t *testing.T) {
		scores := map[string]float64{"root": 70, "mid": 80, "leaf": 90, "other": 75}
		variantOf := map[string]string{"mid": "root", "leaf": "mid"}
		got := VariantAwareScoreGrades(scores, variantOf, percentiles)
		// leaf -> mid -> root 是一个家族(最高 90)；other(75) 单独一个名额，50% 名次为 B。
		assert.Equal(t, map[string]string{
			"root":  "EX",
			"mid":   "EX",
			"leaf":  "EX",
			"other": "B",
		}, got)
	})

	t.Run("cycle is grouped deterministically", func(t *testing.T) {
		scores := map[string]float64{"a": 90, "b": 80, "c": 70, "d": 85}
		variantOf := map[string]string{"a": "b", "b": "a", "c": "b"}
		roots := ModelVariantRoots(variantOf)
		assert.Equal(t, "a", roots["a"]) // 环内字典序最小的名字稳定作为根
		assert.Equal(t, "a", roots["b"])
		assert.Equal(t, "a", roots["c"])
		got := VariantAwareScoreGrades(scores, variantOf, percentiles)
		// 环里的 a/b/c 与挂在环上的 c 同属一个家族(a 最高 90)，d(85) 单独一个名额。
		assert.Equal(t, map[string]string{
			"a": "EX",
			"b": "EX",
			"c": "EX",
			"d": "B",
		}, got)
	})

	t.Run("tied family scores share the same rank", func(t *testing.T) {
		scores := map[string]float64{
			"first": 90, "first-fast": 90,
			"second": 90, "second-fast": 80, // second 家族的最高分也是 90
			"tail": 70,
		}
		variantOf := map[string]string{"first-fast": "first", "second-fast": "second"}
		got := VariantAwareScoreGrades(scores, variantOf, percentiles)
		// 两个 90 分家族并列第一，共享 0% 名次；tail(70) 排第 3/3，名次 66.7% 为 C。
		assert.Equal(t, map[string]string{
			"first":       "EX",
			"first-fast":  "EX",
			"second":      "EX",
			"second-fast": "EX",
			"tail":        "C",
		}, got)
	})

	t.Run("empty scores have no grades", func(t *testing.T) {
		got := VariantAwareScoreGrades(map[string]float64{}, map[string]string{"a": "main"}, percentiles)
		assert.Empty(t, got)
	})
}

// 已存的 DeepSWE 档位必须按变体家族重算：两个同分变体不再各占一个名额，同族
// 成员（即使自身分较低）得同一档；没有分数的变体不评级。
func TestRetierModelRatingsByPercentileUsesVariantFamilies(t *testing.T) {
	setupCharacterChatModelDB(t)
	require.NoError(t, DB.AutoMigrate(&Model{}))
	useDefaultVariantTestPercentiles(t)

	rows := []Model{
		{ModelName: "family-main", Status: 1, RatingScore: 80, Rating: "D", RatingSource: "deepswe"},
		{ModelName: "family-highspeed", Status: 1, RatingScore: 90, Rating: "D", RatingSource: "deepswe", VariantOf: "family-main"},
		{ModelName: "family-prime", Status: 1, RatingScore: 85, Rating: "D", RatingSource: "deepswe", VariantOf: "family-main"},
		{ModelName: "anchor-model", Status: 1, RatingScore: 70, Rating: "D", RatingSource: "deepswe"},
		{ModelName: "tail-model", Status: 1, RatingScore: 60, Rating: "D", RatingSource: "deepswe"},
		{ModelName: "unscored-variant", Status: 1, VariantOf: "anchor-model"},
	}
	for i := range rows {
		require.NoError(t, DB.Create(&rows[i]).Error)
	}

	changed, err := RetierModelRatingsByPercentile()
	require.NoError(t, err)
	assert.EqualValues(t, 5, changed)

	var stored []Model
	require.NoError(t, DB.Order("id").Find(&stored).Error)
	require.Len(t, stored, len(rows))
	ratings := make(map[string]string, len(stored))
	for _, m := range stored {
		ratings[m.ModelName] = m.Rating
	}
	assert.Equal(t, map[string]string{
		"family-main":      "EX",
		"family-highspeed": "EX",
		"family-prime":     "EX",
		"anchor-model":     "A",
		"tail-model":       "C",
		"unscored-variant": "",
	}, ratings)

	// 已稳定：再跑一次没有行变化。
	changed, err = RetierModelRatingsByPercentile()
	require.NoError(t, err)
	assert.Zero(t, changed)
}

// AA Intelligence 的 pricing 档位也必须按变体家族去重：家族只占一个名额，同族
// 所有成员同档；Pricing.VariantOf 原样暴露给只读展示。
func TestPricingAAIntelligenceGradesUseVariantFamilies(t *testing.T) {
	setupCharacterChatModelDB(t)
	require.NoError(t, DB.AutoMigrate(&Model{}, &Channel{}, &Ability{}, &Vendor{}, &Option{}, &SystemTask{}))
	InvalidatePricingCache()
	t.Cleanup(InvalidatePricingCache)
	useDefaultVariantTestPercentiles(t)

	names := []string{"family-main", "family-highspeed", "family-prime", "anchor-model", "tail-model"}
	require.NoError(t, DB.Create(&Channel{
		Id: 1, Type: 1, Key: "sk-variant-intel-test", Name: "variant-intel-channel",
		Models: "family-main,family-highspeed,family-prime,anchor-model,tail-model",
		Group:  "default", Status: common.ChannelStatusEnabled,
	}).Error)
	for _, name := range names {
		require.NoError(t, DB.Create(&Ability{Group: "default", Model: name, ChannelId: 1, Enabled: true}).Error)
	}
	metas := []Model{
		{ModelName: "family-main", Status: 1, AAIntelligenceScore: 80},
		{ModelName: "family-highspeed", Status: 1, AAIntelligenceScore: 90, VariantOf: "family-main"},
		{ModelName: "family-prime", Status: 1, AAIntelligenceScore: 85, VariantOf: "family-main"},
		{ModelName: "anchor-model", Status: 1, AAIntelligenceScore: 70},
		{ModelName: "tail-model", Status: 1, AAIntelligenceScore: 60},
	}
	for i := range metas {
		require.NoError(t, DB.Create(&metas[i]).Error)
	}

	priced := pricingByModel(GetPricing())
	require.Len(t, priced, len(names))
	for _, name := range []string{"family-main", "family-highspeed", "family-prime"} {
		assert.Equal(t, "EX", priced[name].AAIntelligenceRating, name)
	}
	assert.Equal(t, "A", priced["anchor-model"].AAIntelligenceRating)
	assert.Equal(t, "C", priced["tail-model"].AAIntelligenceRating)
	// 家族去重不改变分数本身，只改变档位口径。
	assert.Equal(t, 80.0, priced["family-main"].AAIntelligenceScore)
	assert.Equal(t, 90.0, priced["family-highspeed"].AAIntelligenceScore)
	// 只读元信息可供前端展示。
	assert.Empty(t, priced["family-main"].VariantOf)
	assert.Equal(t, "family-main", priced["family-highspeed"].VariantOf)
}

// AA Elo 的整榜评级同样把能匹配到站内模型 family 的多个 slug 合成一个名额
// （取家族最高 Elo）；匹配不到站内模型的原榜条目仍每条单独占名额。
func TestAAEloRatingsDeduplicateMatchedVariantFamilies(t *testing.T) {
	useDefaultVariantTestPercentiles(t)

	snapshot := AAEloSnapshot{
		AAEloDimensionImageTextToImage: {
			"kimi-k3-1-pro":           {Elo: 80, CI95: 10},
			"kimi-k3-1-pro-highspeed": {Elo: 90, CI95: 10},
			"kimi-k3-1-pro-prime":     {Elo: 85, CI95: 10},
			"unmatched-a":             {Elo: 70, CI95: 10},
			"unmatched-b":             {Elo: 60, CI95: 10},
		},
		AAEloDimensionImageEditing: {
			"standalone": {Elo: 50, CI95: 5},
		},
	}
	variantOf := map[string]string{
		"kimi-k3.1-pro-highspeed": "kimi-k3.1-pro",
		"kimi-k3.1-pro-prime":     "kimi-k3.1-pro",
	}
	rated := aaEloScoresWithRatings(snapshot, variantOf)

	// kimi 家族在 text-to-image 榜占一个名额(最高 90)；unmatched-a/b 各占一个，共 3 个名额。
	board := rated[AAEloDimensionImageTextToImage]
	assert.Equal(t, "EX", board["kimi-k3-1-pro"].Rating)
	assert.Equal(t, "EX", board["kimi-k3-1-pro-highspeed"].Rating)
	assert.Equal(t, "EX", board["kimi-k3-1-pro-prime"].Rating)
	assert.Equal(t, "A", board["unmatched-a"].Rating)
	assert.Equal(t, "C", board["unmatched-b"].Rating)
	// 单独一行的维度没有变体关系，仍是 0% 名次 EX。
	assert.Equal(t, "EX", rated[AAEloDimensionImageEditing]["standalone"].Rating)
	// 评分只读快照：入参不带上临时 rating。
	assert.Empty(t, snapshot[AAEloDimensionImageTextToImage]["kimi-k3-1-pro"].Rating)
}

// 端到端：pricing 从模型表读出 variant_of 并让 Elo 整榜评级合并家族，投影给
// 上架模型时三只看板变体都拿同一个档位；无上榜数据的模型仍为空 map。
func TestPricingAAEloGradesUseVariantFamilies(t *testing.T) {
	setupCharacterChatModelDB(t)
	require.NoError(t, DB.AutoMigrate(&Model{}, &Channel{}, &Ability{}, &Vendor{}, &Option{}, &SystemTask{}))
	InvalidatePricingCache()
	t.Cleanup(InvalidatePricingCache)
	resetAAEloOptionMap(t)
	useDefaultVariantTestPercentiles(t)

	names := []string{"kimi-k3.1-pro", "kimi-k3.1-pro-highspeed", "kimi-k3.1-pro-prime", "plain-model"}
	require.NoError(t, DB.Create(&Channel{
		Id: 1, Type: 1, Key: "sk-variant-elo-test", Name: "variant-elo-channel",
		Models: "kimi-k3.1-pro,kimi-k3.1-pro-highspeed,kimi-k3.1-pro-prime,plain-model",
		Group:  "default", Status: common.ChannelStatusEnabled,
	}).Error)
	for _, name := range names {
		require.NoError(t, DB.Create(&Ability{Group: "default", Model: name, ChannelId: 1, Enabled: true}).Error)
	}
	metas := []Model{
		{ModelName: "kimi-k3.1-pro", Status: 1},
		{ModelName: "kimi-k3.1-pro-highspeed", Status: 1, VariantOf: "kimi-k3.1-pro"},
		{ModelName: "kimi-k3.1-pro-prime", Status: 1, VariantOf: "kimi-k3.1-pro"},
		{ModelName: "plain-model", Status: 1},
	}
	for i := range metas {
		require.NoError(t, DB.Create(&metas[i]).Error)
	}

	require.NoError(t, ApplyAAEloSnapshot(AAEloSnapshot{
		AAEloDimensionImageTextToImage: {
			"kimi-k3-1-pro":           {Elo: 80, CI95: 10},
			"kimi-k3-1-pro-highspeed": {Elo: 90, CI95: 10},
			"kimi-k3-1-pro-prime":     {Elo: 85, CI95: 10},
			"unmatched-a":             {Elo: 70, CI95: 10},
			"unmatched-b":             {Elo: 60, CI95: 10},
		},
	}))
	RefreshPricing()

	priced := pricingByModel(GetPricing())
	require.Len(t, priced, len(names))
	for _, name := range names[:3] {
		require.Contains(t, priced[name].AAEloScores, AAEloDimensionImageTextToImage, name)
		assert.Equal(t, "EX", priced[name].AAEloScores[AAEloDimensionImageTextToImage].Rating, name)
	}
	assert.Empty(t, priced["kimi-k3.1-pro"].VariantOf)
	assert.Equal(t, "kimi-k3.1-pro", priced["kimi-k3.1-pro-highspeed"].VariantOf)
	assert.Empty(t, priced["plain-model"].AAEloScores)
}
