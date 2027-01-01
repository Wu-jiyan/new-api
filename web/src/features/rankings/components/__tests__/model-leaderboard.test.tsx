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

import type { ModelRanking } from '../../types'
import { ModelLeaderboard } from '../model-leaderboard'

vi.mock('@/lib/lobe-icon', () => ({
  getLobeIcon: () => null,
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

// Long catalog names share a prefix and only differ in the version suffix,
// which is exactly what the old single-line truncate hid on a phone.
const LONG_MODEL_NAME = 'deepseek/deepseek-v4.1-flash-1214'

function modelRow(overrides: Partial<ModelRanking> = {}): ModelRanking {
  return {
    rank: 1,
    model_name: LONG_MODEL_NAME,
    vendor: 'DeepSeek',
    category: 'all',
    total_tokens: 1_234_567,
    share: 0.2,
    growth_pct: 12.5,
    ...overrides,
  }
}

describe('ModelLeaderboard model name layout', () => {
  test('a long model version wraps to two lines and keeps its full name in title and aria-label', () => {
    render(<ModelLeaderboard rows={[modelRow()]} />)

    const link = screen.getByRole('link', { name: LONG_MODEL_NAME })
    expect(link).toHaveAttribute('href', `/pricing/${LONG_MODEL_NAME}`)
    expect(link).toHaveAttribute('title', LONG_MODEL_NAME)
    expect(link).toHaveAttribute('aria-label', LONG_MODEL_NAME)
    expect(link).toHaveClass('line-clamp-2', 'break-all')
    expect(link).not.toHaveClass('truncate')
  })

  test('the compact variant keeps the same two-line and tooltip contract', () => {
    render(<ModelLeaderboard variant='compact' rows={[modelRow()]} />)

    const link = screen.getByRole('link', { name: LONG_MODEL_NAME })
    expect(link).toHaveAttribute('title', LONG_MODEL_NAME)
    expect(link).toHaveClass('line-clamp-2', 'break-all')
    expect(link).not.toHaveClass('truncate')
  })
})

describe('ModelLeaderboard token count display', () => {
  beforeEach(() => {
    useTokenCountDisplayStore.setState({ expanded: false, collapsed: false })
  })

  afterEach(() => {
    useTokenCountDisplayStore.setState({ expanded: false, collapsed: false })
  })

  test('token counts start with the historical compact value and clicking one switches every other count to exact', () => {
    render(
      <ModelLeaderboard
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

    const first = screen.getByRole('button', { name: '1.23M' })
    const second = screen.getByRole('button', { name: '2.50M' })
    expect(first).toHaveAttribute('aria-pressed', 'false')
    expect(second).toHaveAttribute('aria-pressed', 'false')

    fireEvent.click(first)

    expect(screen.getByRole('button', { name: '1,234,567' })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
    expect(screen.getByRole('button', { name: '2,500,000' })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
    expect(
      screen.queryByRole('button', { name: '1.23M' })
    ).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '2,500,000' }))

    expect(screen.getByRole('button', { name: '1.23M' })).toHaveAttribute(
      'aria-pressed',
      'false'
    )
    expect(screen.getByRole('button', { name: '2.50M' })).toHaveAttribute(
      'aria-pressed',
      'false'
    )
  })

  test('clicking a token count does not open the model pricing link', () => {
    render(<ModelLeaderboard rows={[modelRow()]} />)

    const link = screen.getByRole('link', { name: LONG_MODEL_NAME })
    const linkClick = vi.fn()
    link.addEventListener('click', linkClick)
    const tokenCount = screen.getByRole('button', { name: '1.23M' })

    expect(tokenCount.closest('a')).toBeNull()
    fireEvent.click(tokenCount)

    expect(linkClick).not.toHaveBeenCalled()
    expect(tokenCount).toHaveTextContent('1,234,567')
  })
})
