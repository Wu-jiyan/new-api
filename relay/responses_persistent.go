package relay

import (
	"bytes"
	"fmt"

	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/QuantumNous/new-api/relaykit/dto"
	"github.com/QuantumNous/new-api/relaykit/relayconvert/reasoning"
	"github.com/QuantumNous/new-api/relaykit/types"
)

// responsesRequestWantsBackground reads the background flag a client may send.
// Any present-but-false value is fine; only an explicit true requests background
// mode.
func responsesRequestWantsBackground(request *dto.OpenAIResponsesRequest) bool {
	if request == nil || len(request.Background) == 0 {
		return false
	}
	return bytes.Equal(bytes.TrimSpace(request.Background), []byte("true"))
}

// normalizePersistentResponsesMode lets a client ask for GPT-6.3 persistent mode
// without background polling.
//
// Two client shapes map to it:
//
//   - reasoning.effort "persistent" (the Codex CLI label) or "disabled" (the
//     value Codex puts on the wire) — forwarded unchanged besides the label.
//   - reasoning.experimental.persistent, the public Responses API shape. It can
//     only run as a background create, which this relay cannot settle, so the
//     object is rewritten to the Codex wire value instead of being dropped:
//     silently dropping it would answer with a normal sync run that the caller
//     believes is persistent.
//
// A background create itself is rejected: it returns no usage, and the retrieve
// endpoint that would settle it is not relayed, so the whole run would be free.
func normalizePersistentResponsesMode(info *relaycommon.RelayInfo, request *dto.OpenAIResponsesRequest) *types.NewAPIError {
	if request == nil {
		return nil
	}
	if responsesRequestWantsBackground(request) {
		return types.NewError(
			fmt.Errorf(`background mode is not supported: it returns no usage to settle and this relay does not serve the retrieve endpoint. Use reasoning.effort "persistent" (Codex persistent mode) or omit "background"`),
			types.ErrorCodeInvalidRequest,
			types.ErrOptionWithSkipRetry(),
		)
	}
	if request.Reasoning == nil {
		return nil
	}

	model := request.Model
	if info != nil && info.OriginModelName != "" {
		model = info.OriginModelName
	}
	if !reasoning.IsGPT63Model(model) {
		return nil
	}

	effort := request.Reasoning.Effort
	persistentObject := len(request.Reasoning.Experimental) > 0
	if !persistentObject {
		// "disabled" and "persistent" are both persistent on this family; every
		// other value keeps a fixed ceiling and must not be touched.
		if label := reasoning.NormalizePersistentEffortLabel(model, effort); label != reasoning.PersistentEffortLabel {
			return nil
		}
	}
	// The Codex-facing wire value for persistent mode. background + experimental
	// cannot be forwarded, so ask upstream for the same mode it uses natively.
	request.Reasoning.Effort = "disabled"
	request.Reasoning.Experimental = nil
	request.Reasoning.Summary = defaultPersistentSummary(request.Reasoning.Summary)
	if info != nil {
		info.SetReasoningEffort(reasoning.PersistentEffortLabel)
	}
	return nil
}

// defaultPersistentSummary keeps a caller-provided summary setting and otherwise
// asks for the reasoning summary persistent runs are readable through.
func defaultPersistentSummary(current string) string {
	if current != "" {
		return current
	}
	return "auto"
}
