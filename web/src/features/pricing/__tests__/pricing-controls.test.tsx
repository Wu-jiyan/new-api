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
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'

import { ModelKindTabs } from '../components/model-kind-tabs'
import {
  PricingSidebar,
  type FilterCollapseConfig,
} from '../components/pricing-sidebar'
import {
  PricingToolbar,
  type PricingToolbarProps,
} from '../components/pricing-toolbar'
import { SORT_OPTIONS } from '../constants'
import { useFilters } from '../hooks/use-filters'
import { filterAndSortModels, filterByQuotaType } from '../lib/filters'
import type { ScoreDimension } from '../lib/scores'
import type { PricingModel } from '../types'

type PricingDefaults = { sort?: string; dimension?: ScoreDimension }

function toolbarProps(): PricingToolbarProps {
  return {
    filteredCount: 2,
    totalCount: 2,
    sortBy: 'name',
    dimension: 'deepswe',
    scoreDimensions: ['deepswe', 'aa_intelligence'],
    onDimensionChange: vi.fn(),
    scoreFallback: true,
    onScoreFallbackChange: vi.fn(),
    groupSort: 'auto',
    onGroupSortChange: vi.fn(),
    tokenUnit: 'M',
    showRechargePrice: false,
    viewMode: 'card',
    quotaTypeFilter: 'all',
    endpointTypeFilter: 'all',
    modalityFilter: 'all',
    vendorFilter: 'all',
    groupFilter: 'all',
    tagFilter: 'all',
    ratingFilter: 'all',
    onSortChange: vi.fn(),
    onTokenUnitChange: vi.fn(),
    onRechargePriceChange: vi.fn(),
    onViewModeChange: vi.fn(),
    onQuotaTypeChange: vi.fn(),
    onEndpointTypeChange: vi.fn(),
    onModalityChange: vi.fn(),
    onVendorChange: vi.fn(),
    onGroupChange: vi.fn(),
    onTagChange: vi.fn(),
    onRatingChange: vi.fn(),
    vendors: [],
    groups: ['default', 'premium'],
    groupRatios: { default: 1, premium: 3 },
    tags: [],
    models: [],
    hasActiveFilters: false,
    activeFilterCount: 0,
    onClearFilters: vi.fn(),
  }
}

/** Wires the real filter state into the toolbar, the way the pricing page does. */
function PricingControlsWithDefaults(props: { defaults: PricingDefaults }) {
  const filters = useFilters([], props.defaults)

  return (
    <PricingToolbar
      {...toolbarProps()}
      filteredCount={filters.filteredModels.length}
      searchScopes={filters.searchScopes}
      onSearchScopesChange={filters.setSearchScopes}
      sortBy={filters.sortBy}
      onSortChange={filters.setSortBy}
      dimension={filters.scoreDimension}
      scoreDimensions={filters.scoreDimensions}
      onDimensionChange={filters.setScoreDimension}
    />
  )
}

async function renderPricingControls(defaults: PricingDefaults) {
  const root = createRootRoute()
  const pricing = createRoute({
    getParentRoute: () => root,
    path: '/pricing/',
    component: () => <PricingControlsWithDefaults defaults={defaults} />,
    validateSearch: (search: Record<string, unknown>) => search,
  })
  const router = createRouter({
    routeTree: root.addChildren([pricing]),
    history: createMemoryHistory({ initialEntries: ['/pricing/'] }),
  })
  render(<RouterProvider router={router} />)
  await screen.findByRole('button', { name: 'Search scope' })
  return router
}

/** A controlled host so the scope picker behaves like a parent page would. */
function PricingSearchScopeToolbar() {
  const [scopes, setScopes] = useState<string[]>(['name'])
  return (
    <PricingToolbar
      {...toolbarProps()}
      searchScopes={scopes}
      onSearchScopesChange={setScopes}
    />
  )
}

describe('pricing controls', () => {
  it.each<{
    name: string
    pricing: Partial<PricingModel>
    matches: string[]
  }>([
    { name: 'legacy token pricing', pricing: {}, matches: ['token'] },
    {
      name: 'legacy per-request pricing',
      pricing: { quota_type: 1, model_price: 0.01 },
      matches: ['request'],
    },
    {
      name: 'dynamic fixed pricing with a legacy token quota type',
      pricing: {
        billing_mode: 'tiered_expr',
        billing_expr: 'tier("request", fixed(0.01))',
      },
      matches: ['request'],
    },
    {
      name: 'free dynamic per-request pricing',
      pricing: {
        billing_mode: 'tiered_expr',
        billing_expr: 'v1:tier("free", fixed(0))',
      },
      matches: ['request'],
    },
    {
      name: 'request-dependent fixed tiers with an extra multiplier',
      pricing: {
        billing_mode: 'tiered_expr',
        billing_expr:
          '(param("quality") == "hd" ? tier("hd", fixed(0.02)) : tier("base", fixed(0.01))) * (header("x-fast") == "true" ? 2 : 1)',
      },
      matches: ['request'],
    },
    {
      name: 'mixed pricing across nested time tiers classified only as token-based',
      pricing: {
        billing_mode: 'tiered_expr',
        billing_expr:
          'hour("UTC") < 12 ? (len < 1000 ? tier("short", fixed(0.01)) : tier("long", p * 2 + c * 8)) : tier("night", fixed(0.02))',
      },
      matches: ['token'],
    },
    {
      name: 'mixed pricing overriding a legacy request quota type',
      pricing: {
        quota_type: 1,
        billing_mode: 'tiered_expr',
        billing_expr:
          'len < 1000 ? tier("short", fixed(0.01)) : tier("long", p * 2 + c * 8)',
      },
      matches: ['token'],
    },
    {
      name: 'dynamic token pricing overriding a legacy request quota type',
      pricing: {
        quota_type: 1,
        billing_mode: 'tiered_expr',
        billing_expr: 'tier("base", p * 2 + c * 8)',
      },
      matches: ['token'],
    },
    {
      name: 'token pricing with fixed syntax only in its tier label',
      pricing: {
        billing_mode: 'tiered_expr',
        billing_expr: 'tier("fixed(0.01)", p * 2)',
      },
      matches: ['token'],
    },
    {
      name: 'task usage retaining its separate category',
      pricing: {
        billing_mode: 'tiered_expr',
        billing_expr: 'tier("base", u("seconds") * 0.4)',
        billing_usage_schema: { seconds: { type: 'number', unit: 'second' } },
      },
      matches: ['task'],
    },
    {
      name: 'a plugin model whose ordinary requests pay a token ratio',
      pricing: {
        billing_usage_schema: { seconds: { type: 'number', unit: 'second' } },
        ordinary_pricing: true,
        billing_plugin_variants: [
          {
            plugin_key: 'alpha',
            plugin_name: 'Alpha',
            billing_mode: 'tiered_expr',
            billing_expr: '',
            billing_usage_schema: {
              seconds: { type: 'number', unit: 'second' },
            },
          },
        ],
      },
      matches: ['token'],
    },
    {
      name: 'a plugin model without ordinary requests retaining the task category',
      pricing: {
        billing_usage_schema: { seconds: { type: 'number', unit: 'second' } },
        billing_plugin_variants: [
          {
            plugin_key: 'alpha',
            plugin_name: 'Alpha',
            billing_mode: 'tiered_expr',
            billing_expr: '',
            billing_usage_schema: {
              seconds: { type: 'number', unit: 'second' },
            },
          },
        ],
      },
      matches: ['task'],
    },
    {
      name: 'unparseable dynamic pricing retaining its legacy category',
      pricing: {
        quota_type: 1,
        billing_mode: 'tiered_expr',
        billing_expr: 'tier("request", fixed(',
      },
      matches: ['request'],
    },
  ])(
    'keeps filter results and sidebar counts consistent for $name',
    ({ pricing, matches }) => {
      const model: PricingModel = {
        id: 1,
        model_name: 'pricing-model',
        quota_type: 0,
        model_ratio: 1,
        completion_ratio: 1,
        enable_groups: ['default'],
        ...pricing,
      }
      const models = [model]
      render(<PricingSidebar {...toolbarProps()} models={models} />)

      for (const [quotaType, label] of [
        ['token', 'Token-based'],
        ['request', 'Per Request'],
        ['task', 'Task billing'],
      ]) {
        const included = matches.includes(quotaType)
        expect(filterByQuotaType(models, quotaType)).toEqual(
          included ? [model] : []
        )
        expect(
          screen.getByRole('button', {
            name: new RegExp(`^${label}\\s*${included ? 1 : 0}$`),
          })
        ).toBeVisible()
      }
      expect(filterByQuotaType(models, 'all')).toEqual([model])
      expect(
        screen.getByRole('button', { name: /^All Models\s*1$/ })
      ).toBeVisible()
    }
  )

  it('matches the type filter and counts to the selected group when a model has both token and task prices', () => {
    const schema = { seconds: { type: 'number', unit: 'second' } } as const
    const ordinary: PricingModel = {
      id: 2,
      model_name: 'text',
      quota_type: 0,
      model_ratio: 1,
      completion_ratio: 1,
      enable_groups: ['default'],
    }
    const shared: PricingModel = {
      ...ordinary,
      id: 1,
      model_name: 'shared',
      enable_groups: ['default', 'premium'],
      ordinary_pricing: true,
      ordinary_pricing_groups: ['default'],
      billing_usage_schema: schema,
      billing_plugin_variants: [
        {
          plugin_key: 'video',
          plugin_name: 'Video',
          enable_groups: ['premium'],
          billing_expr: 'tier("video", u("seconds") * 0.4)',
          billing_usage_schema: schema,
        },
      ],
    }
    const models = [shared, ordinary]
    const props = { ...toolbarProps(), models }
    const filters = {
      group: 'premium',
      search: '',
      vendor: 'all',
      endpointType: 'all',
      modality: 'all',
      tag: 'all',
      rating: 'all',
      sortBy: 'name',
    }
    const { rerender } = render(<PricingSidebar {...props} />)
    expect(
      screen.getByRole('button', { name: /^Token-based\s*2$/ })
    ).toBeVisible()
    rerender(<PricingSidebar {...props} groupFilter='premium' />)
    expect(
      filterAndSortModels(models, { ...filters, quotaType: 'task' })
    ).toEqual([shared])
    expect(
      filterAndSortModels(models, { ...filters, quotaType: 'token' })
    ).toEqual([])
    expect(
      screen.getByRole('button', { name: /^Task billing\s*1$/ })
    ).toBeVisible()
    expect(
      screen.getByRole('button', { name: /^Token-based\s*0$/ })
    ).toBeVisible()
    expect(
      screen.getByRole('button', { name: /^All Models\s*1$/ })
    ).toBeVisible()
  })

  it('counts each model once per filter and updates counts when the catalog changes', () => {
    const props = toolbarProps()
    const base: PricingModel = {
      id: 1,
      model_name: 'text-model',
      vendor_name: 'Vendor A',
      quota_type: 0,
      model_ratio: 1,
      completion_ratio: 1,
      enable_groups: ['default'],
      tags: 'Chat,chat',
      supported_endpoint_types: ['openai', 'openai'],
    }
    const models: PricingModel[] = [
      base,
      {
        ...base,
        id: 2,
        model_name: 'image-model',
        quota_type: 1,
        tags: 'chat,Image',
        supported_endpoint_types: ['image-generation'],
      },
      {
        ...base,
        id: 3,
        model_name: 'task-model',
        vendor_name: 'Vendor B',
        tags: 'Video',
        supported_endpoint_types: ['openai-video'],
        billing_usage_schema: { seconds: { type: 'number', unit: 'second' } },
      },
    ]
    const sidebarProps = {
      ...props,
      vendors: [
        { id: 1, name: 'Vendor A' },
        { id: 2, name: 'Vendor B' },
      ],
      tags: ['Chat', 'Image', 'Video'],
    }
    const { rerender } = render(
      <PricingSidebar {...sidebarProps} models={models} />
    )

    expect(
      screen.getByRole('button', { name: /^All Vendors\s*3$/ })
    ).toBeVisible()
    expect(screen.getByRole('button', { name: /^Vendor A\s*2$/ })).toBeVisible()
    expect(screen.getByRole('button', { name: /^Vendor B\s*1$/ })).toBeVisible()
    expect(screen.getByRole('button', { name: /^Chat\s*2$/ })).toBeVisible()
    expect(screen.getByRole('button', { name: /^Chat\s*1$/ })).toBeVisible()
    expect(
      screen.getByRole('button', { name: /^Token-based\s*1$/ })
    ).toBeVisible()
    expect(
      screen.getByRole('button', { name: /^Per Request\s*1$/ })
    ).toBeVisible()
    expect(
      screen.getByRole('button', { name: /^Task billing\s*1$/ })
    ).toBeVisible()

    rerender(<PricingSidebar {...sidebarProps} models={[models[1]]} />)
    expect(
      screen.getByRole('button', { name: /^All Vendors\s*1$/ })
    ).toBeVisible()
    expect(screen.getByRole('button', { name: /^Vendor A\s*1$/ })).toBeVisible()
    expect(screen.queryByRole('button', { name: /^Vendor B\s*1$/ })).toBeNull()
    expect(screen.getByRole('button', { name: /^Chat\s*1$/ })).toBeVisible()
    expect(screen.getByRole('button', { name: /^Chat\s*0$/ })).toBeVisible()
    expect(
      screen.getByRole('button', { name: /^Token-based\s*0$/ })
    ).toBeVisible()
    expect(
      screen.getByRole('button', { name: /^Task billing\s*0$/ })
    ).toBeVisible()
  })

  it('changes the token unit and keeps the selected unit pressed when clicked again', async () => {
    const props = toolbarProps()
    const user = userEvent.setup()
    const { rerender } = render(<PricingToolbar {...props} />)
    await user.click(screen.getByRole('button', { name: '/1K' }))
    expect(props.onTokenUnitChange).toHaveBeenCalledWith('K')
    rerender(<PricingToolbar {...props} tokenUnit='K' />)
    const selected = screen.getByRole('button', { name: '/1K' })
    expect(selected).toHaveAttribute('aria-pressed', 'true')
    await user.click(selected)
    expect(selected).toHaveAttribute('aria-pressed', 'true')
    expect(props.onTokenUnitChange).toHaveBeenCalledTimes(1)
  })

  it('changes the recharge display mode with an accessible selected state', async () => {
    const props = toolbarProps()
    const user = userEvent.setup()
    const { rerender } = render(<PricingToolbar {...props} />)
    await user.click(screen.getByRole('button', { name: 'Recharge' }))
    expect(props.onRechargePriceChange).toHaveBeenCalledWith(true)
    rerender(<PricingToolbar {...props} showRechargePrice />)
    expect(screen.getByRole('button', { name: 'Recharge' })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
    expect(screen.getByRole('button', { name: 'Standard' })).toHaveAttribute(
      'aria-pressed',
      'false'
    )
  })

  it('switches to table view with the keyboard and exposes the selected view', async () => {
    const props = toolbarProps()
    const user = userEvent.setup()
    const { rerender } = render(<PricingToolbar {...props} />)
    const tableButton = screen.getByRole('button', { name: 'Table view' })
    tableButton.focus()
    await user.keyboard('{Enter}')
    expect(props.onViewModeChange).toHaveBeenCalledWith('table')
    rerender(<PricingToolbar {...props} viewMode='table' />)
    expect(tableButton).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Card view' })).toHaveAttribute(
      'aria-pressed',
      'false'
    )
  })

  it('selects price sorting from the shared dropdown', async () => {
    const props = toolbarProps()
    const user = userEvent.setup()
    render(<PricingToolbar {...props} />)
    await user.click(screen.getByRole('button', { name: 'Name' }))
    await user.click(
      screen.getByRole('menuitem', { name: 'Input Price: Low to High' })
    )
    expect(props.onSortChange).toHaveBeenCalledWith('input-price-low')
  })

  it('lists the model order sorts above the name and price sorts', async () => {
    const props = { ...toolbarProps(), sortBy: 'recommended' }
    const user = userEvent.setup()
    render(<PricingToolbar {...props} />)
    await user.click(screen.getByRole('button', { name: 'Recommended' }))
    const [orderGroup, otherGroup] = within(
      await screen.findByRole('menu')
    ).getAllByRole('group')
    expect(
      within(orderGroup)
        .getAllByRole('menuitem')
        .map((item) => item.textContent)
    ).toEqual(['Recommended', 'Most requests', 'Most tokens'])
    expect(within(otherGroup).getAllByRole('menuitem')[0]).toHaveTextContent(
      'Name'
    )
    await user.click(
      within(orderGroup).getByRole('menuitem', { name: 'Most requests' })
    )
    expect(props.onSortChange).toHaveBeenCalledWith('requests')
  })

  it('opens mobile filters from the left, selects a group, and restores focus on close', async () => {
    const props = toolbarProps()
    const user = userEvent.setup()
    const { rerender } = render(<PricingToolbar {...props} />)
    await user.click(screen.getByRole('button', { name: 'Filter' }))
    const dialog = await screen.findByRole('dialog', { name: 'Filter' })
    expect(dialog).toHaveAttribute('data-side', 'left')
    expect(within(dialog).getByRole('button', { name: 'Reset' })).toBeDisabled()
    await user.click(within(dialog).getByRole('button', { name: /premium/ }))
    expect(props.onGroupChange).toHaveBeenCalledWith('premium')
    rerender(
      <PricingToolbar
        {...props}
        groupFilter='premium'
        hasActiveFilters
        activeFilterCount={1}
      />
    )
    expect(
      within(dialog).getByRole('button', { name: /premium/ })
    ).toHaveAttribute('aria-pressed', 'true')
    await user.click(within(dialog).getByRole('button', { name: 'Reset' }))
    expect(props.onClearFilters).toHaveBeenCalledOnce()
    await user.keyboard('{Escape}')
    expect(await screen.findByRole('button', { name: /Filter/ })).toHaveFocus()
  })

  it('keeps the score dimension the user picked when the configured default is another dimension', async () => {
    const user = userEvent.setup()
    await renderPricingControls({ dimension: 'aa_intelligence' })
    expect(
      screen.getByRole('button', { name: 'AA Intelligence' })
    ).toBeVisible()

    await user.click(screen.getByRole('button', { name: 'AA Intelligence' }))
    await user.click(screen.getByRole('menuitem', { name: 'DeepSWE' }))

    expect(screen.getByRole('button', { name: 'DeepSWE' })).toBeVisible()
  })

  it('keeps name sorting when the configured default sorts by score', async () => {
    const user = userEvent.setup()
    await renderPricingControls({ sort: SORT_OPTIONS.SCORE_HIGH })
    expect(
      screen.getByRole('button', { name: 'Score: High to Low' })
    ).toBeVisible()

    await user.click(screen.getByRole('button', { name: 'Score: High to Low' }))
    await user.click(screen.getByRole('menuitem', { name: 'Name' }))

    expect(screen.getByRole('button', { name: 'Name' })).toBeVisible()
  })

  it('marks only the model name as searched while no scope is chosen', async () => {
    const user = userEvent.setup()
    render(<PricingToolbar {...toolbarProps()} />)

    await user.click(screen.getByRole('button', { name: 'Search scope' }))

    expect(
      screen.getByRole('menuitemcheckbox', { name: 'Search model name' })
    ).toHaveAttribute('aria-checked', 'true')
    expect(
      screen.getByRole('menuitemcheckbox', { name: 'Search description' })
    ).toHaveAttribute('aria-checked', 'false')
    expect(
      screen.getByRole('menuitemcheckbox', { name: 'Search tags' })
    ).toHaveAttribute('aria-checked', 'false')
    expect(
      screen.getByRole('menuitemcheckbox', { name: 'Search vendor' })
    ).toHaveAttribute('aria-checked', 'false')
  })

  it('adds and removes searched fields from the search scope dropdown', async () => {
    const user = userEvent.setup()
    render(<PricingSearchScopeToolbar />)

    await user.click(screen.getByRole('button', { name: 'Search scope' }))
    await user.click(
      screen.getByRole('menuitemcheckbox', { name: 'Search description' })
    )
    expect(
      screen.getByRole('menuitemcheckbox', { name: 'Search description' })
    ).toHaveAttribute('aria-checked', 'true')
    expect(
      screen.getByRole('menuitemcheckbox', { name: 'Search model name' })
    ).toHaveAttribute('aria-checked', 'true')

    await user.click(
      screen.getByRole('menuitemcheckbox', { name: 'Search model name' })
    )
    expect(
      screen.getByRole('menuitemcheckbox', { name: 'Search model name' })
    ).toHaveAttribute('aria-checked', 'false')
    expect(
      screen.getByRole('menuitemcheckbox', { name: 'Search description' })
    ).toHaveAttribute('aria-checked', 'true')
  })
})

describe('group ordering', () => {
  const groupChip = (name: string) =>
    screen.getByRole('button', { name: new RegExp(`^${name}\\s*`) })
  const renderedBefore = (a: HTMLElement, b: HTMLElement) =>
    Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)

  function sidebarProps(groupSort: 'auto' | 'name') {
    return {
      ...toolbarProps(),
      groups: ['vip', 'default', 'beta'],
      groupRatios: { vip: 3, default: 1, beta: 1 },
      autoGroups: ['vip'],
      models: [] as PricingModel[],
      groupSort,
      onGroupSortChange: vi.fn(),
    }
  }

  it('lists groups alphabetically by default ordering', () => {
    render(<PricingSidebar {...sidebarProps('name')} />)

    expect(renderedBefore(groupChip('beta'), groupChip('default'))).toBe(true)
    expect(renderedBefore(groupChip('default'), groupChip('vip'))).toBe(true)
  })

  it('puts auto group chain groups first and the rest last by name', () => {
    render(<PricingSidebar {...sidebarProps('auto')} />)

    expect(renderedBefore(groupChip('vip'), groupChip('beta'))).toBe(true)
    expect(renderedBefore(groupChip('beta'), groupChip('default'))).toBe(true)
  })

  it('offers the ordering switcher in the groups section', () => {
    render(<PricingSidebar {...sidebarProps('auto')} />)

    expect(screen.getByRole('button', { name: 'Group order' })).toBeVisible()
  })
})

describe('free group ratio', () => {
  function sidebarWithRatios(groupRatios: Record<string, number>) {
    return {
      ...toolbarProps(),
      groups: Object.keys(groupRatios),
      groupRatios,
      models: [] as PricingModel[],
      groupSort: 'name' as const,
      onGroupSortChange: vi.fn(),
    }
  }

  it('labels a zero-ratio group as free instead of showing "x0"', () => {
    render(<PricingSidebar {...sidebarWithRatios({ free: 0, default: 1 })} />)

    expect(screen.getByText('Free of charge')).toBeVisible()
    expect(screen.queryByText('x0')).not.toBeInTheDocument()
  })

  it('keeps the multiplier suffix for a paid group', () => {
    render(<PricingSidebar {...sidebarWithRatios({ premium: 0.5 })} />)

    expect(screen.getByText('x0.5')).toBeVisible()
  })

  it('shows the flat price instead of a ratio for a forced-price group', () => {
    render(
      <PricingSidebar
        {...sidebarWithRatios({ 'image-gen': 1 })}
        groupForcedPrice={{ 'image-gen': 0.02 }}
      />
    )

    expect(screen.getByText('$0.02')).toBeVisible()
    expect(screen.queryByText('x1')).not.toBeInTheDocument()
  })
})
describe('pricing modality filter', () => {
  const base: PricingModel = {
    id: 1,
    model_name: 'text-only',
    quota_type: 0,
    model_ratio: 1,
    completion_ratio: 1,
    enable_groups: ['default'],
    input_modalities: ['text'],
  }

  function build() {
    const props = toolbarProps()
    const models: PricingModel[] = [
      base,
      {
        ...base,
        id: 2,
        model_name: 'vision-model',
        input_modalities: ['text', 'image'],
        output_modalities: ['text'],
      },
    ]
    return { props, models }
  }

  it('counts each modality per direction instead of merging the two', () => {
    const { props, models } = build()
    render(<PricingSidebar {...props} models={models} tags={[]} vendors={[]} />)

    expect(
      screen.getByRole('button', { name: /^All Modalities\s*2$/ })
    ).toBeVisible()
    // Both models accept text input; only vision-model emits text, so the
    // output side must not inherit the input-side count.
    expect(
      screen.getByRole('button', { name: /^Text input\s*2$/ })
    ).toBeVisible()
    expect(
      screen.getByRole('button', { name: /^Text output\s*1$/ })
    ).toBeVisible()
    expect(
      screen.getByRole('button', { name: /^Image input\s*1$/ })
    ).toBeVisible()
    expect(
      screen.getByRole('button', { name: /^Image output\s*0$/ })
    ).toBeVisible()
  })

  it('reports the chosen direction-qualified modality to the caller', async () => {
    const { props, models } = build()
    const onModalityChange = vi.fn()
    const user = userEvent.setup()
    render(
      <PricingSidebar
        {...props}
        onModalityChange={onModalityChange}
        models={models}
        tags={[]}
        vendors={[]}
      />
    )

    await user.click(screen.getByRole('button', { name: /^Image input\s*1$/ }))
    expect(onModalityChange).toHaveBeenCalledWith('image_in')
  })
})

describe('filter option collapsing', () => {
  // 零填充让字母序与数字序一致：Groups 分组按名称排序后再截断。
  const manyGroups = Array.from(
    { length: 10 },
    (_, index) => `g${String(index + 1).padStart(2, '0')}`
  )

  function sidebarProps(collapse: FilterCollapseConfig, groupFilter = 'all') {
    return {
      ...toolbarProps(),
      groups: manyGroups,
      groupRatios: Object.fromEntries(manyGroups.map((group) => [group, 1])),
      models: [] as PricingModel[],
      groupFilter,
      collapse,
    }
  }

  const groupChip = (name: string) =>
    screen.getByRole('button', { name: new RegExp(`^${name}\\s*`) })
  const groupChipQuery = (name: string) =>
    screen.queryByRole('button', { name: new RegExp(`^${name}\\s*`) })
  // 侧栏第一个分组就是 Groups，折叠开关的 DOM 顺序也以它开头。
  const moreToggles = () =>
    screen.queryAllByRole('button', { name: 'Show more' })

  it('shows only the configured number of options in a long filter group', () => {
    render(
      <PricingSidebar {...sidebarProps({ enabled: true, visibleOptions: 8 })} />
    )

    expect(groupChip('g01')).toBeVisible()
    expect(groupChip('g07')).toBeVisible()
    expect(groupChipQuery('g08')).not.toBeInTheDocument()
    expect(moreToggles().length).toBeGreaterThan(0)
    expect(moreToggles()[0]).toHaveAttribute('aria-expanded', 'false')
  })

  it('reveals the remaining options after choosing Show more', async () => {
    const user = userEvent.setup()
    render(
      <PricingSidebar {...sidebarProps({ enabled: true, visibleOptions: 8 })} />
    )

    const [groupsToggle] = moreToggles()
    await user.click(groupsToggle)

    expect(groupChip('g10')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Show less' })).toHaveAttribute(
      'aria-expanded',
      'true'
    )
  })

  it('keeps a selected option visible when it falls past the limit', () => {
    render(
      <PricingSidebar
        {...sidebarProps({ enabled: true, visibleOptions: 8 }, 'g10')}
      />
    )

    expect(groupChip('g10')).toHaveAttribute('aria-pressed', 'true')
    expect(groupChipQuery('g08')).not.toBeInTheDocument()
  })

  it('shows every option when collapsing is turned off', () => {
    render(
      <PricingSidebar
        {...sidebarProps({ enabled: false, visibleOptions: 8 })}
      />
    )

    expect(groupChip('g10')).toBeVisible()
    expect(moreToggles()).toHaveLength(0)
  })

  it('does not collapse when the configured option count is zero', () => {
    render(
      <PricingSidebar {...sidebarProps({ enabled: true, visibleOptions: 0 })} />
    )

    expect(groupChip('g10')).toBeVisible()
    expect(moreToggles()).toHaveLength(0)
  })
})

/** Renders the names the model grid would show, so filtering is observable. */
function PricingVisibleModels(props: { models: PricingModel[] }) {
  const filters = useFilters(props.models, {})

  return (
    <ul aria-label='Visible models'>
      {filters.filteredModels.map((model) => (
        <li key={model.model_name}>{model.model_name}</li>
      ))}
    </ul>
  )
}

async function renderVisibleModels(models: PricingModel[], entry: string) {
  const root = createRootRoute()
  const pricing = createRoute({
    getParentRoute: () => root,
    path: '/pricing/',
    component: () => <PricingVisibleModels models={models} />,
    validateSearch: (search: Record<string, unknown>) => search,
  })
  const router = createRouter({
    routeTree: root.addChildren([pricing]),
    history: createMemoryHistory({ initialEntries: [entry] }),
  })
  render(<RouterProvider router={router} />)
  await screen.findByRole('list', { name: 'Visible models' })
}

function variantModel(id: number, modelName: string): PricingModel {
  return {
    id,
    model_name: modelName,
    vendor_name: 'Vendor A',
    quota_type: 0,
    model_ratio: 1,
    completion_ratio: 1,
    enable_groups: ['default'],
    supported_endpoint_types: ['openai'],
  }
}

const variantCatalog: PricingModel[] = [
  variantModel(1, 'gemini-4-argon'),
  variantModel(2, 'gemini-4-argon-high'),
  variantModel(3, 'gpt-5.4'),
  variantModel(4, 'gpt-5.4-tiered'),
]

describe('effort variant visibility', () => {
  it('keeps variants hidden while searching when the switch is off', async () => {
    await renderVisibleModels(variantCatalog, '/pricing/?search=argon-high')

    // 关掉开关后搜索不得把变体放回来，否则「一个模型一张卡片」形同虚设。
    expect(screen.queryByText('gemini-4-argon-high')).toBeNull()
  })

  it('shows the searched variant once the switch is on', async () => {
    await renderVisibleModels(
      variantCatalog,
      '/pricing/?search=argon-high&variants=true'
    )

    expect(screen.getByText('gemini-4-argon-high')).toBeTruthy()
  })

  it('finds the base model by its own name while variants stay hidden', async () => {
    await renderVisibleModels(variantCatalog, '/pricing/?search=argon')

    expect(screen.getByText('gemini-4-argon')).toBeTruthy()
    expect(screen.queryByText('gemini-4-argon-high')).toBeNull()
  })

  it('collapses a -tiered row into its base model', async () => {
    await renderVisibleModels(variantCatalog, '/pricing/')

    expect(screen.getByText('gpt-5.4')).toBeTruthy()
    expect(screen.queryByText('gpt-5.4-tiered')).toBeNull()
  })
})

const SCORE_FALLBACK_LABEL =
  'Fall back to the other score dimension when missing'

/** Renders the toolbar and the names the model grid would show, in order. */
function PricingScoreFallbackOrder(props: { models: PricingModel[] }) {
  const filters = useFilters(props.models, {})

  return (
    <div>
      <PricingToolbar
        {...toolbarProps()}
        sortBy={filters.sortBy}
        onSortChange={filters.setSortBy}
        dimension={filters.scoreDimension}
        scoreDimensions={filters.scoreDimensions}
        onDimensionChange={filters.setScoreDimension}
        scoreFallback={filters.scoreFallback}
        onScoreFallbackChange={filters.setScoreFallback}
      />
      <ul aria-label='Visible models'>
        {filters.filteredModels.map((model) => (
          <li key={model.model_name}>{model.model_name}</li>
        ))}
      </ul>
    </div>
  )
}

async function renderScoreFallbackOrder(models: PricingModel[], entry: string) {
  const root = createRootRoute()
  const pricing = createRoute({
    getParentRoute: () => root,
    path: '/pricing/',
    component: () => <PricingScoreFallbackOrder models={models} />,
    validateSearch: (search: Record<string, unknown>) => search,
  })
  const router = createRouter({
    routeTree: root.addChildren([pricing]),
    history: createMemoryHistory({ initialEntries: [entry] }),
  })
  render(<RouterProvider router={router} />)
  await screen.findByRole('list', { name: 'Visible models' })
}

/** AA 有分、只有 DeepSWE 分、两者都没有的模型各一个。 */
const scoreFallbackCatalog: PricingModel[] = [
  variantModel(1, 'alpha-aa'),
  variantModel(2, 'zeta-deepswe'),
  variantModel(3, 'beta-unscored'),
]
scoreFallbackCatalog[0].aa_intelligence_score = 55
scoreFallbackCatalog[1].rating_score = 90

describe('score fallback switch', () => {
  it('sits below the score dimensions and is on by default', async () => {
    const user = userEvent.setup()
    render(<PricingToolbar {...toolbarProps()} />)

    await user.click(screen.getByRole('button', { name: 'DeepSWE' }))
    const menu = await screen.findByRole('menu')
    const toggle = within(menu).getByRole('switch', {
      name: SCORE_FALLBACK_LABEL,
    })

    expect(toggle).toHaveAttribute('aria-checked', 'true')
    const lastDimension = within(menu).getAllByRole('menuitem').at(-1)
    if (!lastDimension) throw new Error('Missing score dimension items')
    expect(
      Boolean(
        lastDimension.compareDocumentPosition(toggle) &
        Node.DOCUMENT_POSITION_FOLLOWING
      )
    ).toBe(true)
  })

  it('reports a fallback change without closing the dimension menu', async () => {
    const props = toolbarProps()
    const user = userEvent.setup()
    const { rerender } = render(<PricingToolbar {...props} />)

    await user.click(screen.getByRole('button', { name: 'DeepSWE' }))
    const menu = await screen.findByRole('menu')
    // 点文字同样切换：菜单里的标签与开关是同一个可点区域。
    await user.click(
      within(menu).getByText(SCORE_FALLBACK_LABEL, { selector: 'label' })
    )

    expect(props.onScoreFallbackChange).toHaveBeenCalledWith(false)
    expect(screen.getByRole('menu')).toBeVisible()

    rerender(<PricingToolbar {...props} scoreFallback={false} />)
    expect(
      screen.getByRole('switch', { name: SCORE_FALLBACK_LABEL })
    ).toHaveAttribute('aria-checked', 'false')
  })

  it('toggles from the keyboard while the menu is open', async () => {
    const props = toolbarProps()
    const user = userEvent.setup()
    render(<PricingToolbar {...props} />)

    await user.click(screen.getByRole('button', { name: 'DeepSWE' }))
    const menu = await screen.findByRole('menu')
    within(menu).getByRole('switch', { name: SCORE_FALLBACK_LABEL }).focus()
    await user.keyboard('{Enter}')

    expect(props.onScoreFallbackChange).toHaveBeenCalledWith(false)
  })

  it('reorders the visible models as soon as the fallback is switched off', async () => {
    const user = userEvent.setup()
    await renderScoreFallbackOrder(
      scoreFallbackCatalog,
      '/pricing/?sort=score-high&dimension=aa_intelligence'
    )
    const visibleModels = () =>
      within(screen.getByRole('list', { name: 'Visible models' }))
        .getAllByRole('listitem')
        .map((item) => item.textContent)

    // AA 缺分的模型先按 DeepSWE 分接续，两者都无分的模型按名称垫底。
    expect(visibleModels()).toEqual([
      'alpha-aa',
      'zeta-deepswe',
      'beta-unscored',
    ])

    await user.click(screen.getByRole('button', { name: 'AA Intelligence' }))
    await user.click(screen.getByRole('switch', { name: SCORE_FALLBACK_LABEL }))

    expect(visibleModels()).toEqual([
      'alpha-aa',
      'beta-unscored',
      'zeta-deepswe',
    ])
  })
})

/** Renders the real kind tabs + filter state + toolbar, plus the visible model names. */
function PricingKindScoreControls(props: { models: PricingModel[] }) {
  const filters = useFilters(props.models, { dimension: 'aa_intelligence' })

  return (
    <div>
      <ModelKindTabs
        value={filters.kindFilter}
        onChange={filters.setKindFilter}
      />
      <PricingToolbar
        {...toolbarProps()}
        filteredCount={filters.filteredModels.length}
        scoreDimensions={filters.scoreDimensions}
        dimension={filters.scoreDimension}
        onDimensionChange={filters.setScoreDimension}
        sortBy={filters.sortBy}
        onSortChange={filters.setSortBy}
      />
      <ul aria-label='Visible models'>
        {filters.filteredModels.map((model) => (
          <li key={model.model_name}>{model.model_name}</li>
        ))}
      </ul>
    </div>
  )
}

async function renderKindScoreControls(
  models: PricingModel[],
  entry = '/pricing/'
) {
  const root = createRootRoute()
  const pricing = createRoute({
    getParentRoute: () => root,
    path: '/pricing/',
    component: () => <PricingKindScoreControls models={models} />,
    validateSearch: (search: Record<string, unknown>) => search,
  })
  const router = createRouter({
    routeTree: root.addChildren([pricing]),
    history: createMemoryHistory({ initialEntries: [entry] }),
  })
  render(<RouterProvider router={router} />)
  await screen.findByRole('list', { name: 'Visible models' })
}

const kindScoreCatalog: PricingModel[] = [
  {
    ...variantModel(1, 'text-high'),
    tags: '文本',
    aa_intelligence_score: 70,
  },
  {
    ...variantModel(2, 'text-low'),
    tags: '文本',
    aa_intelligence_score: 30,
  },
  {
    ...variantModel(3, 'image-high'),
    tags: '图片',
    aa_elo_scores: {
      aa_image_text_to_image: { elo: 1265, ci_95: 13, rating: 'EX' },
      aa_image_editing: { elo: 1130, ci_95: 12, rating: 'B' },
    },
  },
  {
    ...variantModel(4, 'image-low'),
    tags: '图片',
    aa_elo_scores: {
      aa_image_text_to_image: { elo: 1200, ci_95: 12, rating: 'S' },
      aa_image_editing: { elo: 1300, ci_95: 13, rating: 'EX' },
    },
  },
  {
    ...variantModel(5, 'image-edit-only'),
    tags: '图片',
    aa_elo_scores: {
      aa_image_editing: { elo: 1250, ci_95: 14, rating: 'SS' },
    },
  },
  {
    ...variantModel(6, 'video-main'),
    tags: '视频',
    aa_elo_scores: {
      aa_video_text_to_video: { elo: 1195, ci_95: 16 },
      aa_video_text_to_video_audio: { elo: 1197, ci_95: 14 },
      aa_video_image_to_video: { elo: 1185, ci_95: 16 },
      aa_video_image_to_video_audio: { elo: 1184, ci_95: 15 },
    },
  },
  { ...variantModel(7, 'other-model'), tags: '工具' },
]

describe('score dimensions by model type in the square', () => {
  const visibleModels = () =>
    within(screen.getByRole('list', { name: 'Visible models' }))
      .getAllByRole('listitem')
      .map((item) => item.textContent)

  it('keeps the All tab on text dimensions and never offers Elo there', async () => {
    const user = userEvent.setup()
    await renderKindScoreControls(kindScoreCatalog)

    await user.click(screen.getByRole('button', { name: 'AA Intelligence' }))
    const menu = await screen.findByRole('menu')
    expect(
      within(menu).getByRole('menuitem', { name: 'DeepSWE' })
    ).toBeVisible()
    expect(
      within(menu).getByRole('menuitem', { name: 'AA Intelligence' })
    ).toBeVisible()
    expect(within(menu).queryByRole('menuitem', { name: /AA Elo/ })).toBeNull()
  })

  it('shows only the two image Elo boards and does not borrow another board for missing models', async () => {
    const user = userEvent.setup()
    await renderKindScoreControls(
      kindScoreCatalog,
      '/pricing/?kind=image&sort=score-high'
    )

    expect(
      screen.getByRole('button', { name: 'AA Elo · Text to image' })
    ).toBeVisible()
    expect(visibleModels()).toEqual([
      'image-high',
      'image-low',
      'image-edit-only',
    ])

    await user.click(
      screen.getByRole('button', { name: 'AA Elo · Text to image' })
    )
    const menu = await screen.findByRole('menu')
    expect(
      within(menu).getByRole('menuitem', { name: 'AA Elo · Image editing' })
    ).toBeVisible()
    expect(within(menu).queryByRole('menuitem', { name: 'DeepSWE' })).toBeNull()
    expect(
      within(menu).queryByRole('menuitem', { name: 'AA Intelligence' })
    ).toBeNull()
  })

  it('shows only the four video Elo boards on the video tab', async () => {
    const user = userEvent.setup()
    await renderKindScoreControls(kindScoreCatalog, '/pricing/?kind=video')

    await user.click(
      screen.getByRole('button', { name: 'AA Elo · Text to video (silent)' })
    )
    const menu = await screen.findByRole('menu')
    expect(
      within(menu)
        .getAllByRole('menuitem')
        .map((item) => item.textContent)
    ).toEqual([
      'AA Elo · Text to video (silent)',
      'AA Elo · Text to video (with audio)',
      'AA Elo · Image to video (silent)',
      'AA Elo · Image to video (with audio)',
    ])
    expect(visibleModels()).toEqual(['video-main'])
  })

  it('hides score controls on the Other tab and ignores a stale Elo sort', async () => {
    const user = userEvent.setup()
    await renderKindScoreControls(
      kindScoreCatalog,
      '/pricing/?kind=other&sort=score-high'
    )

    expect(screen.getByRole('button', { name: 'Recommended' })).toBeVisible()
    expect(screen.queryByRole('button', { name: 'AA Intelligence' })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Recommended' }))
    const menu = await screen.findByRole('menu')
    expect(
      within(menu).queryByRole('menuitem', { name: 'Score: High to Low' })
    ).toBeNull()
    expect(visibleModels()).toEqual(['other-model'])
  })

  it('returns to the text score dimension when an image Elo choice is no longer valid on All', async () => {
    const user = userEvent.setup()
    await renderKindScoreControls(
      kindScoreCatalog,
      '/pricing/?kind=image&dimension=aa_image_editing'
    )

    expect(
      screen.getByRole('button', { name: 'AA Elo · Image editing' })
    ).toBeVisible()
    await user.click(screen.getByRole('tab', { name: 'All' }))
    expect(
      screen.getByRole('button', { name: 'AA Intelligence' })
    ).toBeVisible()
  })

  it('filters the image tab by the selected Elo board grade', async () => {
    await renderKindScoreControls(
      kindScoreCatalog,
      '/pricing/?kind=image&rating=EX&sort=score-high'
    )

    expect(visibleModels()).toEqual(['image-high'])
  })

  it('does not interleave image or video models into an AA Intelligence ranking on All', async () => {
    await renderKindScoreControls(
      kindScoreCatalog,
      '/pricing/?sort=score-high&dimension=aa_intelligence'
    )

    expect(visibleModels()).toEqual([
      'text-high',
      'text-low',
      'image-edit-only',
      'image-high',
      'image-low',
      'other-model',
      'video-main',
    ])
  })
})
