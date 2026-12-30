package common

import (
	"testing"

	"github.com/QuantumNous/new-api/constant"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestDefaultEndpointInfoOpenAIVideo(t *testing.T) {
	info, ok := GetDefaultEndpointInfo(constant.EndpointTypeOpenAIVideo)
	require.True(t, ok, "openai-video must have a built-in endpoint default")
	assert.Equal(t, EndpointInfo{Path: "/v1/videos", Method: "POST"}, info)
}
