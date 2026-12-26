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
import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, test } from 'vitest'

import type { GroupSortMode } from '@/features/pricing/lib/group-sort'

const { useState } = await import('react')
const { createInstance } = await import('i18next')
const { I18nextProvider, initReactI18next } = await import('react-i18next')
const { AutoGroupOrderEditor } = await import('../auto-group-order-editor')

const i18n = createInstance()
await i18n.use(initReactI18next).init({
  lng: 'en',
  resources: {
    en: {
      translation: {
        '{{count}} / {{max}} groups selected':
          '{{count}} / {{max}} groups selected',
        'Add Auto group': 'Add Auto group',
        'Auto group chain': 'Auto group chain',
        'Auto group order': 'Auto group order',
        'Drag {{group}} to reorder': 'Drag {{group}} to reorder',
        'Group name (A-Z)': 'Group name (A-Z)',
        'Group order': 'Group order',
        'Group ratio: high to low': 'Group ratio: high to low',
        'Group ratio: low to high': 'Group ratio: low to high',
        'Inherit global Auto order': 'Inherit global Auto order',
        'Maximum {{max}} groups selected': 'Maximum {{max}} groups selected',
        'Move {{group}} down': 'Move {{group}} down',
        'Move {{group}} up': 'Move {{group}} up',
        'No available groups in the global Auto order.':
          'No available groups in the global Auto order.',
        'No valid custom Auto groups remain. Add a group or restore global Auto.':
          'No valid custom Auto groups remain. Add a group or restore global Auto.',
        'No custom groups. Saving will inherit the complete global Auto order.':
          'No custom groups. Saving will inherit the complete global Auto order.',
        'Remove {{group}}': 'Remove {{group}}',
        'Restore global Auto': 'Restore global Auto',
        Ratio: 'Ratio',
        'Search...': 'Search...',
        'No group found.': 'No group found.',
        'Select a group': 'Select a group',
        'Using the complete global Auto order ({{count}} groups)':
          'Using the complete global Auto order ({{count}} groups)',
      },
    },
  },
})

const globalOptions = [
  { value: 'vip', label: 'VIP', desc: 'Priority access', ratio: 3 },
  { value: 'default', label: 'Default', desc: 'Standard access', ratio: 1 },
  { value: 'team', label: 'Team', desc: 'Shared access', ratio: 2 },
]

const globalAutoGroups = globalOptions.map((option) => option.value)
const globalGroupRatios = { vip: 3, default: 1, team: 2 }
const candidateAutoGroups = ['vip', 'default', 'team']
const candidateGroupRatios = {
  vip: 2,
  default: 1,
  team: 3,
  alpha: 4,
  beta: 0.5,
}

function Harness(props: { initialGroups?: string[]; maxCount?: number }) {
  const [groups, setGroups] = useState(
    props.initialGroups ?? ['default', 'vip']
  )
  const [mode, setMode] = useState<'inherit' | 'custom'>('custom')
  const [groupSort, setGroupSort] = useState<GroupSortMode>('auto')
  return (
    <I18nextProvider i18n={i18n}>
      <AutoGroupOrderEditor
        value={groups}
        mode={mode}
        options={[
          { value: 'auto', label: 'auto' },
          {
            value: 'default',
            label: 'default',
            desc: 'Standard access',
            ratio: 1,
            color: 'amber',
            badge: '特惠',
            icon: 'SGLang',
          },
          {
            value: 'vip',
            label: 'vip',
            desc: 'Priority access',
            ratio: 2,
            color: 'blue',
            badge: '稳定',
            icon: 'SGLang',
          },
          { value: 'team', label: 'team', ratio: 3 },
          {
            value: 'alpha',
            label: 'alpha',
            desc: 'Alpha plan',
            ratio: 4,
            forcedPrice: 0.02,
            color: 'violet',
            badge: '#2',
          },
          { value: 'beta', label: 'beta', ratio: 0.5 },
        ]}
        globalOptions={globalOptions}
        maxCount={props.maxCount ?? 2}
        groupSort={groupSort}
        onGroupSortChange={setGroupSort}
        autoGroups={candidateAutoGroups}
        groupRatios={candidateGroupRatios}
        onChange={(value) => {
          setGroups(value.groups)
          setMode(value.mode)
        }}
      />
      <output data-testid='order'>{groups.join(',')}</output>
      <output data-testid='mode'>{mode}</output>
      <output data-testid='sort'>{groupSort}</output>
    </I18nextProvider>
  )
}

function InheritanceHarness(props: { globalOptions?: typeof globalOptions }) {
  const [groups, setGroups] = useState<string[]>([])
  const [mode, setMode] = useState<'inherit' | 'custom'>('inherit')
  const [groupSort, setGroupSort] = useState<GroupSortMode>('auto')

  return (
    <I18nextProvider i18n={i18n}>
      <AutoGroupOrderEditor
        value={groups}
        mode={mode}
        options={[{ value: 'auto', label: 'auto' }, ...globalOptions]}
        globalOptions={props.globalOptions ?? globalOptions}
        maxCount={2}
        groupSort={groupSort}
        onGroupSortChange={setGroupSort}
        autoGroups={globalAutoGroups}
        groupRatios={globalGroupRatios}
        onChange={(value) => {
          setGroups(value.groups)
          setMode(value.mode)
        }}
      />
      <output data-testid='order'>{groups.join(',')}</output>
      <output data-testid='mode'>{mode}</output>
      <output data-testid='sort'>{groupSort}</output>
    </I18nextProvider>
  )
}

function CustomEmptyHarness() {
  const [groups, setGroups] = useState<string[]>([])
  const [mode, setMode] = useState<'inherit' | 'custom'>('custom')
  const [groupSort, setGroupSort] = useState<GroupSortMode>('auto')

  return (
    <I18nextProvider i18n={i18n}>
      <AutoGroupOrderEditor
        value={groups}
        mode={mode}
        options={[{ value: 'auto', label: 'auto' }, ...globalOptions]}
        globalOptions={globalOptions}
        maxCount={2}
        groupSort={groupSort}
        onGroupSortChange={setGroupSort}
        autoGroups={globalAutoGroups}
        groupRatios={globalGroupRatios}
        onChange={(value) => {
          setGroups(value.groups)
          setMode(value.mode)
        }}
      />
      <output data-testid='order'>{groups.join(',')}</output>
      <output data-testid='mode'>{mode}</output>
      <output data-testid='sort'>{groupSort}</output>
    </I18nextProvider>
  )
}

function findButton(container: HTMLElement, label: string): HTMLButtonElement {
  return within(container).getByRole('button', { name: label })
}

function getCommandItem(label: string): HTMLElement {
  const item = [
    ...document.querySelectorAll<HTMLElement>('[data-slot="command-item"]'),
  ].find((candidate) => candidate.textContent?.includes(label))
  if (!item) {
    throw new Error(`Expected command item containing "${label}"`)
  }
  return item
}

describe('Auto group order editor', () => {
  test('enforces the limit and exposes accessible reorder controls', () => {
    const { container } = render(<Harness />)

    const addButton = within(container).getByRole<HTMLButtonElement>('combobox')
    expect(addButton).toBeDisabled()
    expect(container).toHaveTextContent('2 / 2 groups selected')
    expect(
      within(container).getByRole('group', { name: 'Auto group order' })
    ).toBeInTheDocument()
    expect(findButton(container, 'Drag default to reorder').type).toBe('button')

    fireEvent.click(findButton(container, 'Move default down'))
    expect(within(container).getByTestId('order')).toHaveTextContent(
      'vip,default'
    )

    fireEvent.keyDown(findButton(container, 'Drag vip to reorder'), {
      key: 'ArrowDown',
    })
    expect(within(container).getByTestId('order')).toHaveTextContent(
      'default,vip'
    )
  })

  test('adds and removes groups, then restores inheritance as an empty value', () => {
    const { container } = render(<Harness />)
    fireEvent.click(findButton(container, 'Remove vip'))

    expect(within(container).getByTestId('order')).toHaveTextContent('default')
    const addButton = within(container).getByRole<HTMLButtonElement>('combobox')
    expect(addButton).toBeEnabled()

    fireEvent.click(addButton)
    fireEvent.click(getCommandItem('team'))
    expect(within(container).getByTestId('order')).toHaveTextContent(
      'default,team'
    )
    expect(addButton).toBeDisabled()

    fireEvent.click(
      within(container).getByRole('button', { name: 'Restore global Auto' })
    )

    expect(within(container).getByTestId('order')).toBeEmptyDOMElement()
    expect(within(container).getByTestId('mode')).toHaveTextContent('inherit')
    expect(container).toHaveTextContent(
      'Using the complete global Auto order (3 groups)'
    )

    const inheritedItems = container.querySelectorAll(
      '[data-slot="global-auto-order"] > li'
    )
    expect(
      [...inheritedItems].map(
        (item) =>
          item.querySelector('[data-slot="global-auto-order-name"]')
            ?.textContent
      )
    ).toEqual(['VIP', 'Default', 'Team'])
  })

  test('shows the complete inherited order with metadata beyond the custom limit', () => {
    const { container } = render(<InheritanceHarness />)

    expect(container).toHaveTextContent(
      'Using the complete global Auto order (3 groups)'
    )
    expect(container).not.toHaveTextContent('0 / 2 groups selected')

    const order = container.querySelector<HTMLOListElement>(
      '[data-slot="global-auto-order"]'
    )
    if (!order) {
      throw new Error('Expected inherited Auto group order')
    }
    expect(order).toHaveClass('overflow-y-auto', 'flex-wrap')

    const items = [...order.querySelectorAll('li')]
    expect(items.length).toBe(3)
    expect(
      order.querySelectorAll('[data-slot="global-auto-order-connector"]').length
    ).toBe(2)
    expect(
      items.map((item) => ({
        index: item.querySelector('[data-slot="global-auto-order-index"]')
          ?.textContent,
        name: item.querySelector('[data-slot="global-auto-order-name"]')
          ?.textContent,
        title: item
          .querySelector('[data-slot="global-auto-order-chip"]')
          ?.getAttribute('title'),
        description: item.querySelector(
          '[data-slot="global-auto-order-description"]'
        )?.textContent,
        ratio: item.querySelector('[data-slot="badge"]')?.textContent,
      }))
    ).toEqual([
      {
        index: '1',
        name: 'VIP',
        title: 'Priority access',
        description: 'Priority access',
        ratio: '3x',
      },
      {
        index: '2',
        name: 'Default',
        title: 'Standard access',
        description: 'Standard access',
        ratio: '1x',
      },
      {
        index: '3',
        name: 'Team',
        title: 'Shared access',
        description: 'Shared access',
        ratio: '2x',
      },
    ])

    for (const item of items) {
      const chip = item.querySelector('[data-slot="global-auto-order-chip"]')
      expect(chip).toBeInTheDocument()
      const description = item.querySelector(
        '[data-slot="global-auto-order-description"]'
      )
      expect(description).toHaveClass('sr-only')
    }

    expect(
      items[0]?.querySelector('[data-slot="global-auto-order-connector"]')
    ).toBe(null)
    for (const item of items.slice(1)) {
      const connector = item.querySelector(
        '[data-slot="global-auto-order-connector"]'
      )
      expect(connector).toHaveAttribute('aria-hidden', 'true')
    }

    expect(container.querySelector('[aria-label^="Drag "]')).toBe(null)
    expect(container.querySelector('[aria-label^="Move "]')).toBe(null)
    expect(container.querySelector('[aria-label^="Remove "]')).toBe(null)

    expect(
      within(container).getByRole('button', { name: 'Restore global Auto' })
    ).toBeDisabled()
  })

  test('shows an explicit empty state when the global Auto order has no groups', () => {
    const { container } = render(<InheritanceHarness globalOptions={[]} />)

    expect(container).toHaveTextContent(
      'Using the complete global Auto order (0 groups)'
    )
    expect(container).toHaveTextContent(
      'No available groups in the global Auto order.'
    )
    expect(container.querySelector('[data-slot="global-auto-order"]')).toBe(
      null
    )
  })

  test('keeps an empty custom order distinct from global inheritance', () => {
    const { container } = render(<CustomEmptyHarness />)

    expect(within(container).getByTestId('mode')).toHaveTextContent('custom')
    expect(container).toHaveTextContent(
      'No valid custom Auto groups remain. Add a group or restore global Auto.'
    )
    expect(container.querySelector('[data-slot="global-auto-order"]')).toBe(
      null
    )

    const restoreButton = within(container).getByRole('button', {
      name: 'Restore global Auto',
    })
    expect(restoreButton).toBeEnabled()
    fireEvent.click(restoreButton)

    expect(within(container).getByTestId('mode')).toHaveTextContent('inherit')
    expect(
      container.querySelector('[data-slot="global-auto-order"]')
    ).toBeInTheDocument()
  })

  test('adding a group from inheritance explicitly creates a custom order', () => {
    const { container } = render(<InheritanceHarness />)

    fireEvent.click(within(container).getByRole('combobox'))
    fireEvent.click(getCommandItem('VIP'))

    expect(within(container).getByTestId('mode')).toHaveTextContent('custom')
    expect(within(container).getByTestId('order')).toHaveTextContent('vip')
    expect(container.querySelector('[data-slot="global-auto-order"]')).toBe(
      null
    )
  })

  test('removing the last custom group does not silently enable inheritance', () => {
    const { container } = render(<Harness initialGroups={['default']} />)
    fireEvent.click(findButton(container, 'Remove default'))

    expect(within(container).getByTestId('order')).toBeEmptyDOMElement()
    expect(within(container).getByTestId('mode')).toHaveTextContent('custom')
    expect(container).toHaveTextContent(
      'No valid custom Auto groups remain. Add a group or restore global Auto.'
    )
  })
})

function getCommandOptionValues(): string[] {
  return [
    ...document.querySelectorAll<HTMLElement>('[data-slot="command-item"]'),
  ].map((item) => item.getAttribute('data-value') ?? '')
}

function chooseGroupSort(label: string): void {
  fireEvent.click(screen.getByRole('button', { name: 'Group order' }))
  fireEvent.click(screen.getByRole('menuitem', { name: label }))
}

function ensureCandidatePickerOpen(addButton: HTMLButtonElement): void {
  if (addButton.getAttribute('aria-expanded') !== 'true') {
    fireEvent.click(addButton)
  }
}

describe('Auto group order editor candidate ordering', () => {
  test('sorts candidates by the active order without reordering the custom selection', () => {
    const { container } = render(
      <Harness initialGroups={['vip', 'alpha']} maxCount={4} />
    )
    const addButton = within(container).getByRole<HTMLButtonElement>('combobox')

    fireEvent.click(addButton)
    expect(getCommandOptionValues()).toEqual(['default', 'team', 'beta'])

    chooseGroupSort('Group name (A-Z)')
    expect(screen.getByTestId('sort')).toHaveTextContent('name')
    ensureCandidatePickerOpen(addButton)
    expect(getCommandOptionValues()).toEqual(['beta', 'default', 'team'])
    expect(within(container).getByTestId('order')).toHaveTextContent(
      'vip,alpha'
    )

    chooseGroupSort('Group ratio: high to low')
    ensureCandidatePickerOpen(addButton)
    expect(getCommandOptionValues()).toEqual(['team', 'default', 'beta'])
    expect(within(container).getByTestId('order')).toHaveTextContent(
      'vip,alpha'
    )
  })

  test('keeps the inherited global chain unchanged when the candidate order changes', () => {
    const { container } = render(<InheritanceHarness />)
    const inheritedNames = () =>
      [
        ...container.querySelectorAll('[data-slot="global-auto-order-name"]'),
      ].map((item) => item.textContent)
    const addButton = within(container).getByRole<HTMLButtonElement>('combobox')

    expect(inheritedNames()).toEqual(['VIP', 'Default', 'Team'])
    fireEvent.click(addButton)
    expect(getCommandOptionValues()).toEqual(['vip', 'default', 'team'])

    chooseGroupSort('Group name (A-Z)')
    ensureCandidatePickerOpen(addButton)

    expect(getCommandOptionValues()).toEqual(['default', 'team', 'vip'])
    expect(inheritedNames()).toEqual(['VIP', 'Default', 'Team'])
  })

  test('keeps the candidate ordering after search narrows the list', () => {
    const { container } = render(
      <Harness initialGroups={['vip']} maxCount={4} />
    )
    const addButton = within(container).getByRole<HTMLButtonElement>('combobox')
    fireEvent.click(addButton)
    chooseGroupSort('Group name (A-Z)')
    ensureCandidatePickerOpen(addButton)

    fireEvent.input(screen.getByPlaceholderText('Search...'), {
      target: { value: 'e' },
    })

    expect(getCommandOptionValues()).toEqual(['beta', 'default', 'team'])
  })
})

describe('Auto group order editor custom group cards', () => {
  test('shows each custom group accent, icon, badge, description and price while keeping its reorder controls', () => {
    const { container } = render(
      <Harness initialGroups={['vip', 'alpha']} maxCount={4} />
    )
    const items = [
      ...container.querySelectorAll<HTMLElement>(
        '[data-slot="auto-group-order-item"]'
      ),
    ]
    const [vipItem, alphaItem] = items
    if (!vipItem || !alphaItem) {
      throw new Error('Expected two custom Auto group cards')
    }

    expect(items).toHaveLength(2)
    expect(vipItem).toHaveClass('border-blue-400/40', 'bg-blue-500/[0.04]')
    expect(
      vipItem.querySelector('[data-slot="auto-group-order-accent-bar"]')
    ).toHaveClass('bg-blue-500')
    expect(
      vipItem.querySelector('[data-slot="auto-group-order-icon"]')
    ).not.toBeNull()
    expect(within(vipItem).getByText('稳定')).toBeInTheDocument()
    expect(within(vipItem).getByText('Priority access')).toBeInTheDocument()
    expect(within(vipItem).getByText('2x')).toBeInTheDocument()
    expect(
      within(vipItem).getByRole('button', { name: 'Drag vip to reorder' })
    ).toBeInTheDocument()
    expect(
      within(vipItem).getByRole('button', { name: 'Move vip down' })
    ).toBeInTheDocument()
    expect(
      within(vipItem).getByRole('button', { name: 'Remove vip' })
    ).toBeInTheDocument()

    expect(alphaItem).toHaveClass(
      'border-violet-400/40',
      'bg-violet-500/[0.04]'
    )
    expect(
      alphaItem.querySelector('[data-slot="auto-group-order-accent-bar"]')
    ).toHaveClass('bg-violet-500')
    expect(within(alphaItem).getByText('#2')).toBeInTheDocument()
    expect(within(alphaItem).getByText('Alpha plan')).toBeInTheDocument()
    expect(within(alphaItem).getByText('$0.02')).toBeInTheDocument()
    expect(within(alphaItem).queryByText('4x')).toBeNull()
  })
})
