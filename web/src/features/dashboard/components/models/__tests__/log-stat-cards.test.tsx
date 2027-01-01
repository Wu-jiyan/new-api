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
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import i18n from 'i18next'
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'

import { getUserQuotaDates } from '@/features/dashboard/api'
import type {
  DashboardFilters,
  QuotaDataItem,
} from '@/features/dashboard/types'
import { useTokenCountDisplayStore } from '@/stores/token-count-display-store'

import { LogStatCards } from '../log-stat-cards'

vi.mock('@/features/dashboard/api', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('@/features/dashboard/api')>()
  return { ...actual, getUserQuotaDates: vi.fn() }
})

const ONE_HOUR_FILTERS: DashboardFilters = {
  start_timestamp: new Date(1_700_000_000_000),
  end_timestamp: new Date(1_700_003_600_000),
}

const MIXED_ROWS: QuotaDataItem[] = [
  {
    created_at: 1_700_000_000,
    count: 987_654_321,
    quota: 5_000_000,
    token_used: 1_234_567,
    cache_read_tokens: 12_345,
    cache_creation_tokens: 123_456_789,
  },
]

const SMALL_ROWS: QuotaDataItem[] = [
  {
    created_at: 1_700_000_000,
    count: 42,
    quota: 1_000,
    token_used: 1_234,
    cache_read_tokens: 12_345,
    cache_creation_tokens: 99_999,
  },
]

function card(name: string) {
  return screen.getByRole('group', { name })
}

function cardText(name: string) {
  // The card's last titled element is its value, titled with the exact full value.
  return within(card(name)).getAllByTitle(/./).at(-1)?.textContent ?? ''
}

function mockRows(rows: QuotaDataItem[]) {
  vi.mocked(getUserQuotaDates).mockResolvedValue({ success: true, data: rows })
}

beforeEach(() => {
  vi.mocked(getUserQuotaDates).mockReset()
  useTokenCountDisplayStore.setState({ expanded: false, collapsed: false })
})

afterEach(() => {
  useTokenCountDisplayStore.setState({ expanded: false, collapsed: false })
  vi.mocked(getUserQuotaDates).mockReset()
})

describe('LogStatCards token display', () => {
  it('keeps the legacy compact or exact default per token card and switches them together', async () => {
    mockRows(MIXED_ROWS)
    const user = userEvent.setup()
    render(<LogStatCards filters={ONE_HOUR_FILTERS} />)

    const tokensButton = await within(card('Total Tokens')).findByRole('button')
    const cacheReadButton = within(card('Cache Read')).getByRole('button')
    const cacheWriteButton = within(card('Cache Write')).getByRole('button')

    // Old rule: formatted full value longer than 7 characters is compact.
    expect(tokensButton).toHaveTextContent(/^1\.2M$/)
    expect(cacheReadButton).toHaveTextContent(/^12,345$/)
    expect(cacheWriteButton).toHaveTextContent(/^123\.5M$/)
    expect(tokensButton).toHaveAttribute('aria-pressed', 'false')
    expect(cacheReadButton).toHaveAttribute('aria-pressed', 'true')
    expect(cacheWriteButton).toHaveAttribute('aria-pressed', 'false')

    const readOnlyNames = [
      'Total Count',
      'Total Quota',
      'Average RPM',
      'Average TPM',
    ]
    const readOnlyBefore = readOnlyNames.map(cardText)
    expect(cardText('Total Count')).toBe('987.7M')
    expect(cardText('Total Quota')).not.toBe('')
    expect(cardText('Total Quota')).not.toBe('--')
    expect(cardText('Average RPM')).toBe('16.5M')
    expect(cardText('Average TPM')).toBe('20.6K')
    for (const name of readOnlyNames) {
      expect(within(card(name)).queryByRole('button')).not.toBeInTheDocument()
    }

    // Clicking the exact card collapses every token card to compact notation.
    await user.click(cacheReadButton)
    expect(within(card('Total Tokens')).getByRole('button')).toHaveTextContent(
      /^1\.2M$/
    )
    expect(within(card('Cache Read')).getByRole('button')).toHaveTextContent(
      /^12\.3K$/
    )
    expect(within(card('Cache Write')).getByRole('button')).toHaveTextContent(
      /^123\.5M$/
    )

    // Clicking a compact card expands every token card to exact notation.
    await user.click(within(card('Total Tokens')).getByRole('button'))
    expect(within(card('Total Tokens')).getByRole('button')).toHaveTextContent(
      /^1,234,567$/
    )
    expect(within(card('Cache Read')).getByRole('button')).toHaveTextContent(
      /^12,345$/
    )
    expect(within(card('Cache Write')).getByRole('button')).toHaveTextContent(
      /^123,456,789$/
    )
    for (const name of ['Total Tokens', 'Cache Read', 'Cache Write']) {
      expect(within(card(name)).getByRole('button')).toHaveAttribute(
        'aria-pressed',
        'true'
      )
    }

    expect(readOnlyNames.map(cardText)).toEqual(readOnlyBefore)
    for (const name of readOnlyNames) {
      expect(within(card(name)).queryByRole('button')).not.toBeInTheDocument()
    }
  })

  it('starts every token card exact when its full value fits inline', async () => {
    mockRows(SMALL_ROWS)
    const user = userEvent.setup()
    render(<LogStatCards filters={ONE_HOUR_FILTERS} />)

    const tokensButton = await within(card('Total Tokens')).findByRole('button')
    expect(tokensButton).toHaveTextContent(/^1,234$/)
    expect(within(card('Cache Read')).getByRole('button')).toHaveTextContent(
      /^12,345$/
    )
    expect(within(card('Cache Write')).getByRole('button')).toHaveTextContent(
      /^99,999$/
    )
    for (const name of ['Total Tokens', 'Cache Read', 'Cache Write']) {
      expect(within(card(name)).getByRole('button')).toHaveAttribute(
        'aria-pressed',
        'true'
      )
    }

    await user.click(tokensButton)
    expect(within(card('Total Tokens')).getByRole('button')).toHaveTextContent(
      /^1\.2K$/
    )
    expect(within(card('Cache Read')).getByRole('button')).toHaveTextContent(
      /^12\.3K$/
    )
    expect(within(card('Cache Write')).getByRole('button')).toHaveTextContent(
      /^100K$/
    )
    for (const name of ['Total Tokens', 'Cache Read', 'Cache Write']) {
      expect(within(card(name)).getByRole('button')).toHaveAttribute(
        'aria-pressed',
        'false'
      )
    }
  })

  it('keeps loading and error states free of token toggles', async () => {
    let rejectRequest!: (error: Error) => void
    vi.mocked(getUserQuotaDates).mockReturnValue(
      new Promise((_resolve, reject) => {
        rejectRequest = reject
      })
    )
    render(<LogStatCards filters={ONE_HOUR_FILTERS} />)

    const tokensCard = card('Total Tokens')
    expect(tokensCard).toHaveAttribute('aria-busy', 'true')
    expect(within(tokensCard).queryByRole('button')).not.toBeInTheDocument()

    rejectRequest(new Error('request failed'))

    await waitFor(() =>
      expect(
        screen.getByRole('group', { name: 'Total Tokens' })
      ).toHaveAttribute('aria-busy', 'false')
    )
    expect(within(tokensCard).getByText('--')).toBeVisible()
    expect(within(tokensCard).queryByRole('button')).not.toBeInTheDocument()
  })

  it('uses the locale grouping length and compact units for the default mode', async () => {
    await i18n.changeLanguage('zhCN')
    try {
      mockRows([
        {
          created_at: 1_700_000_000,
          count: 1,
          quota: 0,
          token_used: 123_456,
          cache_read_tokens: 123_456,
          cache_creation_tokens: 1_234_567,
        },
      ])
      render(<LogStatCards filters={ONE_HOUR_FILTERS} />)

      // 123,456 is seven characters and stays exact; 1,234,567 is longer and starts compact.
      const tokensButton = await within(card('Total Tokens')).findByRole(
        'button'
      )
      expect(tokensButton).toHaveTextContent(/^123,456$/)
      expect(tokensButton).toHaveAttribute('aria-pressed', 'true')
      expect(within(card('Cache Read')).getByRole('button')).toHaveTextContent(
        /^123,456$/
      )
      expect(within(card('Cache Write')).getByRole('button')).toHaveTextContent(
        /^123\.5万$/
      )

      await userEvent
        .setup()
        .click(within(card('Cache Write')).getByRole('button'))
      expect(within(card('Cache Write')).getByRole('button')).toHaveTextContent(
        /^1,234,567$/
      )
      expect(
        within(card('Total Tokens')).getByRole('button')
      ).toHaveTextContent(/^123,456$/)
    } finally {
      await i18n.changeLanguage('en')
    }
  })
})
