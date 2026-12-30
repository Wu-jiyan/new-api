package controller

import (
	"context"
	"errors"
	"fmt"
	"maps"
	"net/http"
	"net/url"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/oauth"
	"github.com/QuantumNous/new-api/service"
	"github.com/QuantumNous/new-api/setting"
	"github.com/QuantumNous/new-api/setting/console_setting"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/QuantumNous/new-api/setting/system_setting"

	"github.com/gin-gonic/gin"
	"golang.org/x/sync/semaphore"
)

func TestStatus(c *gin.Context) {
	err := model.PingDB()
	if err != nil {
		writeAccountStatusError(c, http.StatusServiceUnavailable, "Database connection failed")
		return
	}
	// 获取HTTP统计信息
	httpStats := middleware.GetStats()
	c.JSON(http.StatusOK, gin.H{
		"success":    true,
		"message":    "Server is running",
		"http_stats": httpStats,
	})
	return
}

func GetStatus(c *gin.Context) {

	passkeySetting := system_setting.PasskeySettingsSnapshot()

	type customOAuthInfo struct {
		Id                    int    `json:"id"`
		Name                  string `json:"name"`
		Slug                  string `json:"slug"`
		Icon                  string `json:"icon"`
		ClientId              string `json:"client_id"`
		AuthorizationEndpoint string `json:"authorization_endpoint"`
		Scopes                string `json:"scopes"`
	}

	// Snapshot every mutable value while OptionMap is locked, then build and
	// serialize the response after releasing it so option writes never wait on
	// response encoding.
	common.OptionMapRWMutex.RLock()
	cs := *console_setting.GetConsoleSetting()
	discordSettings := *system_setting.GetDiscordSettings()
	legalSetting := *system_setting.GetLegalSettings()
	generalSetting := *operation_setting.GetGeneralSetting()
	checkinSetting := *operation_setting.GetCheckinSetting()
	logSetting := *operation_setting.GetLogSetting()
	oidcSettings := *system_setting.GetOIDCSettings()
	displayInCurrency := operation_setting.IsCurrencyDisplay()
	quotaDisplayType := operation_setting.GetQuotaDisplayType()

	version := common.Version
	startTime := common.StartTime
	emailVerification := common.EmailVerificationEnabled
	githubOAuth := common.GitHubOAuthEnabled
	githubClientID := common.GitHubClientId
	linuxdoOAuth := common.LinuxDOOAuthEnabled
	linuxdoClientID := common.LinuxDOClientId
	linuxdoMinimumTrustLevel := common.LinuxDOMinimumTrustLevel
	telegramOAuth := common.TelegramOAuthEnabled
	telegramConfigured := oauth.TelegramConfigurationError() == nil
	telegramBotName := common.TelegramBotName
	systemName := common.SystemName
	logo := common.Logo
	footer := common.Footer
	wechatQRCode := common.WeChatAccountQRCodeImageURL
	wechatLogin := common.WeChatAuthEnabled
	serverAddress := system_setting.ServerAddress
	turnstileCheck := common.TurnstileCheckEnabled
	turnstileSiteKey := common.TurnstileSiteKey
	geetestCheck := common.GeeTestCheckEnabled
	geetestCaptchaID := common.GeeTestCaptchaId
	corptchaCheck := common.CorptchaCheckEnabled
	corptchaSiteID := common.CorptchaSiteId
	captchaLoginEnabled := common.CaptchaLoginEnabled
	captchaRegisterEnabled := common.CaptchaRegisterEnabled
	captchaResetEnabled := common.CaptchaResetEnabled
	quotaPerUnit := common.QuotaPerUnit
	batchUpdateEnabled := common.BatchUpdateEnabled
	drawingEnabled := common.DrawingEnabled
	taskEnabled := common.TaskEnabled
	dataExportEnabled := common.DataExportEnabled
	dataExportDefaultTime := common.DataExportDefaultTime
	defaultCollapseSidebar := common.DefaultCollapseSidebar
	mjNotifyEnabled := setting.MjNotifyEnabled
	chats := make([]map[string]string, len(setting.Chats))
	for i, chat := range setting.Chats {
		if chat == nil {
			continue
		}
		copied := make(map[string]string, len(chat))
		maps.Copy(copied, chat)
		chats[i] = copied
	}
	demoSiteEnabled := operation_setting.DemoSiteEnabled
	selfUseModeEnabled := operation_setting.SelfUseModeEnabled
	registerEnabled := common.RegisterEnabled
	passwordLoginEnabled := common.PasswordLoginEnabled
	passwordRegisterEnabled := common.PasswordRegisterEnabled
	defaultUseAutoGroup := setting.DefaultUseAutoGroup
	groupMeta := setting.GetGroupMetaCopy()
	passwordLoginEncryptionEnabled := common.PasswordLoginEncryptionEnabled
	usdExchangeRate := operation_setting.USDExchangeRate
	price := operation_setting.Price
	stripeUnitPrice := setting.StripeUnitPrice
	noticePopupEnabled := common.OptionMap["NoticePopupEnabled"] == "true"
	headerNavModules := common.OptionMap["HeaderNavModules"]
	sidebarModulesAdmin := common.OptionMap["SidebarModulesAdmin"]
	oidcEnabled := oidcSettings.Enabled
	oidcClientID := oidcSettings.ClientId
	oidcAuthorizationEndpoint := oidcSettings.AuthorizationEndpoint
	oidcDisplayName := oidcSettings.GetEffectiveDisplayName()
	setup := constant.Setup
	userAgreementEnabled := legalSetting.UserAgreement != ""
	privacyPolicyEnabled := legalSetting.PrivacyPolicy != ""
	checkinEnabled := checkinSetting.Enabled
	logExportEnabled := logSetting.UserExportEnabled
	logMaxRangeDays := logSetting.MaxRangeDays
	quotaRemindEnabled := common.QuotaRemindEnabled
	quotaRemindThreshold := common.QuotaRemindThreshold

	var apiInfo, announcements, faq []map[string]any
	if cs.ApiInfoEnabled {
		apiInfo = console_setting.GetApiInfo()
	}
	if cs.AnnouncementsEnabled {
		announcements = console_setting.GetAnnouncements()
	}
	if cs.FAQEnabled {
		faq = console_setting.GetFAQ()
	}

	customProviders := oauth.GetEnabledCustomProviders()
	var providersInfo []customOAuthInfo
	if len(customProviders) > 0 {
		providersInfo = make([]customOAuthInfo, 0, len(customProviders))
		for _, p := range customProviders {
			config := p.GetConfig()
			providersInfo = append(providersInfo, customOAuthInfo{
				Id:                    config.Id,
				Name:                  config.Name,
				Slug:                  config.Slug,
				Icon:                  config.Icon,
				ClientId:              config.ClientId,
				AuthorizationEndpoint: config.AuthorizationEndpoint,
				Scopes:                config.Scopes,
			})
		}
	}
	common.OptionMapRWMutex.RUnlock()

	data := gin.H{
		"version":                     version,
		"start_time":                  startTime,
		"email_verification":          emailVerification,
		"github_oauth":                githubOAuth,
		"github_client_id":            githubClientID,
		"discord_oauth":               discordSettings.Enabled,
		"discord_client_id":           discordSettings.ClientId,
		"linuxdo_oauth":               linuxdoOAuth,
		"linuxdo_client_id":           linuxdoClientID,
		"linuxdo_minimum_trust_level": linuxdoMinimumTrustLevel,
		"telegram_oauth":              telegramOAuth,
		"telegram_oauth_configured":   telegramConfigured,
		"telegram_bot_name":           telegramBotName,
		"theme":                       "default",
		"system_name":                 systemName,
		"logo":                        logo,
		"footer_html":                 footer,
		"wechat_qrcode":               wechatQRCode,
		"wechat_login":                wechatLogin,
		"server_address":              serverAddress,
		"turnstile_check":             turnstileCheck,
		"turnstile_site_key":          turnstileSiteKey,
		"geetest_check":               geetestCheck,
		"geetest_captcha_id":          geetestCaptchaID,
		"corptcha_check":              corptchaCheck,
		"corptcha_site_id":            corptchaSiteID,
		"captcha_login_enabled":       captchaLoginEnabled,
		"captcha_register_enabled":    captchaRegisterEnabled,
		"captcha_reset_enabled":       captchaResetEnabled,
		"docs_link":                   generalSetting.DocsLink,
		"quota_per_unit":              quotaPerUnit,
		// 兼容旧前端：保留 display_in_currency，同时提供新的 quota_display_type
		"display_in_currency":           displayInCurrency,
		"quota_display_type":            quotaDisplayType,
		"custom_currency_symbol":        generalSetting.CustomCurrencySymbol,
		"custom_currency_exchange_rate": generalSetting.CustomCurrencyExchangeRate,
		"enable_batch_update":           batchUpdateEnabled,
		"enable_drawing":                drawingEnabled,
		"enable_task":                   taskEnabled,
		"enable_data_export":            dataExportEnabled,
		"data_export_default_time":      dataExportDefaultTime,
		"default_collapse_sidebar":      defaultCollapseSidebar,
		"mj_notify_enabled":             mjNotifyEnabled,
		"chats":                         chats,
		"demo_site_enabled":             demoSiteEnabled,
		"self_use_mode_enabled":         selfUseModeEnabled,
		"register_enabled":              registerEnabled,
		"password_login_enabled":        passwordLoginEnabled,
		"password_register_enabled":     passwordRegisterEnabled,
		"default_use_auto_group":        defaultUseAutoGroup,
		// Presentation metadata (colour, badge, icon) for billing groups. The
		// status feed is shared by every page so group badges can use the same
		// palette as the model square without fetching the full pricing list.
		"group_meta": groupMeta,

		"password_login_encryption_enabled": passwordLoginEncryptionEnabled,

		"usd_exchange_rate": usdExchangeRate,
		"price":             price,
		"stripe_unit_price": stripeUnitPrice,

		// 面板启用开关
		"api_info_enabled":      cs.ApiInfoEnabled,
		"uptime_kuma_enabled":   cs.UptimeKumaEnabled,
		"announcements_enabled": cs.AnnouncementsEnabled,
		"faq_enabled":           cs.FAQEnabled,
		// 站点公告弹窗：站点与品牌 -> 系统公告
		"notice_popup_enabled": noticePopupEnabled,

		// 模块管理配置
		"HeaderNavModules":    headerNavModules,
		"SidebarModulesAdmin": sidebarModulesAdmin,

		"oidc_enabled":                oidcEnabled,
		"oidc_client_id":              oidcClientID,
		"oidc_authorization_endpoint": oidcAuthorizationEndpoint,
		"oidc_display_name":           oidcDisplayName,
		"passkey_login":               passkeySetting.Enabled,
		"passkey_display_name":        passkeySetting.RPDisplayName,
		"passkey_rp_id":               passkeySetting.EffectiveRPID(),
		"passkey_rp_ids":              passkeySetting.RelyingPartyIDs(),
		"passkey_allow_insecure":      passkeySetting.AllowInsecureOrigin,
		"passkey_user_verification":   passkeySetting.UserVerification,
		"passkey_attachment":          passkeySetting.AttachmentPreference,
		"setup":                       setup,
		"user_agreement_enabled":      userAgreementEnabled,
		"privacy_policy_enabled":      privacyPolicyEnabled,
		"checkin_enabled":             checkinEnabled,
		"log_export_enabled":          logExportEnabled,
		"log_max_range_days":          logMaxRangeDays,
		"quota_remind_enabled":        quotaRemindEnabled,
		"quota_remind_threshold":      quotaRemindThreshold,
	}

	// 根据启用状态注入可选内容
	if cs.ApiInfoEnabled {
		data["api_info"] = apiInfo
	}
	if cs.AnnouncementsEnabled {
		data["announcements"] = announcements
	}
	if cs.FAQEnabled {
		data["faq"] = faq
	}

	// Add enabled custom OAuth providers
	if len(providersInfo) > 0 {
		data["custom_oauth_providers"] = providersInfo
	}

	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"message": "",
		"data":    data,
	})
	return
}

func GetNotice(c *gin.Context) {
	common.OptionMapRWMutex.RLock()
	notice := common.OptionMap["Notice"]
	common.OptionMapRWMutex.RUnlock()
	serveRevalidatedJSON(c, notice)
}

func GetAbout(c *gin.Context) {
	common.OptionMapRWMutex.RLock()
	about := common.OptionMap["About"]
	common.OptionMapRWMutex.RUnlock()
	serveRevalidatedJSON(c, about)
}

func GetUserAgreement(c *gin.Context) {
	serveRevalidatedJSON(c, system_setting.GetLegalSettings().UserAgreement)
}

func GetPrivacyPolicy(c *gin.Context) {
	serveRevalidatedJSON(c, system_setting.GetLegalSettings().PrivacyPolicy)
}

func GetMidjourney(c *gin.Context) {
	common.OptionMapRWMutex.RLock()
	midjourney := common.OptionMap["Midjourney"]
	common.OptionMapRWMutex.RUnlock()
	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"message": "",
		"data":    midjourney,
	})
	return
}

func GetHomePageContent(c *gin.Context) {
	common.OptionMapRWMutex.RLock()
	homePageContent := common.OptionMap["HomePageContent"]
	common.OptionMapRWMutex.RUnlock()
	serveRevalidatedJSON(c, homePageContent)
}

// Limit anonymous email work independently of the per-IP request limits.
const maxAccountEmails = 32

var accountEmailSlots = semaphore.NewWeighted(maxAccountEmails)

// WaitForAccountEmails drains accepted work after HTTP shutdown, before the DB closes.
func WaitForAccountEmails(ctx context.Context) error {
	if err := accountEmailSlots.Acquire(ctx, maxAccountEmails); err != nil {
		return err
	}
	accountEmailSlots.Release(maxAccountEmails)
	return nil
}

// Keep both the account lookup and provider latency out of the HTTP response.
// Never pass a pooled Gin context or the original request to the worker.
func dispatchAccountEmail(c *gin.Context, email string, deliver func(email, lang, requestID string)) {
	lang, requestID := i18n.StatedLang(c), c.GetString(common.RequestIdKey)
	if !accountEmailSlots.TryAcquire(1) {
		common.ApiErrorStatus(c, http.StatusServiceUnavailable, common.NewMessage("Please try again later."))
		return
	}
	go func() {
		defer accountEmailSlots.Release(1)
		defer func() {
			if recover() != nil {
				common.SysError(common.LogText("Account email worker panicked (request %s)", requestID))
			}
		}()
		deliver(email, lang, requestID)
	}()
	c.JSON(http.StatusOK, gin.H{"success": true, "message": ""})
}

func SendEmailVerification(c *gin.Context) {
	requireEmail, err := passwordRegistrationPolicy()
	if err != nil {
		common.ApiError(c, err)
		return
	}
	if !requireEmail {
		common.ApiErrorT(c, "Email verification for registration is disabled")
		return
	}
	email, err := service.ValidateAccountEmail(c.Query("email"))
	if err != nil {
		writeSecurityOperationError(c, err)
		return
	}
	dispatchAccountEmail(c, email, deliverRegistrationEmail)
}

func deliverRegistrationEmail(email, lang, requestID string) {
	count, err := model.CountUsersByEmail(email)
	if err != nil {
		common.SysError(common.LogText("Registration email lookup failed (request %s)", requestID))
		return
	}
	if count > 0 {
		return
	}
	// Registration may have closed while the lookup was in flight.
	if requireEmail, err := passwordRegistrationPolicy(); err != nil || !requireEmail {
		return
	}
	common.OptionMapRWMutex.RLock()
	systemName := map[string]any{"SystemName": common.SystemName}
	common.OptionMapRWMutex.RUnlock()
	code := common.GenerateVerificationCode(6)
	subject := i18n.Translate(lang, i18n.MsgEmailVerificationSubject, systemName)
	content := fmt.Sprintf("<p>%s</p><p>%s</p><p>%s</p>",
		i18n.Translate(lang, i18n.MsgEmailVerificationGreeting, systemName),
		i18n.Translate(lang, i18n.MsgEmailVerificationCode, map[string]any{"Code": code}),
		i18n.Translate(lang, i18n.MsgEmailVerificationValidity, map[string]any{"Minutes": common.VerificationValidMinutes}))
	common.RegisterVerificationCodeWithKey(email, code, common.EmailVerificationPurpose)
	if err := common.SendEmail(subject, email, content); err != nil {
		// A later delivery may already have replaced this code.
		common.ConsumeCodeWithKey(email, code, common.EmailVerificationPurpose)
		common.SysError(common.LogText("Registration email delivery failed (request %s, error %T)", requestID, err))
	}
}

func SendPasswordResetEmail(c *gin.Context) {
	if !requirePasswordLogin(c) {
		return
	}
	email := model.NormalizeEmail(c.Query("email"))
	if err := common.Validate.Var(email, "required,email"); err != nil {
		common.ApiErrorT(c, "Invalid parameters")
		return
	}
	dispatchAccountEmail(c, email, deliverPasswordResetEmail)
}

func deliverPasswordResetEmail(email, lang, requestID string) {
	user, err := model.GetUniqueUserByEmail(email)
	if err != nil {
		if !errors.Is(err, model.ErrEmailNotFound) {
			common.SysError(common.LogText("Password reset email lookup failed (request %s)", requestID))
		}
		return
	}
	storedEmail := model.NormalizeEmail(user.Email)
	if storedEmail == "" || storedEmail != email {
		return
	}
	common.OptionMapRWMutex.RLock()
	enabled, serverAddress := common.PasswordLoginEnabled, system_setting.ServerAddress
	systemName := map[string]any{"SystemName": common.SystemName}
	common.OptionMapRWMutex.RUnlock()
	if !enabled {
		return
	}
	if preferred := user.GetSetting().Language; preferred != "" {
		lang = preferred
	}
	code := common.GenerateVerificationCode(0)
	link := fmt.Sprintf("%s/user/reset?email=%s&token=%s", serverAddress, url.QueryEscape(storedEmail), url.QueryEscape(code))
	linkParams := map[string]any{"Link": link}
	subject := i18n.Translate(lang, i18n.MsgEmailPasswordResetSubject, systemName)
	content := fmt.Sprintf("<p>%s</p><p>%s</p><p>%s </p><p>%s</p>",
		i18n.Translate(lang, i18n.MsgEmailPasswordResetGreeting, systemName),
		i18n.Translate(lang, i18n.MsgEmailPasswordResetLink, linkParams),
		i18n.Translate(lang, i18n.MsgEmailPasswordResetLinkFallback, linkParams),
		i18n.Translate(lang, i18n.MsgEmailPasswordResetValidity, map[string]any{"Minutes": common.VerificationValidMinutes}))
	// Keep the mailbox spelling on file for delivery, including legacy mixed-case local parts.
	common.RegisterVerificationCodeWithKey(storedEmail, code, common.PasswordResetPurpose)
	if err := common.SendEmail(subject, strings.TrimSpace(user.Email), content); err != nil {
		common.ConsumeCodeWithKey(storedEmail, code, common.PasswordResetPurpose)
		common.SysError(common.LogText("Password reset email delivery failed (request %s, error %T)", requestID, err))
	}
}

type PasswordResetRequest struct {
	Email string `json:"email"`
	Token string `json:"token"`
}

func ResetPassword(c *gin.Context) {
	if !requirePasswordLogin(c) {
		return
	}
	var req PasswordResetRequest
	err := common.DecodeJson(c.Request.Body, &req)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	req.Email = model.NormalizeEmail(req.Email)
	if req.Email == "" || req.Token == "" {
		common.ApiErrorT(c, "Invalid parameters")
		return
	}
	if !common.ConsumeCodeWithKey(req.Email, req.Token, common.PasswordResetPurpose) {
		common.ApiErrorT(c, "Password reset link is invalid or has expired")
		return
	}
	password := common.GenerateVerificationCode(12)
	err = model.ResetUserPasswordByEmail(req.Email, password)
	if err != nil {
		if errors.Is(err, model.ErrEmailNotFound) || errors.Is(err, model.ErrEmailAmbiguous) {
			common.ApiErrorT(c, "Password reset link is invalid or has expired")
			return
		}
		common.ApiError(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"message": "",
		"data":    password,
	})
	return
}
