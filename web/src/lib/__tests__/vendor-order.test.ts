import { describe, expect, it } from 'vitest'

import { isCatchAllVendor, sortVendorNames } from '../vendor-order'

describe('vendor display order', () => {
  it('puts the catch-all bucket last however its name is spelled', () => {
    const sorted = sortVendorNames(['其它', 'Claude', 'DeepSeek', '其他'])

    expect(sorted.slice(0, 2)).toEqual(['Claude', 'DeepSeek'])
    // Both catch-all spellings land after every real provider; the order
    // between the two of them carries no meaning.
    expect(sorted.slice(2).sort()).toEqual(['其他', '其它'].sort())
  })

  it('keeps real providers alphabetical so the row is stable', () => {
    expect(sortVendorNames(['GPT', 'Claude', 'Gemini'])).toEqual([
      'Claude',
      'Gemini',
      'GPT',
    ])
  })

  it('recognises the English catch-all spellings', () => {
    expect(isCatchAllVendor('Other')).toBe(true)
    expect(isCatchAllVendor(' others ')).toBe(true)
    expect(isCatchAllVendor('OpenAI')).toBe(false)
  })

  it('does not mutate the caller array', () => {
    const names = ['其它', 'Claude']
    sortVendorNames(names)
    expect(names).toEqual(['其它', 'Claude'])
  })
})
