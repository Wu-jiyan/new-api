package controller

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/model"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestAdminSubscriptionPlanPersistsConcurrencyLimit(t *testing.T) {
	db := setupModelListControllerTestDB(t)
	confirmPaymentComplianceForTest(t)
	require.NoError(t, db.AutoMigrate(&model.SubscriptionPlan{}))
	t.Cleanup(func() { _ = model.PurgeSubscriptionPlanCache() })

	gin.SetMode(gin.TestMode)

	createRecorder := httptest.NewRecorder()
	createContext, _ := gin.CreateTestContext(createRecorder)
	createContext.Request = httptest.NewRequest(
		http.MethodPost,
		"/api/subscription/admin/plans",
		strings.NewReader(`{"plan":{"title":"Created plan","price_amount":10,"duration_unit":"month","duration_value":1,"enabled":true,"concurrency_limit":2}}`),
	)
	createContext.Request.Header.Set("Content-Type", "application/json")
	AdminCreateSubscriptionPlan(createContext)
	require.Equal(t, http.StatusOK, createRecorder.Code)

	var created model.SubscriptionPlan
	require.NoError(t, db.Where("title = ?", "Created plan").First(&created).Error)
	assert.Equal(t, 2, created.ConcurrencyLimit)

	id := fmt.Sprintf("%d", created.Id)
	updateRecorder := httptest.NewRecorder()
	updateContext, _ := gin.CreateTestContext(updateRecorder)
	updateContext.Params = gin.Params{{Key: "id", Value: id}}
	updateContext.Request = httptest.NewRequest(
		http.MethodPut,
		"/api/subscription/admin/plans/"+id,
		strings.NewReader(`{"plan":{"title":"Updated plan","price_amount":10,"duration_unit":"month","duration_value":1,"enabled":true,"concurrency_limit":3}}`),
	)
	updateContext.Request.Header.Set("Content-Type", "application/json")
	AdminUpdateSubscriptionPlan(updateContext)
	require.Equal(t, http.StatusOK, updateRecorder.Code)

	var updated model.SubscriptionPlan
	require.NoError(t, db.First(&updated, created.Id).Error)
	assert.Equal(t, "Updated plan", updated.Title)
	assert.Equal(t, 3, updated.ConcurrencyLimit)

	invalidRecorder := httptest.NewRecorder()
	invalidContext, _ := gin.CreateTestContext(invalidRecorder)
	invalidContext.Params = gin.Params{{Key: "id", Value: id}}
	invalidContext.Request = httptest.NewRequest(
		http.MethodPut,
		"/api/subscription/admin/plans/"+id,
		strings.NewReader(`{"plan":{"title":"Updated plan","price_amount":10,"duration_unit":"month","duration_value":1,"enabled":true,"concurrency_limit":100001}}`),
	)
	invalidContext.Request.Header.Set("Content-Type", "application/json")
	AdminUpdateSubscriptionPlan(invalidContext)

	require.NoError(t, db.First(&updated, created.Id).Error)
	assert.Equal(t, 3, updated.ConcurrencyLimit, "an out-of-range limit must not overwrite the plan")
}
