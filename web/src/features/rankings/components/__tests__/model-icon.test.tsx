import { render, screen } from '@testing-library/react'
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
import type { ReactNode } from 'react'
import { describe, expect, test, vi } from 'vitest'

import type { ModelRanking, RankingMover } from '../../types'
import { RankingModelIcon } from '../model-icon'
import { ModelLeaderboard } from '../model-leaderboard'
import { PulseSection } from '../pulse-section'

// @lobehub/icons pulls emoji-mart JSON through vitest's externalized ESM loader.
// The icon identity is the contract under test, so the loader is stubbed with a
// element that exposes the resolved icon key.
vi.mock('@/lib/lobe-icon', () => ({
  getLobeIcon: (name: string) => (
    <svg data-testid='lobe-icon' data-icon={name} />
  ),
}))

vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  Link: (props: { children?: ReactNode }) => <a>{props.children}</a>,
}))

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { resolvedLanguage: 'en', language: 'en' },
  }),
}))

function modelRow(overrides?: Partial<ModelRanking>): ModelRanking {
  return {
    rank: 1,
    model_name: 'claude-opus-4-6',
    vendor: 'Claude',
    category: 'all',
    total_tokens: 1000,
    share: 1,
    growth_pct: 0,
    ...overrides,
  }
}

function moverRow(overrides?: Partial<RankingMover>): RankingMover {
  return {
    model_name: 'claude-opus-4-6',
    vendor: 'Claude',
    rank_delta: 2,
    current_rank: 3,
    growth_pct: 10,
    ...overrides,
  }
}

function iconKeys(): Array<string | null> {
  return screen
    .queryAllByTestId('lobe-icon')
    .map((node) => node.getAttribute('data-icon'))
}

describe('RankingModelIcon', () => {
  test('resolves the model icon before the vendor icon like the model square', () => {
    render(
      <RankingModelIcon
        icon='ClaudeCode.Color'
        vendorIcon='Claude.Color'
        modelName='claude-opus-4-6'
      />
    )

    expect(iconKeys()).toEqual(['ClaudeCode.Color'])
  })

  test('falls back to the vendor icon when the model has none', () => {
    render(
      <RankingModelIcon vendorIcon='Claude.Color' modelName='claude-opus-4-6' />
    )

    expect(iconKeys()).toEqual(['Claude.Color'])
  })

  test('shows the model initial when neither icon is configured', () => {
    render(<RankingModelIcon modelName='qwen3.7-max' />)

    expect(iconKeys()).toEqual([])
    expect(screen.getByText('Q')).toBeInTheDocument()
  })
})

describe('rankings model icon wiring', () => {
  test('the leaderboard prefers a row model icon over its vendor icon', () => {
    render(
      <ModelLeaderboard
        rows={[
          modelRow({
            icon: 'ClaudeCode.Color',
            vendor_icon: 'Claude.Color',
          }),
        ]}
      />
    )

    expect(iconKeys()).toEqual(['ClaudeCode.Color'])
    expect(screen.queryByText('C')).not.toBeInTheDocument()
  })

  test('a mover row uses the model icon rather than the vendor icon', () => {
    render(
      <PulseSection
        movers={[moverRow({ icon: 'Qwen.Color', vendor_icon: 'Claude.Color' })]}
        droppers={[]}
      />
    )

    expect(iconKeys()).toEqual(['Qwen.Color'])
  })

  test('a row outside the catalog still renders the model initial', () => {
    render(
      <ModelLeaderboard rows={[modelRow({ model_name: 'zz-unlisted' })]} />
    )

    expect(iconKeys()).toEqual([])
    expect(screen.getByText('Z')).toBeInTheDocument()
  })

  test('the vendor line uses the translated author label instead of hardcoded English', () => {
    render(<ModelLeaderboard rows={[modelRow({ vendor: 'Qwen' })]} />)

    expect(screen.getByText('by')).toBeInTheDocument()
  })
})
