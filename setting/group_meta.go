package setting

import (
	"sync"

	"github.com/QuantumNous/new-api/common"
)

// GroupMeta is the presentation metadata of a billing group in the web console:
// its accent colour, a short badge label and an icon name. The user-facing
// description stays in userUsableGroups because it is part of the usable-group
// contract; this structure only adds display metadata on top of it.
//
// Colour is a palette name (see web/src/lib/group-accent.ts) rather than a raw
// value so the console can keep light and dark contrast under its own control.
type GroupMeta struct {
	Color string `json:"color,omitempty"`
	Badge string `json:"badge,omitempty"`
	Icon  string `json:"icon,omitempty"`
}

var groupMeta = map[string]GroupMeta{}
var groupMetaMutex sync.RWMutex

func GetGroupMetaCopy() map[string]GroupMeta {
	groupMetaMutex.RLock()
	defer groupMetaMutex.RUnlock()

	result := make(map[string]GroupMeta, len(groupMeta))
	for name, meta := range groupMeta {
		result[name] = meta
	}
	return result
}

// GetGroupMeta returns the metadata of one group. An unconfigured group yields
// the zero value, which the console renders without colour, badge or icon.
func GetGroupMeta(name string) GroupMeta {
	groupMetaMutex.RLock()
	defer groupMetaMutex.RUnlock()
	return groupMeta[name]
}

func GroupMeta2JSONString() string {
	groupMetaMutex.RLock()
	defer groupMetaMutex.RUnlock()

	data, err := common.Marshal(groupMeta)
	if err != nil {
		common.SysLog(common.LogText("error marshalling group meta: %s", err.Error()))
		return "{}"
	}
	return string(data)
}

func UpdateGroupMetaByJSONString(jsonStr string) error {
	parsed := make(map[string]GroupMeta)
	if err := common.UnmarshalJsonStr(jsonStr, &parsed); err != nil {
		return err
	}
	groupMetaMutex.Lock()
	defer groupMetaMutex.Unlock()
	groupMeta = parsed
	return nil
}
