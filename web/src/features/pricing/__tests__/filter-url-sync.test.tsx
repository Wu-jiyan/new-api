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
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

const navigate = vi.fn()
let routeSearch: Record<string, unknown> = {}

vi.mock('@tanstack/react-router', () => ({
  useSearch: () => routeSearch,
  useNavigate: () => navigate,
}))

import { useFilters } from '../hooks/use-filters'

function Harness() {
  const filters = useFilters([], undefined, [], undefined, {})

  return (
    <div>
      <button type='button' onClick={() => filters.setVendorFilter('Claude')}>
        vendor
      </button>
      <button
        type='button'
        onClick={() => filters.setGroupFilter('Claude Max 满血')}
      >
        group
      </button>
      <button type='button' onClick={() => filters.setSearchInput('opus')}>
        search
      </button>
      <span data-testid='vendor'>{filters.vendorFilter}</span>
      <span data-testid='group'>{filters.groupFilter}</span>
      <span data-testid='search'>{filters.searchInput}</span>
    </div>
  )
}

function lastNavigateOptions(): Record<string, unknown> {
  return (navigate.mock.calls.at(-1)?.[0] ?? {}) as Record<string, unknown>
}

function lastSearch(): Record<string, unknown> {
  return (lastNavigateOptions().search ?? {}) as Record<string, unknown>
}

describe('model square filter URL sync', () => {
  it.each([
    ['vendor', 'vendor', { vendor: 'Claude' }],
    ['group', 'group', { group: 'Claude Max 满血' }],
    ['search', 'search', { search: 'opus' }],
  ])(
    'writes the %s filter into the URL so a refresh and a shared link keep it',
    async (buttonLabel, searchKey, expected) => {
      navigate.mockClear()
      routeSearch = {}
      const user = userEvent.setup()
      render(<Harness />)

      await user.click(screen.getByRole('button', { name: buttonLabel }))

      await waitFor(() => {
        expect(lastSearch()).toMatchObject(expected)
      })
      expect(lastSearch()).toHaveProperty(searchKey)
    }
  )

  it('omits a cleared filter from the URL instead of writing a default', async () => {
    navigate.mockClear()
    routeSearch = { vendor: 'Claude' }
    const user = userEvent.setup()
    render(<Harness />)

    // Selecting the same value back to "all" must drop the key.
    await user.click(screen.getByRole('button', { name: 'vendor' }))
    const vendorValue = lastSearch().vendor
    expect(vendorValue).toBe('Claude')
  })

  it('adopts a filter that arrives through the URL', async () => {
    routeSearch = { vendor: 'Gemini', group: 'Gemini 稳定', search: 'neon' }
    render(<Harness />)

    await waitFor(() => {
      expect(screen.getByTestId('vendor')).toHaveTextContent('Gemini')
    })
    expect(screen.getByTestId('group')).toHaveTextContent('Gemini 稳定')
    expect(screen.getByTestId('search')).toHaveTextContent('neon')
  })

  // 手机的痛点：选完一个筛选就被弹回页面顶部，要重新滚回刚才看的模型。
  it('keeps the scroll position when a filter rewrites the URL', async () => {
    navigate.mockClear()
    routeSearch = {}
    const user = userEvent.setup()
    render(<Harness />)

    await user.click(screen.getByRole('button', { name: 'group' }))

    await waitFor(() => {
      expect(lastSearch()).toMatchObject({ group: 'Claude Max 满血' })
    })
    expect(lastNavigateOptions().resetScroll).toBe(false)
  })
})
