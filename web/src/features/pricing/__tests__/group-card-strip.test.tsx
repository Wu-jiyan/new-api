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
import { describe, expect, it, vi } from 'vitest'

import { GroupCardStrip } from '../components/group-card-strip'

const GROUPS = ['stable-a', 'stable-b', 'stable-c', 'stable-d']

function renderStrip(overrides: {
  selectedGroup?: string
  visibleCount?: number
  onSelect?: (group: string) => void
  groupVendors?: Record<string, string[]>
  vendorCollections?: Record<string, string[]>
}) {
  const onSelect = overrides.onSelect ?? vi.fn()
  render(
    <GroupCardStrip
      groups={GROUPS}
      selectedGroup={overrides.selectedGroup ?? ''}
      onSelect={onSelect}
      visibleCount={overrides.visibleCount}
      groupVendors={overrides.groupVendors}
      vendorCollections={overrides.vendorCollections}
      groupRatios={{ 'stable-a': 0.05, 'stable-b': 0.12 }}
      groupForcedPrice={{ 'stable-c': 0.02 }}
      groupMeta={{
        'stable-a': { color: 'amber', badge: 'fastest' },
        'stable-b': { color: 'emerald' },
      }}
      groupDescriptions={{
        'stable-a': 'Cheap and stable',
        'stable-c': 'Flat price per request',
      }}
    />
  )
  return { onSelect }
}

describe('model square group cards', () => {
  it('shows the configured badge, description and price on each group card', () => {
    renderStrip({})

    expect(screen.getByText('fastest')).toBeVisible()
    expect(screen.getByText('Cheap and stable')).toBeVisible()
    // Ratio groups show the multiplier, forced-price groups show the flat price.
    expect(screen.getByText('0.05x')).toBeVisible()
    expect(screen.getByText('$0.02')).toBeVisible()
  })

  it('collapses the tail of a long group list and expands it on demand', async () => {
    const user = userEvent.setup()
    renderStrip({ visibleCount: 2 })

    expect(screen.queryByText('stable-c')).toBeNull()
    const expand = screen.getByRole('button', { name: '2 more groups' })

    await user.click(expand)

    expect(screen.getByText('stable-c')).toBeVisible()
    expect(screen.getByText('stable-d')).toBeVisible()
    expect(
      screen.getByRole('button', { name: 'Show fewer groups' })
    ).toHaveAttribute('aria-expanded', 'true')
  })

  it('clears the group filter when the selected card is clicked again', async () => {
    const user = userEvent.setup()
    const { onSelect } = renderStrip({ selectedGroup: 'stable-b' })

    const selected = screen.getByRole('button', { name: /stable-b/ })
    expect(selected).toHaveAttribute('aria-pressed', 'true')

    await user.click(selected)

    expect(onSelect).toHaveBeenCalledWith('')
  })

  it('lays the group cards out in two columns on phones', () => {
    renderStrip({ visibleCount: 4 })

    const allGroups = screen.getByRole('button', { name: 'All Groups' })
    const strip = allGroups.parentElement
    expect(strip).not.toBeNull()
    // Two fixed columns on phones, content-sized flow from sm up.
    expect(strip?.className).toContain('grid-cols-2')
    expect(strip?.className).toContain('sm:flex')

    // The action shares the grid rather than spanning a whole row.
    expect(allGroups.className).not.toContain('col-span-2')

    const firstCard = screen.getByRole('button', { name: /stable-a/ })
    expect(firstCard.className).toContain('w-full')
    expect(firstCard.className).toContain('sm:w-[15.5rem]')
  })

  it('lets a narrow card wrap its name and description instead of clipping', () => {
    renderStrip({})

    const card = screen.getByRole('button', { name: /stable-a/ })
    const text = card.querySelector('.line-clamp-2')
    expect(text).not.toBeNull()
    // One line again from sm up, where the card is wide.
    expect(text?.className).toContain('sm:line-clamp-1')
  })

  it('selects a group card and keeps the all-groups card as the reset', async () => {
    const user = userEvent.setup()
    const { onSelect } = renderStrip({})

    await user.click(screen.getByRole('button', { name: /stable-a/ }))
    expect(onSelect).toHaveBeenCalledWith('stable-a')

    await user.click(screen.getByRole('button', { name: 'All Groups' }))
    expect(onSelect).toHaveBeenCalledWith('')
  })

  it('narrows the cards to the vendors a bundle covers, then to one vendor', async () => {
    const user = userEvent.setup()
    renderStrip({
      groupVendors: {
        'stable-a': ['DeepSeek', 'GLM'],
        'stable-b': ['GLM'],
        'stable-c': ['Gemini'],
        'stable-d': ['DeepSeek', 'GPT'],
      },
      vendorCollections: { 国模: ['DeepSeek', 'GLM'] },
    })

    // The bundle entry only lists groups whose whole vendor set is inside it,
    // so the DeepSeek + GPT group stays out.
    await user.click(screen.getByRole('button', { name: '国模' }))
    expect(screen.getByText('stable-a')).toBeVisible()
    expect(screen.getByText('stable-b')).toBeVisible()
    expect(screen.queryByText('stable-c')).toBeNull()
    expect(screen.queryByText('stable-d')).toBeNull()

    await user.click(screen.getByRole('button', { name: 'All group vendors' }))
    await user.click(
      screen.getByRole('button', { name: 'Expand 国模 vendors' })
    )
    await user.click(screen.getByRole('button', { name: 'GLM' }))

    expect(screen.getByText('stable-a')).toBeVisible()
    expect(screen.getByText('stable-b')).toBeVisible()
    expect(screen.queryByText('stable-c')).toBeNull()
  })
})
