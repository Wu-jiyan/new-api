import { describe, expect, it } from 'vitest'

import {
  buildVendorSections,
  decodeCollectionFilter,
  decodeVendorFilter,
  encodeCollectionFilter,
  encodeVendorFilter,
  fromUrlVendor,
  GROUP_VENDOR_ALL,
  groupMatchesVendorFilter,
  isCollectionFilter,
  isVendorFilter,
  toUrlVendor,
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

  it('decodes a bundle name for display without treating a vendor as a bundle', () => {
    expect(decodeCollectionFilter(encodeCollectionFilter('国模'))).toBe('国模')
    expect(decodeCollectionFilter(encodeVendorFilter('GLM'))).toBeNull()
    expect(decodeCollectionFilter(GROUP_VENDOR_ALL)).toBeNull()
  })

  it('stores a bare name in the URL instead of an internal encoding', () => {
    // The address bar must read `vendor=Gemini`, never `vendor=vendor%3AGemini`.
    expect(toUrlVendor(encodeVendorFilter('Gemini'))).toBe('Gemini')
    expect(toUrlVendor(encodeCollectionFilter('国模'))).toBe('国模')
    expect(toUrlVendor(GROUP_VENDOR_ALL)).toBeUndefined()

    expect(fromUrlVendor('Gemini', BOUNDED_COLLECTIONS)).toBe(
      encodeVendorFilter('Gemini')
    )
    expect(fromUrlVendor('国模', BOUNDED_COLLECTIONS)).toBe(
      encodeCollectionFilter('国模')
    )
    expect(fromUrlVendor(undefined, BOUNDED_COLLECTIONS)).toBe(GROUP_VENDOR_ALL)
  })

  it('reads a URL name as a bundle when a bundle owns it', () => {
    // A bundle name wins over a same-named vendor, which is what makes 国模
    // selectable from a plain link.
    expect(fromUrlVendor('国模', { 国模: ['DeepSeek'] })).toBe(
      encodeCollectionFilter('国模')
    )
  })

  it('maps the "all" sentinel back to the unfiltered value', () => {
    // The sidebar and the URL both spell "no vendor filter" as `all`. Encoding
    // it as a vendor produced `vendor:all`, which matches no vendor, so every
    // group card disappeared and only the "all groups" button remained.
    expect(fromUrlVendor('all', BOUNDED_COLLECTIONS)).toBe(GROUP_VENDOR_ALL)
    expect(fromUrlVendor(' all ', BOUNDED_COLLECTIONS)).toBe(GROUP_VENDOR_ALL)
    expect(fromUrlVendor('', BOUNDED_COLLECTIONS)).toBe(GROUP_VENDOR_ALL)
  })

  it('keeps every group when the vendor scope is the unfiltered value', () => {
    expect(
      groupMatchesVendorFilter(
        ['DeepSeek'],
        GROUP_VENDOR_ALL,
        BOUNDED_COLLECTIONS
      )
    ).toBe(true)
    expect(
      groupMatchesVendorFilter(undefined, GROUP_VENDOR_ALL, BOUNDED_COLLECTIONS)
    ).toBe(true)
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
