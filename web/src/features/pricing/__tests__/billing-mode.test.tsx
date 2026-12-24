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
import { render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createJSONStorage } from 'zustand/middleware'

import { api } from '@/lib/api'
import {
  DEFAULT_CURRENCY_CONFIG,
  useSystemConfigStore,
} from '@/stores/system-config-store'

import { ModelCard } from '../components/model-card'
import { ModelDetailsContent } from '../components/model-details'
import type { PricingModel } from '../types'

vi.mock('@visactor/react-vchart', () => ({ VChart: () => null }))

// One `tier("base", ...)` is a flat rate; only several tiers vary the price.
const singleTierModel: PricingModel = {
  id: 1,
  model_name: 'single-tier-model',
  quota_type: 0,
  model_ratio: 1,
  completion_ratio: 1,
  enable_groups: ['default'],
  billing_mode: 'tiered_expr',
  billing_expr: 'tier("base", p * 2 + c * 8)',
}

const multiTierModel: PricingModel = {
  ...singleTierModel,
  id: 2,
  model_name: 'multi-tier-model',
  billing_expr:
    'len <= 200000 ? tier("standard", p * 2 + c * 8) : tier("long", p * 4 + c * 16)',
}

function renderDetails(model: PricingModel) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return render(
    <QueryClientProvider client={queryClient}>
      <ModelDetailsContent
        model={model}
        groupRatio={{ default: 1 }}
        usableGroup={{ default: 'Default' }}
        endpointMap={{}}
        autoGroups={[]}
        priceRate={1}
        usdExchangeRate={1}
        tokenUnit='M'
      />
    </QueryClientProvider>
  )
}

beforeEach(() => {
  const storage = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => {
      storage.set(key, value)
    },
    removeItem: (key: string) => {
      storage.delete(key)
    },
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
  vi.spyOn(api, 'get').mockResolvedValue({
    data: {
      success: true,
      data: {
        groups: [],
        summary: { avg_latency_ms: 900, success_rate: 99.5, avg_tps: 40 },
      },
    },
  })
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  useSystemConfigStore
    .getState()
    .setConfig({ currency: { ...DEFAULT_CURRENCY_CONFIG } })
})

describe('model billing mode label', () => {
  it('labels a single-tier expression as usage-based pricing on the card', () => {
    render(<ModelCard model={singleTierModel} onClick={vi.fn()} />)

    expect(screen.getByText('Token-based')).toBeVisible()
    expect(screen.queryByText('Dynamic Pricing')).not.toBeInTheDocument()
  })

  it('labels a multi-tier expression as dynamic pricing on the card', () => {
    render(<ModelCard model={multiTierModel} onClick={vi.fn()} />)

    expect(screen.getByText('Dynamic Pricing')).toBeVisible()
    expect(screen.queryByText('Token-based')).not.toBeInTheDocument()
  })

  it('keeps the dynamic-pricing breakdown out of a single-tier expression', () => {
    renderDetails(singleTierModel)

    // The header badge and the catalogue "Type" cell both carry the label.
    expect(screen.getAllByText('Token-based').length).toBeGreaterThan(0)
    expect(screen.queryByText('Dynamic Pricing')).not.toBeInTheDocument()
    expect(screen.queryByText('Tiered price table')).not.toBeInTheDocument()
    // The base price card still quotes the single tier's rates.
    expect(screen.getAllByText('$2').length).toBeGreaterThan(0)
  })

  it('shows the tier table for a multi-tier expression', () => {
    renderDetails(multiTierModel)

    expect(screen.getAllByText('Dynamic Pricing').length).toBeGreaterThan(0)
    expect(screen.getByText('Tiered price table')).toBeVisible()
  })
})
