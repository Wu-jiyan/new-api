package setting

import (
	"slices"
	"sync"

	"github.com/QuantumNous/new-api/common"
)

// GroupVendorCollections names a set of model vendors that are sold as one
// bundle, so the console can offer a single entry (for example 国模) that
// expands into the vendors it covers.
//
// A billing group belongs to a collection when every vendor it serves is a
// member of that collection: a bundle entry must not list a group that also
// sells a vendor outside the bundle.
var defaultGroupVendorCollections = map[string][]string{
	"国模": {"DeepSeek", "GLM", "Kimi", "MiniMax", "Qwen", "Doubao", "Hunyuan", "StepFun", "XiaomiMiMo"},
}

var groupVendorCollections = map[string][]string{}
var groupVendorCollectionsMutex sync.RWMutex

func GetGroupVendorCollectionsCopy() map[string][]string {
	groupVendorCollectionsMutex.RLock()
	defer groupVendorCollectionsMutex.RUnlock()

	result := make(map[string][]string, len(groupVendorCollections))
	for name, vendors := range groupVendorCollections {
		result[name] = slices.Clone(vendors)
	}
	return result
}

func GroupVendorCollections2JSONString() string {
	groupVendorCollectionsMutex.RLock()
	defer groupVendorCollectionsMutex.RUnlock()

	data, err := common.Marshal(groupVendorCollections)
	if err != nil {
		common.SysLog(common.LogText("error marshalling group vendor collections: %s", err.Error()))
		return "{}"
	}
	return string(data)
}

func UpdateGroupVendorCollectionsByJSONString(jsonStr string) error {
	parsed := make(map[string][]string)
	if err := common.UnmarshalJsonStr(jsonStr, &parsed); err != nil {
		return err
	}
	groupVendorCollectionsMutex.Lock()
	defer groupVendorCollectionsMutex.Unlock()
	groupVendorCollections = parsed
	return nil
}

// A fresh installation ships a working bundle without an administrator edit;
// a stored option replaces this default when options are loaded.
func init() {
	for name, vendors := range defaultGroupVendorCollections {
		groupVendorCollections[name] = slices.Clone(vendors)
	}
}
