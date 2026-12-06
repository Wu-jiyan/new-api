package controller

import (
	"net/http"

	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service"
	"github.com/QuantumNous/new-api/setting"
	"github.com/QuantumNous/new-api/setting/ratio_setting"

	"github.com/gin-gonic/gin"
)

func GetGroups(c *gin.Context) {
	groupNames := make([]string, 0)
	for groupName := range ratio_setting.GetGroupRatioCopy() {
		groupNames = append(groupNames, groupName)
	}
	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"message": "",
		"data":    groupNames,
	})
}

func GetUserGroups(c *gin.Context) {
	usableGroups := make(map[string]map[string]any)
	userGroup := ""
	// /api/user/groups is public, so anonymous requests have no user id and use the public groups
	if userId := c.GetInt("id"); userId > 0 {
		userGroup, _ = model.GetUserGroup(userId, false)
	}
	userUsableGroups := service.GetUserUsableGroups(userGroup)
	groupVendors := model.GetGroupVendorNames()
	groupMeta := setting.GetGroupMetaCopy()
	for groupName, _ := range ratio_setting.GetGroupRatioCopy() {
		// UserUsableGroups contains the groups that the user can use
		if desc, ok := userUsableGroups[groupName]; ok {
			usableGroups[groupName] = map[string]any{
				"ratio": service.GetUserGroupRatio(userGroup, groupName),
				"desc":  desc,
			}
			// A forced price replaces the ratio as the amount actually charged,
			// so the console must not present the ratio alone as the price.
			if forcedPrice, ok := ratio_setting.GetGroupForcedPrice(groupName); ok {
				usableGroups[groupName]["forced_price"] = forcedPrice
			}
			// Vendors let the console offer the group under each provider it
			// serves without duplicating the group definition.
			if vendors, ok := groupVendors[groupName]; ok && len(vendors) > 0 {
				usableGroups[groupName]["vendors"] = vendors
			}
			if meta, ok := groupMeta[groupName]; ok {
				if meta.Color != "" {
					usableGroups[groupName]["color"] = meta.Color
				}
				if meta.Badge != "" {
					usableGroups[groupName]["badge"] = meta.Badge
				}
				if meta.Icon != "" {
					usableGroups[groupName]["icon"] = meta.Icon
				}
			}
		}
	}
	if _, ok := userUsableGroups["auto"]; ok {
		usableGroups["auto"] = map[string]any{
			"ratio": "auto",
			"desc":  setting.GetUsableGroupDescription("auto"),
		}
	}
	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"message": "",
		"data":    usableGroups,
		// Vendor bundles the console may offer as one expandable entry.
		"vendor_collections": setting.GetGroupVendorCollectionsCopy(),
		"vendor_icons":       model.GetVendorIcons(),
	})
}
