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
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { toast } from 'sonner'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { api } from '@/lib/api'

import { MODEL_GRADES } from '../grades'
import ModelRatingPage from '../index'
import type {
  AAEloBoard,
  AAEloBoardRow,
  AAEloDimension,
  AASyncResult,
  ModelRatingItem,
  RatingThresholds,
} from '../types'

const deepsweThresholds: RatingThresholds = {
  ex: 1,
  sss: 5,
  ss: 12,
  s: 22,
  a: 35,
  b: 52,
  c: 74,
}
const aaThresholds: RatingThresholds = {
  ex: 5,
  sss: 15,
  ss: 30,
  s: 50,
  a: 75,
  b: 92,
  c: 98,
}

let ratings: ModelRatingItem[] = []
let ratingReads = 0
let aaEloBoards: AAEloBoard[] = []
let aaEloReads = 0
let aaEloUrls: string[] = []
let aaApiKeySet = false

const AA_ELO_DIMENSIONS: AAEloDimension[] = [
  'aa_image_text_to_image',
  'aa_image_editing',
  'aa_video_text_to_video',
  'aa_video_text_to_video_audio',
  'aa_video_image_to_video',
  'aa_video_image_to_video_audio',
]

/** 按后端固定顺序构造六个榜的响应，未指定的榜为空榜。 */
function eloBoards(
  rowsByDimension: Partial<Record<AAEloDimension, AAEloBoardRow[]>>
): AAEloBoard[] {
  return AA_ELO_DIMENSIONS.map((dimension) => ({
    dimension,
    rows: rowsByDimension[dimension] ?? [],
  }))
}

function aaSyncResult(overrides: Partial<AASyncResult> = {}): AASyncResult {
  return {
    updated: 0,
    unchanged: 0,
    skipped_manual: 0,
    unmatched: 0,
    matched_count: {},
    fetched_count: {},
    updated_models: [],
    aa_elo: { fetched_count: {}, saved: true },
    ...overrides,
  }
}

function mockGet(options?: { aaEloWait?: Promise<void>; aaEloError?: Error }) {
  return vi.spyOn(api, 'get').mockImplementation(async (url) => {
    if (url === '/api/admin/model-rating/square-defaults') {
      return {
        data: {
          success: true,
          data: { sort: 'score-high', dimension: 'aa_intelligence' },
          sorts: ['name', 'price-low', 'price-high', 'score-high'],
        },
      }
    }
    if (url.startsWith('/api/admin/model-rating/aa-elo')) {
      aaEloReads++
      aaEloUrls.push(url)
      if (options?.aaEloWait) await options.aaEloWait
      if (options?.aaEloError) throw options.aaEloError
      return {
        data: {
          success: true,
          data: aaEloBoards,
          total: new Set(
            aaEloBoards.flatMap((board) => board.rows.map((row) => row.id))
          ).size,
          aa: {
            last_sync_at: 0,
            last_sync_num: 0,
            api_key_set: aaApiKeySet,
            last_error: '',
          },
        },
      }
    }
    ratingReads++
    return {
      data: {
        success: true,
        data: ratings,
        total: ratings.length,
        thresholds: {
          deepswe: deepsweThresholds,
          aa_intelligence: aaThresholds,
        },
        deepswe: { last_sync_at: 0, last_sync_num: 0 },
        aa: {
          last_sync_at: 0,
          last_sync_num: 0,
          api_key_set: false,
          last_error: '',
        },
      },
    }
  })
}

// mockPut 模拟后端：保存分数后由后端按全榜名次重算档位，前端只负责展示结果。
function mockPut() {
  return vi.spyOn(api, 'put').mockImplementation(async (url, body) => {
    if (url === '/api/admin/model-rating/thresholds') {
      return { data: { success: true, data: { retiered: 1 } } }
    }
    const score = (body as { rating_score: number }).rating_score
    ratings = ratings.map((item) =>
      item.id === 1
        ? {
            ...item,
            rating_score: score,
            rating: score > 0 ? 'S' : '',
            rating_source: 'manual',
          }
        : item
    )
    return { data: { success: true, data: { id: 1 } } }
  })
}

async function openPage() {
  const user = userEvent.setup()
  render(<ModelRatingPage />)
  return user
}

afterEach(() => {
  ratings = []
  ratingReads = 0
  aaEloBoards = []
  aaEloReads = 0
  aaEloUrls = []
  aaApiKeySet = false
})

describe('model rating dimensions', () => {
  it('shows the grade the backend returned instead of deriving one from the cutoffs', async () => {
    ratings = [
      {
        id: 1,
        model_name: 'rating-model-a',
        rating: 'SS',
        rating_score: 60,
        rating_source: 'deepswe',
      },
    ]
    mockGet()
    await openPage()

    // 档位是按名次分档的结果，前端看不到全榜，因此只展示后端给的 SS
    expect(await screen.findByText('SS')).toBeVisible()
    expect(screen.getByPlaceholderText('Score')).toHaveValue(60)
    expect(
      screen.getByText(
        'Tier cannot be edited directly; it is derived from the score ranking'
      )
    ).toBeVisible()
  })

  it('saves only the score and refreshes the grade the backend returns afterwards', async () => {
    ratings = [
      {
        id: 1,
        model_name: 'rating-model-a',
        rating: 'B',
        rating_score: 60,
        rating_source: 'deepswe',
      },
    ]
    mockGet()
    const put = mockPut()
    const success = vi.spyOn(toast, 'success')
    const user = await openPage()

    const input = await screen.findByPlaceholderText('Score')
    await user.clear(input)
    await user.type(input, '72')
    await user.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() =>
      expect(put).toHaveBeenCalledWith('/api/admin/model-rating/1', {
        rating_score: 72,
      })
    )
    await waitFor(() => expect(screen.getByText('S')).toBeVisible())
    expect(screen.queryByText('B')).toBeNull()
    expect(success).toHaveBeenCalledWith('Score saved')
  })

  it('keeps the draft and reports the server rejection when a score is refused', async () => {
    ratings = [
      {
        id: 1,
        model_name: 'rating-model-a',
        rating: 'B',
        rating_score: 60,
        rating_source: 'deepswe',
      },
    ]
    mockGet()
    vi.spyOn(api, 'put').mockResolvedValue({
      data: { success: false, message: '分数必须在 0-100 之间' },
    })
    const success = vi.spyOn(toast, 'success')
    const error = vi.spyOn(toast, 'error')
    const user = await openPage()

    const input = await screen.findByPlaceholderText('Score')
    await user.clear(input)
    await user.type(input, '150')
    await user.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() =>
      expect(error).toHaveBeenCalledWith('分数必须在 0-100 之间')
    )
    expect(success).not.toHaveBeenCalled()
    expect(ratingReads).toBe(1)
  })

  it('posts the seven percentile cutoffs and reloads after the retier', async () => {
    ratings = [
      {
        id: 1,
        model_name: 'rating-model-a',
        rating: 'SS',
        rating_score: 60,
        rating_source: 'deepswe',
      },
    ]
    mockGet()
    const put = mockPut()
    const success = vi.spyOn(toast, 'success')
    await openPage()

    await userEvent.click(
      await screen.findByRole('button', { name: 'Save thresholds' })
    )

    await waitFor(() =>
      expect(put).toHaveBeenCalledWith('/api/admin/model-rating/thresholds', {
        dimension: 'deepswe',
        ...deepsweThresholds,
      })
    )
    await waitFor(() =>
      expect(success).toHaveBeenCalledWith(
        'Thresholds updated, retiered 1 models'
      )
    )
    await waitFor(() => expect(ratingReads).toBeGreaterThanOrEqual(2))
  })

  it('refuses cutoffs that do not strictly increase, mirroring the server rule', async () => {
    ratings = [
      {
        id: 1,
        model_name: 'rating-model-a',
        rating: 'SS',
        rating_score: 60,
        rating_source: 'deepswe',
      },
    ]
    mockGet()
    const put = mockPut()
    const user = await openPage()

    // EX 必须小于 SSS(10)，改成 30 就破坏了严格递增
    const exInput = await screen.findByRole('spinbutton', { name: /^ex/i })
    await user.clear(exInput)
    await user.type(exInput, '30')

    expect(
      screen.getByText(
        'Tier cutoffs must strictly increase and stay between 0 and 100'
      )
    ).toBeVisible()
    const save = screen.getByRole('button', { name: 'Save thresholds' })
    expect(save).toBeDisabled()
    await user.click(save)
    expect(put).not.toHaveBeenCalled()
  })

  it('does not invent an AA grade when the backend returns none for it', async () => {
    ratings = [
      {
        id: 1,
        model_name: 'rating-model-a',
        aa_intelligence_score: 55,
        aa_source: 'artificialanalysis',
      },
    ]
    mockGet()
    const user = await openPage()

    await user.click(
      await screen.findByRole('tab', { name: 'AA Intelligence' })
    )

    // AA 维度只有分数：档位由后端按名次分档，客户端不按阈值自己凑一个
    expect(screen.getByPlaceholderText('Score')).toHaveValue(55)
    for (const grade of MODEL_GRADES) {
      expect(screen.queryByText(grade)).toBeNull()
    }
  })
})

// 手机端曾完全无法下滑：页面没套 SectionPageLayout，而布局的 Main 会
// overflow-hidden，内容超出视口后既滚不动也够不着。
describe('model rating page layout', () => {
  it('scrolls inside the shared page layout instead of relying on the window', async () => {
    ratings = [
      { id: 1, model_name: 'rating-model-a', rating: 'A', rating_score: 60 },
    ]
    mockGet()
    await openPage()

    const main = screen.getByRole('main')
    // Main 自身裁剪溢出，因此内部必须存在可滚动区域承载内容
    expect(main.className).toContain('overflow-hidden')
    const scroller = main.querySelector('.overflow-auto')
    expect(scroller).not.toBeNull()
    expect(scroller).toContainElement(await screen.findByRole('tablist'))
  })

  it('wraps the dimension tabs so narrow screens do not scroll sideways', async () => {
    ratings = [
      { id: 1, model_name: 'rating-model-a', rating: 'A', rating_score: 60 },
    ]
    mockGet()
    await openPage()

    const tablist = await screen.findByRole('tablist')
    expect(tablist.className).toContain('flex-wrap')
    expect(tablist.className).toContain('max-w-full')
  })

  it('shows the configured default sort as a translated label, not a raw value', async () => {
    ratings = [
      { id: 1, model_name: 'rating-model-a', rating: 'A', rating_score: 60 },
    ]
    mockGet()
    const user = await openPage()

    await user.click(await screen.findByRole('tab', { name: 'Settings' }))

    const trigger = await screen.findByLabelText('Default sort')
    expect(trigger).toHaveTextContent('Score: High to Low')
    expect(trigger).not.toHaveTextContent('score-high')

    const dimension = await screen.findByLabelText('Default score dimension')
    expect(dimension).toHaveTextContent('AA Intelligence')
  })
})

describe('AA Elo tab', () => {
  it('offers an AA Elo tab between AA Intelligence and Settings', async () => {
    mockGet()
    await openPage()

    const names = screen.getAllByRole('tab').map((tab) => tab.textContent)
    expect(names).toEqual(['DeepSWE', 'AA Intelligence', 'AA Elo', 'Settings'])
  })

  it('shows populated boards with model, Elo and backend grade while hiding empty boards and unranked models', async () => {
    aaApiKeySet = true
    ratings = [
      {
        id: 1,
        model_name: 'text-only-model',
        rating: 'A',
        rating_score: 60,
      },
    ]
    aaEloBoards = eloBoards({
      aa_image_text_to_image: [
        {
          id: 2,
          model_name: 'gpt-image-2.6-sunburst',
          elo: 1265,
          ci_95: 13,
          rating: 'EX',
        },
      ],
      aa_video_text_to_video: [
        { id: 3, model_name: 'veo-3', elo: 1195, ci_95: 16, rating: 'SS' },
      ],
    })
    mockGet()
    const user = await openPage()

    await user.click(await screen.findByRole('tab', { name: 'AA Elo' }))

    expect(await screen.findByText('AA Elo · Text to image')).toBeVisible()
    expect(screen.getByText('gpt-image-2.6-sunburst')).toBeVisible()
    expect(screen.getByText('1,265')).toBeVisible()
    expect(screen.getByText('EX')).toBeVisible()
    expect(screen.getByText('AA Elo · Text to video (silent)')).toBeVisible()
    expect(screen.getByText('veo-3')).toBeVisible()
    expect(screen.getByText('1,195')).toBeVisible()
    expect(screen.getByText('SS')).toBeVisible()
    expect(screen.getAllByText('1 models')).toHaveLength(2)
    expect(screen.queryByText('text-only-model')).toBeNull()
    expect(screen.queryByText('No models')).toBeNull()
    for (const emptyLabel of [
      'AA Elo · Image editing',
      'AA Elo · Text to video (with audio)',
      'AA Elo · Image to video (silent)',
      'AA Elo · Image to video (with audio)',
    ]) {
      expect(screen.queryByText(emptyLabel)).toBeNull()
    }
    expect(
      screen.getByText(
        'AA Elo scores are synced from the Artificial Analysis image and video Arena boards and are read-only here. Tiers follow the AA Intelligence thresholds.'
      )
    ).toBeVisible()
    expect(
      screen.queryByText(
        'Artificial Analysis API key is not configured yet. Add it in Settings to enable sync.'
      )
    ).toBeNull()
  })

  it('shows Loading instead of flashing No models before the first Elo response, then No models when all boards are empty', async () => {
    aaApiKeySet = true
    aaEloBoards = eloBoards({})
    let release!: () => void
    const wait = new Promise<void>((resolve) => {
      release = resolve
    })
    mockGet({ aaEloWait: wait })
    const user = await openPage()

    await user.click(await screen.findByRole('tab', { name: 'AA Elo' }))

    expect(await screen.findByText('Loading...')).toBeVisible()
    expect(screen.queryByText('No models')).toBeNull()

    await act(async () => {
      release()
      await wait
    })

    expect(await screen.findByText('No models')).toBeVisible()
    expect(screen.queryByText('Loading...')).toBeNull()
  })

  it('prompts to configure the AA key without hiding existing Elo data', async () => {
    aaApiKeySet = false
    aaEloBoards = eloBoards({
      aa_image_editing: [
        {
          id: 4,
          model_name: 'image-editing-model',
          elo: 1213,
          ci_95: 12,
          rating: 'A',
        },
      ],
    })
    mockGet()
    const user = await openPage()

    await user.click(await screen.findByRole('tab', { name: 'AA Elo' }))

    expect(
      await screen.findByText(
        'Artificial Analysis API key is not configured yet. Add it in Settings to enable sync.'
      )
    ).toBeVisible()
    expect(screen.getByText('AA Elo · Image editing')).toBeVisible()
    expect(screen.getByText('image-editing-model')).toBeVisible()
  })

  it('reports an Elo load failure and falls back to the empty state', async () => {
    mockGet({ aaEloError: new Error('Elo load failed') })
    const error = vi.spyOn(toast, 'error')
    const user = await openPage()

    await user.click(await screen.findByRole('tab', { name: 'AA Elo' }))

    await waitFor(() => expect(error).toHaveBeenCalledWith('Elo load failed'))
    expect(error).toHaveBeenCalledTimes(1)
    expect(await screen.findByText('No models')).toBeVisible()
    expect(screen.queryByText('Loading...')).toBeNull()
  })

  it('syncs AA Elo from the tab, keeps the button busy while pending, and reloads both lists', async () => {
    aaApiKeySet = true
    ratings = [
      { id: 1, model_name: 'text-model', rating: 'A', rating_score: 60 },
    ]
    aaEloBoards = eloBoards({
      aa_image_text_to_image: [
        {
          id: 2,
          model_name: 'gpt-image-2.6-sunburst',
          elo: 1265,
          ci_95: 13,
          rating: 'EX',
        },
      ],
    })
    mockGet()
    let finish!: (value: {
      data: { success: boolean; data: AASyncResult }
    }) => void
    const pending = new Promise<{
      data: { success: boolean; data: AASyncResult }
    }>((resolve) => {
      finish = resolve
    })
    const post = vi.spyOn(api, 'post').mockReturnValue(pending)
    const success = vi.spyOn(toast, 'success')
    const warning = vi.spyOn(toast, 'warning')
    const user = await openPage()
    await user.click(await screen.findByRole('tab', { name: 'AA Elo' }))
    await screen.findByText('gpt-image-2.6-sunburst')
    const button = screen.getByRole('button', { name: 'Sync AA Elo' })

    await user.click(button)

    expect(post).toHaveBeenCalledWith('/api/admin/model-rating/sync/aa')
    expect(button).toBeDisabled()
    expect(button.querySelector('svg')).toHaveClass('animate-spin')

    await act(async () => {
      finish({ data: { success: true, data: aaSyncResult() } })
      await pending
    })

    await waitFor(() =>
      expect(success).toHaveBeenCalledWith('AA Elo sync completed')
    )
    expect(warning).not.toHaveBeenCalled()
    await waitFor(() => expect(aaEloReads).toBeGreaterThanOrEqual(2))
    await waitFor(() => expect(ratingReads).toBeGreaterThanOrEqual(2))
    await waitFor(() => expect(button).toBeEnabled())
    expect(button.querySelector('svg')).not.toHaveClass('animate-spin')
  })

  it('warns with translated board names when some Elo boards fail to sync', async () => {
    aaApiKeySet = true
    aaEloBoards = eloBoards({
      aa_image_text_to_image: [
        {
          id: 2,
          model_name: 'gpt-image-2.6-sunburst',
          elo: 1265,
          ci_95: 13,
          rating: 'EX',
        },
      ],
    })
    mockGet()
    vi.spyOn(api, 'post').mockResolvedValue({
      data: {
        success: true,
        data: aaSyncResult({
          aa_elo: {
            fetched_count: {},
            failed: {
              aa_video_text_to_video: 'http status 500',
              obsolete_board: 'http status 502',
            },
            saved: true,
          },
        }),
      },
    })
    const success = vi.spyOn(toast, 'success')
    const warning = vi.spyOn(toast, 'warning')
    const error = vi.spyOn(toast, 'error')
    const user = await openPage()
    await user.click(await screen.findByRole('tab', { name: 'AA Elo' }))
    await screen.findByText('gpt-image-2.6-sunburst')

    await user.click(screen.getByRole('button', { name: 'Sync AA Elo' }))

    await waitFor(() =>
      expect(warning).toHaveBeenCalledWith(
        'Some AA Elo boards failed to sync: AA Elo · Text to video (silent), obsolete_board'
      )
    )
    expect(success).not.toHaveBeenCalled()
    expect(error).not.toHaveBeenCalled()
    await waitFor(() => expect(aaEloReads).toBeGreaterThanOrEqual(2))
  })

  it('re-queries the Elo boards when the shared keyword changes', async () => {
    aaApiKeySet = true
    aaEloBoards = eloBoards({
      aa_image_text_to_image: [
        {
          id: 2,
          model_name: 'initial-model',
          elo: 1265,
          ci_95: 13,
          rating: 'EX',
        },
      ],
    })
    mockGet()
    const user = await openPage()
    await user.click(await screen.findByRole('tab', { name: 'AA Elo' }))
    await screen.findByText('initial-model')
    aaEloBoards = eloBoards({
      aa_image_editing: [
        {
          id: 8,
          model_name: 'image-match',
          elo: 1200,
          ci_95: 11,
          rating: 'S',
        },
      ],
    })

    await user.type(screen.getByPlaceholderText('Search model name'), 'match')

    await waitFor(() =>
      expect(aaEloUrls).toContain(
        '/api/admin/model-rating/aa-elo?keyword=match'
      )
    )
    expect(await screen.findByText('image-match')).toBeVisible()
    expect(screen.queryByText('initial-model')).toBeNull()
  })
})
