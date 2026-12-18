package service

import (
	"net/http"

	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/relaykit/types"
	"github.com/QuantumNous/new-api/setting/operation_setting"
)

// InstallClientErrorMessageResolver 装上「要不要把上游报错透传给客户端」的
// 策略。关闭透传时只保留上游的 HTTP 状态码，说明文字换成站点自己的固定文案
// （按调用方语言本地化），避免暴露上游身份、也避免同一故障对用户说法不一。
func InstallClientErrorMessageResolver() {
	types.SetClientErrorMessageResolver(func(err *types.NewAPIError) (string, bool) {
		if operation_setting.RelayErrorPassthroughEnabled() {
			return "", false
		}
		// 本地产生的错误（参数错误、额度不足、模型不存在）自带说明，不替换。
		if !types.IsUpstreamError(err) {
			return "", false
		}
		return upstreamErrorMessage(err), true
	})
}

// upstreamErrorMessage 按状态码档位选固定文案。文案不含渠道、上游域名或
// 供应商措辞，只说明这一档错误的处理方式。
func upstreamErrorMessage(err *types.NewAPIError) string {
	status := err.StatusCode
	if status <= 0 {
		status = http.StatusInternalServerError
	}
	key := i18n.MsgUpstreamErrorGeneric
	switch {
	case status == http.StatusBadRequest || status == http.StatusUnprocessableEntity:
		key = i18n.MsgUpstreamErrorBadRequest
	case status == http.StatusUnauthorized || status == http.StatusForbidden:
		key = i18n.MsgUpstreamErrorUnauthorized
	case status == http.StatusNotFound:
		key = i18n.MsgUpstreamErrorNotFound
	case status == http.StatusTooManyRequests:
		key = i18n.MsgUpstreamErrorRateLimited
	case status >= http.StatusInternalServerError:
		key = i18n.MsgUpstreamErrorUnavailable
	}
	return i18n.Translate(err.ClientLanguage, key, map[string]any{"Status": status})
}
