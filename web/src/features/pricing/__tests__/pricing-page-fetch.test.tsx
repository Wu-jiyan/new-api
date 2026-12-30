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
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { Pricing } from '../index'
import type { PricingData, PricingModel } from '../types'

const mockState = vi.hoisted(() => ({
  drawerLoads: 0,
  search: { view: 'table', tokenUnit: 'M' } as Record<string, unknown>,
}))

const pricingApi = vi.hoisted(() => ({ getPricing: vi.fn() }))

vi.mock('../api', () => ({ getPricing: pricingApi.getPricing }))

vi.mock('@/hooks/use-status', () => ({
  useStatus: () => ({ status: null, loading: false, error: null }),
}))

vi.mock('@/components/layout', () => ({
  PublicLayout: (props: { children: React.ReactNode }) => (
    <div>{props.children}</div>
  ),
}))

vi.mock('@tanstack/react-router', () => ({
  useSearch: () => mockState.search,
  useNavigate: () => vi.fn(),
  Link: (props: { children?: React.ReactNode; className?: string }) => (
    <a className={props.className}>{props.children}</a>
  ),
}))

vi.mock('../components/pricing-table', () => ({
  PricingTable: (props: {
    models: PricingModel[]
    onModelClick?: (modelName: string) => void
  }) => (
    <div>
      {props.models.map((model) => (
        <button
          key={model.model_name}
          type='button'
          onClick={() => props.onModelClick?.(model.model_name)}
        >
          {model.model_name}
        </button>
      ))}
    </div>
  ),
}))

vi.mock('../components/model-details', () => {
  mockState.drawerLoads += 1
  return {
    ModelDetailsDrawer: (props: { model: PricingModel }) => (
      <div data-testid='model-details-drawer'>{props.model.model_name}</div>
    ),
  }
})

const MODEL: PricingModel = {
  id: 1,
  model_name: 'fixture-model',
  quota_type: 0,
  model_ratio: 1,
  completion_ratio: 3,
  enable_groups: ['default'],
  group_ratio: { default: 1 },
}

const PRICING: PricingData = {
  success: true,
  data: [MODEL],
  vendors: [{ id: 1, name: 'Fixture' }],
  group_ratio: { default: 1 },
  usable_group: { default: 'Default' },
  supported_endpoint: {},
  auto_groups: ['default'],
}

function renderPricing() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return {
    queryClient,
    ...render(
      <QueryClientProvider client={queryClient}>
        <Pricing />
      </QueryClientProvider>
    ),
  }
}

beforeEach(() => {
  mockState.search = { view: 'table', tokenUnit: 'M' }
  pricingApi.getPricing.mockReset()
})

afterEach(() => {
  vi.clearAllTimers()
})

describe('pricing page data states and lazy details', () => {
  it('does not load the details drawer module until a model is selected', async () => {
    const user = userEvent.setup()
    pricingApi.getPricing.mockResolvedValue(PRICING)
    renderPricing()

    const modelButton = await screen.findByRole('button', {
      name: 'fixture-model',
    })
    expect(mockState.drawerLoads).toBe(0)

    await user.click(modelButton)

    expect(await screen.findByTestId('model-details-drawer')).toBeVisible()
    expect(mockState.drawerLoads).toBe(1)
  })

  it('shows a real error state without retry storms and retries on demand', async () => {
    const user = userEvent.setup()
    pricingApi.getPricing
      .mockRejectedValueOnce(new Error('Service temporarily unavailable'))
      .mockResolvedValueOnce(PRICING)
    renderPricing()

    expect(
      await screen.findByText('Failed to load model pricing')
    ).toBeVisible()
    expect(screen.getByText('Service temporarily unavailable')).toBeVisible()
    expect(pricingApi.getPricing).toHaveBeenCalledTimes(1)

    await user.click(screen.getByRole('button', { name: 'Retry' }))

    expect(
      await screen.findByRole('button', { name: 'fixture-model' })
    ).toBeVisible()
    expect(pricingApi.getPricing).toHaveBeenCalledTimes(2)
    expect(
      screen.queryByText('Failed to load model pricing')
    ).not.toBeInTheDocument()
  })

  it('keeps cached pricing visible with a warning when a refresh fails', async () => {
    pricingApi.getPricing
      .mockResolvedValueOnce(PRICING)
      .mockRejectedValueOnce(new Error('Refresh failed'))
    const { queryClient } = renderPricing()

    expect(
      await screen.findByRole('button', { name: 'fixture-model' })
    ).toBeVisible()

    await act(async () => {
      await queryClient.invalidateQueries({ queryKey: ['pricing'] })
    })

    expect(
      await screen.findByText(
        'Refresh failed. Showing the last successful snapshot.'
      )
    ).toBeVisible()
    expect(screen.getByRole('button', { name: 'fixture-model' })).toBeVisible()
    expect(pricingApi.getPricing).toHaveBeenCalledTimes(2)
  })

  it('shows the normal empty state for a successful empty pricing payload', async () => {
    pricingApi.getPricing.mockResolvedValue({
      ...PRICING,
      data: [],
      vendors: [],
    })
    renderPricing()

    await waitFor(() => {
      expect(screen.getByText('No models found')).toBeVisible()
    })
    expect(
      screen.queryByText('Failed to load model pricing')
    ).not.toBeInTheDocument()
  })
})
