package reasoning

import (
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestNormalizePersistentEffortLabelOnGPT63(t *testing.T) {
	// Codex CLI sends "disabled" for its persistent mode; the label is the mode
	// the user picked, not the wire word that reads like "thinking off".
	assert.Equal(t, PersistentEffortLabel, NormalizePersistentEffortLabel("gpt-6.3-astra", "disabled"))
	assert.Equal(t, PersistentEffortLabel, NormalizePersistentEffortLabel("gpt-6.3-astra", "persistent"))
	// Date snapshots and effort tails stay in the family.
	assert.Equal(t, PersistentEffortLabel, NormalizePersistentEffortLabel("gpt-6.3-astra-2026-12-11", "disabled"))
	assert.Equal(t, PersistentEffortLabel, NormalizePersistentEffortLabel("gpt-6.3-astra-high", "disabled"))
	assert.Equal(t, PersistentEffortLabel, NormalizePersistentEffortLabel("openai/gpt-6.3-astra", " DISABLED "))
}

func TestNormalizePersistentEffortLabelLeavesOtherEfforts(t *testing.T) {
	assert.Equal(t, "high", NormalizePersistentEffortLabel("gpt-6.3-astra", "high"))
	assert.Equal(t, "xhigh", NormalizePersistentEffortLabel("gpt-6.3-astra", "xhigh"))
	assert.Equal(t, "", NormalizePersistentEffortLabel("gpt-6.3-astra", ""))
}

func TestNormalizePersistentEffortLabelOnOlderModels(t *testing.T) {
	// On any other model "disabled" still means thinking is off.
	assert.Equal(t, "disabled", NormalizePersistentEffortLabel("gpt-5.5", "disabled"))
	assert.Equal(t, "disabled", NormalizePersistentEffortLabel("claude-opus-5", "disabled"))
	assert.Equal(t, "disabled", NormalizePersistentEffortLabel("deepseek-v4.1-flash", "disabled"))
	assert.False(t, IsGPT63Model("gpt-6.2-astra"))
	assert.True(t, IsGPT63Model("gpt-6.3-astra"))
}

// Claude Code 的 UltraCode 是界面标签，实际强度是 xhigh；带这个标签的请求
// 不能被判成不支持，记账也要落到 xhigh 上。
func TestParseClaudeEffortAcceptsUltraCode(t *testing.T) {
	for _, value := range []string{"ultracode", "UltraCode", " ultra "} {
		effort, err := ParseClaudeEffort(value)
		require.NoError(t, err)
		assert.Equal(t, EffortXHigh, effort)
		assert.Equal(t, "xhigh", NormalizeClaudeEffortLabel(value))
	}
	// 标准档位不受影响
	effort, err := ParseClaudeEffort("max")
	require.NoError(t, err)
	assert.Equal(t, EffortMax, effort)
	assert.Equal(t, "high", NormalizeClaudeEffortLabel("high"))
	// 真正非法的值仍然报错
	_, err = ParseClaudeEffort("turbo")
	assert.Error(t, err)
}
