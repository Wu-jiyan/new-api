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

let shouldReduceMotion = false
const reducedMotionMediaQuery = window.matchMedia('(prefers-reduced-motion)')
Object.defineProperty(reducedMotionMediaQuery, 'matches', {
  configurable: true,
  get: () => shouldReduceMotion,
})
Object.defineProperty(window, 'matchMedia', {
  configurable: true,
  value: () => reducedMotionMediaQuery,
})

function setReducedMotion(value: boolean) {
  shouldReduceMotion = value
  reducedMotionMediaQuery.dispatchEvent(new Event('change'))
}

const { useState } = await import('react')
const { createInstance } = await import('i18next')
const { I18nextProvider, initReactI18next } = await import('react-i18next')
const { ApiKeyGroupCombobox } = await import('../api-key-group-combobox')

const i18n = createInstance()
await i18n.use(initReactI18next).init({
  lng: 'en',
  resources: {
    en: {
      translation: {
        Auto: 'Auto',
        'Auto group chain': 'Auto group chain',
        'All group vendors': 'All group vendors',
        'Collapse {{name}} vendors': 'Collapse {{name}} vendors',
        'Expand {{name}} vendors': 'Expand {{name}} vendors',
        'Group name (A-Z)': 'Group name (A-Z)',
        'Group order': 'Group order',
        'Group ratio: high to low': 'Group ratio: high to low',
        'Group ratio: low to high': 'Group ratio: low to high',
        Ratio: 'Ratio',
        'Search...': 'Search...',
        'No group found.': 'No group found.',
        'Select a group': 'Select a group',
      },
    },
  },
})

const options = [
  {
    value: 'auto',
    label: 'auto',
    desc: 'Global automatic routing',
    ratio: '自动',
    color: 'emerald',
  },
  { value: 'default', label: 'default', desc: 'User group', ratio: 1 },
  { value: 'vip', label: 'vip', desc: 'Priority group', ratio: 3 },
]

const cardOptions = [
  {
    value: 'default',
    label: 'default',
    desc: 'User group',
    ratio: 1,
    badge: 'Popular',
    color: 'blue',
    vendors: ['OpenAI', 'Anthropic', 'Google', 'Meta'],
  },
  {
    value: 'vip',
    label: 'vip',
    desc: 'Priority group',
    ratio: 3,
    badge: 'VIP',
    color: 'violet',
    icon: 'SGLang',
  },
]

function Harness(props: { initialValue: string }) {
  const [value, setValue] = useState(props.initialValue)

  return (
    <I18nextProvider i18n={i18n}>
      <ApiKeyGroupCombobox
        options={options}
        value={value}
        onValueChange={setValue}
        groupSort='auto'
        onGroupSortChange={() => undefined}
      />
      <output data-testid='selected-group'>{value}</output>
    </I18nextProvider>
  )
}

function CardHarness(props: { initialValue: string }) {
  const [value, setValue] = useState(props.initialValue)

  return (
    <I18nextProvider i18n={i18n}>
      <ApiKeyGroupCombobox
        options={cardOptions}
        value={value}
        onValueChange={setValue}
        groupSort='auto'
        onGroupSortChange={() => undefined}
      />
      <output data-testid='card-selected-group'>{value}</output>
    </I18nextProvider>
  )
}

function getTrigger(): HTMLButtonElement {
  const trigger = document.querySelector<HTMLButtonElement>(
    'button[role="combobox"]'
  )
  if (!trigger) {
    throw new Error('Expected the group picker trigger')
  }
  return trigger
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

function hasCommandItem(label: string): boolean {
  return [
    ...document.querySelectorAll<HTMLElement>('[data-slot="command-item"]'),
  ].some((candidate) => candidate.textContent?.includes(label))
}

describe('API key group combobox Auto effect', () => {
  test('uses the compact table capsules in the selected group and dropdown options', () => {
    setReducedMotion(false)
    render(<Harness initialValue='auto' />)

    const trigger = getTrigger()
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
    expect(trigger).toHaveAttribute('data-auto-group-effect', 'trigger')
    expect(trigger).not.toHaveAttribute('data-group-accent')
    expect(trigger).not.toHaveClass('border-emerald-400/40')
    expect(
      trigger.querySelector('[data-slot="api-key-group-accent-bar"]')
    ).toBe(null)
    expect(trigger).not.toHaveClass('bg-linear-to-r', 'overflow-hidden')
    expect(trigger).toHaveClass('overflow-visible')

    const triggerFlowBorder = trigger.querySelector<HTMLElement>(
      '[data-auto-group-flow-border]'
    )
    expect(triggerFlowBorder).toHaveAttribute('aria-hidden', 'true')
    expect(triggerFlowBorder).toHaveClass(
      'pointer-events-none',
      'auto-group-flow-border'
    )

    const triggerRatio = within(trigger)
      .getByText('Auto')
      .closest('[data-slot="badge"]')
    expect(triggerRatio).toHaveTextContent('Auto')
    expect(triggerRatio).not.toHaveTextContent('Ratio')
    expect(triggerRatio).not.toHaveTextContent('x')
    expect(trigger).not.toHaveTextContent('自动')
    expect(triggerRatio).toHaveClass(
      'relative',
      'overflow-visible',
      'rounded-md',
      'h-5',
      'min-w-12'
    )
    expect(
      triggerRatio?.querySelector('[data-auto-group-flow-border]')
    ).toHaveClass('auto-group-flow-border-subtle')

    fireEvent.click(trigger)
    expect(trigger).toHaveAttribute('aria-expanded', 'true')

    const autoOption = getCommandItem('Global automatic routing')
    expect(autoOption).toHaveAttribute('data-auto-group-effect', 'option')
    expect(autoOption).toHaveAttribute('aria-selected', 'true')
    expect(autoOption).not.toHaveClass('bg-linear-to-r')
    expect(autoOption).toHaveClass('overflow-visible')
    expect(
      autoOption.querySelector('[data-auto-group-flow-border]')
    ).toBeInTheDocument()
    const optionRatio = within(autoOption)
      .getByText('Auto')
      .closest('[data-slot="badge"]')
    expect(optionRatio).toHaveTextContent('Auto')
    expect(optionRatio).not.toHaveTextContent('Ratio')
    expect(
      optionRatio?.querySelector('[data-auto-group-flow-border]')
    ).toHaveClass('auto-group-flow-border-subtle')

    const defaultOption = getCommandItem('User group')
    expect(defaultOption).not.toHaveAttribute('data-auto-group-effect')
    expect(defaultOption.querySelector('[data-auto-group-flow-border]')).toBe(
      null
    )
    const defaultRatio = within(defaultOption)
      .getByText('1x')
      .closest('[data-slot="badge"]')
    expect(defaultRatio).toHaveClass(
      'h-5',
      'min-w-12',
      'rounded-full',
      'tabular-nums',
      'border-muted-foreground/30'
    )
    expect(defaultRatio).not.toHaveTextContent('Ratio')
    expect(
      defaultOption.querySelector('[data-auto-group-effect="ratio"]')
    ).toBe(null)
  })

  test('keeps search and selection behavior while leaving normal groups unstyled', async () => {
    setReducedMotion(false)
    const { container } = render(<Harness initialValue='auto' />)

    const trigger = getTrigger()
    fireEvent.click(trigger)

    fireEvent.input(screen.getByPlaceholderText('Search...'), {
      target: { value: 'vip' },
    })

    const visibleOptions = [
      ...document.querySelectorAll<HTMLElement>('[data-slot="command-item"]'),
    ]
    expect(
      visibleOptions.some((option) =>
        option.textContent?.includes('Global automatic routing')
      )
    ).toBe(false)
    const vipOption = getCommandItem('Priority group')
    fireEvent.click(vipOption)

    expect(within(container).getByTestId('selected-group')).toHaveTextContent(
      'vip'
    )
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
    expect(trigger).not.toHaveAttribute('data-auto-group-effect')
    expect(trigger.querySelector('[data-auto-group-flow-border]')).toBe(null)
  })

  test('preserves the static Auto treatment but omits moving layers for reduced motion', async () => {
    setReducedMotion(true)
    render(<Harness initialValue='auto' />)

    const trigger = getTrigger()
    expect(trigger).toHaveAttribute('data-auto-group-effect', 'trigger')
    expect(trigger.querySelector('[data-auto-group-flow-border]')).toBe(null)
    expect(within(trigger).getByText('Auto')).toBeInTheDocument()

    fireEvent.click(trigger)
    const autoOption = getCommandItem('Global automatic routing')
    expect(autoOption).toHaveAttribute('data-auto-group-effect', 'option')
    expect(autoOption.querySelector('[data-auto-group-flow-border]')).toBe(null)
    expect(within(autoOption).getByText('Auto')).toBeInTheDocument()
    setReducedMotion(false)
  })
})

const kindOptions = [
  {
    value: 'auto',
    label: 'auto',
    desc: 'Global automatic routing',
    ratio: '自动',
  },
  {
    value: 'default',
    label: 'default',
    desc: 'User group',
    ratio: 1,
    vendors: ['OpenAI', 'Google'],
  },
  {
    value: 'vip',
    label: 'vip',
    desc: 'Priority group',
    ratio: 3,
    vendors: ['OpenAI'],
  },
  {
    value: 'tools',
    label: 'tools',
    desc: 'Tool access',
    ratio: 2,
    vendors: ['Anthropic'],
  },
]

const pricingModels = [
  {
    id: 1,
    model_name: 'text-model',
    quota_type: 0,
    model_ratio: 1,
    completion_ratio: 1,
    enable_groups: ['default'],
    tags: '文本',
    vendor_name: 'OpenAI',
  },
  {
    id: 2,
    model_name: 'image-model',
    quota_type: 0,
    model_ratio: 1,
    completion_ratio: 1,
    enable_groups: ['default'],
    tags: '图片',
    vendor_name: 'Google',
  },
  {
    id: 3,
    model_name: 'vision-model',
    quota_type: 0,
    model_ratio: 1,
    completion_ratio: 1,
    enable_groups: ['vip'],
    tags: '图片',
    vendor_name: 'OpenAI',
  },
  {
    id: 4,
    model_name: 'tool-model',
    quota_type: 0,
    model_ratio: 1,
    completion_ratio: 1,
    enable_groups: ['tools'],
    tags: '工具',
    vendor_name: 'Anthropic',
  },
]

function KindHarness() {
  const [value, setValue] = useState('default')

  return (
    <I18nextProvider i18n={i18n}>
      <ApiKeyGroupCombobox
        options={kindOptions}
        value={value}
        onValueChange={setValue}
        models={pricingModels}
        groupSort='auto'
        onGroupSortChange={() => undefined}
      />
      <output data-testid='kind-selected-group'>{value}</output>
    </I18nextProvider>
  )
}

describe('API key group combobox model type filter', () => {
  test('offers the model square tabs and scopes groups to the chosen type', () => {
    render(<KindHarness />)
    fireEvent.click(getTrigger())

    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual([
      'All',
      'Text',
      'Image',
      'Video',
      'Other',
    ])
    expect(screen.getByRole('tab', { name: 'All' })).toHaveAttribute(
      'aria-selected',
      'true'
    )
    expect(hasCommandItem('User group')).toBe(true)
    expect(hasCommandItem('Priority group')).toBe(true)
    expect(hasCommandItem('Tool access')).toBe(true)

    fireEvent.click(screen.getByRole('tab', { name: 'Image' }))

    expect(screen.getByRole('tab', { name: 'Image' })).toHaveAttribute(
      'aria-selected',
      'true'
    )
    expect(hasCommandItem('User group')).toBe(true)
    expect(hasCommandItem('Priority group')).toBe(true)
    expect(hasCommandItem('Tool access')).toBe(false)
    expect(hasCommandItem('Global automatic routing')).toBe(true)
  })

  test('collects groups whose models have no type tag into the Other tab', () => {
    render(<KindHarness />)
    fireEvent.click(getTrigger())

    fireEvent.click(screen.getByRole('tab', { name: 'Other' }))

    expect(hasCommandItem('Tool access')).toBe(true)
    expect(hasCommandItem('User group')).toBe(false)
    expect(hasCommandItem('Priority group')).toBe(false)
    expect(hasCommandItem('Global automatic routing')).toBe(true)
  })

  test('scopes vendor chips to the type and resets the vendor filter on type change', () => {
    render(<KindHarness />)
    fireEvent.click(getTrigger())

    fireEvent.click(screen.getByRole('button', { name: 'Anthropic' }))
    expect(hasCommandItem('Tool access')).toBe(true)
    expect(hasCommandItem('User group')).toBe(false)

    fireEvent.click(screen.getByRole('tab', { name: 'Image' }))

    expect(
      screen.getByRole('button', { name: 'All group vendors' })
    ).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Google' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'OpenAI' })).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Anthropic' })
    ).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'OpenAI' }))
    expect(hasCommandItem('User group')).toBe(false)
    expect(hasCommandItem('Priority group')).toBe(true)
  })
})

describe('API key group combobox cards', () => {
  test('renders the configured badge and description on every dropdown card', () => {
    setReducedMotion(false)
    render(<CardHarness initialValue='default' />)

    fireEvent.click(getTrigger())

    const defaultOption = getCommandItem('User group')
    expect(within(defaultOption).getByText('Popular')).toBeInTheDocument()
    expect(within(defaultOption).getByText('User group')).toBeInTheDocument()

    const vipOption = getCommandItem('Priority group')
    expect(within(vipOption).getByText('VIP')).toBeInTheDocument()
    expect(within(vipOption).getByText('Priority group')).toBeInTheDocument()
  })

  test('collapses vendors beyond the third into a counter', () => {
    render(<CardHarness initialValue='default' />)

    fireEvent.click(getTrigger())

    const defaultOption = getCommandItem('User group')
    expect(within(defaultOption).getByText('OpenAI')).toBeInTheDocument()
    expect(within(defaultOption).getByText('Anthropic')).toBeInTheDocument()
    expect(within(defaultOption).getByText('Google')).toBeInTheDocument()
    expect(within(defaultOption).queryByText('Meta')).not.toBeInTheDocument()
    expect(within(defaultOption).getByText('+1')).toBeInTheDocument()

    const vipOption = getCommandItem('Priority group')
    expect(vipOption.textContent).not.toMatch(/\+\d/)
  })

  test('finds a group by its badge text', () => {
    render(<CardHarness initialValue='default' />)

    fireEvent.click(getTrigger())
    fireEvent.input(screen.getByPlaceholderText('Search...'), {
      target: { value: 'popular' },
    })

    expect(getCommandItem('User group')).toBeInTheDocument()
    expect(
      [...document.querySelectorAll('[data-slot="command-item"]')].some(
        (option) => option.textContent?.includes('Priority group')
      )
    ).toBe(false)
  })

  test('keeps the badge, description and multiplier visible on the closed trigger', () => {
    render(<CardHarness initialValue='vip' />)

    const trigger = getTrigger()
    expect(within(trigger).getByText('VIP')).toBeInTheDocument()
    expect(within(trigger).getByText('Priority group')).toBeInTheDocument()
    expect(within(trigger).getByText('3x')).toBeInTheDocument()
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
  })

  test('tints the closed non-auto trigger with the selected group accent and keeps its card details', () => {
    render(<CardHarness initialValue='vip' />)

    const trigger = getTrigger()
    expect(trigger).toHaveAttribute('data-group-accent', 'violet')
    expect(trigger).toHaveClass('border-violet-400/40', 'bg-violet-500/[0.04]')
    expect(
      trigger.querySelector('[data-slot="api-key-group-accent-bar"]')
    ).toHaveClass('bg-violet-500')
    expect(
      trigger.querySelector('[data-slot="api-key-group-icon"]')
    ).not.toBeNull()
    expect(within(trigger).getByText('VIP')).toBeInTheDocument()
    expect(within(trigger).getByText('Priority group')).toBeInTheDocument()
    expect(within(trigger).getByText('3x')).toBeInTheDocument()
  })
})

const sortOptions = [
  {
    value: 'auto',
    label: 'auto',
    desc: 'Global automatic routing',
    ratio: 'automatic',
  },
  { value: 'default', label: 'default', desc: 'Standard tier', ratio: 1 },
  { value: 'vip', label: 'vip', desc: 'Premium tier', ratio: 3 },
  { value: 'beta', label: 'beta', desc: 'Budget tier', ratio: 0.5 },
  { value: 'alpha', label: 'alpha', desc: 'Alpha tier', ratio: 2 },
]

const sortAutoGroups = ['vip', 'default']
const sortGroupRatios = { default: 1, vip: 3, beta: 0.5, alpha: 2 }

function SortHarness() {
  const [value, setValue] = useState('auto')
  const [groupSort, setGroupSort] = useState<GroupSortMode>('auto')

  return (
    <I18nextProvider i18n={i18n}>
      <ApiKeyGroupCombobox
        options={sortOptions}
        value={value}
        onValueChange={setValue}
        groupSort={groupSort}
        onGroupSortChange={setGroupSort}
        autoGroups={sortAutoGroups}
        groupRatios={sortGroupRatios}
      />
      <output data-testid='sort-mode'>{groupSort}</output>
    </I18nextProvider>
  )
}

function getCommandOptionValues(): string[] {
  return [
    ...document.querySelectorAll<HTMLElement>('[data-slot="command-item"]'),
  ].map((item) => item.getAttribute('data-value') ?? '')
}

function ensurePickerOpen(trigger: HTMLButtonElement): void {
  if (trigger.getAttribute('aria-expanded') !== 'true') {
    fireEvent.click(trigger)
  }
}

function chooseGroupSort(label: string): void {
  fireEvent.click(screen.getByRole('button', { name: 'Group order' }))
  fireEvent.click(screen.getByRole('menuitem', { name: label }))
}

describe('API key group combobox group ordering', () => {
  test('puts the global Auto chain first, sorts the rest by name and pins auto first', () => {
    render(<SortHarness />)
    fireEvent.click(getTrigger())

    expect(getCommandOptionValues()).toEqual([
      'auto',
      'vip',
      'default',
      'alpha',
      'beta',
    ])
  })

  test.each([
    ['Group name (A-Z)', 'name', ['auto', 'alpha', 'beta', 'default', 'vip']],
    [
      'Group ratio: low to high',
      'ratio-asc',
      ['auto', 'beta', 'default', 'alpha', 'vip'],
    ],
    [
      'Group ratio: high to low',
      'ratio-desc',
      ['auto', 'vip', 'alpha', 'default', 'beta'],
    ],
  ] as const)(
    'reorders the options and keeps auto first after choosing %s',
    (label, mode, expected) => {
      render(<SortHarness />)
      fireEvent.click(getTrigger())

      chooseGroupSort(label)

      expect(screen.getByTestId('sort-mode')).toHaveTextContent(mode)
      ensurePickerOpen(getTrigger())
      expect(getCommandOptionValues()).toEqual(expected)
    }
  )

  test('keeps the active ratio order after search narrows the options', () => {
    render(<SortHarness />)
    fireEvent.click(getTrigger())
    chooseGroupSort('Group ratio: high to low')
    ensurePickerOpen(getTrigger())

    fireEvent.input(screen.getByPlaceholderText('Search...'), {
      target: { value: 'tier' },
    })

    expect(getCommandOptionValues()).toEqual([
      'vip',
      'alpha',
      'default',
      'beta',
    ])
  })
})

const vendorCollectionOptions = [
  {
    value: 'auto',
    label: 'auto',
    desc: 'Global automatic routing',
    ratio: '自动',
  },
  {
    value: 'domestic-a',
    label: 'domestic-a',
    desc: 'Domestic A',
    ratio: 1,
    vendors: ['DeepSeek', 'GLM'],
  },
  {
    value: 'domestic-b',
    label: 'domestic-b',
    desc: 'Domestic B',
    ratio: 2,
    vendors: ['Kimi'],
  },
  {
    value: 'global-a',
    label: 'global-a',
    desc: 'Global A',
    ratio: 3,
    vendors: ['OpenAI'],
  },
]

const vendorCollections = { 国模: ['DeepSeek', 'GLM', 'Kimi'] }

function VendorCollectionHarness() {
  const [value, setValue] = useState('auto')

  return (
    <I18nextProvider i18n={i18n}>
      <ApiKeyGroupCombobox
        options={vendorCollectionOptions}
        value={value}
        onValueChange={setValue}
        vendorCollections={vendorCollections}
        groupSort='auto'
        onGroupSortChange={() => undefined}
      />
      <output data-testid='vendor-selected-group'>{value}</output>
    </I18nextProvider>
  )
}

describe('API key group combobox vendor collection expansion', () => {
  test('keeps an expanded vendor collection open after the popover is closed and reopened', () => {
    render(<VendorCollectionHarness />)
    const trigger = getTrigger()

    fireEvent.click(trigger)
    const expand = screen.getByRole('button', {
      name: 'Expand 国模 vendors',
    })
    expect(expand).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(expand)
    expect(
      screen.getByRole('button', { name: 'Collapse 国模 vendors' })
    ).toHaveAttribute('aria-expanded', 'true')

    const deepSeek = screen.getByRole('button', { name: 'DeepSeek' })
    fireEvent.click(deepSeek)
    expect(deepSeek).toHaveAttribute('aria-pressed', 'true')

    fireEvent.click(trigger)
    expect(trigger).toHaveAttribute('aria-expanded', 'false')

    fireEvent.click(trigger)
    expect(
      screen.getByRole('button', { name: 'Collapse 国模 vendors' })
    ).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('button', { name: 'DeepSeek' })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
  })
})
