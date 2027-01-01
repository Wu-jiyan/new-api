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
import { fireEvent, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { useTokenCountDisplayStore } from '@/stores/token-count-display-store'

import type {
  ModelHistorySeries,
  ModelRanking,
  VendorRanking,
  VendorShareSeries,
} from '../../types'
import { MarketShareSection } from '../market-share-section'
import { ModelsSection } from '../models-section'

vi.mock('@/lib/lobe-icon', () => ({
  getLobeIcon: () => null,
}))

vi.mock('@/lib/use-chart-theme', () => ({
  useChartTheme: () => ({ resolvedTheme: 'light', themeReady: false }),
}))

vi.mock('@visactor/react-vchart', () => ({
  VChart: () => null,
}))

vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  Link: (props: {
    children?: ReactNode
    title?: string
    'aria-label'?: string
    className?: string
    params?: { modelId?: string }
  }) => (
    <a
      href={`/pricing/${props.params?.modelId ?? ''}`}
      title={props.title}
      aria-label={props['aria-label']}
      className={props.className}
    >
      {props.children}
    </a>
  ),
}))

const EMPTY_MODEL_HISTORY: ModelHistorySeries = {
  points: [],
  models: [],
  buckets: 0,
}

const EMPTY_VENDOR_HISTORY: VendorShareSeries = {
  points: [],
  vendors: [],
  buckets: 0,
}

function modelRow(overrides: Partial<ModelRanking> = {}): ModelRanking {
  return {
    rank: 1,
    model_name: 'deepseek/deepseek-v4.1-flash-1214',
    vendor: 'DeepSeek',
    category: 'all',
    total_tokens: 1_234_567,
    share: 0.2,
    growth_pct: 12.5,
    ...overrides,
  }
}

function vendorRow(overrides: Partial<VendorRanking> = {}): VendorRanking {
  return {
    rank: 1,
    vendor: 'DeepSeek',
    total_tokens: 1_234_567,
    share: 0.2,
    growth_pct: 12.5,
    models_count: 3,
    top_model: 'deepseek/deepseek-v4.1-flash-1214',
    ...overrides,
  }
}

describe('Rankings section token counts', () => {
  beforeEach(() => {
    useTokenCountDisplayStore.setState({ expanded: false, collapsed: false })
  })

  afterEach(() => {
    useTokenCountDisplayStore.setState({ expanded: false, collapsed: false })
  })

  test('the Top Models total keeps the compact value until clicked and then matches exact leaderboard counts', () => {
    render(
      <ModelsSection
        history={EMPTY_MODEL_HISTORY}
        period='week'
        rows={[
          modelRow(),
          modelRow({
            rank: 2,
            model_name: 'openai/gpt-5',
            total_tokens: 2_500_000,
          }),
        ]}
      />
    )

    const total = screen.getByRole('button', { name: '3.73M' })
    expect(total).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByRole('button', { name: '1.23M' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '2.50M' })).toBeInTheDocument()

    fireEvent.click(total)

    expect(screen.getByRole('button', { name: '3,734,567' })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
    expect(screen.getByRole('button', { name: '1,234,567' })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
    expect(screen.getByRole('button', { name: '2,500,000' })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
  })

  test('a vendor token count starts compact, toggles to exact and stays in sync with another section', () => {
    render(
      <>
        <ModelsSection
          history={EMPTY_MODEL_HISTORY}
          period='week'
          rows={[modelRow({ total_tokens: 2_500_000 })]}
        />
        <MarketShareSection
          history={EMPTY_VENDOR_HISTORY}
          period='week'
          rows={[vendorRow()]}
        />
      </>
    )

    const vendorCount = screen.getByRole('button', { name: '1.23M' })
    fireEvent.click(vendorCount)

    expect(screen.getByRole('button', { name: '1,234,567' })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
    const modelCounts = screen.getAllByRole('button', { name: '2,500,000' })
    expect(modelCounts).toHaveLength(2)
    for (const count of modelCounts) {
      expect(count).toHaveAttribute('aria-pressed', 'true')
    }
    expect(screen.getByText('20.0%')).toBeInTheDocument()
  })
})
