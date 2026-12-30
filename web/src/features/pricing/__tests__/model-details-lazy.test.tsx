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
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { api } from '@/lib/api'
import {
  DEFAULT_CURRENCY_CONFIG,
  useSystemConfigStore,
} from '@/stores/system-config-store'

import { ModelDetailsContent } from '../components/model-details'
import type { PricingModel } from '../types'

const loaded = vi.hoisted(() => ({ performance: 0, api: 0 }))

vi.mock('../components/model-details-performance', () => {
  loaded.performance += 1
  return {
    ModelDetailsPerformance: () => (
      <div data-testid='performance-panel'>Performance panel</div>
    ),
  }
})

vi.mock('../components/model-details-api', () => {
  loaded.api += 1
  return {
    ModelDetailsApi: () => <div data-testid='api-panel'>API panel</div>,
  }
})

const MODEL: PricingModel = {
  id: 1,
  model_name: 'catalogue-model',
  description: 'Catalogue model description',
  quota_type: 0,
  model_ratio: 1,
  completion_ratio: 3,
  enable_groups: ['default'],
  group_ratio: { default: 1 },
}

function renderDetails() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return render(
    <QueryClientProvider client={queryClient}>
      <ModelDetailsContent
        model={MODEL}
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
}

beforeEach(() => {
  useSystemConfigStore.getState().setConfig({
    currency: { ...DEFAULT_CURRENCY_CONFIG, quotaDisplayType: 'USD' },
  })
  vi.spyOn(api, 'get').mockResolvedValue({
    data: {
      success: true,
      data: {
        summary: { avg_latency_ms: 900, success_rate: 99.5, avg_tps: 40 },
      },
    },
  })
})

describe('model detail lazy panels', () => {
  it('does not load the performance or API panel modules until their tabs are selected', async () => {
    const user = userEvent.setup()
    renderDetails()

    expect(await screen.findByRole('tab', { name: 'Overview' })).toBeVisible()
    expect(loaded.performance).toBe(0)
    expect(loaded.api).toBe(0)

    await user.click(screen.getByRole('tab', { name: 'Performance' }))
    expect(await screen.findByTestId('performance-panel')).toBeVisible()
    expect(loaded.performance).toBe(1)
    expect(loaded.api).toBe(0)

    await user.click(screen.getByRole('tab', { name: 'API' }))
    expect(await screen.findByTestId('api-panel')).toBeVisible()
    expect(loaded.api).toBe(1)
  })
})
