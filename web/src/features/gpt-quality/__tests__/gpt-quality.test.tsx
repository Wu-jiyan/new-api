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
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { toast } from 'sonner'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { api } from '@/lib/api'

import { QualityPage } from '..'
import type {
  CandyBank,
  GroupSync,
  IntelligenceTarget,
  PelicanResult,
  QualityRound,
  QualitySnapshot,
  RoundDetail,
} from '../types'

vi.mock('@/components/layout', () => ({
  PublicLayout: (props: { children: ReactNode }) => <div>{props.children}</div>,
}))

vi.mock('@/components/layout/components/footer', () => ({
  Footer: () => <footer data-testid='site-footer' />,
}))

vi.mock('@/lib/lobe-icon', () => ({
  getLobeIcon: (name: string) => (
    <svg data-testid='brand-icon' data-icon={name} />
  ),
}))

function makeRounds(prefix: string, titles: string[]): QualityRound[] {
  return titles.map((tile, index) => ({
    round_token: `tok-${prefix}-${index + 1}`,
    checked_at: `2026-12-29T0${index + 1}:00:00Z`,
    tile_status: tile,
    jev: {
      score: 0.9 - index * 0.05,
      passed: tile !== 'red',
      threshold: 0.6,
      latency_ms: 12000 + index * 100,
      summary: 'Composite score',
    },
    candy: {
      passed: tile !== 'red',
      answer: tile === 'red' ? '19' : '21',
      expected: '21',
      confidence: 0.99,
      latency_ms: 13422,
    },
    dubias: {
      passed: tile !== 'red',
      detected_model: 'gpt-6.3-astra',
      probability: tile === 'red' ? 0.21 : 0.99,
      min_prob: 0.35,
      used_outputs: 3,
    },
  }))
}

function makePelican(
  id: string,
  targetId: string,
  slotKey: string,
  slotAt: string,
  score: number
): PelicanResult {
  return {
    id,
    target_id: targetId,
    slot_key: slotKey,
    slot_at: slotAt,
    benchmark: 'pelican',
    model: 'gpt-6.3-astra',
    status: 'passed',
    duration_ms: 340054,
    judge_score: score,
    judge_confidence: 88,
    judge_scores: {
      pelican: 4,
      bicycle: 4,
      contact: 3,
      animation: 3,
      polish: 4,
    },
    judge_reason: 'Clear pelican silhouette, vintage red frame.',
    judge_model: 'gpt-6.2-sol',
    thumb_url: `/api/quality/gpt/runs/${id}/thumb`,
    artwork_url: `/api/quality/gpt/runs/${id}/artwork`,
  }
}

const proPelicans: PelicanResult[] = [
  makePelican(
    'gpt-pro_20261229_1300_pelican',
    'gpt-pro',
    '2026-12-29 13:00',
    '2026-12-29T05:00:00Z',
    18
  ),
  makePelican(
    'gpt-pro_20261229_1200_pelican',
    'gpt-pro',
    '2026-12-29 12:00',
    '2026-12-29T04:00:00Z',
    17
  ),
  makePelican(
    'gpt-pro_20261229_1100_pelican',
    'gpt-pro',
    '2026-12-29 11:00',
    '2026-12-29T03:00:00Z',
    16
  ),
]

function makeSync(
  id: number,
  name: string,
  options: {
    degraded?: boolean
    jev?: number
    passed?: boolean
    answer?: string
    probability?: number
    detected?: string
    tiles?: string[]
  }
): GroupSync {
  const passed = options.passed !== false
  return {
    group_id: id,
    group_name: name,
    platform: 'openai',
    synced: true,
    auto_schedule_active: true,
    status: options.degraded ? 'degraded' : 'healthy',
    last_checked_at: '2026-12-29T05:50:39Z',
    latest_round_token: 'tok-pro-3',
    jev: {
      score: options.jev ?? 0.92,
      passed,
      threshold: 0.6,
      latency_ms: 18787,
      summary: 'Composite score',
    },
    candy: {
      passed,
      answer: options.answer ?? '21',
      expected: '21',
      confidence: 0.99,
      latency_ms: 13422,
    },
    dubias: {
      passed,
      detected_model: options.detected ?? 'gpt-6.3-astra',
      probability: options.probability ?? 0.996,
      min_prob: 0.35,
      used_outputs: 3,
    },
    rounds: makeRounds('pro', options.tiles ?? ['green', 'yellow', 'green']),
  }
}

const snapshot: QualitySnapshot = {
  server_time: '2026-12-29T06:00:27Z',
  timezone: 'Asia/Shanghai',
  current_slot: '2026-12-29 14:00',
  next_run_at: '2026-12-29T07:00:00Z',
  running: false,
  is_admin: false,
  config: {
    enabled: true,
    interval_minutes: 60,
    judge_model: 'gpt-6.2-sol',
  },
  pelican_prompt: 'Draw an animated pelican riding a bicycle in SVG.',
  upstream_meta: {
    target_model: 'gpt-6.3-astra',
    reasoning_effort: 'medium',
    jev_threshold: 0.6,
    jev_interval_min: 10,
    candy_interval_min: 10,
    dubias_interval_min: 10,
    synced_at: '2026-12-29T06:00:27Z',
  },
  targets: [
    {
      id: 'gpt-pro',
      display_name: 'GPT Pro #1',
      platform: 'openai',
      family: 'OpenAI',
      model: 'gpt-6.3-astra',
      enabled: true,
      stats: { pelican_avg_score: 18.2, pelican_passed: 3, pelican_total: 3 },
      upstream_sync: makeSync(1, 'GPT Pro #1', { jev: 0.92 }),
    },
    {
      id: 'gpt-enterprise',
      display_name: 'GPT 企业',
      subtitle: 'Fast / UltraFast',
      platform: 'openai',
      family: 'OpenAI',
      model: 'gpt-6.3-astra',
      enabled: true,
      stats: { pelican_avg_score: 17.5 },
      upstream_sync: makeSync(2, 'GPT 企业', { jev: 0.9 }),
    },
    {
      id: 'gpt-discount',
      display_name: 'GPT 不降智特惠',
      platform: 'openai',
      family: 'OpenAI',
      model: 'gpt-6.3-astra',
      enabled: true,
      stats: { pelican_avg_score: 12 },
      upstream_sync: makeSync(3, 'GPT 不降智特惠', {
        degraded: true,
        jev: 0.72,
        passed: false,
        answer: '19',
        probability: 0.21,
        detected: 'gpt-5.5',
        tiles: ['green', 'red', 'yellow'],
      }),
    },
    {
      id: 'gpt-stable',
      display_name: 'GPT 稳定',
      platform: 'openai',
      family: 'OpenAI',
      model: 'gpt-6.3-astra',
      enabled: true,
      stats: { pelican_avg_score: 16 },
      upstream_sync: makeSync(4, 'GPT 稳定', { jev: 0.95 }),
    },
  ] satisfies IntelligenceTarget[],
  results: [
    ...proPelicans,
    makePelican(
      'gpt-enterprise_20261229_1300_pelican',
      'gpt-enterprise',
      '2026-12-29 13:00',
      '2026-12-29T05:00:00Z',
      18
    ),
  ],
}

const roundDetail: RoundDetail = {
  round_token: 'tok-pro-2',
  target_model: 'gpt-6.3-astra',
  reasoning_effort: 'medium',
  checked_at: '2026-12-29T02:00:00Z',
  tile_status: 'yellow',
  jev: {
    score: 0.85,
    passed: true,
    threshold: 0.6,
    latency_ms: 18787,
    summary: 'Composite score 0.85',
  },
  candy: {
    passed: true,
    answer: '21',
    expected: '21',
    confidence: 0.99,
    latency_ms: 13422,
    question: {
      intro: 'Bag puzzle: round and star candies.',
      note: 'Two different shapes and flavours.',
      table: [
        ['shape', 'apple', 'peach'],
        ['round', 7, 9],
        ['star', 7, 6],
      ],
    },
    reasoning:
      '**21 candies** are needed.\n\n| shape | count |\n|---|---|\n| round | 24 |',
  },
  dubias: {
    probability: 0.9965,
    passed: true,
    detected_model: 'gpt-6.3-astra',
    min_prob: 0.35,
    used_outputs: 3,
    built_at: '2026-12-22T07:32:45Z',
    summary: 'Fingerprint authentic: gpt-6.3-astra',
    evidence_reason: 'Closed-set probability',
    sequence: {
      model_like: true,
      autocorrelation: -0.5422,
      small_step_share: 0,
    },
    top_candidates: [
      {
        model: 'gpt-6.3-astra',
        display_name: 'gpt-6.3-astra',
        family_name: 'GPT',
        score: 4.0981,
        probability: 0.99649,
      },
      {
        model: 'gpt-6-astra',
        display_name: 'gpt-6-astra',
        score: 2.7469,
        probability: 0.00298,
      },
    ],
    diagnostics: [
      {
        index: 0,
        accepted: true,
        parsed_numbers: 327,
        minimum_numbers: 180,
        raw_out_of_range_count: 0,
      },
    ],
    samples: [
      {
        index: 1,
        header: 'parsed=327/327',
        preview: '247, 83, 316, 142',
        truncated: false,
      },
    ],
  },
}

const bank: CandyBank = {
  pelican_prompt: 'Draw an animated pelican riding a bicycle in SVG.',
  candy_bank: [
    {
      id: 'q1',
      category: 'Category A',
      title: 'Question one',
      answer: 21,
      prompt: 'Prompt one',
      proof: 'Proof one',
    },
    {
      id: 'q2',
      category: 'Category B',
      title: 'Question two',
      answer: 12,
      prompt: 'Prompt two',
      proof: 'Proof two',
    },
  ],
}

function mockQualitySnapshot(qualitySnapshot: QualitySnapshot) {
  vi.mocked(api.get).mockImplementation(async (url: string) => {
    if (url === '/api/quality/gpt/round-detail') {
      return { data: { success: true, data: roundDetail } }
    }
    if (url === '/api/quality/gpt/bank') {
      return { data: { success: true, data: bank } }
    }
    return { data: { success: true, data: qualitySnapshot } }
  })
}

function mockApi() {
  const spy = vi.spyOn(api, 'get')
  mockQualitySnapshot(snapshot)
  return spy
}

function renderPage() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return render(
    <QueryClientProvider client={client}>
      <QualityPage />
    </QueryClientProvider>
  )
}

beforeEach(() => {
  mockApi()
})

describe('GPT quality page', () => {
  it('computes the four summary tiles from the enabled groups', async () => {
    renderPage()

    expect(await screen.findByText('1 degraded')).toBeInTheDocument()
    expect(screen.getByText('0.87')).toBeInTheDocument()
    expect(screen.getByText('75%')).toBeInTheDocument()
    expect(screen.getByText(/6 \/ 8/)).toBeInTheDocument()
    expect(screen.getByText('15.9')).toBeInTheDocument()
    expect(screen.getByText(/Synced with the scheduler/)).toBeInTheDocument()
  })

  it('shows metric values per group, including the degraded warnings', async () => {
    renderPage()
    await screen.findByText('1 degraded')

    const discount = screen
      .getByRole('heading', { name: 'GPT 不降智特惠' })
      .closest('[data-slot=card]') as HTMLElement
    const jevButton = within(discount).getByTitle('View jev check details')
    expect(jevButton).toHaveTextContent('0.72')
    expect(jevButton).toHaveTextContent('Below threshold')
    const candyButton = within(discount).getByTitle('View Candy logic details')
    expect(candyButton).toHaveTextContent('19')
    expect(candyButton).toHaveTextContent('Wrong answer')
    const fingerprintButton = within(discount).getByTitle(
      'View Fingerprint details'
    )
    expect(fingerprintButton).toHaveTextContent('21.0%')
    expect(fingerprintButton).toHaveTextContent('Fingerprint mismatch')
    expect(fingerprintButton).toHaveTextContent('gpt-5.5')
  })

  it('renders one bar per round, opens the report from a bar and walks the rounds', async () => {
    const user = userEvent.setup()
    renderPage()
    await screen.findByText('1 degraded')

    const pro = screen
      .getByRole('heading', { name: 'GPT Pro #1' })
      .closest('[data-slot=card]') as HTMLElement
    const ticks = within(pro).getAllByRole('button', {
      name: /open the round report/,
    })
    expect(ticks).toHaveLength(3)

    await user.click(ticks[1])

    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText(/Round 2 \/ 3/)).toBeInTheDocument()
    expect(within(dialog).getByText('Score details')).toBeInTheDocument()

    await user.click(within(dialog).getByRole('tab', { name: 'Candy logic' }))
    expect(
      await within(dialog).findByText(/Bag puzzle: round and star candies\./)
    ).toBeInTheDocument()
    expect(await within(dialog).findByText('21 candies')).toBeInTheDocument()

    await user.click(within(dialog).getByRole('tab', { name: 'Fingerprint' }))
    expect(
      await within(dialog).findByText('Candidate probability distribution')
    ).toBeInTheDocument()
    expect(
      within(dialog).getByText('Matches the real distribution')
    ).toBeInTheDocument()

    await user.click(within(dialog).getByRole('button', { name: /Next round/ }))
    expect(await within(dialog).findByText(/Round 3 \/ 3/)).toBeInTheDocument()
    expect(
      within(dialog).getByRole('button', { name: /Next round/ })
    ).toBeDisabled()
    expect(dialog.className).toContain('overflow-y-auto')
  })

  it('opens the gallery and a single-frame studio with scores, source and download', async () => {
    const user = userEvent.setup()
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      text: async () => '<svg id="frame-svg"></svg>',
    })
    vi.stubGlobal('fetch', fetchMock)
    renderPage()
    await screen.findByText('1 degraded')

    await user.click(
      within(
        screen
          .getByRole('heading', { name: 'GPT Pro #1' })
          .closest('[data-slot=card]') as HTMLElement
      ).getByRole('button', { name: /All 3 frames/ })
    )

    let dialog = await screen.findByRole('dialog')
    expect(
      within(dialog).getByText(/3 frames · average 18\.2 \/ 20/)
    ).toBeInTheDocument()
    await user.click(
      within(dialog).getByRole('button', { name: /View the 13:00 pelican SVG/ })
    )

    dialog = await screen.findByRole('dialog')
    expect(
      within(dialog).getByText(/Visual review 18 \/ 20/)
    ).toBeInTheDocument()
    expect(within(dialog).getByText('Five-dimension score')).toBeInTheDocument()
    expect(within(dialog).getByText('Pelican features')).toBeInTheDocument()
    expect(within(dialog).getAllByText('4 / 4').length).toBeGreaterThan(0)
    expect(
      within(dialog).getByText(/Judge note \(gpt-6\.2-sol\)/)
    ).toBeInTheDocument()
    expect(
      within(dialog).getByText('Show the creation prompt')
    ).toBeInTheDocument()

    const frame = within(dialog).getByTitle('Pelican riding a bicycle')
    expect(frame.tagName).toBe('IFRAME')
    expect(frame).toHaveAttribute('sandbox', '')
    expect(frame).toHaveAttribute(
      'src',
      '/api/quality/gpt/runs/gpt-pro_20261229_1300_pelican/artwork'
    )

    await user.click(within(dialog).getByRole('tab', { name: 'SVG source' }))
    expect(
      await within(dialog).findByText('<svg id="frame-svg"></svg>')
    ).toBeInTheDocument()
    expect(
      within(dialog).getByRole('button', { name: 'Download the real SVG' })
    ).toBeInTheDocument()
  })

  it('opens the rules dialog with the candy bank and filters questions by category', async () => {
    const user = userEvent.setup()
    renderPage()
    await screen.findByText('1 degraded')

    await user.click(screen.getByRole('button', { name: 'How checks work' }))

    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText(/Full score is 1\.00/)).toBeInTheDocument()
    expect(within(dialog).getByText(/Question one/)).toBeInTheDocument()
    expect(await within(dialog).findByText(/Question two/)).toBeInTheDocument()

    await user.selectOptions(
      within(dialog).getByLabelText('Question category'),
      'Category B'
    )
    expect(within(dialog).getByText(/Question two/)).toBeInTheDocument()
    expect(within(dialog).queryByText(/Question one/)).not.toBeInTheDocument()
  })

  it('filters groups by status and searches by group name', async () => {
    const user = userEvent.setup()
    renderPage()
    await screen.findByText('1 degraded')

    await user.click(screen.getByRole('button', { name: /Degraded\s*1/ }))
    expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(1)
    expect(
      screen.getByRole('heading', { name: 'GPT 不降智特惠' })
    ).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /^All groups/ }))
    await user.type(
      screen.getByRole('searchbox', { name: 'Search group or model' }),
      'Pro'
    )
    expect(
      screen.getByRole('heading', { name: 'GPT Pro #1' })
    ).toBeInTheDocument()
    expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(1)

    await user.clear(
      screen.getByRole('searchbox', { name: 'Search group or model' })
    )
    await user.type(
      screen.getByRole('searchbox', { name: 'Search group or model' }),
      'no-such-group'
    )
    expect(screen.getByText('No matching group')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Clear filters' }))
    expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(4)
  })

  it('shows the site footer and retries after a failed load', async () => {
    const user = userEvent.setup()
    const getSpy = vi.spyOn(api, 'get')
    getSpy.mockRejectedValueOnce(new Error('Network down'))
    renderPage()

    expect(
      await screen.findByText('Unable to load the observation data')
    ).toBeInTheDocument()
    expect(screen.getByText('Network down')).toBeInTheDocument()
    expect(screen.getByTestId('site-footer')).toBeInTheDocument()
    expect(screen.queryByText(/二五云SI/)).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Retry' }))

    await waitFor(() =>
      expect(screen.getByText('1 degraded')).toBeInTheDocument()
    )
    expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(4)
  })

  it('keeps stale data visible with an interrupted status after a failed refresh', async () => {
    const user = userEvent.setup()
    const errorToast = vi.spyOn(toast, 'error')
    renderPage()
    await screen.findByText('1 degraded')

    vi.mocked(api.get).mockRejectedValue(new Error('Network down'))
    await user.click(screen.getByRole('button', { name: 'Refresh' }))

    expect(
      await screen.findByText('Connection interrupted')
    ).toBeInTheDocument()
    expect(
      screen.getByText('Showing data last synced at 14:00:27 (Beijing time).')
    ).toBeInTheDocument()
    const status = screen.getByRole('status')
    expect(status).toHaveTextContent(
      'Connection interrupted · last sync 14:00:27'
    )
    const dot = status.querySelector('i')
    expect(dot).not.toHaveClass('bg-emerald-500')
    expect(dot).toHaveClass('bg-destructive')
    expect(screen.getByText('1 degraded')).toBeInTheDocument()
    expect(errorToast).toHaveBeenCalledWith(
      'Refresh failed, please try again later'
    )
  })

  it('uses the server next_run_at for the shared countdown and pauses auto-scheduling groups', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(
      new Date('2026-12-29T06:00:27Z').getTime()
    )
    const pausedGroupSnapshot = structuredClone(snapshot)
    const pausedSync = pausedGroupSnapshot.targets?.[1]?.upstream_sync
    if (pausedSync) pausedSync.auto_schedule_active = false
    mockQualitySnapshot(pausedGroupSnapshot)
    renderPage()
    await screen.findByText('1 degraded')

    expect(screen.getByText('Next check in 59:33')).toBeInTheDocument()
    const pro = screen
      .getByRole('heading', { name: 'GPT Pro #1' })
      .closest('[data-slot=card]') as HTMLElement
    expect(
      within(pro).getByText('Synced 13:50:39 · Next round 59:33')
    ).toBeInTheDocument()
    const enterprise = screen
      .getByRole('heading', { name: 'GPT 企业' })
      .closest('[data-slot=card]') as HTMLElement
    expect(
      within(enterprise).getByText('Synced 13:50:39 · Automatic checks paused')
    ).toBeInTheDocument()
    expect(within(enterprise).queryByText(/Next round/)).not.toBeInTheDocument()
    expect(
      screen.getByText('All times are shown in Beijing time (UTC+8)')
    ).toBeInTheDocument()
    expect(screen.getByText(/Monitored GPT groups/)).toBeInTheDocument()
  })

  it('shows paused status in the header and group cards when checks are disabled', async () => {
    const disabledSnapshot = structuredClone(snapshot)
    if (disabledSnapshot.config) disabledSnapshot.config.enabled = false
    mockQualitySnapshot(disabledSnapshot)
    renderPage()
    await screen.findByText('1 degraded')

    const status = screen.getByRole('status')
    expect(status).toHaveTextContent(
      'Automatic checks paused · 3 core checks every 10 min'
    )
    expect(status.querySelector('i')).not.toHaveClass('bg-emerald-500')
    const pro = screen
      .getByRole('heading', { name: 'GPT Pro #1' })
      .closest('[data-slot=card]') as HTMLElement
    expect(
      within(pro).getByText('Synced 13:50:39 · Automatic checks paused')
    ).toBeInTheDocument()
    expect(screen.getByText('Automatic checks paused')).toBeInTheDocument()
  })

  it('renders compact metric cards in one column without truncating the key details', async () => {
    renderPage()
    await screen.findByText('1 degraded')

    const pro = screen
      .getByRole('heading', { name: 'GPT Pro #1' })
      .closest('[data-slot=card]') as HTMLElement
    const jevButton = within(pro).getByTitle('View jev check details')
    const fingerprintButton = within(pro).getByTitle('View Fingerprint details')
    const metrics = jevButton.parentElement as HTMLElement
    expect(metrics).toHaveClass('grid-cols-1', 'sm:grid-cols-3')
    expect(metrics.classList.contains('grid-cols-3')).toBe(false)
    expect(metrics.querySelectorAll('.truncate')).toHaveLength(0)
    expect(within(jevButton).getByText('jev check')).not.toHaveClass('truncate')
    expect(within(jevButton).getByText('Pass above 0.60')).toHaveClass(
      'break-words'
    )
    expect(within(jevButton).getByText('Every 10 min · 18.8s')).toHaveClass(
      'break-words'
    )
    expect(
      within(fingerprintButton).getByText('3 samples · every 10 min')
    ).toHaveClass('break-words')
  })

  it('keeps compact history bars at touch size while desktop retains 30 slots', async () => {
    const user = userEvent.setup()
    const historySnapshot = structuredClone(snapshot)
    historySnapshot.targets = historySnapshot.targets?.map((target) => {
      const sync = target.upstream_sync
      if (!sync) return target
      return {
        ...target,
        upstream_sync: {
          ...sync,
          rounds: makeRounds(
            target.id,
            Array.from({ length: 36 }, (_, index) =>
              index % 5 === 0 ? 'yellow' : 'green'
            )
          ),
        },
      }
    })
    mockQualitySnapshot(historySnapshot)
    renderPage()
    await screen.findByText('1 degraded')

    const cards = screen.getAllByRole('heading', { level: 2 })
    expect(cards).toHaveLength(4)
    let visibleBars = 0
    for (const heading of cards) {
      const card = heading.closest('[data-slot=card]') as HTMLElement
      const ticks = within(card).getAllByRole('button', {
        name: /open the round report/,
      })
      expect(ticks).toHaveLength(30)
      const hidden = ticks.filter((tick) => tick.classList.contains('hidden'))
      const visible = ticks.filter((tick) => !tick.classList.contains('hidden'))
      expect(hidden).toHaveLength(20)
      expect(visible).toHaveLength(10)
      for (const bar of visible) {
        expect(bar).toHaveClass('min-w-6', 'h-8', 'lg:h-7', 'flex-1')
        expect(bar).toHaveAccessibleName(/open the round report/)
      }
      visibleBars += visible.length
    }
    expect(visibleBars).toBe(40)

    const pro = cards[0].closest('[data-slot=card]') as HTMLElement
    const proVisible = within(pro)
      .getAllByRole('button', { name: /open the round report/ })
      .filter((tick) => !tick.classList.contains('hidden'))
    const lastVisibleTick = proVisible.at(-1)
    expect(lastVisibleTick).toBeDefined()
    if (lastVisibleTick) await user.click(lastVisibleTick)
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('Round 36 / 36')).toBeInTheDocument()
  })

  it('eager-loads only the first group hero and lazy-loads every other thumbnail', async () => {
    renderPage()
    await screen.findByText('1 degraded')

    const pro = screen
      .getByRole('heading', { name: 'GPT Pro #1' })
      .closest('[data-slot=card]') as HTMLElement
    const proImages = within(pro).getAllByRole('img', {
      name: 'Pelican riding a bicycle',
    })
    expect(proImages).toHaveLength(3)
    expect(proImages[0]).toHaveAttribute('loading', 'eager')
    expect(proImages[0]).toHaveAttribute('decoding', 'async')
    expect(proImages[0]).toHaveAttribute('fetchpriority', 'high')
    for (const mini of proImages.slice(1)) {
      expect(mini).toHaveAttribute('loading', 'lazy')
      expect(mini).toHaveAttribute('decoding', 'async')
      expect(mini).toHaveAttribute('fetchpriority', 'low')
    }
    const enterprise = screen
      .getByRole('heading', { name: 'GPT 企业' })
      .closest('[data-slot=card]') as HTMLElement
    const enterpriseHero = within(enterprise).getByRole('img', {
      name: 'Pelican riding a bicycle',
    })
    expect(enterpriseHero).toHaveAttribute('loading', 'lazy')
    expect(enterpriseHero).toHaveAttribute('decoding', 'async')
    expect(enterpriseHero).toHaveAttribute('fetchpriority', 'low')
  })

  it('refreshes memoized group cards when the server snapshot changes', async () => {
    const user = userEvent.setup()
    let current = structuredClone(snapshot)
    vi.mocked(api.get).mockImplementation(async (url: string) => {
      if (url === '/api/quality/gpt/round-detail') {
        return { data: { success: true, data: roundDetail } }
      }
      if (url === '/api/quality/gpt/bank') {
        return { data: { success: true, data: bank } }
      }
      return { data: { success: true, data: current } }
    })
    renderPage()
    await screen.findByText('1 degraded')
    const pro = screen
      .getByRole('heading', { name: 'GPT Pro #1' })
      .closest('[data-slot=card]') as HTMLElement
    expect(within(pro).getByTitle('View jev check details')).toHaveTextContent(
      '0.92'
    )

    const nextSnapshot = structuredClone(snapshot)
    const proSync = nextSnapshot.targets?.[0]?.upstream_sync
    if (proSync?.jev) proSync.jev.score = 0.55
    if (nextSnapshot.upstream_meta) {
      nextSnapshot.upstream_meta.synced_at = '2026-12-29T06:01:00Z'
    }
    current = nextSnapshot
    await user.click(screen.getByRole('button', { name: 'Refresh' }))

    await waitFor(() =>
      expect(
        within(pro).getByTitle('View jev check details')
      ).toHaveTextContent('0.55')
    )
    expect(screen.getByText('Last refresh 14:01:00')).toBeInTheDocument()
  })
})
