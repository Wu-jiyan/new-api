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
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createJSONStorage } from 'zustand/middleware'

import { api } from '@/lib/api'
import {
  DEFAULT_CURRENCY_CONFIG,
  useSystemConfigStore,
} from '@/stores/system-config-store'

import { ModelCard } from '../components/model-card'
import { ModelDetailsContent } from '../components/model-details'
import { ModelScores } from '../components/model-scores'
import type { PricingModel } from '../types'

// The detail view pulls in the charting library through its performance tab;
// jsdom cannot load its ESM build, and the tab is never opened in these tests.
vi.mock('@visactor/react-vchart', () => ({ VChart: () => null }))

/** 两个维度都有分；空态由用例覆盖 aa_intelligence_score 得到。 */
function scoredModel(overrides: Partial<PricingModel> = {}): PricingModel {
  return {
    id: 1,
    model_name: 'scored-model',
    quota_type: 0,
    model_ratio: 1,
    completion_ratio: 3,
    enable_groups: ['default'],
    group_ratio: { default: 1 },
    rating: 'A',
    rating_score: 62,
    aa_intelligence_score: 58,
    aa_intelligence_rating: 'C',
    aa_source: 'artificialanalysis',
    ...overrides,
  }
}

/** The label, the score and the row element for one dimension. */
function dimension(label: string) {
  const dt = screen.getByText(label)
  const row = dt.parentElement
  if (!row) throw new Error(`Missing score row for ${label}`)
  const score = row.querySelector('dd > span')
  if (!score) throw new Error(`Missing score for ${label}`)
  return { dt, score, row }
}

let queryClient: QueryClient
const originalStorage = useSystemConfigStore.persist.getOptions().storage
beforeEach(() => {
  const storage = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
    clear: () => storage.clear(),
    key: (index: number) => [...storage.keys()][index] ?? null,
    get length() {
      return storage.size
    },
  })
  useSystemConfigStore.persist.setOptions({
    storage: createJSONStorage(() => localStorage),
  })
  useSystemConfigStore.getState().setConfig({
    currency: { ...DEFAULT_CURRENCY_CONFIG, quotaDisplayType: 'USD' },
  })
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  })
})
afterEach(() => {
  queryClient.clear()
  useSystemConfigStore
    .getState()
    .setConfig({ currency: { ...DEFAULT_CURRENCY_CONFIG } })
  vi.unstubAllGlobals()
  useSystemConfigStore.persist.setOptions({ storage: originalStorage })
})

describe('model score row', () => {
  it('shows both dimensions with their own scores', () => {
    render(<ModelScores model={scoredModel()} dimension='deepswe' />)

    expect(dimension('DeepSWE').score).toHaveTextContent('62')
    expect(dimension('AA Intelligence').score).toHaveTextContent('58')
  })

  it('marks an unscored dimension with a placeholder instead of hiding it', () => {
    render(
      <ModelScores
        model={scoredModel({
          aa_intelligence_score: 0,
          aa_intelligence_rating: '',
        })}
        dimension='deepswe'
      />
    )

    // 未评分不是隐藏，而是显示占位符，读者才知道「没有数据」而不是「分很低」
    expect(dimension('AA Intelligence').score).toHaveTextContent('—')
    expect(dimension('AA Intelligence').score).toHaveClass(
      'text-muted-foreground'
    )
  })

  it('colours each score by its own tier and greys the inactive labels', () => {
    render(<ModelScores model={scoredModel()} dimension='aa_intelligence' />)

    // 上色落在分数上：A 蓝、C 锌灰
    expect(dimension('DeepSWE').score).toHaveClass('text-blue-600')
    expect(dimension('AA Intelligence').score).toHaveClass('text-zinc-600')

    // 维度名只用正文色/弱化色区分当前维度，不参与档位配色
    expect(dimension('AA Intelligence').dt).toHaveClass('text-foreground')
    expect(dimension('DeepSWE').dt).toHaveClass('text-muted-foreground')
    expect(dimension('DeepSWE').dt).not.toHaveClass('text-blue-600')
  })

  it('renders plain text with nothing to click', () => {
    render(<ModelScores model={scoredModel()} dimension='deepswe' />)

    expect(screen.queryByRole('button')).toBeNull()
    // 维度切换由模型广场工具栏负责，这一行不再承担任何交互或额外提示
    expect(screen.getByText('AA Intelligence').closest('dl')).toBeVisible()
  })

  it('omits the tier badge inside the score row on the model square card', () => {
    render(
      <ModelCard
        model={scoredModel()}
        onClick={vi.fn()}
        dimension='aa_intelligence'
      />
    )

    // 卡片标题旁的档位角标保留；分数行本身保持纯文字，不给每格再加角标
    const scoreRow = document.querySelector('dl')
    if (!scoreRow) throw new Error('Missing score row')
    expect(within(scoreRow).queryByText('A')).toBeNull()
    expect(within(scoreRow).queryByText('C')).toBeNull()
    // 分数行是纯文本，没有任何可点击元素
    expect(within(scoreRow).queryAllByRole('button')).toHaveLength(0)
  })

  it('shows image Elo boards with AA-style grades and colors without mixing text scores', () => {
    render(
      <ModelScores
        model={scoredModel({
          model_name: 'gpt-image-2.6-sunburst',
          aa_source: '',
          aa_elo_scores: {
            aa_image_text_to_image: {
              elo: 1265,
              ci_95: 13,
              rating: 'EX',
            },
            aa_image_editing: { elo: 1213, ci_95: 12, rating: 'A' },
          },
        })}
        dimension='aa_image_text_to_image'
        showBadge
      />
    )

    expect(dimension('AA Elo · Text to image').score).toHaveTextContent('1,265')
    expect(dimension('AA Elo · Image editing').score).toHaveTextContent('1,213')
    expect(screen.queryByText('DeepSWE')).toBeNull()
    expect(screen.queryByText('AA Intelligence')).toBeNull()
    // 每一条 Elo 分数都按自己的档位着色，并显示 AA 字母 badge。
    expect(dimension('AA Elo · Text to image').score).toHaveClass(
      'text-rose-600'
    )
    expect(dimension('AA Elo · Image editing').score).toHaveClass(
      'text-blue-600'
    )
    expect(
      within(dimension('AA Elo · Text to image').row).getByText('EX')
    ).toBeVisible()
    expect(
      within(dimension('AA Elo · Image editing').row).getByText('A')
    ).toBeVisible()
    expect(
      screen.getByRole('link', { name: 'Artificial Analysis' })
    ).toBeVisible()
  })

  it('changes the image card badge with the selected Elo board', () => {
    const model = scoredModel({
      model_name: 'gpt-image-2.6-sunburst',
      aa_source: '',
      aa_elo_scores: {
        aa_image_text_to_image: { elo: 1265, ci_95: 13, rating: 'EX' },
        aa_image_editing: { elo: 1213, ci_95: 12, rating: 'A' },
      },
    })
    const { rerender } = render(
      <ModelCard
        model={model}
        onClick={vi.fn()}
        dimension='aa_image_text_to_image'
      />
    )

    let titleRow = screen.getByText('gpt-image-2.6-sunburst').parentElement
    if (!titleRow) throw new Error('Missing image title row')
    expect(within(titleRow).getByText('EX')).toBeVisible()

    rerender(
      <ModelCard model={model} onClick={vi.fn()} dimension='aa_image_editing' />
    )
    titleRow = screen.getByText('gpt-image-2.6-sunburst').parentElement
    if (!titleRow) throw new Error('Missing image title row')
    expect(within(titleRow).getByText('A')).toBeVisible()
    expect(within(titleRow).queryByText('EX')).toBeNull()
  })

  it('shows all four video Elo boards without falling back to text scores', () => {
    render(
      <ModelScores
        model={scoredModel({
          aa_source: '',
          aa_elo_scores: {
            aa_video_text_to_video: {
              elo: 1195,
              ci_95: 16,
              rating: 'SS',
            },
            aa_video_text_to_video_audio: {
              elo: 1197,
              ci_95: 14,
              rating: 'SS',
            },
            aa_video_image_to_video: {
              elo: 1185,
              ci_95: 16,
              rating: 'SSS',
            },
            aa_video_image_to_video_audio: {
              elo: 1184,
              ci_95: 15,
              rating: 'SS',
            },
          },
        })}
        dimension='aa_video_image_to_video'
      />
    )

    expect(
      dimension('AA Elo · Text to video (silent)').score
    ).toHaveTextContent('1,195')
    expect(
      dimension('AA Elo · Text to video (with audio)').score
    ).toHaveTextContent('1,197')
    expect(
      dimension('AA Elo · Image to video (silent)').score
    ).toHaveTextContent('1,185')
    expect(
      dimension('AA Elo · Image to video (with audio)').score
    ).toHaveTextContent('1,184')
    expect(screen.queryByText('DeepSWE')).toBeNull()
    expect(screen.queryByText('AA Intelligence')).toBeNull()
    expect(dimension('AA Elo · Image to video (silent)').score).toHaveClass(
      'text-amber-700'
    )
  })
})

describe('model detail header', () => {
  it('shows the tier badge and follows the selected dimension', () => {
    vi.spyOn(api, 'get').mockResolvedValue({
      data: {
        success: true,
        data: {
          summary: { avg_latency_ms: 900, success_rate: 99.5, avg_tps: 40 },
        },
      },
    })

    const { rerender } = render(
      <QueryClientProvider client={queryClient}>
        <ModelDetailsContent
          model={scoredModel()}
          groupRatio={{ default: 1 }}
          usableGroup={{ default: 'Default' }}
          endpointMap={{}}
          autoGroups={[]}
          priceRate={1}
          usdExchangeRate={1}
          tokenUnit='M'
          dimension='aa_intelligence'
        />
      </QueryClientProvider>
    )

    // 标题旁的角标跟随当前维度：AA 综合是 C，DeepSWE 是 A
    const header = document.querySelector('header')
    if (!header) throw new Error('Missing model header')
    // 标题行是第一层 div；分数行 <dl> 是它的兄弟节点，各自的角标互不影响
    const titleRow = header.querySelector('div')
    if (!titleRow) throw new Error('Missing model title row')
    expect(within(titleRow).getByText('C')).toBeVisible()

    rerender(
      <QueryClientProvider client={queryClient}>
        <ModelDetailsContent
          model={scoredModel()}
          groupRatio={{ default: 1 }}
          usableGroup={{ default: 'Default' }}
          endpointMap={{}}
          autoGroups={[]}
          priceRate={1}
          usdExchangeRate={1}
          tokenUnit='M'
          dimension='deepswe'
        />
      </QueryClientProvider>
    )

    expect(within(titleRow).getByText('A')).toBeVisible()
    expect(within(titleRow).queryByText('C')).toBeNull()
  })
})
