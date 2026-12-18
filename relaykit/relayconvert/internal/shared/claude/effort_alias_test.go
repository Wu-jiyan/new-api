package claude

import (
	"context"
	"encoding/json"
	"testing"

	"github.com/QuantumNous/new-api/relaykit/dto"
	"github.com/QuantumNous/new-api/relaykit/relayconvert/reasoning"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// 原生 Claude 通道会原样把请求体发给上游，而上游只认标准强度档位：
// 带 UltraCode 标签的请求必须在转发前折算成 xhigh，否则整单会被 400。
func TestApplyReasoningRewritesClaudeUltraCodeLabel(t *testing.T) {
	request := &dto.ClaudeRequest{
		Model:        "claude-opus-5",
		OutputConfig: json.RawMessage(`{"effort":"ultracode"}`),
		Messages: []dto.ClaudeMessage{
			{Role: "user", Content: json.RawMessage(`[{"type":"text","text":"hi"}]`)},
			{Role: "assistant", OutputConfig: json.RawMessage(`{"effort":"ultracode","note":"keep"}`)},
		},
	}

	require.NoError(t, ApplyReasoning(context.Background(), request, nil, reasoning.Intent{}, false))
	assert.JSONEq(t, `{"effort":"xhigh"}`, string(request.OutputConfig))
	// 消息级 output_config 也要折算，且其他成员保持原样
	assert.JSONEq(t, `{"effort":"xhigh","note":"keep"}`, string(request.Messages[1].OutputConfig))
}

// 标准档位与无关模型不受影响。
func TestApplyReasoningLeavesStandardEffortUntouched(t *testing.T) {
	request := &dto.ClaudeRequest{
		Model:        "claude-opus-5",
		OutputConfig: json.RawMessage(`{"effort":"max"}`),
	}
	require.NoError(t, ApplyReasoning(context.Background(), request, nil, reasoning.Intent{}, false))
	assert.JSONEq(t, `{"effort":"max"}`, string(request.OutputConfig))
}
