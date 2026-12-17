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
