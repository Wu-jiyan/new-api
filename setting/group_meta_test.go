package setting

import (
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestGroupMetaRoundTripKeepsConfiguredFields(t *testing.T) {
	original := GroupMeta2JSONString()
	t.Cleanup(func() {
		require.NoError(t, UpdateGroupMetaByJSONString(original))
	})

	require.NoError(t, UpdateGroupMetaByJSONString(`{"国模稳定 #1":{"color":"emerald","badge":"High cache","icon":"OpenAI.Color"}}`))

	meta := GetGroupMeta("国模稳定 #1")
	assert.Equal(t, "emerald", meta.Color)
	assert.Equal(t, "High cache", meta.Badge)
	assert.Equal(t, "OpenAI.Color", meta.Icon)

	// A group the administrator never configured must not inherit another
	// group's presentation.
	assert.Equal(t, GroupMeta{}, GetGroupMeta("stable-b"))
}

func TestUpdateGroupMetaRejectsInvalidJSONWithoutChangingState(t *testing.T) {
	original := GroupMeta2JSONString()
	t.Cleanup(func() {
		require.NoError(t, UpdateGroupMetaByJSONString(original))
	})

	require.NoError(t, UpdateGroupMetaByJSONString(`{"stable-a":{"badge":"fastest"}}`))

	assert.Error(t, UpdateGroupMetaByJSONString(`{"stable-a":{"badge":"fastest"`))
	assert.Equal(t, "fastest", GetGroupMeta("stable-a").Badge)
}

func TestGroupVendorCollectionsRoundTripIsolatesCallers(t *testing.T) {
	original := GroupVendorCollections2JSONString()
	t.Cleanup(func() {
		require.NoError(t, UpdateGroupVendorCollectionsByJSONString(original))
	})

	require.NoError(t, UpdateGroupVendorCollectionsByJSONString(`{"国模":["DeepSeek","GLM"]}`))

	collections := GetGroupVendorCollectionsCopy()
	assert.Equal(t, []string{"DeepSeek", "GLM"}, collections["国模"])

	// The console may sort or filter the slice it received; that must not
	// reorder the stored collection for the next request.
	collections["国模"][0] = "mutated"
	assert.Equal(t, []string{"DeepSeek", "GLM"}, GetGroupVendorCollectionsCopy()["国模"])
}
