package helper

import (
	"bytes"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"net/url"
	"testing"

	"github.com/MoeForge/moego/ojson"
	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/pkg/billingexpr"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	relayconstant "github.com/QuantumNous/new-api/relay/constant"
	"github.com/QuantumNous/new-api/relaykit/dto"
	"github.com/QuantumNous/new-api/setting/config"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestLegacyDalleValidationAndPricesRemainCompatible(t *testing.T) {
	for _, tc := range []struct {
		body, size, quality string
		ratio               float64
		invalid             bool
	}{
		{body: `{"model":"dall-e-2"}`, size: "1024x1024", ratio: 1},
		{body: `{"model":"dall-e"}`, size: "1024x1024", ratio: 1},
		{body: `{"model":"dall-e-3"}`, size: "1024x1024", quality: "standard", ratio: 1},
		{body: `{"model":"dall-e-2","size":"256x256"}`, size: "256x256", ratio: 0.4},
		{body: `{"model":"dall-e-2","size":"512x512","quality":"hd"}`, size: "512x512", quality: "hd", ratio: 0.45},
		{body: `{"model":"dall-e-3","quality":"hd"}`, size: "1024x1024", quality: "hd", ratio: 2},
		{body: `{"model":"dall-e-3","size":"1024x1792","quality":"hd"}`, size: "1024x1792", quality: "hd", ratio: 3},
		{body: `{"model":"dall-e-3","size":"1792x1024"}`, size: "1792x1024", quality: "standard", ratio: 2},
		{body: `{"model":"dall-e-3","size":"256x256"}`, invalid: true},
		{body: `{"model":"dall-e-2","size":"1024x1792"}`, invalid: true},
	} {
		t.Run(tc.body, func(t *testing.T) {
			c, _ := gin.CreateTestContext(httptest.NewRecorder())
			c.Request = httptest.NewRequest(http.MethodPost, "/v1/images/generations", bytes.NewBufferString(tc.body))
			c.Request.Header.Set("Content-Type", "application/json")
			request, err := GetAndValidOpenAIImageRequest(c, relayconstant.RelayModeImagesGenerations)
			if tc.invalid {
				require.Error(t, err)
				return
			}
			require.NoError(t, err)
			assert.Equal(t, tc.size, request.Size)
			assert.Equal(t, tc.quality, request.Quality)
			assert.Equal(t, tc.ratio, request.GetTokenCountMeta().ImagePriceRatio)
		})
	}
}

// TestGetAndValidOpenAIImageRequestMultipartStream verifies multipart image
// edit parsing: the stream field is parsed and validated, and the request body
// stays replayable for the upstream request.
func TestGetAndValidOpenAIImageRequestMultipartStream(t *testing.T) {
	gin.SetMode(gin.TestMode)

	newContext := func(t *testing.T, streamValue string, withImage bool) (*gin.Context, string) {
		var body bytes.Buffer
		writer := multipart.NewWriter(&body)
		require.NoError(t, writer.WriteField("model", "gpt-image-1"))
		require.NoError(t, writer.WriteField("prompt", "edit this image"))
		require.NoError(t, writer.WriteField("stream", streamValue))
		if withImage {
			part, err := writer.CreateFormFile("image", "input.png")
			require.NoError(t, err)
			_, err = part.Write([]byte("fake image"))
			require.NoError(t, err)
		}
		require.NoError(t, writer.Close())
		originalBody := body.String()

		c, _ := gin.CreateTestContext(httptest.NewRecorder())
		c.Request = httptest.NewRequest(http.MethodPost, "/v1/images/edits", &body)
		c.Request.Header.Set("Content-Type", writer.FormDataContentType())
		return c, originalBody
	}

	t.Run("valid stream value keeps body replayable", func(t *testing.T) {
		c, originalBody := newContext(t, "true", true)

		req, err := GetAndValidOpenAIImageRequest(c, relayconstant.RelayModeImagesEdits)
		require.NoError(t, err)
		require.NotNil(t, req.Stream)
		require.True(t, *req.Stream)
		require.True(t, req.IsStream(c.Request))

		bodyAfterValidation, err := io.ReadAll(c.Request.Body)
		require.NoError(t, err)
		require.Equal(t, originalBody, string(bodyAfterValidation))

		form, err := common.ParseMultipartFormReusable(c)
		require.NoError(t, err)
		require.Equal(t, "true", url.Values(form.Value).Get("stream"))
		require.Len(t, form.File["image"], 1)
		billing, err := ResolveImageBillingRequestInput(c, &relaycommon.RelayInfo{Request: req}, billingexpr.RequestInput{})
		require.NoError(t, err)
		require.Equal(t, 1, *billing.ImageCount)
		require.NotContains(t, string(billing.Body), "fake image")
		require.NotContains(t, string(billing.Body), "edit this image")
	})

	t.Run("invalid stream value is rejected", func(t *testing.T) {
		c, _ := newContext(t, "notabool", false)

		_, err := GetAndValidOpenAIImageRequest(c, relayconstant.RelayModeImagesEdits)
		require.Error(t, err)
		require.Contains(t, err.Error(), "invalid stream value")
	})
}

// 图片请求只有 size/quality 两个标量，表达式必须能读到折算后的分辨率档位，
// 否则 2K/4K 的输出会全部落进最低档。
func TestImageBillingResolutionBucketsSizeAndQuality(t *testing.T) {
	for _, tc := range []struct {
		size    string
		quality string
		want    string
	}{
		{"1024x1024", "standard", "1K"},
		{"1024x1792", "standard", "1K"},
		{"2048x2048", "standard", "2K"},
		{"2048x1792", "standard", "2K"},
		{"4096x4096", "", "4K"},
		{"4096x4096", "high", "4K"},
		{"4096x4096", "auto", "4K"},
		{"6144x6144", "", "4K"},
		{"6145x6144", "", "8K"},
		{"8192x8192", "high", "8K"},
		{"8192x8192", "auto", "8K"},
		// A compatible client may put the resolution label in quality; it wins.
		{"1024x1024", "4K", "4K"},
		{"1024x1024", "2k", "2K"},
		{"1024x1024", "8K", "8K"},
		{"1024x1024", "1.5K", "1.5K"},
		// Seedream also accepts resolution presets directly in size.
		{"1.5K", "", "1.5K"},
		{"1k", "", "1K"},
		{"2K", "", "2K"},
		{"4K", "", "4K"},
		{"8K", "", "8K"},
		// Unparsable sizes leave the expression on its default branch.
		{"auto", "", ""},
		{"", "", ""},
		{"999999999x1", "", ""},
		{"1024", "", ""},
	} {
		assert.Equal(t, tc.want, ImageBillingResolution(tc.size, tc.quality), "size=%q quality=%q", tc.size, tc.quality)
	}
}

func TestImageResolutionTierPreConsumeMatchesSettlement(t *testing.T) {
	gin.SetMode(gin.TestMode)

	saved := map[string]string{}
	require.NoError(t, config.GlobalConfig.SaveToDB(func(key, value string) error {
		saved[key] = value
		return nil
	}))
	t.Cleanup(func() {
		require.NoError(t, config.GlobalConfig.LoadFromDB(saved))
	})

	const modelName = "image-resolution-tier-test"
	const exprStr = `(lower(string(param("resolution") ?? "1K")) == "8k" ? tier("8K", fixed(0.270000)) : lower(string(param("resolution") ?? "1K")) == "4k" ? tier("4K", fixed(0.120000)) : lower(string(param("resolution") ?? "1K")) == "2k" ? tier("2K", fixed(0.090000)) : tier("1K", fixed(0.090000))) * image_count`
	modeJSON, err := common.Marshal(map[string]string{modelName: "tiered_expr"})
	require.NoError(t, err)
	exprJSON, err := common.Marshal(map[string]string{modelName: exprStr})
	require.NoError(t, err)
	require.NoError(t, config.GlobalConfig.LoadFromDB(map[string]string{
		"billing_setting.billing_mode":    string(modeJSON),
		"billing_setting.billing_expr":    string(exprJSON),
		"group_ratio_setting.group_ratio": `{"default":1}`,
	}))

	for _, tc := range []struct {
		name, body, wantQuality, wantResolution, wantTier string
		wantN                                             int
		wantUnitPrice                                     float64
	}{
		{"size 4K high", `{"model":"` + modelName + `","prompt":"a cat","size":"4096x4096","quality":"high"}`, "high", "4K", "4K", 1, 0.12},
		{"size 4K auto", `{"model":"` + modelName + `","prompt":"a cat","size":"4096x4096","quality":"auto"}`, "auto", "4K", "4K", 1, 0.12},
		{"size 8K high", `{"model":"` + modelName + `","prompt":"a cat","size":"8192x8192","quality":"high"}`, "high", "8K", "8K", 1, 0.27},
		{"size 8K auto", `{"model":"` + modelName + `","prompt":"a cat","size":"8192x8192","quality":"auto"}`, "auto", "8K", "8K", 1, 0.27},
		{"explicit quality 4K", `{"model":"` + modelName + `","prompt":"a cat","quality":"4K"}`, "4K", "4K", "4K", 1, 0.12},
		{"explicit quality 8K", `{"model":"` + modelName + `","prompt":"a cat","quality":"8K"}`, "8K", "8K", "8K", 1, 0.27},
		{"size 8K with image count", `{"model":"` + modelName + `","prompt":"a cat","size":"8192x8192","quality":"auto","n":2}`, "auto", "8K", "8K", 2, 0.27},
	} {
		t.Run(tc.name, func(t *testing.T) {
			ctx, _ := gin.CreateTestContext(httptest.NewRecorder())
			ctx.Request = httptest.NewRequest(http.MethodPost, "/v1/images/generations", bytes.NewBufferString(tc.body))
			ctx.Request.Header.Set("Content-Type", "application/json")
			ctx.Set("group", "default")
			t.Cleanup(func() { common.CleanupBodyStorage(ctx) })

			request, err := GetAndValidOpenAIImageRequest(ctx, relayconstant.RelayModeImagesGenerations)
			require.NoError(t, err)
			info := &relaycommon.RelayInfo{
				OriginModelName: modelName,
				UserGroup:       "default",
				UsingGroup:      "default",
				Request:         request,
				RequestHeaders:  map[string]string{"Content-Type": "application/json"},
			}

			priceData, err := ModelPriceHelper(ctx, info, 0, request.GetTokenCountMeta())
			require.NoError(t, err)
			require.NotNil(t, info.TieredBillingSnapshot)
			require.NotNil(t, info.BillingRequestInput)
			assert.Equal(t, tc.wantQuality, ojson.GetBytes(info.BillingRequestInput.Body, "quality").String())
			assert.Equal(t, tc.wantResolution, ojson.GetBytes(info.BillingRequestInput.Body, "resolution").String())
			assert.Equal(t, tc.wantTier, info.TieredBillingSnapshot.EstimatedTier)
			require.NotNil(t, info.TieredBillingSnapshot.EstimatedFixedPrice)
			assert.InDelta(t, tc.wantUnitPrice, *info.TieredBillingSnapshot.EstimatedFixedPrice, 1e-9)

			wantQuota, err := billingexpr.QuotaRoundStrict(tc.wantUnitPrice * float64(tc.wantN) * common.QuotaPerUnit)
			require.NoError(t, err)
			assert.Equal(t, wantQuota, priceData.QuotaToPreConsume)

			settled, err := billingexpr.ComputeTieredQuotaWithRequest(info.TieredBillingSnapshot, billingexpr.TokenParams{}, *info.BillingRequestInput)
			require.NoError(t, err)
			assert.Equal(t, tc.wantTier, settled.MatchedTier)
			assert.Equal(t, priceData.QuotaToPreConsume, settled.ActualQuotaAfterGroup,
				"pre-consume and settlement must read the same normalized resolution")
		})
	}
}

func TestSeedreamOfficialPriceUsesNormalizedResolution(t *testing.T) {
	const exprStr = `lower(string(param("resolution") ?? "2k")) == "1k" ? tier("1K", fixed(0.30)) : lower(string(param("resolution") ?? "2k")) == "1.5k" ? tier("1.5K", fixed(0.30)) : tier("2K", fixed(0.60))`
	for _, tc := range []struct {
		name, size, wantTier string
		wantPrice            float64
	}{
		{"1K preset", "1K", "1K", 0.30},
		{"1.5K preset", "1.5K", "1.5K", 0.30},
		{"lowercase 1.5k preset", "1.5k", "1.5K", 0.30},
		{"2K preset", "2K", "2K", 0.60},
		{"1024x1024 pixel size", "1024x1024", "1K", 0.30},
		{"2048x2048 pixel size", "2048x2048", "2K", 0.60},
	} {
		t.Run(tc.name, func(t *testing.T) {
			ctx, _ := gin.CreateTestContext(httptest.NewRecorder())
			ctx.Request = httptest.NewRequest(http.MethodPost, "/v1/images/generations",
				bytes.NewBufferString(fmt.Sprintf(`{"model":"doubao-seedream-5-0-pro","prompt":"a cat","size":%q}`, tc.size)))
			ctx.Request.Header.Set("Content-Type", "application/json")
			t.Cleanup(func() { common.CleanupBodyStorage(ctx) })

			request, err := GetAndValidOpenAIImageRequest(ctx, relayconstant.RelayModeImagesGenerations)
			require.NoError(t, err)
			input, err := ResolveImageBillingRequestInput(ctx, &relaycommon.RelayInfo{Request: request}, billingexpr.RequestInput{})
			require.NoError(t, err)

			cost, trace, err := billingexpr.RunExprWithRequest(exprStr, billingexpr.TokenParams{}, input)
			require.NoError(t, err)
			assert.Equal(t, tc.wantTier, trace.MatchedTier)
			assert.InDelta(t, tc.wantPrice*1_000_000, cost, 1e-6)
		})
	}
}

// Provider `parameters.n` is still bounded at ingress so a malformed multiplier
// is a client error, but the billing quantity always follows the top-level n:
// Ali image requests are served by the alibaba task plugin, which owns the
// DashScope parameters.n semantics.
func TestImageBillingRequestValidatesProviderCountWithoutOverriding(t *testing.T) {
	for _, tc := range []struct {
		body    string
		count   int
		invalid bool
	}{
		{`{"model":"z-image","n":2,"parameters":{"n":3,"prompt_extend":true}}`, 2, false},
		{`{"model":"gpt-image-2","n":2,"parameters":{"n":3}}`, 2, false},
		{`{"model":"z-image","n":2,"parameters":{"n":129}}`, 0, true},
		{`{"model":"z-image","parameters":{"n":-1}}`, 0, true},
		{`{"model":"z-image","n":2,"parameters":{}}`, 2, false},
		{`{"model":"z-image","n":2,"parameters":{"n":null}}`, 2, false},
		{`{"model":"z-image","n":2,"parameters":{"n":0}}`, 2, false},
		{`{"model":"z-image","parameters":{"n":1.5}}`, 0, true},
		{`{"model":"z-image","parameters":{"n":18446744073686646784}}`, 0, true},
		{`{"model":"z-image","parameters":{"n":128}}`, 1, false},
		{`{"model":"z-image","n":0}`, 1, false},
		{`{"model":"gpt-image-2","n":2,"parameters":{"n":0}}`, 2, false},
	} {
		c, _ := gin.CreateTestContext(httptest.NewRecorder())
		c.Request = httptest.NewRequest(http.MethodPost, "/v1/images/generations", bytes.NewBufferString(tc.body))
		c.Request.Header.Set("Content-Type", "application/json")
		common.SetContextKey(c, constant.ContextKeyChannelType, constant.ChannelTypeOpenAI)
		request, err := GetAndValidOpenAIImageRequest(c, relayconstant.RelayModeImagesGenerations)
		if tc.invalid {
			require.Error(t, err, tc.body)
			continue
		}
		require.NoError(t, err, tc.body)
		input, err := ResolveImageBillingRequestInput(c, &relaycommon.RelayInfo{Request: request}, billingexpr.RequestInput{})
		require.NoError(t, err)
		require.Equal(t, tc.count, *input.ImageCount, tc.body)
		cost, _, err := billingexpr.RunExprWithRequest(`tier("image", fixed(0.04)) * image_count`, billingexpr.TokenParams{}, input)
		require.NoError(t, err)
		require.Equal(t, float64(tc.count)*40000, cost)
	}
}

// TestGetAndValidOpenAIImageRequestNBounds guards the billing invariant that
// the image generation count can never reach quota calculation with a value
// large enough to overflow int64 into a negative charge.
func TestGetAndValidOpenAIImageRequestNBounds(t *testing.T) {
	gin.SetMode(gin.TestMode)

	newJSONContext := func(t *testing.T, body string) *gin.Context {
		c, _ := gin.CreateTestContext(httptest.NewRecorder())
		c.Request = httptest.NewRequest(http.MethodPost, "/v1/images/generations", bytes.NewBufferString(body))
		c.Request.Header.Set("Content-Type", "application/json")
		return c
	}

	boundErr := fmt.Sprintf("n must be an integer between 1 and %d", dto.MaxImageN)

	tests := []struct {
		name    string
		body    string
		wantErr string
		wantN   uint
	}{
		{
			name:    "overflowed uint64 n is rejected",
			body:    `{"model":"gpt-image-1","prompt":"a cat","n":18446744073686646784}`,
			wantErr: boundErr,
		},
		{
			name:    "n above max is rejected",
			body:    fmt.Sprintf(`{"model":"gpt-image-1","prompt":"a cat","n":%d}`, dto.MaxImageN+1),
			wantErr: boundErr,
		},
		{
			name:  "n at max is accepted",
			body:  fmt.Sprintf(`{"model":"gpt-image-1","prompt":"a cat","n":%d}`, dto.MaxImageN),
			wantN: dto.MaxImageN,
		},
		{
			name:  "explicit n is accepted",
			body:  `{"model":"gpt-image-1","prompt":"a cat","n":3}`,
			wantN: 3,
		},
		{
			name:  "zero n defaults to 1",
			body:  `{"model":"gpt-image-1","prompt":"a cat","n":0}`,
			wantN: 1,
		},
		{
			name:  "absent n defaults to 1",
			body:  `{"model":"gpt-image-1","prompt":"a cat"}`,
			wantN: 1,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			c := newJSONContext(t, tt.body)
			req, err := GetAndValidOpenAIImageRequest(c, relayconstant.RelayModeImagesGenerations)
			if tt.wantErr != "" {
				require.Error(t, err)
				require.Contains(t, err.Error(), tt.wantErr)
				return
			}
			require.NoError(t, err)
			require.NotNil(t, req.N)
			require.Equal(t, tt.wantN, *req.N)
			require.Equal(t, float64(tt.wantN), req.GetTokenCountMeta().BillingRatios["n"])
		})
	}

	t.Run("negative multipart n is rejected", func(t *testing.T) {
		var body bytes.Buffer
		writer := multipart.NewWriter(&body)
		require.NoError(t, writer.WriteField("model", "gpt-image-1"))
		require.NoError(t, writer.WriteField("prompt", "edit this image"))
		require.NoError(t, writer.WriteField("n", "-22904832"))
		require.NoError(t, writer.Close())

		c, _ := gin.CreateTestContext(httptest.NewRecorder())
		c.Request = httptest.NewRequest(http.MethodPost, "/v1/images/edits", &body)
		c.Request.Header.Set("Content-Type", writer.FormDataContentType())

		_, err := GetAndValidOpenAIImageRequest(c, relayconstant.RelayModeImagesEdits)
		require.Error(t, err)
		require.Contains(t, err.Error(), boundErr)
	})
}

// Midjourney 的 speed 只由客户端提供,缺省按上游默认的 relax 计费。
func TestMidjourneySpeedTiersThroughModelPriceHelper(t *testing.T) {
	gin.SetMode(gin.TestMode)

	saved := map[string]string{}
	require.NoError(t, config.GlobalConfig.SaveToDB(func(key, value string) error {
		saved[key] = value
		return nil
	}))
	t.Cleanup(func() {
		require.NoError(t, config.GlobalConfig.LoadFromDB(saved))
	})

	const exprStr = `lower(string(param("speed") ?? "relax")) == "fast" ? tier("fast", fixed(1.300000)) : tier("relax", fixed(0.950000))`
	modeJSON, err := common.Marshal(map[string]string{"midjourney": "tiered_expr"})
	require.NoError(t, err)
	exprJSON, err := common.Marshal(map[string]string{"midjourney": exprStr})
	require.NoError(t, err)
	require.NoError(t, config.GlobalConfig.LoadFromDB(map[string]string{
		"billing_setting.billing_mode":    string(modeJSON),
		"billing_setting.billing_expr":    string(exprJSON),
		"group_ratio_setting.group_ratio": `{"default":1}`,
	}))

	for _, tc := range []struct {
		name, body, wantTier string
		wantPrice            float64
	}{
		{"fast", `{"model":"midjourney","prompt":"a cat","speed":"fast"}`, "fast", 1.3},
		{"relax", `{"model":"midjourney","prompt":"a cat","speed":"relax"}`, "relax", 0.95},
		{"omitted defaults to relax", `{"model":"midjourney","prompt":"a cat"}`, "relax", 0.95},
	} {
		t.Run(tc.name, func(t *testing.T) {
			ctx, _ := gin.CreateTestContext(httptest.NewRecorder())
			ctx.Request = httptest.NewRequest(http.MethodPost, "/v1/images/generations", bytes.NewBufferString(tc.body))
			ctx.Request.Header.Set("Content-Type", "application/json")
			ctx.Set("group", "default")
			t.Cleanup(func() { common.CleanupBodyStorage(ctx) })

			request, err := GetAndValidOpenAIImageRequest(ctx, relayconstant.RelayModeImagesGenerations)
			require.NoError(t, err)
			info := &relaycommon.RelayInfo{
				OriginModelName: "midjourney",
				UserGroup:       "default",
				UsingGroup:      "default",
				Request:         request,
				RequestHeaders:  map[string]string{"Content-Type": "application/json"},
			}

			priceData, err := ModelPriceHelper(ctx, info, 0, request.GetTokenCountMeta())
			require.NoError(t, err)
			require.NotNil(t, info.TieredBillingSnapshot)
			assert.Equal(t, tc.wantTier, info.TieredBillingSnapshot.EstimatedTier)
			assert.Equal(t, billingexpr.BillingUnitRequest, info.TieredBillingSnapshot.EstimatedBillingUnit)
			require.NotNil(t, info.TieredBillingSnapshot.EstimatedFixedPrice)
			assert.InDelta(t, tc.wantPrice, *info.TieredBillingSnapshot.EstimatedFixedPrice, 1e-9)
			require.NotNil(t, info.BillingRequestInput)
			assert.Equal(t, tc.body, string(info.BillingRequestInput.Body))

			wantQuota, err := billingexpr.QuotaRoundStrict(tc.wantPrice * common.QuotaPerUnit)
			require.NoError(t, err)
			assert.Equal(t, wantQuota, priceData.QuotaToPreConsume)
		})
	}
}

// image_count 表达式会用合成 body 覆盖原始请求, speed 仍须保留并按 n 计价。
func TestImageSpeedSurvivesImageCountBillingInput(t *testing.T) {
	const exprStr = `(lower(string(param("speed") ?? "relax")) == "fast" ? tier("fast", fixed(1.300000)) : tier("relax", fixed(0.950000))) * image_count`
	usedVars := billingexpr.UsedVarsByHash(exprStr, billingexpr.ExprHashString(exprStr))
	require.True(t, usedVars["param"])
	require.True(t, usedVars["image_count"])

	for _, tc := range []struct {
		name, body, wantTier, wantSpeed string
		wantCount                       int
		wantCost                        float64
	}{
		{"fast n=2", `{"model":"midjourney","prompt":"a cat","n":2,"speed":"fast"}`, "fast", "fast", 2, 2_600_000},
		{"relax n=3", `{"model":"midjourney","prompt":"a cat","n":3,"speed":"relax"}`, "relax", "relax", 3, 2_850_000},
		{"omitted speed n=2 defaults to relax", `{"model":"midjourney","prompt":"a cat","n":2}`, "relax", "", 2, 1_900_000},
	} {
		t.Run(tc.name, func(t *testing.T) {
			ctx, _ := gin.CreateTestContext(httptest.NewRecorder())
			ctx.Request = httptest.NewRequest(http.MethodPost, "/v1/images/generations", bytes.NewBufferString(tc.body))
			ctx.Request.Header.Set("Content-Type", "application/json")
			t.Cleanup(func() { common.CleanupBodyStorage(ctx) })

			request, err := GetAndValidOpenAIImageRequest(ctx, relayconstant.RelayModeImagesGenerations)
			require.NoError(t, err)
			info := &relaycommon.RelayInfo{
				Request:        request,
				RequestHeaders: map[string]string{"Content-Type": "application/json"},
			}

			input, err := ResolveIncomingBillingExprRequestInput(ctx, info, usedVars["param"])
			require.NoError(t, err)
			input, err = ResolveImageBillingRequestInput(ctx, info, input)
			require.NoError(t, err)
			require.True(t, ojson.GetBytes(input.Body, "speed").Exists())
			assert.Equal(t, tc.wantSpeed, ojson.GetBytes(input.Body, "speed").String())
			assert.False(t, ojson.GetBytes(input.Body, "prompt").Exists())
			require.NotNil(t, input.ImageCount)
			assert.Equal(t, tc.wantCount, *input.ImageCount)

			cost, trace, err := billingexpr.RunExprWithRequest(exprStr, billingexpr.TokenParams{}, input)
			require.NoError(t, err)
			assert.Equal(t, tc.wantTier, trace.MatchedTier)
			require.NotNil(t, trace.ImageCount)
			assert.Equal(t, tc.wantCount, *trace.ImageCount)
			assert.InDelta(t, tc.wantCost, cost, 1e-6)
		})
	}
}
