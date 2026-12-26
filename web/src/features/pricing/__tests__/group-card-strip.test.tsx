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
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'

import { GroupCardStrip } from '../components/group-card-strip'
import type { GroupSortMode } from '../lib/group-sort'

const GROUPS = ['stable-a', 'stable-b', 'stable-c', 'stable-d']
const ALL_VENDORS = [
  'Claude',
  'XiaomiMiMo',
  'Doubao',
  'Qwen',
  'Hunyuan',
  'Seedance',
  'GPT',
  'Seedream',
  'Midjourney',
  'DeepSeek',
  'MiniMax',
  'Kimi',
  'Stepfun',
  'Muse',
  'HappyWan',
  'Gemini',
  'GLM',
  'Grok',
]
const VENDOR_COLLECTIONS = {
  国模: [
    'DeepSeek',
    'GLM',
    'Kimi',
    'MiniMax',
    'Qwen',
    'Doubao',
    'Hunyuan',
    'Stepfun',
    'XiaomiMiMo',
  ],
}

function renderStrip(overrides: {
  selectedGroup?: string
  visibleCount?: number
  onSelect?: (group: string) => void
  groupVendors?: Record<string, string[]>
  vendorCollections?: Record<string, string[]>
  groupSort?: GroupSortMode
  onGroupSortChange?: (value: GroupSortMode) => void
  onVendorScopeChange?: (value: string) => void
}) {
  const onSelect = overrides.onSelect ?? vi.fn()
  const onVendorScopeChange = overrides.onVendorScopeChange ?? vi.fn()

  // The strip is a controlled component: the page owns the vendor scope so the
  // URL stays authoritative. The harness mirrors that by holding the value in
  // state and feeding it back, exactly as the page does.
  function Harness() {
    const [vendorScope, setVendorScope] = useState('')
    return (
      <GroupCardStrip
        groups={GROUPS}
        selectedGroup={overrides.selectedGroup ?? ''}
        onSelect={onSelect}
        visibleCount={overrides.visibleCount}
        groupVendors={overrides.groupVendors}
        vendorCollections={overrides.vendorCollections}
        vendorScope={vendorScope}
        onVendorScopeChange={(value) => {
          onVendorScopeChange(value)
          setVendorScope(value)
        }}
        groupSort={overrides.groupSort}
        onGroupSortChange={overrides.onGroupSortChange}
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
  }

  render(<Harness />)
  return { onSelect, onVendorScopeChange }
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

  it('offers the same group order control as the sidebar and reports changes', async () => {
    const user = userEvent.setup()
    const onGroupSortChange = vi.fn()
    renderStrip({ groupSort: 'auto', onGroupSortChange })

    const trigger = screen.getByRole('button', { name: 'Group order' })
    expect(trigger).toHaveTextContent('Auto group chain')

    await user.click(trigger)
    await user.click(screen.getByRole('menuitem', { name: 'Group name (A-Z)' }))

    expect(onGroupSortChange).toHaveBeenCalledWith('name')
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

  it('gives the group title its own row on phones so a badge cannot cover it', () => {
    renderStrip({})

    const card = screen.getByRole('button', { name: /stable-a/ })
    const title = within(card).getByText('stable-a')
    expect(title).toHaveClass('basis-full')
    expect(title).toHaveClass('sm:basis-auto')
    expect(within(card).getByText('fastest')).toHaveClass('max-w-full')
    expect(within(card).getByText('fastest')).toHaveClass('sm:max-w-[8rem]')
  })

  it('keeps the description on one line until the card is selected', () => {
    renderStrip({})

    const card = screen.getByRole('button', { name: /stable-a/ })
    const description = card.querySelector('.truncate')
    expect(description).not.toBeNull()
    // The idle card must not reserve a blank second line for a short text.
    expect(card.className).not.toContain('min-h-8')
  })

  it('expands the description of the selected card instead of truncating it', () => {
    renderStrip({ selectedGroup: 'stable-a' })

    const card = screen.getByRole('button', { name: /stable-a/ })
    const description = card.querySelector('.whitespace-normal')
    expect(description).not.toBeNull()
    expect(description).toHaveTextContent('Cheap and stable')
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
    // so the DeepSeek + GPT group stays out. Cards are matched by their role
    // name, because an unselected card also carries its description in a title.
    await user.click(screen.getByRole('button', { name: '国模' }))
    expect(screen.getByRole('button', { name: /stable-a/ })).toBeVisible()
    expect(screen.getByRole('button', { name: /stable-b/ })).toBeVisible()
    // Assert on the rendered card headings rather than any accessible name:
    // an unselected card also carries its description in a title attribute,
    // which role and text queries would both match.
    const headings = [...document.querySelectorAll('button span')]
      .map((el) => (el.textContent ?? '').trim())
      .filter((text) => /^stable-[a-z]$/.test(text))
    expect(headings).toEqual(['stable-a', 'stable-b'])

    await user.click(screen.getByRole('button', { name: 'All group vendors' }))
    await user.click(
      screen.getByRole('button', { name: 'Expand 国模 vendors' })
    )
    await user.click(screen.getByRole('button', { name: 'GLM' }))

    expect(screen.getByRole('button', { name: /stable-a/ })).toBeVisible()
    expect(screen.getByRole('button', { name: /stable-b/ })).toBeVisible()
    expect(screen.queryByRole('button', { name: /stable-c/ })).toBeNull()
  })

  it('offers only vendor chips for groups remaining after a type filter', () => {
    renderStrip({
      groupVendors: {
        'stable-a': ['DeepSeek'],
        'stable-b': ['GLM'],
        // This group belongs to a model type that is not shown right now.
        'hidden-image-group': ['Claude'],
      },
    })

    expect(screen.getByRole('button', { name: 'DeepSeek' })).toBeVisible()
    expect(screen.getByRole('button', { name: 'GLM' })).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Claude' })).toBeNull()
  })

  it('keeps the vendor selector visible when the active type has one vendor', () => {
    renderStrip({
      groupVendors: {
        'stable-a': ['GPT'],
        'stable-b': ['GPT'],
      },
    })

    expect(
      screen.getByRole('button', { name: 'All group vendors' })
    ).toBeVisible()
    expect(screen.getByRole('button', { name: 'GPT' })).toBeVisible()
  })

  it('uses a compact vendor picker trigger on phones and keeps wrapping desktop chips', () => {
    renderStrip({
      groupVendors: {
        'stable-a': ['DeepSeek', 'GLM'],
        'stable-b': ['Gemini'],
      },
      vendorCollections: { 国模: ['DeepSeek', 'GLM'] },
    })

    const trigger = screen.getByRole('button', {
      name: 'Vendor filter: All group vendors',
    })
    expect(trigger).toBeVisible()
    expect(trigger).toHaveAttribute('aria-expanded', 'false')

    const desktopChips = screen.getByRole('button', {
      name: 'All group vendors',
    }).parentElement
    expect(desktopChips).not.toBeNull()
    expect(desktopChips).toHaveClass('hidden')
    expect(desktopChips).toHaveClass('sm:flex')
    expect(desktopChips).toHaveClass('flex-wrap')
  })

  it('lists every standalone and bundled vendor in the mobile vendor sheet', async () => {
    const user = userEvent.setup()
    renderStrip({
      groupVendors: Object.fromEntries(
        GROUPS.map((group) => [group, ALL_VENDORS])
      ),
      vendorCollections: VENDOR_COLLECTIONS,
    })

    await user.click(
      screen.getByRole('button', { name: 'Vendor filter: All group vendors' })
    )
    const dialog = await screen.findByRole('dialog', {
      name: 'Vendor filter',
    })

    for (const vendor of ALL_VENDORS) {
      expect(within(dialog).getByRole('button', { name: vendor })).toBeVisible()
    }
    expect(within(dialog).getByRole('button', { name: /^国模/ })).toBeVisible()
  })

  it('selects a bundle or a single vendor from the mobile sheet and reports the same scope', async () => {
    const user = userEvent.setup()
    const onVendorScopeChange = vi.fn()
    renderStrip({
      groupVendors: {
        'stable-a': ['DeepSeek', 'GLM'],
        'stable-b': ['GLM'],
        'stable-c': ['Gemini'],
        'stable-d': ['DeepSeek', 'GPT'],
      },
      vendorCollections: { 国模: ['DeepSeek', 'GLM'] },
      onVendorScopeChange,
    })

    await user.click(
      screen.getByRole('button', { name: 'Vendor filter: All group vendors' })
    )
    let dialog = await screen.findByRole('dialog', { name: 'Vendor filter' })
    await user.click(within(dialog).getByRole('button', { name: /^国模/ }))

    expect(onVendorScopeChange).toHaveBeenLastCalledWith('collection:国模')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(
      screen.getByRole('button', { name: 'Vendor filter: 国模' })
    ).toBeVisible()
    expect(screen.getByRole('button', { name: /stable-a/ })).toBeVisible()
    expect(screen.getByRole('button', { name: /stable-b/ })).toBeVisible()
    expect(screen.queryByRole('button', { name: /stable-c/ })).toBeNull()
    expect(screen.queryByRole('button', { name: /stable-d/ })).toBeNull()

    await user.click(
      screen.getByRole('button', { name: 'Vendor filter: 国模' })
    )
    dialog = await screen.findByRole('dialog', { name: 'Vendor filter' })
    await user.click(within(dialog).getByRole('button', { name: 'GLM' }))

    expect(onVendorScopeChange).toHaveBeenLastCalledWith('vendor:GLM')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(
      screen.getByRole('button', { name: 'Vendor filter: GLM' })
    ).toBeVisible()
    expect(screen.queryByRole('button', { name: /stable-d/ })).toBeNull()

    await user.click(screen.getByRole('button', { name: 'Vendor filter: GLM' }))
    dialog = await screen.findByRole('dialog', { name: 'Vendor filter' })
    await user.click(
      within(dialog).getByRole('button', { name: 'All group vendors' })
    )

    expect(onVendorScopeChange).toHaveBeenLastCalledWith('')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(screen.getByRole('button', { name: /stable-d/ })).toBeVisible()
  })

  it('collapses bundle members, filters vendors by search, and closes on demand', async () => {
    const user = userEvent.setup()
    renderStrip({
      groupVendors: Object.fromEntries(
        GROUPS.map((group) => [group, ALL_VENDORS])
      ),
      vendorCollections: VENDOR_COLLECTIONS,
    })

    const trigger = screen.getByRole('button', {
      name: 'Vendor filter: All group vendors',
    })
    await user.click(trigger)
    const dialog = await screen.findByRole('dialog', {
      name: 'Vendor filter',
    })

    const collapse = within(dialog).getByRole('button', {
      name: 'Collapse 国模 vendors',
    })
    expect(collapse).toHaveAttribute('aria-expanded', 'true')
    await user.click(collapse)
    expect(collapse).toHaveAttribute('aria-expanded', 'false')
    expect(within(dialog).queryByRole('button', { name: 'GLM' })).toBeNull()
    await user.click(
      within(dialog).getByRole('button', { name: 'Expand 国模 vendors' })
    )
    expect(within(dialog).getByRole('button', { name: 'GLM' })).toBeVisible()

    const search = within(dialog).getByRole('searchbox', {
      name: 'Search vendors...',
    })
    await user.type(search, 'GLM')
    expect(within(dialog).getByRole('button', { name: 'GLM' })).toBeVisible()
    expect(within(dialog).queryByRole('button', { name: 'Gemini' })).toBeNull()

    await user.clear(search)
    await user.type(search, 'not-a-vendor')
    expect(within(dialog).getByText('No vendors found')).toBeVisible()

    await user.click(within(dialog).getByRole('button', { name: 'Close' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(trigger).toHaveFocus()
  })
})
