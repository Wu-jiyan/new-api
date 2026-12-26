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

import { FILTER_ALL, SORT_OPTIONS } from '../../constants'
import type { PricingModel } from '../../types'
import {
  filterByGroup,
  filterByModality,
  filterBySearch,
  parseSearchScopes,
  sortModels,
} from '../filters'
import { sortGroups } from '../group-sort'
import { getScoreDimensionsForKind } from '../scores'

function pricingModel(model: Partial<PricingModel>): PricingModel {
  return {
    id: 0,
    model_name: 'model',
    quota_type: 0,
    model_ratio: 1,
    completion_ratio: 1,
    enable_groups: ['default'],
    ...model,
  }
}

describe('sortModels', () => {
  it('orders models with equal scores by model name instead of backend order', () => {
    const models = [
      pricingModel({ model_name: 'zeta', rating_score: 80 }),
      pricingModel({ model_name: 'alpha', rating_score: 80 }),
      pricingModel({ model_name: 'mid', rating_score: 90 }),
    ]

    expect(
      sortModels(models, SORT_OPTIONS.SCORE_HIGH).map((m) => m.model_name)
    ).toEqual(['mid', 'alpha', 'zeta'])
  })

  it('keeps unrated models after rated ones when sorting by score', () => {
    const models = [
      pricingModel({ model_name: 'unrated-b' }),
      pricingModel({ model_name: 'scored', rating_score: 10 }),
      pricingModel({ model_name: 'unrated-a' }),
    ]

    expect(
      sortModels(models, SORT_OPTIONS.SCORE_HIGH).map((m) => m.model_name)
    ).toEqual(['scored', 'unrated-a', 'unrated-b'])
  })

  it('sorts image Elo by the selected board without borrowing another board', () => {
    const models = [
      pricingModel({
        model_name: 'editing-only',
        aa_elo_scores: { aa_image_editing: { elo: 1300, ci_95: 15 } },
      }),
      pricingModel({
        model_name: 'image-b',
        aa_elo_scores: { aa_image_text_to_image: { elo: 1200, ci_95: 12 } },
      }),
      pricingModel({
        model_name: 'image-a',
        aa_elo_scores: {
          aa_image_text_to_image: { elo: 1265, ci_95: 13 },
          aa_image_editing: { elo: 1213, ci_95: 12 },
        },
      }),
      pricingModel({ model_name: 'unscored' }),
    ]
    const names = (list: PricingModel[]) => list.map((m) => m.model_name)

    expect(
      names(
        sortModels(
          models,
          SORT_OPTIONS.SCORE_HIGH,
          'aa_image_text_to_image',
          undefined,
          { allowScoreFallback: false }
        )
      )
    ).toEqual(['image-a', 'image-b', 'editing-only', 'unscored'])
    expect(
      names(
        sortModels(
          models,
          SORT_OPTIONS.SCORE_HIGH,
          'aa_image_editing',
          undefined,
          { allowScoreFallback: false }
        )
      )
    ).toEqual(['editing-only', 'image-a', 'image-b', 'unscored'])
  })

  describe('score fallback', () => {
    // 两个榜单覆盖的模型不同：AA 有分、只有 DeepSWE 分、两者都无。
    const models = [
      pricingModel({ model_name: 'aa-low', aa_intelligence_score: 40 }),
      pricingModel({ model_name: 'aa-high', aa_intelligence_score: 60 }),
      pricingModel({ model_name: 'deepswe-high', rating_score: 90 }),
      pricingModel({ model_name: 'deepswe-low', rating_score: 30 }),
      pricingModel({ model_name: 'unscored-b' }),
      pricingModel({ model_name: 'unscored-a' }),
    ]
    const names = (list: PricingModel[]) => list.map((m) => m.model_name)

    it('continues an AA score sort with the DeepSWE scores of models AA does not cover', () => {
      expect(
        names(sortModels(models, SORT_OPTIONS.SCORE_HIGH, 'aa_intelligence'))
      ).toEqual([
        'aa-high',
        'aa-low',
        'deepswe-high',
        'deepswe-low',
        'unscored-a',
        'unscored-b',
      ])
    })

    it('continues a DeepSWE score sort with the AA scores of models DeepSWE does not cover', () => {
      expect(
        names(sortModels(models, SORT_OPTIONS.SCORE_HIGH, 'deepswe'))
      ).toEqual([
        'deepswe-high',
        'deepswe-low',
        'aa-high',
        'aa-low',
        'unscored-a',
        'unscored-b',
      ])
    })

    it('keeps a model that only has the current dimension score ahead of a higher fallback score', () => {
      const mixed = [
        pricingModel({ model_name: 'fallback-high', rating_score: 99 }),
        pricingModel({ model_name: 'current-low', aa_intelligence_score: 5 }),
      ]

      expect(
        names(sortModels(mixed, SORT_OPTIONS.SCORE_HIGH, 'aa_intelligence'))
      ).toEqual(['current-low', 'fallback-high'])
    })

    it('orders models without any score by name after the fallback group', () => {
      const unscored = [
        pricingModel({ model_name: 'zeta' }),
        pricingModel({ model_name: 'alpha' }),
        pricingModel({ model_name: 'fallback', rating_score: 1 }),
      ]

      expect(
        names(sortModels(unscored, SORT_OPTIONS.SCORE_HIGH, 'aa_intelligence'))
      ).toEqual(['fallback', 'alpha', 'zeta'])
    })

    it('keeps the old name ordering for models without the current dimension score when the fallback is off', () => {
      const mixed = [
        pricingModel({ model_name: 'zeta-deepswe', rating_score: 90 }),
        pricingModel({ model_name: 'alpha-deepswe', rating_score: 10 }),
        pricingModel({ model_name: 'aa-scored', aa_intelligence_score: 1 }),
      ]

      expect(
        names(
          sortModels(
            mixed,
            SORT_OPTIONS.SCORE_HIGH,
            'aa_intelligence',
            undefined,
            {
              allowScoreFallback: false,
            }
          )
        )
      ).toEqual(['aa-scored', 'alpha-deepswe', 'zeta-deepswe'])
    })
  })

  it('orders models with equal prices by model name', () => {
    const models = [
      pricingModel({ model_name: 'b-model', model_ratio: 2 }),
      pricingModel({ model_name: 'a-model', model_ratio: 2 }),
      pricingModel({ model_name: 'c-model', model_ratio: 1 }),
    ]

    expect(
      sortModels(models, SORT_OPTIONS.INPUT_PRICE_LOW).map((m) => m.model_name)
    ).toEqual(['c-model', 'a-model', 'b-model'])
  })
})

describe('score dimensions by model type', () => {
  it('keeps each tab on its own compatible score scales', () => {
    expect(getScoreDimensionsForKind('text')).toEqual([
      'deepswe',
      'aa_intelligence',
    ])
    expect(getScoreDimensionsForKind('all')).toEqual([
      'deepswe',
      'aa_intelligence',
    ])
    expect(getScoreDimensionsForKind('image')).toEqual([
      'aa_image_text_to_image',
      'aa_image_editing',
    ])
    expect(getScoreDimensionsForKind('video')).toEqual([
      'aa_video_text_to_video',
      'aa_video_text_to_video_audio',
      'aa_video_image_to_video',
      'aa_video_image_to_video_audio',
    ])
    expect(getScoreDimensionsForKind('other')).toEqual([])
  })
})

describe('filterByGroup', () => {
  const models = [
    pricingModel({ model_name: 'paid', enable_groups: ['buddy', 'free'] }),
    pricingModel({ model_name: 'free-only', enable_groups: ['free'] }),
  ]

  it('lists only models offered in the Auto Group Chain when no group is selected', () => {
    expect(
      filterByGroup(models, FILTER_ALL, ['buddy']).map((m) => m.model_name)
    ).toEqual(['paid'])
  })

  it('lists a model reachable only outside the chain when that group is selected', () => {
    expect(
      filterByGroup(models, 'free', ['buddy']).map((m) => m.model_name)
    ).toEqual(['paid', 'free-only'])
  })

  it('keeps every model when no Auto Group Chain is configured', () => {
    expect(
      filterByGroup(models, FILTER_ALL, []).map((m) => m.model_name)
    ).toEqual(['paid', 'free-only'])
  })
})

describe('filterBySearch', () => {
  const models = [
    pricingModel({
      model_name: 'text-embedding-3',
      description: 'Retrieval optimised embeddings',
      tags: 'Chat,Rerank',
      vendor_name: 'OpenAI',
    }),
    pricingModel({
      model_name: 'claude-sonnet',
      description: 'Balanced coding model',
      tags: 'Chat',
      vendor_name: 'Anthropic',
    }),
  ]

  it('matches model names only while no other scope is selected', () => {
    expect(filterBySearch(models, 'retrieval')).toEqual([])
    expect(filterBySearch(models, 'claude').map((m) => m.model_name)).toEqual([
      'claude-sonnet',
    ])
  })

  it('matches descriptions only after the description scope is selected', () => {
    expect(
      filterBySearch(models, 'retrieval', ['description']).map(
        (m) => m.model_name
      )
    ).toEqual(['text-embedding-3'])
  })

  it('normalizes the comma separated scope parameter from the URL', () => {
    expect(parseSearchScopes('description, name')).toEqual([
      'name',
      'description',
    ])
    expect(parseSearchScopes('vendor')).toEqual(['vendor'])
    expect(parseSearchScopes('unknown')).toEqual(['name'])
    expect(parseSearchScopes(undefined)).toEqual(['name'])
  })
})

const GROUPS = ['vip', 'default', 'enterprise', 'beta']

describe('sortGroups', () => {
  it('lists chained groups in chain order and pushes the rest to the end by name', () => {
    expect(
      sortGroups(GROUPS, 'auto', { autoGroups: ['enterprise', 'vip'] })
    ).toEqual(['enterprise', 'vip', 'beta', 'default'])
  })

  it('falls back to alphabetical order when there is no auto group chain', () => {
    expect(sortGroups(GROUPS, 'auto', {})).toEqual([
      'beta',
      'default',
      'enterprise',
      'vip',
    ])
    expect(sortGroups(GROUPS, 'auto', { autoGroups: ['default'] })).toEqual([
      'default',
      'beta',
      'enterprise',
      'vip',
    ])
  })

  it('orders by group name', () => {
    expect(sortGroups(GROUPS, 'name', { autoGroups: ['vip'] })).toEqual([
      'beta',
      'default',
      'enterprise',
      'vip',
    ])
  })

  it('orders by group ratio in both directions, breaking ties by name', () => {
    const groupRatios = { vip: 3, default: 1, enterprise: 5, beta: 1 }
    expect(sortGroups(GROUPS, 'ratio-asc', { groupRatios })).toEqual([
      'beta',
      'default',
      'vip',
      'enterprise',
    ])
    expect(sortGroups(GROUPS, 'ratio-desc', { groupRatios })).toEqual([
      'enterprise',
      'vip',
      'beta',
      'default',
    ])
  })

  it('treats a group without a configured ratio as ratio 1', () => {
    expect(
      sortGroups(['a', 'b'], 'ratio-desc', { groupRatios: { a: 2 } })
    ).toEqual(['a', 'b'])
  })
})
describe('filterByModality', () => {
  const cases: PricingModel[] = [
    pricingModel({ model_name: 'text-only', input_modalities: ['text'] }),
    pricingModel({
      model_name: 'vision',
      input_modalities: ['text', 'image'],
      output_modalities: ['text'],
    }),
    pricingModel({ model_name: 'painter', output_modalities: ['image'] }),
    pricingModel({ model_name: 'unknown' }),
  ]
  const names = (models: PricingModel[]) => models.map((m) => m.model_name)

  it('returns every model when no modality is selected', () => {
    expect(filterByModality(cases, 'all')).toHaveLength(cases.length)
  })

  it('matches a modality declared as input', () => {
    expect(names(filterByModality(cases, 'image'))).toEqual([
      'vision',
      'painter',
    ])
  })

  it('matches a modality declared only as output', () => {
    expect(names(filterByModality(cases, 'image'))).toContain('painter')
  })

  it('excludes models that never declare the modality', () => {
    expect(names(filterByModality(cases, 'audio'))).toEqual([])
  })

  it('does not treat a missing modality list as matching everything', () => {
    expect(names(filterByModality(cases, 'text'))).toEqual([
      'text-only',
      'vision',
    ])
  })

  it('matches only the requested direction', () => {
    expect(names(filterByModality(cases, 'image_in'))).toEqual(['vision'])
    expect(names(filterByModality(cases, 'image_out'))).toEqual(['painter'])
  })

  it('separates input from output for a modality declared both ways', () => {
    expect(names(filterByModality(cases, 'text_in'))).toEqual([
      'text-only',
      'vision',
    ])
    expect(names(filterByModality(cases, 'text_out'))).toEqual(['vision'])
  })

  it('keeps the legacy bare value as input-or-output', () => {
    expect(names(filterByModality(cases, 'image'))).toEqual([
      'vision',
      'painter',
    ])
  })

  it('ignores a direction it does not know instead of emptying the list', () => {
    expect(filterByModality(cases, 'image_sideways')).toHaveLength(cases.length)
    expect(filterByModality(cases, 'sideways')).toHaveLength(cases.length)
  })
})

describe('sortModels by context window', () => {
  const models: PricingModel[] = [
    pricingModel({ model_name: 'small', context_length: 8000 }),
    pricingModel({ model_name: 'unknown' }),
    pricingModel({ model_name: 'large', context_length: 200000 }),
  ]
  const names = (list: PricingModel[]) => list.map((m) => m.model_name)

  it('puts the largest window first when sorting high to low', () => {
    expect(names(sortModels(models, SORT_OPTIONS.CONTEXT_HIGH))[0]).toBe(
      'large'
    )
  })

  it('puts the smallest window first when sorting low to high', () => {
    expect(names(sortModels(models, SORT_OPTIONS.CONTEXT_LOW))[0]).toBe('small')
  })

  it('sinks models without a configured window in both directions', () => {
    // "unknown" is not the same as "smallest", so it must not lead either way.
    expect(names(sortModels(models, SORT_OPTIONS.CONTEXT_HIGH)).at(-1)).toBe(
      'unknown'
    )
    expect(names(sortModels(models, SORT_OPTIONS.CONTEXT_LOW)).at(-1)).toBe(
      'unknown'
    )
  })

  it('leaves the input array untouched', () => {
    const original = [...models]
    sortModels(models, SORT_OPTIONS.CONTEXT_HIGH)
    expect(models).toEqual(original)
  })
})
