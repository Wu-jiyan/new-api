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
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { api } from '@/lib/api'

import { QualityPage } from '..'
import type {
  GptQualityGroup,
  GptQualityRun,
  GptQualitySnapshot,
} from '../types'

// The page only needs its own body here; the public shell pulls router and
// status context that is irrelevant to the behaviour under test.
vi.mock('@/components/layout', () => ({
  PublicLayout: (props: { children: ReactNode }) => <div>{props.children}</div>,
}))

function makeRun(
  overrides: Partial<GptQualityRun> & { id: string }
): GptQualityRun {
  return {
    status: 'success',
    has_result: true,
    created_at: '2026-12-29T05:00:00Z',
    expires_at: '2026-12-30T05:00:00Z',
    model: 'gpt-6.3-astra',
    ttft_ms: 96920,
    duration_ms: 310534,
    output_tokens: 36900,
    format: 'svg',
    artwork_url: `/api/quality/gpt/runs/${overrides.id}/artwork`,
    thumb_url: `/api/quality/gpt/runs/${overrides.id}/thumb`,
    ...overrides,
  }
}

const proRuns: GptQualityRun[] = [
  makeRun({
    id: 'gpt-pro_20261229_1300',
    judge: {
      score: 18,
      confidence: 91,
      status: 'passed',
      reason: 'The pelican keeps its shape and shading.',
      model: 'gpt-6.2-sol',
    },
  }),
  makeRun({
    id: 'gpt-pro_20261229_1200',
    status: 'failed',
    has_result: false,
    created_at: '2026-12-29T04:00:00Z',
    artwork_url: '',
    thumb_url: '',
    ttft_ms: 0,
    duration_ms: 1200,
  }),
]

const enterpriseRuns: GptQualityRun[] = [
  makeRun({
    id: 'gpt-enterprise_20261229_1305',
    created_at: '2026-12-29T05:05:00Z',
  }),
]

function makeGroup(
  overrides: Partial<GptQualityGroup> & { id: string; name: string }
): GptQualityGroup {
  return {
    subtitle: '',
    model: 'gpt-6.3-astra',
    stats: { passed: 1, total: 2, avg_score: 18.2, grade_label: 'Watch' },
    runs: [],
    ...overrides,
  }
}

const snapshot: GptQualitySnapshot = {
  updated_at: '2026-12-29T06:00:00Z',
  model: 'gpt-6.3-astra',
  interval_minutes: 60,
  config_enabled: true,
  groups: [
    makeGroup({ id: 'gpt-pro', name: 'GPT Pro #1', runs: proRuns }),
    makeGroup({
      id: 'gpt-enterprise',
      name: 'GPT 企业',
      subtitle: 'Fast / UltraFast',
      runs: enterpriseRuns,
    }),
  ],
}

function successPayload(data: GptQualitySnapshot = snapshot) {
  return { data: { success: true, data } }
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
  vi.spyOn(api, 'get').mockResolvedValue(successPayload())
})

describe('GPT quality page', () => {
  it('shows the newest run of the first group by default', async () => {
    renderPage()

    const frame = await screen.findByTitle('Artwork')
    expect(frame).toHaveAttribute(
      'src',
      '/api/quality/gpt/runs/gpt-pro_20261229_1300/artwork'
    )
    expect(screen.getByRole('tab', { name: /GPT Pro #1/ })).toHaveAttribute(
      'aria-selected',
      'true'
    )
    expect(screen.getByText('2026-12-29 13:00')).toBeInTheDocument()
    expect(screen.getByText(/Judge observation/)).toBeInTheDocument()
  })

  it('switches the record list when another group tab is selected', async () => {
    const user = userEvent.setup()
    renderPage()
    await screen.findByTitle('Artwork')

    await user.click(screen.getByRole('tab', { name: /GPT 企业/ }))

    const frame = screen.getByTitle('Artwork')
    expect(frame).toHaveAttribute(
      'src',
      '/api/quality/gpt/runs/gpt-enterprise_20261229_1305/artwork'
    )
    expect(screen.getByRole('tab', { name: /GPT 企业/ })).toHaveAttribute(
      'aria-selected',
      'true'
    )
  })

  it('moves to older and newer records and stops at the boundaries', async () => {
    const user = userEvent.setup()
    renderPage()
    await screen.findByTitle('Artwork')
    expect(screen.getByRole('button', { name: 'Newer record' })).toBeDisabled()

    await user.click(screen.getByRole('button', { name: 'Older record' }))

    expect(
      screen.getByText(/This request failed and produced no artwork/)
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Older record' })).toBeDisabled()

    await user.click(screen.getByRole('button', { name: 'Newer record' }))

    expect(await screen.findByTitle('Artwork')).toHaveAttribute(
      'src',
      '/api/quality/gpt/runs/gpt-pro_20261229_1300/artwork'
    )
  })

  it('loads the SVG source text and offers a download when the source view is selected', async () => {
    const user = userEvent.setup()
    const source = '<svg xmlns="http://www.w3.org/2000/svg"></svg>'
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      text: async () => source,
    })
    vi.stubGlobal('fetch', fetchMock)
    renderPage()
    await screen.findByTitle('Artwork')

    await user.click(screen.getByRole('tab', { name: 'Artwork source' }))

    expect(await screen.findByText(source)).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/quality/gpt/runs/gpt-pro_20261229_1300/artwork',
      expect.anything()
    )
    expect(screen.getByRole('button', { name: 'Download SVG' })).toBeEnabled()
  })

  it('shows the empty state when no record is available', async () => {
    vi.spyOn(api, 'get').mockResolvedValue(
      successPayload({ ...snapshot, groups: [] })
    )
    renderPage()

    expect(
      await screen.findByText('No detection records in the last 24 hours.')
    ).toBeInTheDocument()
    expect(screen.queryByTitle('Artwork')).not.toBeInTheDocument()
  })

  it('retries after the request fails', async () => {
    const user = userEvent.setup()
    vi.spyOn(api, 'get')
      .mockRejectedValueOnce(new Error('Network error'))
      .mockResolvedValueOnce(successPayload())
    renderPage()

    expect(
      await screen.findByText('Unable to load detection records')
    ).toBeInTheDocument()
    expect(screen.getByText('Network error')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Retry' }))

    expect(await screen.findByTitle('Artwork')).toBeInTheDocument()
  })

  it('opens the detection records sheet on a phone and selects a record from it', async () => {
    const user = userEvent.setup()
    renderPage()
    await screen.findByTitle('Artwork')

    await user.click(screen.getByRole('button', { name: 'Detection records' }))

    const dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: /12:00/ }))

    expect(
      screen.getByText(/This request failed and produced no artwork/)
    ).toBeInTheDocument()
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    )
  })
})
