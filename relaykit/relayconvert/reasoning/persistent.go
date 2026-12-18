package reasoning

import (
	"strings"
)

// PersistentEffortLabel is the console label for GPT-6.3 persistent mode.
//
// Codex CLI sends the mode on the wire as reasoning.effort "disabled" (its UI
// calls the same setting "persistent"), and the public Responses API exposes it
// through a separate reasoning.experimental.persistent object. Both map to this
// one label so a usage log shows the mode the user actually chose instead of the
// wire value, which reads like "thinking turned off".
const PersistentEffortLabel = "persistent"

// claudeEffortAliases 把 Claude Code 的界面标签折算成它实际请求的强度。
// UltraCode 不是一个强度值：客户端开启后固定以 xhigh 发送，本地再做动态
// 工作流编排。某些客户端版本会把界面标签直接写进 output_config.effort，
// 这里统一折算，避免跨协议转换时被判成不支持的强度而 400。
var claudeEffortAliases = map[string]Effort{
	"ultracode": EffortXHigh,
	"ultra":     EffortXHigh,
}

// ParseClaudeEffort 解析 Claude 的强度值，额外接受 Claude Code 的
// UltraCode 标签（等同于 xhigh）。其他取值仍按标准强度校验。
func ParseClaudeEffort(value string) (Effort, error) {
	if alias, ok := claudeEffortAliases[strings.ToLower(strings.TrimSpace(value))]; ok {
		return alias, nil
	}
	return ParseEffort(value)
}

// NormalizeClaudeEffortLabel 把 Claude 强度值折算成记账/日志用的标准档位。
// 只影响统计与转换，不改写发给上游的请求体。
func NormalizeClaudeEffortLabel(value string) string {
	if alias, ok := claudeEffortAliases[strings.ToLower(strings.TrimSpace(value))]; ok {
		return string(alias)
	}
	return value
}

// IsGPT63Model reports whether modelName belongs to the GPT-6.3 family,
// including dated snapshots and effort suffixes. Only that family gives
// "disabled" the persistent meaning; on every other model the word still means
// "thinking off".
func IsGPT63Model(modelName string) bool {
	base := strings.ToLower(modelName)
	if idx := strings.LastIndex(base, "/"); idx >= 0 {
		base = base[idx+1:]
	}
	return strings.HasPrefix(base, "gpt-6.3")
}

// NormalizePersistentEffortLabel renames the GPT-6.3 persistent wire value for
// display. It never rewrites the value sent upstream: the request body keeps
// whatever the client sent, so the upstream sees the protocol it expects.
func NormalizePersistentEffortLabel(modelName, effort string) string {
	if !IsGPT63Model(modelName) {
		return effort
	}
	switch strings.ToLower(strings.TrimSpace(effort)) {
	case "disabled", PersistentEffortLabel:
		return PersistentEffortLabel
	default:
		return effort
	}
}
