/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/
import { describe, expect, it } from 'vitest'

import { filterByVendor } from '../lib/filters'
import type { PricingModel } from '../types'

const COLLECTIONS = {
  国模: ['DeepSeek', 'GLM', 'Kimi'],
}

function model(name: string, vendor: string, tags = '文本'): PricingModel {
  return {
    id: 1,
    model_name: name,
    quota_type: 0,
    model_ratio: 1,
    completion_ratio: 1,
    tags,
    vendor_name: vendor,
    enable_groups: ['国模稳定 #1'],
  } as PricingModel
}

const MODELS = [
  model('deepseek-v4-flash', 'DeepSeek'),
  model('glm-5', 'GLM'),
  model('kimi-k3', 'Kimi'),
  model('gpt-6', 'GPT'),
  model('claude-opus-5', 'Claude'),
]

describe('vendor filter resolves a plain bundle name', () => {
  it('returns the bundle members for a bare bundle name from a shared link', () => {
    // The URL stores `vendor=国模`; before resolution this matched no model at
    // all because no model has 国模 as its vendor_name.
    const result = filterByVendor(MODELS, '国模', COLLECTIONS)

    expect(result.map((m) => m.model_name)).toEqual([
      'deepseek-v4-flash',
      'glm-5',
      'kimi-k3',
    ])
  })

  it('keeps a single vendor selection working', () => {
    expect(
      filterByVendor(MODELS, 'DeepSeek', COLLECTIONS).map((m) => m.model_name)
    ).toEqual(['deepseek-v4-flash'])
  })

  it('also resolves the internal encoded forms', () => {
    expect(
      filterByVendor(MODELS, 'collection:国模', COLLECTIONS).map(
        (m) => m.model_name
      )
    ).toContain('glm-5')
    expect(
      filterByVendor(MODELS, 'vendor:GLM', COLLECTIONS).map((m) => m.model_name)
    ).toEqual(['glm-5'])
  })

  it('does not treat an ordinary vendor name as a bundle', () => {
    expect(filterByVendor(MODELS, 'GPT', COLLECTIONS)).toHaveLength(1)
  })

  it('returns every model when nothing is selected', () => {
    expect(filterByVendor(MODELS, 'all', COLLECTIONS)).toHaveLength(5)
    expect(filterByVendor(MODELS, '', COLLECTIONS)).toHaveLength(5)
  })
})
