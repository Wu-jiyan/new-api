package controller

import (
	"net/http"
	"slices"
	"strconv"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service"

	"github.com/gin-gonic/gin"
)

// ratingThresholdsResponse 每个评分维度各自的分档比例。
func ratingThresholdsResponse() map[model.RatingDimension]model.RatingPercentiles {
	out := make(map[model.RatingDimension]model.RatingPercentiles, len(model.RatingDimensions))
	for _, dim := range model.RatingDimensions {
		out[dim] = model.RatingPercentilesFor(dim)
	}
	return out
}

func aaRatingSyncResponse() gin.H {
	lastSync, syncCount, keyConfigured, lastError := service.AARatingSyncStatus()
	return gin.H{
		"last_sync_at":  lastSync,
		"last_sync_num": syncCount,
		"api_key_set":   keyConfigured,
		"last_error":    lastError,
	}
}

// AdminListModelRatings 模型分级列表。只返回能在模型广场展示的模型
// （由启用渠道提供且未被元信息禁用），keyword 可搜模型名，rating 可筛选 DeepSWE 档位。
func AdminListModelRatings(c *gin.Context) {
	keyword := c.Query("keyword")
	rating := c.Query("rating")
	pageStr := c.DefaultQuery("page", "1")
	pageSizeStr := c.DefaultQuery("page_size", "20")
	page, _ := strconv.Atoi(pageStr)
	pageSize, _ := strconv.Atoi(pageSizeStr)
	if page < 1 {
		page = 1
	}
	if pageSize < 1 || pageSize > 100 {
		pageSize = 20
	}
	// 先按模型广场口径过滤再分页：是否可见取决于实时渠道与元信息规则，无法下推到
	// SQL，因此取出候选集过滤后按页切片，与模型管理页按广场状态筛选的做法一致。
	candidates, _, err := model.SearchModels(keyword, "", "", "", 0, -1)
	if err != nil {
		c.JSON(http.StatusOK, gin.H{"success": false, "message": err.Error()})
		return
	}
	visible, err := model.FilterSquareVisibleModels(candidates)
	if err != nil {
		c.JSON(http.StatusOK, gin.H{"success": false, "message": err.Error()})
		return
	}
	if rating != "" {
		filtered := visible[:0]
		for _, m := range visible {
			if m.Rating == rating {
				filtered = append(filtered, m)
			}
		}
		visible = filtered
	}
	total := int64(len(visible))
	models := visible
	if start := (page - 1) * pageSize; start < len(visible) {
		models = visible[start:min(start+pageSize, len(visible))]
	}
	lastSync, syncCount := service.GetGachaRatingSyncStatus()
	// AA 档位不入库，按该维度名次实时推导；管理端要看到它就必须在这里算一次。
	// 名次的分母是全部已评 AA 分数的可见模型，与模型广场的算法一致。
	aaScores := make(map[string]float64, len(visible))
	aaVariantOf := make(map[string]string)
	for _, m := range visible {
		if m.AAIntelligenceScore > 0 {
			aaScores[m.ModelName] = m.AAIntelligenceScore
		}
		if parent := strings.TrimSpace(m.VariantOf); parent != "" {
			aaVariantOf[m.ModelName] = parent
		}
	}
	aaGrades := model.VariantAwareScoreGrades(aaScores, aaVariantOf, model.RatingPercentilesFor(model.RatingDimensionAAIntelligence))
	type ratingRow struct {
		*model.Model
		AAIntelligenceRating string `json:"aa_intelligence_rating,omitempty"`
	}
	rows := make([]ratingRow, 0, len(models))
	for _, m := range models {
		rows = append(rows, ratingRow{Model: m, AAIntelligenceRating: aaGrades[m.ModelName]})
	}
	c.JSON(http.StatusOK, gin.H{
		"success":    true,
		"data":       rows,
		"total":      total,
		"thresholds": ratingThresholdsResponse(),
		"deepswe": gin.H{
			"last_sync_at":  lastSync,
			"last_sync_num": syncCount,
		},
		"aa": aaRatingSyncResponse(),
	})
}

type aaEloBoardRow struct {
	Id        int     `json:"id"`
	ModelName string  `json:"model_name"`
	Elo       float64 `json:"elo"`
	CI95      float64 `json:"ci_95"`
	Rating    string  `json:"rating,omitempty"`
}

type aaEloBoardResponse struct {
	Dimension string          `json:"dimension"`
	Rows      []aaEloBoardRow `json:"rows"`
}

// AdminListModelAAEloRatings 返回 AA 图片/视频 Arena Elo 榜单在站内的投影。
// 只包含能在模型广场展示且命中榜单的模型；每个维度单独排名，档位与
// /api/pricing 一致，由完整原榜及 variant_of 家族关系实时计算。分数来自
// AA 快照，不支持在管理端手工修改，同步 AA 时统一更新。
func AdminListModelAAEloRatings(c *gin.Context) {
	keyword := c.Query("keyword")
	// 与模型广场一样按具体模型名枚举：规则型元信息可能覆盖多个渠道模型，
	// 只有搜索元信息行会漏掉这些具体名；SearchModelsWithChannels 会把已配置
	// 但没有精确元信息行的具体名补成临时行，随后再按广场可见性过滤。
	candidates, _, err := model.SearchModelsWithChannels(keyword, "", "", "", 0, -1)
	if err != nil {
		c.JSON(http.StatusOK, gin.H{"success": false, "message": err.Error()})
		return
	}
	visible, err := model.FilterSquareVisibleModels(candidates)
	if err != nil {
		c.JSON(http.StatusOK, gin.H{"success": false, "message": err.Error()})
		return
	}
	names := make([]string, 0, len(visible))
	for _, m := range visible {
		names = append(names, m.ModelName)
	}
	scoresByModel, err := model.AAEloScoresForModels(names)
	if err != nil {
		c.JSON(http.StatusOK, gin.H{"success": false, "message": err.Error()})
		return
	}
	rowsByDimension := make(map[string][]aaEloBoardRow, len(model.AAEloDimensions))
	ratedModels := 0
	for _, m := range visible {
		hasScore := false
		for _, dimension := range model.AAEloDimensions {
			score, ok := scoresByModel[m.ModelName][dimension]
			if !ok || score.Elo <= 0 {
				continue
			}
			rowsByDimension[dimension] = append(rowsByDimension[dimension], aaEloBoardRow{
				Id:        m.Id,
				ModelName: m.ModelName,
				Elo:       score.Elo,
				CI95:      score.CI95,
				Rating:    score.Rating,
			})
			hasScore = true
		}
		if hasScore {
			ratedModels++
		}
	}
	boards := make([]aaEloBoardResponse, 0, len(model.AAEloDimensions))
	for _, dimension := range model.AAEloDimensions {
		rows := rowsByDimension[dimension]
		if rows == nil {
			rows = []aaEloBoardRow{}
		}
		slices.SortStableFunc(rows, func(a, b aaEloBoardRow) int {
			switch {
			case a.Elo > b.Elo:
				return -1
			case a.Elo < b.Elo:
				return 1
			case a.ModelName < b.ModelName:
				return -1
			case a.ModelName > b.ModelName:
				return 1
			default:
				return 0
			}
		})
		boards = append(boards, aaEloBoardResponse{Dimension: dimension, Rows: rows})
	}
	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"data":    boards,
		"total":   ratedModels,
		"aa":      aaRatingSyncResponse(),
	})
}

// AdminSetModelRating 手动设置 DeepSWE 维度分数。档位由分数按当前阈值自动推导，
// 不可直接编辑。rating_score > 0：档位 = 分数映射结果，来源记为 manual，
// DeepSWE 同步跳过；rating_score <= 0：清空分级，后续可被同步重新覆盖。
func AdminSetModelRating(c *gin.Context) {
	id, err := strconv.Atoi(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusOK, gin.H{"success": false, "message": "invalid id"})
		return
	}
	var req struct {
		RatingScore float64 `json:"rating_score"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusOK, gin.H{"success": false, "message": err.Error()})
		return
	}
	if req.RatingScore < 0 || req.RatingScore > 100 {
		c.JSON(http.StatusOK, gin.H{"success": false, "message": "分数必须在 0-100 之间"})
		return
	}
	if req.RatingScore <= 0 {
		if _, err := model.ResetGachaRatings([]int{id}); err != nil {
			c.JSON(http.StatusOK, gin.H{"success": false, "message": err.Error()})
			return
		}
		model.RefreshPricing()
		c.JSON(http.StatusOK, gin.H{"success": true, "data": gin.H{
			"id": id, "rating": "", "rating_score": float64(0), "rating_source": "",
		}})
		return
	}
	// 先写分数与来源，档位由全体名次统一重算，单个模型不再按绝对分数定档。
	if err := model.UpdateModelRating(id, "", req.RatingScore, "manual"); err != nil {
		c.JSON(http.StatusOK, gin.H{"success": false, "message": err.Error()})
		return
	}
	if _, err := model.RetierModelRatingsByPercentile(); err != nil {
		c.JSON(http.StatusOK, gin.H{"success": false, "message": err.Error()})
		return
	}
	var stored model.Model
	rating := ""
	if err := model.DB.Select("rating").First(&stored, id).Error; err == nil {
		rating = stored.Rating
	}
	model.RefreshPricing()
	c.JSON(http.StatusOK, gin.H{"success": true, "data": gin.H{
		"id": id, "rating": rating, "rating_score": req.RatingScore, "rating_source": "manual",
	}})
}

// AdminSetModelAAScores 手动设置 AA 综合指数。0 表示清空该模型的 AA 评分
// （清空后可被同步重新覆盖），否则来源记为 manual，后续同步不再覆盖。
func AdminSetModelAAScores(c *gin.Context) {
	id, err := strconv.Atoi(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusOK, gin.H{"success": false, "message": "invalid id"})
		return
	}
	var req struct {
		AAIntelligenceScore float64 `json:"aa_intelligence_score"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusOK, gin.H{"success": false, "message": err.Error()})
		return
	}
	if req.AAIntelligenceScore < 0 || req.AAIntelligenceScore > 100 {
		c.JSON(http.StatusOK, gin.H{"success": false, "message": "aa_intelligence_score 必须在 0-100 之间"})
		return
	}
	cleared := req.AAIntelligenceScore == 0
	if cleared {
		_, err = model.ResetModelAAScores([]int{id})
	} else {
		err = model.UpdateModelAAScores(id, req.AAIntelligenceScore)
	}
	if err != nil {
		c.JSON(http.StatusOK, gin.H{"success": false, "message": err.Error()})
		return
	}
	model.RefreshPricing()
	source := "manual"
	if cleared {
		source = ""
	}
	c.JSON(http.StatusOK, gin.H{"success": true, "data": gin.H{
		"id":                    id,
		"aa_intelligence_score": req.AAIntelligenceScore,
		"aa_source":             source,
	}})
}

// AdminBatchResetModelRatings 批量清空模型分级（DeepSWE 与 AA 两套分数一起清空）。
func AdminBatchResetModelRatings(c *gin.Context) {
	var req struct {
		Ids []int `json:"ids"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusOK, gin.H{"success": false, "message": err.Error()})
		return
	}
	n, err := model.ResetGachaRatings(req.Ids)
	if err != nil {
		c.JSON(http.StatusOK, gin.H{"success": false, "message": err.Error()})
		return
	}
	aa, err := model.ResetModelAAScores(req.Ids)
	if err != nil {
		c.JSON(http.StatusOK, gin.H{"success": false, "message": err.Error()})
		return
	}
	model.RefreshPricing()
	c.JSON(http.StatusOK, gin.H{"success": true, "data": gin.H{"deepswe": n, "aa": aa}})
}

// AdminSyncModelRatings 手动触发 DeepSWE 同步，返回同步详情。
func AdminSyncModelRatings(c *gin.Context) {
	res, err := service.SyncDeepSweRatingsNow()
	if err != nil {
		c.JSON(http.StatusOK, gin.H{"success": false, "message": err.Error()})
		return
	}
	model.RefreshPricing()
	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"data":    res,
		"message": "同步完成，更新 " + strconv.Itoa(res.Updated) + " 个模型",
	})
}

// AdminSyncAARatings 手动触发 Artificial Analysis 同步，返回同步详情。
func AdminSyncAARatings(c *gin.Context) {
	res, err := service.SyncAARatingsNow()
	if err != nil {
		c.JSON(http.StatusOK, gin.H{"success": false, "message": err.Error()})
		return
	}
	model.RefreshPricing()
	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"data":    res,
		"message": "同步完成，更新 " + strconv.Itoa(res.Updated) + " 个模型",
	})
}

// AdminUpdateModelRatingThresholds 更新单个维度的档位阈值。DeepSWE 维度变化后按新阈值
// 重算已存分数的模型档位（抽卡依赖该列）；AA 档位不入库，阈值改动即时生效。
func AdminUpdateModelRatingThresholds(c *gin.Context) {
	var req struct {
		Dimension model.RatingDimension `json:"dimension" binding:"required"`
		EX        float64               `json:"ex"`
		SSS       float64               `json:"sss"`
		SS        float64               `json:"ss"`
		S         float64               `json:"s"`
		A         float64               `json:"a"`
		B         float64               `json:"b"`
		C         float64               `json:"c"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusOK, gin.H{"success": false, "message": err.Error()})
		return
	}
	if !slices.Contains(model.RatingDimensions, req.Dimension) {
		c.JSON(http.StatusOK, gin.H{"success": false, "message": "未知评分维度"})
		return
	}
	next := model.RatingPercentiles{EX: req.EX, SSS: req.SSS, SS: req.SS, S: req.S, A: req.A, B: req.B, C: req.C}
	if !next.Valid() {
		c.JSON(http.StatusOK, gin.H{"success": false, "message": "分档比例必须严格递增且落在 0-100 之间"})
		return
	}
	if err := model.SetModelRatingPercentiles(map[model.RatingDimension]model.RatingPercentiles{req.Dimension: next}); err != nil {
		c.JSON(http.StatusOK, gin.H{"success": false, "message": err.Error()})
		return
	}
	var retiered int64
	if req.Dimension == model.RatingDimensionDeepSwe {
		n, err := model.RetierModelRatingsByPercentile()
		if err != nil {
			c.JSON(http.StatusOK, gin.H{"success": false, "message": err.Error()})
			return
		}
		retiered = n
	}
	model.RefreshPricing()
	c.JSON(http.StatusOK, gin.H{"success": true, "data": gin.H{"retiered": retiered}})
}

// AdminUpdateAASettings 保存 Artificial Analysis API Key。key 只保存在服务端，
// 不回传给前端（仅返回是否已配置）；传空字符串表示清除配置。
func AdminUpdateAASettings(c *gin.Context) {
	var req struct {
		APIKey string `json:"api_key"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusOK, gin.H{"success": false, "message": err.Error()})
		return
	}
	key := strings.TrimSpace(req.APIKey)
	if err := model.UpdateOption(common.OptionKeyAAApiKey, key); err != nil {
		c.JSON(http.StatusOK, gin.H{"success": false, "message": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"success": true, "data": gin.H{"api_key_set": key != ""}})
}

// AdminGetModelSquareDefaults 返回模型广场当前的默认排序、默认评分维度与筛选侧栏配置。
func AdminGetModelSquareDefaults(c *gin.Context) {
	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"data":    model.GetModelSquareDefaults(),
		"sorts":   model.ModelSquareSortKeys,
		"filter":  model.GetModelSquareFilter(),
	})
}

// AdminUpdateModelSquareDefaults 保存模型广场的默认排序、默认评分维度与筛选侧栏配置。
// 非法取值会被后端拒绝，避免把无效值写进配置后前端静默回退。
func AdminUpdateModelSquareDefaults(c *gin.Context) {
	var req struct {
		Sort      string                `json:"sort" binding:"required"`
		Dimension model.RatingDimension `json:"dimension" binding:"required"`
		// 筛选侧栏配置可选：不传时只更新排序与维度，保持既有调用方的语义。
		Filter *model.ModelSquareFilter `json:"filter"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusOK, gin.H{"success": false, "message": err.Error()})
		return
	}
	next := model.ModelSquareDefaults{Sort: req.Sort, Dimension: req.Dimension}
	if err := model.SetModelSquareDefaults(next); err != nil {
		c.JSON(http.StatusOK, gin.H{"success": false, "message": err.Error()})
		return
	}
	if req.Filter != nil {
		if err := model.SetModelSquareFilter(*req.Filter); err != nil {
			c.JSON(http.StatusOK, gin.H{"success": false, "message": err.Error()})
			return
		}
	}
	c.JSON(http.StatusOK, gin.H{"success": true, "data": next, "filter": model.GetModelSquareFilter()})
}
