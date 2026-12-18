package operation_setting

import (
	"strconv"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/setting/config"
)

const (
	// RelayErrorPassthroughOptionKey 控制是否把上游报错原样透传给客户端。
	RelayErrorPassthroughOptionKey = "relay_error_setting.passthrough_upstream_error"
)

// RelayErrorSetting 是网关错误响应的运营开关。
type RelayErrorSetting struct {
	// PassthroughUpstreamError 为 true 时客户看到上游原文；关闭后只回上游的
	// HTTP 状态码和一条本地化的固定说明，避免暴露上游身份、也避免同一故障
	// 对用户呈现不同说法。
	PassthroughUpstreamError bool `json:"passthrough_upstream_error"`
}

// relayErrorSetting 默认保持现状（透传），升级不会改变既有行为。
var relayErrorSetting = RelayErrorSetting{PassthroughUpstreamError: true}

func init() {
	config.GlobalConfig.Register("relay_error_setting", &relayErrorSetting)
}

// GetRelayErrorSetting 返回当前错误响应配置。
func GetRelayErrorSetting() *RelayErrorSetting {
	return &relayErrorSetting
}

// RelayErrorPassthroughEnabled 报告是否把上游报错透传给客户端。
func RelayErrorPassthroughEnabled() bool {
	return relayErrorSetting.PassthroughUpstreamError
}

// ValidateRelayErrorPassthrough 只接受布尔字面量，避免写入非法值后
// 配置加载把开关重置成默认值。
func ValidateRelayErrorPassthrough(value string) error {
	trimmed := strings.TrimSpace(value)
	if trimmed == "" {
		return common.NewMessage("Error passthrough must be true or false")
	}
	if _, err := strconv.ParseBool(trimmed); err != nil {
		return common.NewMessage("Error passthrough must be true or false")
	}
	return nil
}
