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

import { filterGroupsByKind, getGroupVendorsByKind } from '../lib/filters'
import type { PricingModel } from '../types'

function model(
  name: string,
  tags: string,
  groups: string[],
  vendor?: string
): PricingModel {
  return {
    id: 1,
    model_name: name,
    quota_type: 0,
    model_ratio: 1,
    completion_ratio: 1,
    tags,
    enable_groups: groups,
    vendor_name: vendor,
  } as PricingModel
}

const MODELS = [
  model('gpt-text', '文本', ['稳定 GPT Pro', '特惠 GPT 满血']),
  model('gpt-image', '文本,图片', ['1K GPT 生图']),
  model('sora', '视频', ['视频分组']),
  model('tool', '', ['搜索API']),
]
const GROUPS = [
  '稳定 GPT Pro',
  '特惠 GPT 满血',
  '1K GPT 生图',
  '视频分组',
  '搜索API',
]

describe('group cards follow the type tab', () => {
  it('keeps every group while the type tab is all', () => {
    expect(filterGroupsByKind(MODELS, GROUPS, 'all')).toEqual(GROUPS)
  })

  it('hides groups with no model of the selected type', () => {
    // Only gpt-image carries the image tag, so the two groups reachable only
    // through the text model disappear from the strip.
    expect(filterGroupsByKind(MODELS, GROUPS, 'image')).toEqual(['1K GPT 生图'])
  })

  it('keeps only the groups that still offer a video model', () => {
    expect(filterGroupsByKind(MODELS, GROUPS, 'video')).toEqual(['视频分组'])
  })

  it('treats the other tab as everything without a type tag', () => {
    expect(filterGroupsByKind(MODELS, GROUPS, 'other')).toEqual(['搜索API'])
  })
})

describe('group vendor choices follow the type tab', () => {
  const vendorModels = [
    model('qwen-text', '文本', ['国模 官Key'], 'Qwen'),
    model('deepseek-tool', '', ['国模 官Key'], 'DeepSeek'),
    model('glm-text', '文本', ['国模 稳定 #1'], 'GLM'),
    model('gpt-image', '图片', ['GPT 生图 #1'], 'GPT'),
  ]
  const vendorGroups = ['国模 官Key', '国模 稳定 #1', 'GPT 生图 #1', '搜索API']

  it('only lists vendors that have models in the chosen type for each group', () => {
    expect(getGroupVendorsByKind(vendorModels, vendorGroups, 'other')).toEqual({
      '国模 官Key': ['DeepSeek'],
    })
    expect(getGroupVendorsByKind(vendorModels, vendorGroups, 'image')).toEqual({
      'GPT 生图 #1': ['GPT'],
    })
    expect(getGroupVendorsByKind(vendorModels, vendorGroups, 'text')).toEqual({
      '国模 官Key': ['Qwen'],
      '国模 稳定 #1': ['GLM'],
    })
  })

  it('keeps every vendor of a group under the all tab', () => {
    expect(
      getGroupVendorsByKind(vendorModels, vendorGroups, 'all')['国模 官Key']
    ).toEqual(['DeepSeek', 'Qwen'])
  })
})
