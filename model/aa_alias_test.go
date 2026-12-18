package model

import (
	"testing"

	"github.com/stretchr/testify/require"
)

// 别名模型必须命中 AA 上的真实条目，否则同步永远匹配不到、只能靠人工分数。
func TestAAModelAliasesMatchUpstreamNaming(t *testing.T) {
	cases := []struct {
		modelName string
		aaName    string
	}{
		{"deepseek-flash", "deepseek-v4-1-flash"},
		{"qwen3.8-flash", "qwen3-8-flash-next"},
		{"space-bunny", "minimax-m3-1-flash"},
	}
	for _, c := range cases {
		scores := map[string]float64{c.aaName: 42}
		score, ok := aaAliasScores(c.modelName, scores)
		require.True(t, ok, "%s 应当通过别名命中 %s", c.modelName, c.aaName)
		require.Equal(t, 42.0, score)
	}

	// 没有别名、字面也匹配不上的模型不能被别名表误伤。
	if _, ok := aaAliasScores("unknown-model", map[string]float64{"deepseek-v4-1-flash": 41}); ok {
		t.Fatal("无别名的模型不应命中别的条目")
	}
}
