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
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'

import type { ApiKey } from '../../types'

const { createInstance } = await import('i18next')
const { I18nextProvider, initReactI18next } = await import('react-i18next')
const { QueryClient, QueryClientProvider } =
  await import('@tanstack/react-query')
const { api } = await import('@/lib/api')
const { ApiKeysProvider } = await import('../api-keys-provider')
const { ApiKeysMutateDrawer } = await import('../api-keys-mutate-drawer')

const i18n = createInstance()
await i18n.use(initReactI18next).init({
  lng: 'en',
  resources: { en: { translation: {} } },
})

type ApiMethod = (url: string, data?: unknown) => Promise<{ data: unknown }>
type MockableApi = {
  get: ApiMethod
  post: ApiMethod
}
type RenderedDrawer = {
  queryClient: InstanceType<typeof QueryClient>
}

const apiClient = api as unknown as MockableApi
const originalGet = apiClient.get
const originalPost = apiClient.post
let renderedDrawer: RenderedDrawer | null = null

const pricingModels = [
  {
    id: 1,
    model_name: 'text-model',
    quota_type: 0,
    model_ratio: 1,
    completion_ratio: 1,
    enable_groups: ['default'],
    tags: '文本',
    vendor_id: 1,
  },
  {
    id: 2,
    model_name: 'image-model',
    quota_type: 0,
    model_ratio: 1,
    completion_ratio: 1,
    enable_groups: ['vip'],
    tags: '图片',
    vendor_id: 2,
  },
]

const pricingVendors = [
  { id: 1, name: 'DeepSeek' },
  { id: 2, name: 'GLM' },
]

function installApiFixtures(createdPayloads: Array<Record<string, unknown>>) {
  apiClient.get = async (url) => {
    switch (url) {
      case '/api/status':
        return { data: { data: { default_use_auto_group: true } } }
      case '/api/user/models':
        return { data: { success: true, data: [] } }
      case '/api/user/self/groups':
        return {
          data: {
            success: true,
            data: {
              auto: {
                desc: 'Automatic routing',
                ratio: 'auto',
                color: 'emerald',
              },
              default: {
                desc: 'Standard access',
                ratio: 1,
                color: 'amber',
                badge: '特惠',
                icon: 'SGLang',
                vendors: ['DeepSeek'],
              },
              vip: {
                desc: 'Priority access',
                ratio: 2,
                color: 'violet',
                badge: '稳定',
                icon: 'SGLang',
                vendors: ['GLM'],
              },
              team: {
                desc: 'Team access',
                ratio: 3,
                color: 'blue',
                badge: '#3',
              },
            },
            vendor_collections: { 国模: ['DeepSeek', 'GLM'] },
          },
        }
      case '/api/token/auto-groups':
        return {
          data: {
            success: true,
            data: { groups: ['vip', 'default'], max_count: 3 },
          },
        }
      case '/api/pricing':
        return {
          data: { success: true, data: pricingModels, vendors: pricingVendors },
        }
      default:
        throw new Error(`Unexpected GET ${url}`)
    }
  }
  apiClient.post = async (url, data) => {
    expect(url).toBe('/api/token/')
    expect(data && typeof data === 'object').toBeTruthy()
    createdPayloads.push(data as Record<string, unknown>)
    return { data: { success: true, data: {} } }
  }
}

async function renderCreateDrawer(): Promise<void> {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  const freshAt = Date.now() + 60_000
  queryClient.setQueryData(
    ['status'],
    { default_use_auto_group: true },
    { updatedAt: freshAt }
  )
  queryClient.setQueryData(
    ['user-models'],
    { success: true, data: [] },
    { updatedAt: freshAt }
  )
  queryClient.setQueryData(
    ['user-groups'],
    {
      success: true,
      data: {
        auto: { desc: 'Automatic routing', ratio: 'auto', color: 'emerald' },
        default: {
          desc: 'Standard access',
          ratio: 1,
          color: 'amber',
          badge: '特惠',
          icon: 'SGLang',
          vendors: ['DeepSeek'],
        },
        vip: {
          desc: 'Priority access',
          ratio: 2,
          color: 'violet',
          badge: '稳定',
          icon: 'SGLang',
          vendors: ['GLM'],
        },
        team: {
          desc: 'Team access',
          ratio: 3,
          color: 'blue',
          badge: '#3',
        },
      },
      vendor_collections: { 国模: ['DeepSeek', 'GLM'] },
    },
    { updatedAt: freshAt }
  )
  queryClient.setQueryData(
    ['token-auto-groups'],
    {
      success: true,
      data: { groups: ['vip', 'default'], max_count: 3 },
    },
    { updatedAt: freshAt }
  )
  queryClient.setQueryData(
    ['pricing'],
    { success: true, data: pricingModels, vendors: pricingVendors },
    { updatedAt: freshAt }
  )
  renderedDrawer = { queryClient }

  render(
    <QueryClientProvider client={queryClient}>
      <I18nextProvider i18n={i18n}>
        <ApiKeysProvider>
          <ApiKeysMutateDrawer open onOpenChange={() => undefined} />
        </ApiKeysProvider>
      </I18nextProvider>
    </QueryClientProvider>
  )
  await waitFor(
    () => {
      const saveButton = findButton('Save changes', false)
      expect(saveButton).toBeEnabled()
    },
    { timeout: 1500 }
  )
}

function findButton(text: string, required: true): HTMLButtonElement
function findButton(text: string, required: false): HTMLButtonElement | null
function findButton(text: string, required = true): HTMLButtonElement | null {
  const button = screen
    .queryAllByRole<HTMLButtonElement>('button')
    .find((candidate) => candidate.textContent?.includes(text))
  if (required && !button) {
    throw new Error(`Expected button containing "${text}"`)
  }
  return button ?? null
}

function getControlByLabel(labelText: 'Name' | 'Quantity'): HTMLInputElement
function getControlByLabel(labelText: 'Group'): HTMLButtonElement
function getControlByLabel(labelText: 'Auto group order'): HTMLElement
function getControlByLabel(labelText: string): HTMLElement {
  const label = [...document.querySelectorAll<HTMLLabelElement>('label')].find(
    (candidate) => candidate.textContent?.trim() === labelText
  )
  if (!label) {
    throw new Error(`Expected label "${labelText}"`)
  }

  const control =
    label.control ??
    label
      .closest('[data-slot="form-item"]')
      ?.querySelector<HTMLElement>(
        '[data-slot="form-control"], input, textarea, button[role="combobox"], [role="group"]'
      )
  if (!control) {
    throw new Error(`Expected control for label "${labelText}"`)
  }
  return control
}

function changeInput(input: HTMLInputElement, value: string): void {
  fireEvent.input(input, { target: { value } })
}

function selectComboboxOption(
  trigger: HTMLButtonElement,
  optionDescription: string
): void {
  fireEvent.click(trigger)
  const option = [
    ...document.querySelectorAll<HTMLElement>('[data-slot="command-item"]'),
  ].find((candidate) => candidate.textContent?.includes(optionDescription))
  if (!option) {
    throw new Error(`Expected option containing "${optionDescription}"`)
  }
  fireEvent.click(option)
}

function commandItemTexts(): string[] {
  return [
    ...document.querySelectorAll<HTMLElement>('[data-slot="command-item"]'),
  ].map((item) => item.textContent ?? '')
}

function commandOptionValues(): string[] {
  return [
    ...document.querySelectorAll<HTMLElement>('[data-slot="command-item"]'),
  ].map((item) => item.getAttribute('data-value') ?? '')
}

function inheritedAutoGroupNames(): Array<string | null> {
  return [
    ...document.querySelectorAll('[data-slot="global-auto-order-name"]'),
  ].map((item) => item.textContent)
}

function getAutoGroupsCombobox(): HTMLButtonElement {
  const autoOrderControl = getControlByLabel('Auto group order')
  const trigger = autoOrderControl.querySelector<HTMLButtonElement>(
    'button[role="combobox"]'
  )
  if (!trigger) {
    throw new Error('Expected Auto group order combobox')
  }
  return trigger
}

function chooseGroupSort(label: string): void {
  fireEvent.click(screen.getByRole('button', { name: 'Group order' }))
  fireEvent.click(screen.getByRole('menuitem', { name: label }))
}

afterEach(() => {
  apiClient.get = originalGet
  apiClient.post = originalPost
  localStorage.clear()
  if (renderedDrawer) {
    renderedDrawer.queryClient.clear()
    renderedDrawer = null
  }
})

describe('API keys mutate drawer Auto group integration', () => {
  test('inherits the root Auto order and sends an empty override for every batch-created key', async () => {
    const createdPayloads: Array<Record<string, unknown>> = []
    installApiFixtures(createdPayloads)
    await renderCreateDrawer()

    const groupTrigger = getControlByLabel('Group')
    expect(groupTrigger.textContent?.includes('auto')).toBe(true)
    expect(
      document.body.textContent?.includes(
        'Using the complete global Auto order (2 groups)'
      )
    ).toBe(true)
    expect(
      [
        ...document.querySelectorAll('[data-slot="global-auto-order-name"]'),
      ].map((item) => item.textContent)
    ).toEqual(['vip', 'default'])
    expect(findButton('Restore global Auto', true).disabled).toBe(true)

    changeInput(getControlByLabel('Name'), 'batch')
    changeInput(getControlByLabel('Quantity'), '2')
    fireEvent.click(findButton('Save changes', true))
    await waitFor(() => expect(createdPayloads).toHaveLength(2))

    expect(createdPayloads.length).toBe(2)
    expect(createdPayloads[0]?.name).toBe('batch')
    for (const payload of createdPayloads) {
      expect(payload.group).toBe('auto')
      expect(payload.auto_groups).toEqual([])
      expect(payload.cross_group_retry).toBe(true)
    }
  })

  test('reverts a concrete group back to Follow user group and sends an empty group', async () => {
    const createdPayloads: Array<Record<string, unknown>> = []
    installApiFixtures(createdPayloads)
    await renderCreateDrawer()

    const groupTrigger = getControlByLabel('Group')
    selectComboboxOption(groupTrigger, 'Priority access')
    selectComboboxOption(groupTrigger, 'Follow user group')
    expect(groupTrigger.textContent?.includes('Follow user group')).toBe(true)

    changeInput(getControlByLabel('Name'), 'inherit')
    fireEvent.click(findButton('Save changes', true))
    await waitFor(() => expect(createdPayloads).toHaveLength(1))
    expect(createdPayloads[0]?.group).toBe('')
  })

  test('preserves an unsaved custom order and mode after Auto to ordinary to Auto changes', async () => {
    const createdPayloads: Array<Record<string, unknown>> = []
    installApiFixtures(createdPayloads)
    await renderCreateDrawer()

    const autoOrderControl = getControlByLabel('Auto group order')
    const addGroupTrigger = autoOrderControl.querySelector<HTMLButtonElement>(
      'button[role="combobox"]'
    )
    if (!addGroupTrigger) {
      throw new Error('Expected Auto group order combobox')
    }
    selectComboboxOption(addGroupTrigger, 'Priority access')

    expect(
      document.querySelector('button[aria-label="Remove vip"]')
    ).toBeTruthy()
    expect(document.body.textContent?.includes('1 / 3 groups selected')).toBe(
      true
    )
    expect(findButton('Restore global Auto', true).disabled).toBe(false)

    const groupTrigger = getControlByLabel('Group')
    selectComboboxOption(groupTrigger, 'Standard access')
    expect(document.querySelector('button[aria-label="Remove vip"]')).toBe(null)
    selectComboboxOption(groupTrigger, 'Automatic routing')

    expect(
      document.querySelector('button[aria-label="Remove vip"]')
    ).toBeTruthy()
    expect(document.body.textContent?.includes('1 / 3 groups selected')).toBe(
      true
    )
    expect(findButton('Restore global Auto', true).disabled).toBe(false)

    changeInput(getControlByLabel('Name'), 'custom')
    fireEvent.click(findButton('Save changes', true))
    await waitFor(() => expect(createdPayloads).toHaveLength(1))
    expect(createdPayloads[0]?.auto_groups).toEqual(['vip'])
  })

  test('applies the model square type tabs to both group dropdowns', async () => {
    const createdPayloads: Array<Record<string, unknown>> = []
    installApiFixtures(createdPayloads)
    await renderCreateDrawer()

    const autoOrderControl = getControlByLabel('Auto group order')
    const autoOrderTrigger = autoOrderControl.querySelector<HTMLButtonElement>(
      'button[role="combobox"]'
    )
    if (!autoOrderTrigger) {
      throw new Error('Expected Auto group order combobox')
    }
    fireEvent.click(autoOrderTrigger)

    expect(
      (await screen.findAllByRole('tab')).map((tab) => tab.textContent)
    ).toEqual(['All', 'Text', 'Image', 'Video', 'Other'])

    fireEvent.click(screen.getByRole('tab', { name: 'Image' }))
    expect(
      commandItemTexts().some((text) => text.includes('Priority access'))
    ).toBe(true)
    expect(
      commandItemTexts().some((text) => text.includes('Standard access'))
    ).toBe(false)

    const vipOption = [
      ...document.querySelectorAll<HTMLElement>('[data-slot="command-item"]'),
    ].find((item) => item.textContent?.includes('Priority access'))
    if (!vipOption) {
      throw new Error('Expected Priority access option')
    }
    fireEvent.click(vipOption)
    expect(
      document.querySelector('button[aria-label="Remove vip"]')
    ).toBeTruthy()

    const groupTrigger = getControlByLabel('Group')
    fireEvent.click(groupTrigger)

    expect(
      (await screen.findAllByRole('tab')).map((tab) => tab.textContent)
    ).toEqual(['All', 'Text', 'Image', 'Video', 'Other'])
    expect(screen.getByRole('tab', { name: 'All' })).toHaveAttribute(
      'aria-selected',
      'true'
    )

    fireEvent.click(screen.getByRole('tab', { name: 'Image' }))
    expect(
      commandItemTexts().some((text) => text.includes('Priority access'))
    ).toBe(true)
    expect(
      commandItemTexts().some((text) => text.includes('Standard access'))
    ).toBe(false)
    expect(
      commandItemTexts().some((text) => text.includes('Automatic routing'))
    ).toBe(true)
  })

  test('orders both pickers by the global Auto chain by default without reordering the inherited chain', async () => {
    installApiFixtures([])
    await renderCreateDrawer()

    const groupTrigger = getControlByLabel('Group')
    fireEvent.click(groupTrigger)
    expect(commandOptionValues()).toEqual(['auto', 'vip', 'default', 'team'])
    expect(inheritedAutoGroupNames()).toEqual(['vip', 'default'])
    fireEvent.click(groupTrigger)

    const addTrigger = getAutoGroupsCombobox()
    fireEvent.click(addTrigger)
    expect(commandOptionValues()).toEqual(['vip', 'default', 'team'])
    expect(inheritedAutoGroupNames()).toEqual(['vip', 'default'])
  })

  test('shares one ordering between the main and Auto candidate pickers while leaving the inherited chain alone', async () => {
    installApiFixtures([])
    await renderCreateDrawer()

    const addTrigger = getAutoGroupsCombobox()
    fireEvent.click(addTrigger)
    chooseGroupSort('Group ratio: high to low')

    expect(
      screen.getByRole('button', { name: 'Group order' })
    ).toHaveTextContent('Group ratio: high to low')
    expect(commandOptionValues()).toEqual(['team', 'vip', 'default'])
    expect(inheritedAutoGroupNames()).toEqual(['vip', 'default'])
    fireEvent.click(addTrigger)

    const groupTrigger = getControlByLabel('Group')
    fireEvent.click(groupTrigger)
    expect(
      screen.getByRole('button', { name: 'Group order' })
    ).toHaveTextContent('Group ratio: high to low')
    expect(commandOptionValues()).toEqual(['auto', 'team', 'vip', 'default'])

    chooseGroupSort('Group name (A-Z)')
    expect(commandOptionValues()).toEqual(['auto', 'default', 'team', 'vip'])
    expect(inheritedAutoGroupNames()).toEqual(['vip', 'default'])
    fireEvent.click(groupTrigger)

    fireEvent.click(addTrigger)
    expect(
      screen.getByRole('button', { name: 'Group order' })
    ).toHaveTextContent('Group name (A-Z)')
    expect(commandOptionValues()).toEqual(['default', 'team', 'vip'])
    expect(inheritedAutoGroupNames()).toEqual(['vip', 'default'])
  })

  test('renders the configured accent and card details on a picked group and its custom Auto groups', async () => {
    installApiFixtures([])
    await renderCreateDrawer()

    const groupTrigger = getControlByLabel('Group')
    selectComboboxOption(groupTrigger, 'Priority access')

    expect(groupTrigger).toHaveAttribute('data-group-accent', 'violet')
    expect(groupTrigger).toHaveClass(
      'border-violet-400/40',
      'bg-violet-500/[0.04]'
    )
    expect(
      groupTrigger.querySelector('[data-slot="api-key-group-accent-bar"]')
    ).toHaveClass('bg-violet-500')
    expect(
      groupTrigger.querySelector('[data-slot="api-key-group-icon"]')
    ).not.toBeNull()
    expect(within(groupTrigger).getByText('稳定')).toBeInTheDocument()
    expect(
      within(groupTrigger).getByText('Priority access')
    ).toBeInTheDocument()
    expect(within(groupTrigger).getByText('2x')).toBeInTheDocument()

    selectComboboxOption(groupTrigger, 'Automatic routing')
    selectComboboxOption(getAutoGroupsCombobox(), 'Standard access')

    const customItem = document.querySelector<HTMLElement>(
      '[data-slot="auto-group-order-item"]'
    )
    if (!customItem) {
      throw new Error('Expected a custom Auto group card')
    }
    expect(customItem).toHaveClass('border-amber-400/40', 'bg-amber-500/[0.04]')
    expect(
      customItem.querySelector('[data-slot="auto-group-order-accent-bar"]')
    ).toHaveClass('bg-amber-500')
    expect(
      customItem.querySelector('[data-slot="auto-group-order-icon"]')
    ).not.toBeNull()
    expect(within(customItem).getByText('特惠')).toBeInTheDocument()
    expect(within(customItem).getByText('Standard access')).toBeInTheDocument()
    expect(within(customItem).getByText('1x')).toBeInTheDocument()
  })

  test('keeps the 国模 collection expanded after closing and reopening both group pickers', async () => {
    installApiFixtures([])
    await renderCreateDrawer()

    const groupTrigger = getControlByLabel('Group')
    fireEvent.click(groupTrigger)
    fireEvent.click(screen.getByRole('button', { name: 'Expand 国模 vendors' }))
    expect(
      screen.getByRole('button', { name: 'Collapse 国模 vendors' })
    ).toHaveAttribute('aria-expanded', 'true')
    fireEvent.click(screen.getByRole('button', { name: 'DeepSeek' }))
    expect(screen.getByRole('button', { name: 'DeepSeek' })).toHaveAttribute(
      'aria-pressed',
      'true'
    )

    fireEvent.click(groupTrigger)
    expect(groupTrigger).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(groupTrigger)
    expect(
      screen.getByRole('button', { name: 'Collapse 国模 vendors' })
    ).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('button', { name: 'DeepSeek' })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
    fireEvent.click(groupTrigger)

    const addTrigger = getAutoGroupsCombobox()
    fireEvent.click(addTrigger)
    fireEvent.click(screen.getByRole('button', { name: 'Expand 国模 vendors' }))
    fireEvent.click(screen.getByRole('button', { name: 'DeepSeek' }))
    fireEvent.click(addTrigger)
    fireEvent.click(addTrigger)

    expect(
      screen.getByRole('button', { name: 'Collapse 国模 vendors' })
    ).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('button', { name: 'DeepSeek' })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
  })
})

describe('API key expiry across editing sessions', () => {
  test.each(['close', 'save'] as const)(
    'keeps an uncached key non-expiring after %s of a key with an expiry',
    async (finish) => {
      installApiFixtures([])
      const first: ApiKey = {
        id: 1,
        name: 'expiring',
        key: '',
        status: 1,
        remain_quota: 0,
        used_quota: 0,
        unlimited_quota: true,
        expired_time: 2000000000,
        created_time: 1,
        accessed_time: 0,
        group: 'default',
        auto_groups: [],
        cross_group_retry: false,
        model_limits_enabled: false,
        model_limits: '',
        allow_ips: '',
        allow_user_quota_query: true,
      }
      const second = { ...first, id: 2, name: 'non-expiring', expired_time: -1 }
      let resolveDetail!: (value: { data: unknown }) => void
      const detail = new Promise<{ data: unknown }>((resolve) => {
        resolveDetail = resolve
      })
      const getFixture = apiClient.get
      const get = vi.spyOn(apiClient, 'get').mockImplementation((url) => {
        if (url === '/api/token/1') {
          return Promise.resolve({ data: { success: true, data: first } })
        }
        if (url === '/api/token/2') return detail
        return getFixture(url)
      })
      const put = vi
        .spyOn(api, 'put')
        .mockResolvedValue({ data: { success: true } })
      const queryClient = new QueryClient({
        defaultOptions: { queries: { retry: false } },
      })
      renderedDrawer = { queryClient }
      const close = vi.fn()
      const tree = (currentRow: ApiKey, open: boolean) => (
        <QueryClientProvider client={queryClient}>
          <I18nextProvider i18n={i18n}>
            <ApiKeysProvider>
              <ApiKeysMutateDrawer
                open={open}
                currentRow={currentRow}
                onOpenChange={close}
              />
            </ApiKeysProvider>
          </I18nextProvider>
        </QueryClientProvider>
      )
      const view = render(tree(first, true))
      await waitFor(() =>
        expect(findButton('Save changes', true)).toBeEnabled()
      )
      await waitFor(() => expect(screen.getByLabelText('Time')).toBeEnabled())

      if (finish === 'save') {
        fireEvent.click(findButton('Save changes', true))
        await waitFor(() => expect(put).toHaveBeenCalled())
        expect(put.mock.calls[0][1]).toMatchObject({
          id: 1,
          expired_time: 2000000000,
        })
      } else {
        fireEvent.click(screen.getAllByRole('button', { name: 'Close' })[0])
      }
      await waitFor(() => expect(close.mock.calls[0]?.[0]).toBe(false))
      view.rerender(tree(first, false))
      await waitFor(() =>
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
      )
      view.rerender(tree(second, true))
      await waitFor(() => expect(get).toHaveBeenCalledWith('/api/token/2'))
      expect(findButton('Save changes', true)).toBeDisabled()
      await act(async () =>
        resolveDetail({ data: { success: true, data: second } })
      )
      await waitFor(() =>
        expect(findButton('Save changes', true)).toBeEnabled()
      )
      expect(
        screen.getByRole('button', { name: 'Never expires' })
      ).toBeVisible()
      expect(screen.getByLabelText('Time')).toBeDisabled()
      fireEvent.click(findButton('Save changes', true))
      await waitFor(() =>
        expect(put).toHaveBeenLastCalledWith(
          '/api/token/',
          expect.objectContaining({ id: 2, expired_time: -1 })
        )
      )
    }
  )

  test.each(['Never', 'Clear'])(
    'submits a non-expiring key when its date is cleared with %s',
    async (action) => {
      const payloads: Array<Record<string, unknown>> = []
      installApiFixtures(payloads)
      await renderCreateDrawer()
      changeInput(getControlByLabel('Name'), 'no-expiry')
      fireEvent.click(screen.getByRole('button', { name: '1 Month' }))
      expect(screen.getByLabelText('Time')).toBeEnabled()
      fireEvent.click(screen.getByRole('button', { name: action }))
      expect(
        screen.getByRole('button', { name: 'Never expires' })
      ).toBeVisible()
      expect(screen.getByLabelText('Time')).toBeDisabled()
      fireEvent.click(findButton('Save changes', true))
      await waitFor(() => expect(payloads).toHaveLength(1))
      expect(payloads[0]?.expired_time).toBe(-1)
    }
  )
})

describe('API keys mutate drawer user quota query switch', () => {
  test('sends false for a new key after the switch, which starts on, is turned off', async () => {
    const createdPayloads: Array<Record<string, unknown>> = []
    installApiFixtures(createdPayloads)
    await renderCreateDrawer()

    fireEvent.click(findButton('Advanced Settings', true))
    const quotaQuerySwitch = await screen.findByRole('switch', {
      name: 'Allow querying user quota',
    })
    expect(quotaQuerySwitch).toBeChecked()
    fireEvent.click(quotaQuerySwitch)
    expect(quotaQuerySwitch).not.toBeChecked()

    changeInput(getControlByLabel('Name'), 'no-user-quota')
    fireEvent.click(findButton('Save changes', true))
    await waitFor(() => expect(createdPayloads).toHaveLength(1))
    expect(createdPayloads[0]?.allow_user_quota_query).toBe(false)
  })
})
