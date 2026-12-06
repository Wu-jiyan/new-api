import { describe, expect, it } from 'vitest'

import {
  buildVendorSections,
  decodeVendorFilter,
  encodeCollectionFilter,
  encodeVendorFilter,
  GROUP_VENDOR_ALL,
  groupMatchesVendorFilter,
  isCollectionFilter,
  isVendorFilter,
} from '../group-vendor-filter'

const BOUNDED_COLLECTIONS = { 国模: ['DeepSeek', 'GLM', 'Kimi'] }

describe('group vendor filter', () => {
  it('keeps every group while nothing is selected', () => {
    expect(
      groupMatchesVendorFilter(['GLM'], GROUP_VENDOR_ALL, BOUNDED_COLLECTIONS)
    ).toBe(true)
    expect(groupMatchesVendorFilter(undefined, GROUP_VENDOR_ALL, {})).toBe(true)
  })

  it('matches a group under each vendor it serves', () => {
    const value = encodeVendorFilter('GLM')
    expect(isVendorFilter(value)).toBe(true)
    expect(groupMatchesVendorFilter(['DeepSeek', 'GLM'], value, {})).toBe(true)
    expect(groupMatchesVendorFilter(['Kimi'], value, {})).toBe(false)
  })

  it('lists a bundle group under the bundle but not under a vendor it does not serve', () => {
    const value = encodeCollectionFilter('国模')
    expect(isCollectionFilter(value)).toBe(true)
    expect(
      groupMatchesVendorFilter(['DeepSeek', 'GLM'], value, BOUNDED_COLLECTIONS)
    ).toBe(true)
    expect(
      groupMatchesVendorFilter(['DeepSeek', 'GPT'], value, BOUNDED_COLLECTIONS)
    ).toBe(false)
  })

  it('hides groups with no known vendors once a vendor is selected', () => {
    expect(
      groupMatchesVendorFilter(undefined, encodeVendorFilter('GLM'), {})
    ).toBe(false)
    expect(
      groupMatchesVendorFilter(
        [],
        encodeCollectionFilter('国模'),
        BOUNDED_COLLECTIONS
      )
    ).toBe(false)
  })

  it('treats an unknown bundle as matching nothing', () => {
    expect(
      groupMatchesVendorFilter(['GLM'], encodeCollectionFilter('Missing'), {})
    ).toBe(false)
  })

  it('decodes a single vendor so the model list follows the same scope', () => {
    expect(decodeVendorFilter(encodeVendorFilter('GLM'))).toBe('GLM')
    // A bundle and the unfiltered value have no single provider to scope to.
    expect(decodeVendorFilter(encodeCollectionFilter('国模'))).toBeNull()
    expect(decodeVendorFilter(GROUP_VENDOR_ALL)).toBeNull()
  })

  it('splits bundled and standalone vendors for display', () => {
    const sections = buildVendorSections({
      vendors: ['GLM', 'Gemini', 'Grok', 'DeepSeek'],
      collections: { 国模: ['DeepSeek', 'GLM', 'Kimi'], Gemini: ['Gemini'] },
    })

    expect(sections.collections.map((collection) => collection.name)).toEqual([
      '国模',
      'Gemini',
    ])
    // Kimi has no group on this site, so it must not become an empty chip.
    expect(sections.collections[0].vendors).toEqual(['DeepSeek', 'GLM'])
    expect(sections.standalone).toEqual(['Grok'])
  })
})
