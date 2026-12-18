package service

import (
	"net/http"
	"testing"

	"github.com/QuantumNous/new-api/relaykit/types"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// withPassthrough 临时切换透传开关，用例结束后恢复。
func withPassthrough(t *testing.T, enabled bool) {
	t.Helper()
	setting := operation_setting.GetRelayErrorSetting()
	previous := setting.PassthroughUpstreamError
	setting.PassthroughUpstreamError = enabled
	t.Cleanup(func() { setting.PassthroughUpstreamError = previous })
}

func upstreamError(status int, message string) *types.NewAPIError {
	err := types.WithOpenAIError(types.OpenAIError{
		Message: message,
		Type:    "insufficient_quota",
		Code:    "insufficient_quota",
	}, status)
	return err
}

func TestUpstreamErrorPassthroughKeepsOriginalMessage(t *testing.T) {
	withPassthrough(t, true)
	InstallClientErrorMessageResolver()

	err := upstreamError(http.StatusTooManyRequests, "upstream quota exceeded for org-abc")
	assert.Equal(t, "upstream quota exceeded for org-abc", err.ToOpenAIError().Message)
}

func TestUpstreamErrorMaskedByStatusClass(t *testing.T) {
	withPassthrough(t, false)
	InstallClientErrorMessageResolver()

	cases := []struct {
		status  int
		wantHas string
	}{
		{http.StatusBadRequest, "请求参数"},
		{http.StatusUnauthorized, "凭据"},
		{http.StatusNotFound, "不可用"},
		{http.StatusTooManyRequests, "限流"},
		{http.StatusBadGateway, "不可用"},
		{http.StatusTeapot, "返回错误"},
	}
	for _, c := range cases {
		err := upstreamError(c.status, "upstream said something revealing")
		err.ClientLanguage = "zh-CN"
		message := err.ToOpenAIError().Message
		assert.Contains(t, message, c.wantHas, "status %d", c.status)
		assert.Contains(t, message, "HTTP", "状态码要保留在说明里")
		assert.NotContains(t, message, "upstream said", "上游原文不得出现")
	}
}

func TestUpstreamErrorMaskUsesClientLanguage(t *testing.T) {
	withPassthrough(t, false)
	InstallClientErrorMessageResolver()

	err := upstreamError(http.StatusTooManyRequests, "quota exceeded")
	err.ClientLanguage = "en"
	assert.Contains(t, err.ToOpenAIError().Message, "rate limited")

	err = upstreamError(http.StatusTooManyRequests, "quota exceeded")
	err.ClientLanguage = "zh-CN"
	assert.Contains(t, err.ToOpenAIError().Message, "限流")
}

// 本地错误（额度不足、参数错误）自带站点说明，不能被上游文案模板覆盖。
func TestLocalErrorIsNotMasked(t *testing.T) {
	withPassthrough(t, false)
	InstallClientErrorMessageResolver()

	local := types.NewError(assert.AnError, types.ErrorCodeInsufficientUserQuota)
	assert.Equal(t, assert.AnError.Error(), local.ToOpenAIError().Message)
}

// Claude 协议走同一个策略，说明文字同样被替换。
func TestUpstreamErrorMaskedForClaude(t *testing.T) {
	withPassthrough(t, false)
	InstallClientErrorMessageResolver()

	err := types.WithClaudeError(types.ClaudeError{Message: "claude upstream detail", Type: "overloaded_error"}, http.StatusServiceUnavailable)
	err.ClientLanguage = "en"
	message := err.ToClaudeError().Message
	require.Contains(t, message, "temporarily unavailable")
	assert.NotContains(t, message, "claude upstream detail")
}
