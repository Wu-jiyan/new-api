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
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { TokenCountValue } from '@/components/token-count-value'
import { TokenCountValue as PricingTokenCountValue } from '@/features/pricing/components/token-count-value'
import { useTokenCountDisplayStore } from '@/stores/token-count-display-store'

beforeEach(() => {
  useTokenCountDisplayStore.setState({ expanded: false, collapsed: false })
})

describe('TokenCountValue', () => {
  it('keeps an exact-default count exact, then compacts every token count on click', async () => {
    const user = userEvent.setup()
    render(
      <>
        <TokenCountValue tokens={1_234_567} defaultMode='exact' />
        <TokenCountValue tokens={2_345_678} defaultMode='exact' />
      </>
    )

    const first = screen.getByRole('button', { name: '1,234,567' })
    const second = screen.getByRole('button', { name: '2,345,678' })
    expect(first).toHaveAttribute('aria-pressed', 'true')
    expect(first).toHaveAttribute('title', 'Show the compact token count')

    await user.click(first)

    expect(screen.getByRole('button', { name: '1.23M' })).toHaveAttribute(
      'aria-pressed',
      'false'
    )
    expect(second).toHaveTextContent('2.35M')
    expect(first).toHaveAttribute('title', 'Show the exact token count')

    await user.click(second)
    expect(screen.getByRole('button', { name: '1,234,567' })).toBeVisible()
    expect(screen.getByRole('button', { name: '2,345,678' })).toBeVisible()
  })

  it('keeps a compact-default count compact, then expands it and returns on click', async () => {
    const user = userEvent.setup()
    render(<TokenCountValue tokens={1_500_000} />)

    const compact = screen.getByRole('button', { name: '1.5M' })
    expect(compact).toHaveAttribute('aria-pressed', 'false')
    await user.click(compact)
    const exact = screen.getByRole('button', { name: '1,500,000' })
    expect(exact).toHaveAttribute('aria-pressed', 'true')

    await user.click(exact)
    expect(screen.getByRole('button', { name: '1.5M' })).toHaveAttribute(
      'aria-pressed',
      'false'
    )
  })

  it('uses K/M/B/T suffixes instead of locale-specific compact words', () => {
    render(
      <>
        <TokenCountValue tokens={1_234_000_000} />
        <TokenCountValue tokens={1_234_000_000_000} />
      </>
    )
    expect(screen.getByRole('button', { name: '1.23B' })).toBeVisible()
    expect(screen.getByRole('button', { name: '1.23T' })).toBeVisible()
  })

  it('does not let a token click bubble to a clickable parent', async () => {
    const user = userEvent.setup()
    const open = vi.fn()
    render(
      // Simulates the character gallery card, whose root opens the detail page.
      <div role='button' tabIndex={0} onClick={open}>
        <TokenCountValue tokens={12_000} />
      </div>
    )

    await user.click(
      screen.getByRole('button', { name: '12K', pressed: false })
    )
    expect(open).not.toHaveBeenCalled()
    expect(
      screen.getByRole('button', { name: '12,000', pressed: true })
    ).toBeVisible()
  })

  it('activates from the keyboard without triggering a parent card button', async () => {
    const user = userEvent.setup()
    const open = vi.fn()
    const onParentKeyDown = vi.fn()
    render(
      <div
        role='button'
        tabIndex={0}
        onClick={open}
        onKeyDown={onParentKeyDown}
      >
        <TokenCountValue tokens={12_000} />
      </div>
    )

    const token = screen.getByRole('button', { name: '12K', pressed: false })
    token.focus()
    await user.keyboard('{Enter}')

    expect(open).not.toHaveBeenCalled()
    expect(onParentKeyDown).not.toHaveBeenCalled()
    expect(
      screen.getByRole('button', { name: '12,000', pressed: true })
    ).toBeVisible()
  })

  it('renders zero as a number and hides missing or non-finite counts', () => {
    render(
      <>
        <TokenCountValue tokens={0} />
        <TokenCountValue tokens={undefined} />
        <TokenCountValue tokens={Number.NaN} />
      </>
    )
    expect(screen.getAllByRole('button')).toHaveLength(1)
    expect(screen.getByRole('button', { name: '0' })).toBeVisible()
  })

  it('keeps the pricing wrapper on its historical K/M notation and hides zero', () => {
    render(
      <>
        <PricingTokenCountValue tokens={1_000_000} />
        <PricingTokenCountValue tokens={0} />
      </>
    )
    expect(screen.getAllByRole('button')).toHaveLength(1)
    expect(screen.getByRole('button', { name: '1M' })).toBeVisible()
  })
})
