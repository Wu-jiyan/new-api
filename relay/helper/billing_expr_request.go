package helper

import (
	"maps"
	"strconv"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/pkg/billingexpr"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/QuantumNous/new-api/relaykit/dto"
	"github.com/gin-gonic/gin"
)

// ResolveIncomingBillingExprRequestInput freezes the request context a billing
// expression reads. Only expressions that call param() read the body; for the
// others it is not loaded, so a disk-cached body never moves into memory and
// the snapshot does not keep the whole request alive until settlement.
func ResolveIncomingBillingExprRequestInput(c *gin.Context, info *relaycommon.RelayInfo, readsBody bool) (billingexpr.RequestInput, error) {
	if info != nil && info.BillingRequestInput != nil {
		input := cloneRequestInput(*info.BillingRequestInput)
		merged := cloneStringMap(info.RequestHeaders)
		maps.Copy(merged, input.Headers)
		input.Headers = merged
		// A later expression, such as compact repricing, may read a body the
		// first expression did not need.
		if readsBody && input.Body == nil {
			bodyBytes, err := readIncomingBillingExprBody(c)
			if err != nil {
				return billingexpr.RequestInput{}, err
			}
			input.Body = bodyBytes
		}
		return input, nil
	}

	input := billingexpr.RequestInput{}
	if info != nil {
		input.Headers = cloneStringMap(info.RequestHeaders)
	}
	if !readsBody {
		return input, nil
	}

	bodyBytes, err := readIncomingBillingExprBody(c)
	if err != nil {
		return billingexpr.RequestInput{}, err
	}
	input.Body = bodyBytes
	return input, nil
}

// ResolveImageBillingRequestInput freezes only the validated scalar image
// parameters needed by pricing. Image files, prompts and base64 payloads are
// deliberately excluded, including for multipart edits.
func ResolveImageBillingRequestInput(c *gin.Context, info *relaycommon.RelayInfo, input billingexpr.RequestInput) (billingexpr.RequestInput, error) {
	request, ok := info.Request.(*dto.ImageRequest)
	if !ok {
		return input, nil
	}
	count, err := request.ImageCount(false)
	if err != nil {
		return input, err
	}
	resolution := ImageBillingResolution(request.Size, request.Quality)
	body := map[string]any{
		"model":      request.Model,
		"n":          count,
		"size":       request.Size,
		"quality":    request.Quality,
		"speed":      request.Speed,
		"resolution": resolution,
	}
	if request.BillingParameters != nil {
		body["parameters"] = request.BillingParameters
	}
	encoded, err := common.Marshal(body)
	if err != nil {
		return input, err
	}
	input.Body = encoded
	input.ImageCount = &count
	return input, nil
}

// ImageBillingResolution 把图片请求的尺寸/质量折算成计费用的分辨率档位。
//
// 上游图像模型按输出分辨率计价，而 OpenAI 兼容请求只有两个标量：size（像素
// 尺寸或 1K/1.5K/2K/3K/4K/8K 预设）和 quality（low / medium / high / standard，
// 部分兼容客户端也直接传 1K/1.5K/2K/4K/8K）。若不做折算，表达式只能读到
// "1024x1024" 或 "high"，所有请求都会落进最低档，2K/4K/8K 的输出被按 1K 收费。
//
// 档位采用 Gemini 图像模型的 1K / 2K / 4K / 8K（约 1024² / 2048² / 4096² /
// 8192² 像素），取相邻档位边长中点平方切分：1024x1792 这类竖图仍算 1K，
// 2048x1792 算 2K，4096x4096 算 4K，8192x8192 算 8K。Seedream 的 1.5K
// 预设单独识别为 1.5K。quality 显式写成档位的兼容客户端优先按它归类。
func ImageBillingResolution(size string, quality string) string {
	if resolution := imageBillingTier(quality); resolution != "" {
		return resolution
	}
	if resolution := imageBillingTier(size); resolution != "" {
		return resolution
	}
	width, height, ok := parseImageSizePixels(size)
	if !ok {
		return ""
	}
	area := float64(width) * float64(height)
	switch {
	case area <= 1536*1536:
		return "1K"
	case area <= 3072*3072:
		return "2K"
	case area <= 6144*6144:
		return "4K"
	default:
		return "8K"
	}
}

// imageBillingTier recognizes explicit resolution labels accepted by compatible
// clients in either quality or size (Seedream uses 1K/1.5K/2K/3K/4K presets).
func imageBillingTier(value string) string {
	switch strings.ToLower(strings.TrimSpace(value)) {
	case "1k":
		return "1K"
	case "1.5k":
		return "1.5K"
	case "2k":
		return "2K"
	case "3k":
		return "3K"
	case "4k":
		return "4K"
	case "8k":
		return "8K"
	default:
		return ""
	}
}

// parseImageSizePixels 解析 "1024x1024" / "1024*1024" 形式的尺寸。取值是用户
// 输入，超过 1e6 像素边长视为不可解析，避免乘法溢出。
func parseImageSizePixels(size string) (int64, int64, bool) {
	const maxEdge = 1_000_000
	trimmed := strings.ToLower(strings.TrimSpace(size))
	if trimmed == "" {
		return 0, 0, false
	}
	left, right, ok := strings.Cut(trimmed, "x")
	if !ok {
		left, right, ok = strings.Cut(trimmed, "*")
	}
	if !ok {
		return 0, 0, false
	}
	width, err := strconv.ParseInt(strings.TrimSpace(left), 10, 64)
	if err != nil || width <= 0 || width > maxEdge {
		return 0, 0, false
	}
	height, err := strconv.ParseInt(strings.TrimSpace(right), 10, 64)
	if err != nil || height <= 0 || height > maxEdge {
		return 0, 0, false
	}
	return width, height, true
}

func BuildBillingExprRequestInputFromRequest(request dto.Request, headers map[string]string) (billingexpr.RequestInput, error) {
	input := billingexpr.RequestInput{
		Headers: cloneStringMap(headers),
	}
	if request == nil {
		return input, nil
	}

	bodyBytes, err := common.Marshal(request)
	if err != nil {
		return billingexpr.RequestInput{}, err
	}
	input.Body = bodyBytes
	return input, nil
}

func readIncomingBillingExprBody(c *gin.Context) ([]byte, error) {
	if c == nil || c.Request == nil || !isJSONContentType(c.Request.Header.Get("Content-Type")) {
		return nil, nil
	}
	storage, err := common.GetBodyStorage(c)
	if err != nil {
		return nil, err
	}
	return storage.Bytes()
}

func cloneRequestInput(src billingexpr.RequestInput) billingexpr.RequestInput {
	input := billingexpr.RequestInput{
		Headers: cloneStringMap(src.Headers),
	}
	if src.ImageCount != nil {
		count := *src.ImageCount
		input.ImageCount = &count
	}
	if len(src.Body) > 0 {
		input.Body = append([]byte(nil), src.Body...)
	}
	return input
}

func isJSONContentType(contentType string) bool {
	contentType = strings.ToLower(strings.TrimSpace(contentType))
	return strings.HasPrefix(contentType, "application/json")
}

func cloneStringMap(src map[string]string) map[string]string {
	if len(src) == 0 {
		return map[string]string{}
	}
	dst := make(map[string]string, len(src))
	for key, value := range src {
		if strings.TrimSpace(key) == "" {
			continue
		}
		dst[key] = value
	}
	return dst
}
