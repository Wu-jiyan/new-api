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
import userEvent from '@testing-library/user-event'
import type { MouseEvent, ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  DEFAULT_CURRENCY_CONFIG,
  useSystemConfigStore,
} from '@/stores/system-config-store'

import { PricingTable } from '../components/pricing-table'
import type { PricingModel } from '../types'

vi.mock('@/lib/lobe-icon', () => ({
  getLobeIcon: () => null,
}))

// The router link is the navigation boundary. Render it as a real anchor so
// role/name/title assertions exercise what the user sees, and keep the
// preventDefault + onClick handoff a TanStack Link performs in the app.
vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  Link: (props: {
    children?: ReactNode
    title?: string
    'aria-label'?: string
    className?: string
    params?: { modelId?: string }
    onClick?: (event: MouseEvent<HTMLAnchorElement>) => void
  }) => (
    <a
      href={`/pricing/${props.params?.modelId ?? ''}`}
      title={props.title}
      aria-label={props['aria-label']}
      className={props.className}
      onClick={(event) => {
        event.preventDefault()
        props.onClick?.(event)
      }}
    >
      {props.children}
    </a>
  ),
}))

function pricingModel(overrides: Partial<PricingModel> = {}): PricingModel {
  return {
    id: 1,
    model_name: 'model-a',
    quota_type: 0,
    model_ratio: 1,
    completion_ratio: 3,
    enable_groups: ['default'],
    group_ratio: { default: 1 },
    ...overrides,
  }
}

function headerColumnIds(): string[] {
  return [...document.querySelectorAll('th[data-column-id]')].map(
    (header) => header.getAttribute('data-column-id') ?? ''
  )
}

beforeEach(() => {
  useSystemConfigStore.getState().setConfig({
    currency: { ...DEFAULT_CURRENCY_CONFIG, quotaDisplayType: 'USD' },
  })
})

afterEach(() => {
  useSystemConfigStore.getState().setConfig({
    currency: { ...DEFAULT_CURRENCY_CONFIG },
  })
})

describe('PricingTable keyboard and link navigation', () => {
  it('renders the model name as a link to the details page without triggering the row click', async () => {
    const onModelClick = vi.fn()
    const user = userEvent.setup()
    render(
      <PricingTable
        models={[pricingModel({ model_name: 'deepseek-v4.1' })]}
        onModelClick={onModelClick}
      />
    )

    const link = screen.getByRole('link', { name: 'deepseek-v4.1' })
    expect(link).toHaveAttribute('href', '/pricing/deepseek-v4.1')
    expect(link).toHaveAttribute('title', 'deepseek-v4.1')

    await user.click(link)
    expect(onModelClick).not.toHaveBeenCalled()
  })

  it('opens the details drawer with Enter and Space on the focused row while plain row clicks still work', async () => {
    const onModelClick = vi.fn()
    render(
      <PricingTable
        models={[pricingModel({ model_name: 'model-a' })]}
        onModelClick={onModelClick}
      />
    )

    const link = screen.getByRole('link', { name: 'model-a' })
    const row = link.closest('tr') as HTMLTableRowElement
    expect(row).toHaveAttribute('tabindex', '0')

    row.focus()
    expect(row).toHaveFocus()
    fireEvent.keyDown(row, { key: 'Enter' })
    expect(onModelClick).toHaveBeenCalledTimes(1)
    expect(onModelClick).toHaveBeenLastCalledWith('model-a')

    fireEvent.keyDown(row, { key: ' ' })
    expect(onModelClick).toHaveBeenCalledTimes(2)
    expect(onModelClick).toHaveBeenLastCalledWith('model-a')

    // Enter on the link itself belongs to the link, not the row shortcut.
    fireEvent.keyDown(link, { key: 'Enter' })
    expect(onModelClick).toHaveBeenCalledTimes(2)

    await userEvent.setup().click(row)
    expect(onModelClick).toHaveBeenCalledTimes(3)
  })
})

describe('PricingTable responsive layout', () => {
  it('hides low-priority columns below md and keeps the model column pinned in the scroll container', () => {
    render(<PricingTable models={[pricingModel()]} onModelClick={vi.fn()} />)

    expect(headerColumnIds()).toEqual(['model_name', 'quota_type', 'price'])

    const modelHeader = document.querySelector(
      'th[data-column-id="model_name"]'
    ) as HTMLElement
    const modelCell = document.querySelector(
      'td[data-column-id="model_name"]'
    ) as HTMLElement
    expect(modelHeader).toHaveClass('sticky', 'left-0')
    expect(modelCell).toHaveClass('sticky', 'left-0')

    const table = screen.getByRole('table')
    const scrollContainer = table.closest(
      '[data-slot="table-container"]'
    ) as HTMLElement
    expect(scrollContainer).toHaveClass('overflow-x-auto')
    expect(table.parentElement).toBe(scrollContainer)
  })

  it('shows every column again from md upwards', () => {
    const original = window.matchMedia
    vi.spyOn(window, 'matchMedia').mockImplementation((query: string) => ({
      ...original(query),
      matches: query.includes('min-width: 768px') || original(query).matches,
    }))

    render(<PricingTable models={[pricingModel()]} onModelClick={vi.fn()} />)

    expect(headerColumnIds()).toEqual([
      'model_name',
      'quota_type',
      'price',
      'cached_price',
      'vendor_name',
      'tags',
      'supported_endpoint_types',
      'enable_groups',
    ])
  })
})
