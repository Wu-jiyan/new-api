package middleware

import (
	"bytes"
	"context"
	"errors"
	"io"
	"net"
	"net/http"
	"sync"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/gin-gonic/gin"
)

const (
	// 2026-12-26 美国生产日志中，48 次带 Corptcha 的登录/注册请求有 45 次在
	// 0.20–1.89s 内成功，3 次 register 请求在 5.00s 被旧的 Client.Timeout 截断。
	// 同一生产容器网络实测冷连接最长约 1.5s。10s 与 Turnstile 客户端一致，
	// 为冷 DNS/TLS 和偶发慢响应留出余量。
	corptchaVerifyTimeout = 10 * time.Second
	// 上游成功/失败响应都只有很小的 JSON，限制读取量避免异常响应占用内存。
	corptchaMaxResponseBytes = 64 << 10

	corptchaTimeoutMessage     = "Corptcha 验证服务响应超时，请刷新验证后重试！"
	corptchaUnavailableMessage = "Corptcha 验证服务暂时不可用，请稍后重试！"
)

type corptchaVerifyResponse struct {
	Success   bool   `json:"success"`
	SiteID    string `json:"siteId"`
	Purpose   string `json:"purpose"`
	RiskLevel string `json:"riskLevel"`
	ErrorCode string `json:"errorCode"`
	Message   string `json:"message"`
	RequestID string `json:"requestId"`
}

var (
	corptchaClientOnce sync.Once
	corptchaClient     *http.Client
)

// getCorptchaClient 返回进程级共享的校验客户端。登录/注册的二次校验复用同一
// 传输层连接池，避免每次请求重新做 DNS、TCP 与 TLS 握手。延迟到首次请求时创建，
// 以读取启动阶段 common.InitEnv 加载的 TLS 配置。
func getCorptchaClient() *http.Client {
	corptchaClientOnce.Do(func() {
		transport := http.DefaultTransport.(*http.Transport).Clone()
		transport.MaxIdleConns = 32
		transport.MaxIdleConnsPerHost = 8
		transport.IdleConnTimeout = 90 * time.Second
		transport.TLSHandshakeTimeout = 5 * time.Second
		if common.TLSInsecureSkipVerify {
			transport.TLSClientConfig = common.InsecureTLSConfig.Clone()
		}
		corptchaClient = &http.Client{
			Transport: transport,
			Timeout:   corptchaVerifyTimeout,
			CheckRedirect: func(*http.Request, []*http.Request) error {
				return http.ErrUseLastResponse
			},
		}
	})
	return corptchaClient
}

func corptchaVerificationTimedOut(err error) bool {
	if errors.Is(err, context.DeadlineExceeded) {
		return true
	}
	var netErr net.Error
	return errors.As(err, &netErr) && netErr.Timeout()
}

// failCorptchaCheck 保持 Web 控制台既有的 HTTP 200 + success:false 契约：
// 注册页依赖该失败响应重建验证控件，换成 5xx 会让用户继续提交已失效的一次性 token。
func failCorptchaCheck(c *gin.Context, message string) {
	c.JSON(http.StatusOK, gin.H{
		"success": false,
		"message": message,
	})
	c.Abort()
}

// CorptchaCheck Corptcha 人机验证二次校验：
// 前端验证通过后返回一次性令牌 token，服务端携带站点密钥请求验证服务核验，
// 令牌只能被成功核验一次，重复使用会返回 TOKEN_NOT_FOUND。
func CorptchaCheck(scene CaptchaScene) gin.HandlerFunc {
	return func(c *gin.Context) {
		if !common.CorptchaCheckEnabled {
			c.Next()
			return
		}
		token := c.Query("corptcha")
		if token == "" {
			failCorptchaCheck(c, "Corptcha 校验参数缺失，请刷新重试！")
			return
		}
		payload, err := common.Marshal(map[string]string{
			"token":   token,
			"purpose": string(scene),
			"siteKey": common.CorptchaSiteId,
		})
		if err != nil {
			common.SysError(common.LogText("Corptcha verification payload could not be encoded: %v", err))
			failCorptchaCheck(c, corptchaUnavailableMessage)
			return
		}
		verifyURL := common.CorptchaApiServer + "/v1/verify"
		req, err := http.NewRequestWithContext(c.Request.Context(), http.MethodPost, verifyURL, bytes.NewReader(payload))
		if err != nil {
			common.SysError(common.LogText("Corptcha verification request could not be created: %v", err))
			failCorptchaCheck(c, corptchaUnavailableMessage)
			return
		}
		req.Header.Set("content-type", "application/json")
		req.Header.Set("authorization", "Bearer "+common.CorptchaSecret)
		requestID := c.GetString(common.RequestIdKey)

		// token 是一次性的：超时/连接中断时上游可能已经消费它，这里只能发一次请求。
		// 不能自动重放；超时提示用户刷新验证控件获取新 token（前端会在 success:false 时重建）。
		startedAt := time.Now()
		rawRes, err := getCorptchaClient().Do(req)
		if err != nil {
			if corptchaVerificationTimedOut(err) {
				common.SysError(common.LogText("Corptcha verification timed out: request_id=%q duration_ms=%d error=%q", requestID, time.Since(startedAt).Milliseconds(), err.Error()))
				failCorptchaCheck(c, corptchaTimeoutMessage)
			} else {
				common.SysError(common.LogText("Corptcha verification request failed: request_id=%q duration_ms=%d error=%q", requestID, time.Since(startedAt).Milliseconds(), err.Error()))
				failCorptchaCheck(c, corptchaUnavailableMessage)
			}
			return
		}
		defer rawRes.Body.Close()
		rawBody, err := io.ReadAll(io.LimitReader(rawRes.Body, corptchaMaxResponseBytes+1))
		if err != nil {
			if corptchaVerificationTimedOut(err) {
				common.SysError(common.LogText("Corptcha verification response timed out: request_id=%q duration_ms=%d error=%q", requestID, time.Since(startedAt).Milliseconds(), err.Error()))
				failCorptchaCheck(c, corptchaTimeoutMessage)
			} else {
				common.SysError(common.LogText("Corptcha verification response failed: request_id=%q duration_ms=%d error=%q", requestID, time.Since(startedAt).Milliseconds(), err.Error()))
				failCorptchaCheck(c, corptchaUnavailableMessage)
			}
			return
		}
		if len(rawBody) > corptchaMaxResponseBytes {
			common.SysError(common.LogText("Corptcha verification response exceeded %d bytes: request_id=%q status=%d duration_ms=%d", corptchaMaxResponseBytes, requestID, rawRes.StatusCode, time.Since(startedAt).Milliseconds()))
			failCorptchaCheck(c, corptchaUnavailableMessage)
			return
		}
		var res corptchaVerifyResponse
		if err := common.Unmarshal(rawBody, &res); err != nil {
			bodyForLog := rawBody
			if len(bodyForLog) > 512 {
				bodyForLog = bodyForLog[:512]
			}
			common.SysError(common.LogText("Corptcha verification returned an invalid response: request_id=%q status=%d duration_ms=%d error=%q body=%q", requestID, rawRes.StatusCode, time.Since(startedAt).Milliseconds(), err.Error(), string(bodyForLog)))
			failCorptchaCheck(c, corptchaUnavailableMessage)
			return
		}
		if rawRes.StatusCode < http.StatusOK || rawRes.StatusCode >= http.StatusMultipleChoices || !res.Success {
			common.SysError(common.LogText("Corptcha verification rejected: request_id=%q status=%d error_code=%q message=%q upstream_request_id=%q duration_ms=%d", requestID, rawRes.StatusCode, res.ErrorCode, res.Message, res.RequestID, time.Since(startedAt).Milliseconds()))
			if rawRes.StatusCode >= http.StatusInternalServerError {
				failCorptchaCheck(c, corptchaUnavailableMessage)
				return
			}
			code := res.ErrorCode
			if code == "" {
				code = res.Message
			}
			msg := "Corptcha 校验失败，请刷新重试！"
			if code != "" {
				msg = "Corptcha 校验失败（" + code + "），请刷新重试！"
			}
			failCorptchaCheck(c, msg)
			return
		}
		c.Next()
	}
}
