package controller

import (
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/setting/system_setting"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestGetStatusReturnsEffectiveOIDCDisplayName(t *testing.T) {
	settings := system_setting.GetOIDCSettings()
	originalDisplayName := settings.DisplayName
	originalOptionMap := common.OptionMap
	t.Cleanup(func() {
		settings.DisplayName = originalDisplayName
		common.OptionMap = originalOptionMap
	})
	common.OptionMap = map[string]string{}

	tests := []struct {
		name        string
		displayName string
		want        string
	}{
		{
			name:        "custom name is trimmed",
			displayName: "  Acme SSO  ",
			want:        "Acme SSO",
		},
		{
			name:        "whitespace-only name falls back",
			displayName: "   ",
			want:        "OIDC",
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			settings.DisplayName = tt.displayName
			response := httptest.NewRecorder()
			context, _ := gin.CreateTestContext(response)
			context.Request = httptest.NewRequest(http.MethodGet, "/api/status", nil)

			GetStatus(context)

			var payload struct {
				Success bool           `json:"success"`
				Data    map[string]any `json:"data"`
			}
			require.NoError(t, common.Unmarshal(response.Body.Bytes(), &payload))
			require.True(t, payload.Success)
			assert.Equal(t, tt.want, payload.Data["oidc_display_name"])
		})
	}
}

type blockingResponseWriter struct {
	header      http.Header
	started     chan struct{}
	release     chan struct{}
	startedOnce sync.Once
	releaseOnce sync.Once
}

func newBlockingResponseWriter() *blockingResponseWriter {
	return &blockingResponseWriter{
		header:  make(http.Header),
		started: make(chan struct{}),
		release: make(chan struct{}),
	}
}

func (w *blockingResponseWriter) Header() http.Header {
	return w.header
}

func (w *blockingResponseWriter) WriteHeader(int) {}

func (w *blockingResponseWriter) Write(p []byte) (int, error) {
	w.startedOnce.Do(func() { close(w.started) })
	<-w.release
	return len(p), nil
}

func (w *blockingResponseWriter) unblock() {
	w.releaseOnce.Do(func() { close(w.release) })
}

// 响应序列化/write 期间不得持有 OptionMap 锁，否则 option 更新会被慢客户端
// 阻塞，并可能与定价刷新形成锁等待。
func TestStatusResponsesReleaseOptionMapLockBeforeWriting(t *testing.T) {
	originalOptionMap := common.OptionMap
	common.OptionMapRWMutex.Lock()
	if common.OptionMap == nil {
		common.OptionMap = map[string]string{}
	}
	common.OptionMap["Midjourney"] = "test-midjourney"
	common.OptionMapRWMutex.Unlock()
	t.Cleanup(func() {
		common.OptionMapRWMutex.Lock()
		common.OptionMap = originalOptionMap
		common.OptionMapRWMutex.Unlock()
	})

	for _, tc := range []struct {
		name    string
		handler gin.HandlerFunc
	}{
		{name: "status", handler: GetStatus},
		{name: "midjourney", handler: GetMidjourney},
	} {
		t.Run(tc.name, func(t *testing.T) {
			writer := newBlockingResponseWriter()
			t.Cleanup(writer.unblock)
			ctx, _ := gin.CreateTestContext(writer)
			ctx.Request = httptest.NewRequest(http.MethodGet, "/", nil)

			done := make(chan struct{})
			go func() {
				defer close(done)
				tc.handler(ctx)
			}()
			select {
			case <-writer.started:
			case <-time.After(2 * time.Second):
				t.Fatal("handler did not start writing the response")
			}

			acquired := false
			deadline := time.Now().Add(2 * time.Second)
			for time.Now().Before(deadline) {
				if common.OptionMapRWMutex.TryLock() {
					acquired = true
					common.OptionMapRWMutex.Unlock()
					break
				}
				time.Sleep(time.Millisecond)
			}
			writer.unblock()
			select {
			case <-done:
			case <-time.After(2 * time.Second):
				t.Fatal("handler did not finish after response writer was released")
			}
			require.True(t, acquired, "response writing must not hold OptionMapRWMutex")
		})
	}
}
