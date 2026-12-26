package middleware

import (
	"io"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

type capturedCorptchaRequest struct {
	method        string
	path          string
	authorization string
	contentType   string
	body          []byte
}

func setupCorptchaCheckTest(t *testing.T) {
	t.Helper()
	gin.SetMode(gin.TestMode)
	previousEnabled := common.CorptchaCheckEnabled
	previousSiteID := common.CorptchaSiteId
	previousSecret := common.CorptchaSecret
	previousServer := common.CorptchaApiServer
	previousTimeout := getCorptchaClient().Timeout
	common.CorptchaCheckEnabled = true
	common.CorptchaSiteId = "test-site"
	common.CorptchaSecret = "test-secret"
	t.Cleanup(func() {
		common.CorptchaCheckEnabled = previousEnabled
		common.CorptchaSiteId = previousSiteID
		common.CorptchaSecret = previousSecret
		common.CorptchaApiServer = previousServer
		getCorptchaClient().Timeout = previousTimeout
	})
}

func serveCorptchaCheckRequest(t *testing.T, target string) (*httptest.ResponseRecorder, bool) {
	t.Helper()
	nextCalled := false
	router := gin.New()
	router.POST("/api/user/register", CorptchaCheck(CaptchaSceneRegister), func(c *gin.Context) {
		nextCalled = true
		c.Status(http.StatusNoContent)
	})
	response := httptest.NewRecorder()
	router.ServeHTTP(response, httptest.NewRequest(http.MethodPost, target, nil))
	return response, nextCalled
}

func TestCorptchaCheckVerifiesTokenBeforePassingRequest(t *testing.T) {
	setupCorptchaCheckTest(t)
	captured := make(chan capturedCorptchaRequest, 1)
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		captured <- capturedCorptchaRequest{
			method:        r.Method,
			path:          r.URL.Path,
			authorization: r.Header.Get("authorization"),
			contentType:   r.Header.Get("content-type"),
			body:          body,
		}
		w.Header().Set("content-type", "application/json")
		_, _ = w.Write([]byte(`{"success":true,"siteId":"test-site","purpose":"register","riskLevel":"low"}`))
	}))
	t.Cleanup(server.Close)
	common.CorptchaApiServer = server.URL

	response, nextCalled := serveCorptchaCheckRequest(t, "/api/user/register?corptcha=token-from-widget")

	require.True(t, nextCalled)
	assert.Equal(t, http.StatusNoContent, response.Code)
	upstream := <-captured
	assert.Equal(t, http.MethodPost, upstream.method)
	assert.Equal(t, "/v1/verify", upstream.path)
	assert.Equal(t, "Bearer test-secret", upstream.authorization)
	assert.Equal(t, "application/json", upstream.contentType)
	var payload struct {
		Token   string `json:"token"`
		Purpose string `json:"purpose"`
		SiteKey string `json:"siteKey"`
	}
	require.NoError(t, common.Unmarshal(upstream.body, &payload))
	assert.Equal(t, "token-from-widget", payload.Token)
	assert.Equal(t, "register", payload.Purpose)
	assert.Equal(t, "test-site", payload.SiteKey)
}

func TestCorptchaCheckTimeoutReturnsRefreshMessageWithoutRetrying(t *testing.T) {
	setupCorptchaCheckTest(t)
	getCorptchaClient().Timeout = 300 * time.Millisecond
	var attempts atomic.Int32
	release := make(chan struct{})
	server := httptest.NewServer(http.HandlerFunc(func(http.ResponseWriter, *http.Request) {
		attempts.Add(1)
		<-release
	}))
	t.Cleanup(server.Close)
	defer close(release)
	common.CorptchaApiServer = server.URL

	response, nextCalled := serveCorptchaCheckRequest(t, "/api/user/register?corptcha=single-use-token")

	assert.False(t, nextCalled)
	assert.Equal(t, http.StatusOK, response.Code)
	assert.JSONEq(t, `{"success":false,"message":"Corptcha 验证服务响应超时，请刷新验证后重试！"}`, response.Body.String())
	assert.Equal(t, int32(1), attempts.Load())
}

func TestCorptchaCheckNetworkFailureReturnsUnavailableMessage(t *testing.T) {
	setupCorptchaCheckTest(t)
	unreachable := httptest.NewServer(http.HandlerFunc(func(http.ResponseWriter, *http.Request) {}))
	serverURL := unreachable.URL
	unreachable.Close()
	common.CorptchaApiServer = serverURL

	response, nextCalled := serveCorptchaCheckRequest(t, "/api/user/register?corptcha=token-from-widget")

	assert.False(t, nextCalled)
	assert.Equal(t, http.StatusOK, response.Code)
	assert.JSONEq(t, `{"success":false,"message":"Corptcha 验证服务暂时不可用，请稍后重试！"}`, response.Body.String())
}

func TestCorptchaCheckUpstreamFailuresAreReportedWithoutInternalDetails(t *testing.T) {
	setupCorptchaCheckTest(t)

	tests := []struct {
		name       string
		status     int
		body       string
		wantResult string
	}{
		{
			name:       "rejected token",
			status:     http.StatusOK,
			body:       `{"success":false,"errorCode":"TOKEN_EXPIRED","message":"token expired"}`,
			wantResult: "Corptcha 校验失败（TOKEN_EXPIRED），请刷新重试！",
		},
		{
			name:       "rejected token without error code",
			status:     http.StatusOK,
			body:       `{"success":false}`,
			wantResult: "Corptcha 校验失败，请刷新重试！",
		},
		{
			name:       "CDN error page",
			status:     http.StatusBadGateway,
			body:       `<html>bad gateway</html>`,
			wantResult: "Corptcha 验证服务暂时不可用，请稍后重试！",
		},
		{
			name:       "server error with json error code",
			status:     http.StatusInternalServerError,
			body:       `{"success":false,"errorCode":"INTERNAL_ERROR"}`,
			wantResult: "Corptcha 验证服务暂时不可用，请稍后重试！",
		},
		{
			name:       "malformed success response",
			status:     http.StatusOK,
			body:       `{"success":true`,
			wantResult: "Corptcha 验证服务暂时不可用，请稍后重试！",
		},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
				w.Header().Set("content-type", "application/json")
				w.WriteHeader(test.status)
				_, _ = w.Write([]byte(test.body))
			}))
			t.Cleanup(server.Close)
			common.CorptchaApiServer = server.URL

			response, nextCalled := serveCorptchaCheckRequest(t, "/api/user/register?corptcha=token-from-widget")

			assert.False(t, nextCalled)
			assert.Equal(t, http.StatusOK, response.Code)
			want, err := common.Marshal(gin.H{"success": false, "message": test.wantResult})
			require.NoError(t, err)
			assert.JSONEq(t, string(want), response.Body.String())
		})
	}
}

func TestCorptchaVerifyTimeoutKeepsHeadroomOverObservedLatency(t *testing.T) {
	// 2026-12-26 美国生产日志：45 次成功的 Corptcha 登录/注册请求耗时 0.20–1.89s，
	// 同容器网络冷连接探测最长约 1.5s。总超时需明显高于该观测上限。
	const observedMax = 1893 * time.Millisecond
	assert.GreaterOrEqual(t, corptchaVerifyTimeout, 3*observedMax)
	assert.LessOrEqual(t, corptchaVerifyTimeout, 15*time.Second)
}
