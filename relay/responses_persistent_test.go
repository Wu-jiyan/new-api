package relay

import (
	"context"
	"encoding/json"
	"testing"

	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/QuantumNous/new-api/relaykit/dto"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func persistentRelayInfo(model string) *relaycommon.RelayInfo {
	info := &relaycommon.RelayInfo{}
	info.OriginModelName = model
	return info
}

func persistentRequest(model string, reasoning *dto.Reasoning) *dto.OpenAIResponsesRequest {
	return &dto.OpenAIResponsesRequest{Model: model, Reasoning: reasoning}
}

func TestNormalizePersistentResponsesModeRewritesPublicShape(t *testing.T) {
	// The public Responses API expresses persistent mode through
	// reasoning.experimental.persistent; this relay forwards no background
	// create, so the mode becomes the Codex wire value instead of being dropped.
	persistent, err := json.Marshal(map[string]any{
		"persistent": map[string]any{"deadline": "24h"},
	})
	require.NoError(t, err)
	request := persistentRequest("gpt-6.3-astra", &dto.Reasoning{Experimental: persistent})

	require.Nil(t, normalizePersistentResponsesMode(persistentRelayInfo("gpt-6.3-astra"), request))
	assert.Equal(t, "disabled", request.Reasoning.Effort)
	assert.Nil(t, request.Reasoning.Experimental)
	assert.Equal(t, "auto", request.Reasoning.Summary)
}

func TestNormalizePersistentResponsesModeKeepsFixedEfforts(t *testing.T) {
	for _, effort := range []string{"high", "xhigh", "max", "low", "none"} {
		request := persistentRequest("gpt-6.3-astra", &dto.Reasoning{Effort: effort})
		require.Nil(t, normalizePersistentResponsesMode(persistentRelayInfo("gpt-6.3-astra"), request))
		assert.Equal(t, effort, request.Reasoning.Effort, "a fixed ceiling must stay untouched")
	}
}

func TestNormalizePersistentResponsesModeLabelsCodexPersistent(t *testing.T) {
	// Codex CLI sends "disabled"; the relay keeps that wire value and only fixes
	// the label used by logs, so the request still reaches upstream verbatim.
	for _, effort := range []string{"disabled", "persistent", "DISABLED"} {
		request := persistentRequest("gpt-6.3-astra", &dto.Reasoning{Effort: effort})
		info := persistentRelayInfo("gpt-6.3-astra")
		require.Nil(t, normalizePersistentResponsesMode(info, request))
		assert.Equal(t, "disabled", request.Reasoning.Effort, "the upstream keeps the Codex wire value")
		assert.Equal(t, "persistent", info.GetReasoningEffort(), "logs show the mode the user chose")
	}
}

func TestNormalizePersistentResponsesModeIgnoresOlderModels(t *testing.T) {
	persistent, err := json.Marshal(map[string]any{"persistent": map[string]any{"deadline": "24h"}})
	require.NoError(t, err)
	request := persistentRequest("gpt-6.2-astra", &dto.Reasoning{Experimental: persistent})
	require.Nil(t, normalizePersistentResponsesMode(persistentRelayInfo("gpt-6.2-astra"), request))
	assert.Empty(t, request.Reasoning.Effort, "an older model has no persistent mode to rewrite")
	assert.NotNil(t, request.Reasoning.Experimental)
}

func TestNormalizePersistentResponsesModeRejectsBackground(t *testing.T) {
	// A background create returns no usage and the retrieve endpoint is not
	// relayed, so the run would be free; reject it with the working alternative.
	request := persistentRequest("gpt-6.3-astra", &dto.Reasoning{Effort: "high"})
	request.Background = json.RawMessage("true")

	apiErr := normalizePersistentResponsesMode(persistentRelayInfo("gpt-6.3-astra"), request)
	require.NotNil(t, apiErr)
	assert.Contains(t, apiErr.Error(), "background mode is not supported")
	assert.Contains(t, apiErr.Error(), "persistent")

	explicitFalse := persistentRequest("gpt-6.3-astra", &dto.Reasoning{Effort: "high"})
	explicitFalse.Background = json.RawMessage("false")
	assert.Nil(t, normalizePersistentResponsesMode(persistentRelayInfo("gpt-6.3-astra"), explicitFalse))
}

var _ = context.Background
