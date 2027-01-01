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
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  createTable,
  flexRender,
  getCoreRowModel,
  useReactTable,
} from '@tanstack/react-table'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createInstance } from 'i18next'
import type { ReactNode } from 'react'
import { I18nextProvider } from 'react-i18next'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import en from '@/i18n/locales/en.json'
import { useTokenCountDisplayStore } from '@/stores/token-count-display-store'

import type { UsageLog } from '../../data/schema'
import type { LogOtherData } from '../../types'
import { useCommonLogsColumns } from '../columns/common-logs-columns'
import { DetailsDialog } from '../dialogs/details-dialog'
import { UsageLogsMobileList } from '../usage-logs-mobile-card'
import { UsageLogsProvider } from '../usage-logs-provider'

const i18n = createInstance()
let client: QueryClient | undefined

beforeEach(async () => {
  useTokenCountDisplayStore.setState({ expanded: false, collapsed: false })
  await i18n.init({
    lng: 'en',
    resources: { en },
    interpolation: { escapeValue: false },
  })
})

afterEach(() => {
  useTokenCountDisplayStore.setState({ expanded: false, collapsed: false })
  client?.clear()
  client = undefined
})

function makeLog(other: LogOtherData = {}, overrides: Partial<UsageLog> = {}) {
  return {
    id: 1,
    user_id: 1,
    created_at: 1,
    type: 2,
    content: '',
    username: 'user',
    token_name: 'token',
    model_name: 'test-model',
    quota: 5000,
    cost_quota: 0,
    prompt_tokens: 0,
    completion_tokens: 0,
    use_time: 0,
    is_stream: false,
    channel: 1,
    channel_name: '',
    token_id: 1,
    group: 'default',
    ip: '',
    other: JSON.stringify(other),
    request_id: 'req-1',
    upstream_request_id: '',
    ...overrides,
  } satisfies UsageLog
}

function Providers(props: { children: ReactNode }) {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const freshAt = Date.now() + 60_000
  client.setQueryData(['status'], {}, { updatedAt: freshAt })
  client.setQueryData(
    ['pricing'],
    { data: [], vendors: [] },
    { updatedAt: freshAt }
  )
  return (
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={client}>
        {props.children}
      </QueryClientProvider>
    </I18nextProvider>
  )
}

function TokensCell(props: { log: UsageLog }) {
  const table = createTable({
    state: {},
    onStateChange: vi.fn(),
    renderFallbackValue: null,
    data: [props.log],
    columns: useCommonLogsColumns(true, false),
    getCoreRowModel: getCoreRowModel(),
  })
  const cell = table
    .getRowModel()
    .rows[0].getAllCells()
    .find((item) => item.column.id === 'prompt_tokens')
  if (!cell) throw new Error('The log must have a tokens column')
  return flexRender(cell.column.columnDef.cell, cell.getContext())
}

function MobileFixture(props: { log: UsageLog }) {
  const columns = useCommonLogsColumns(true, false)
  const table = useReactTable({
    data: [props.log],
    columns,
    getCoreRowModel: getCoreRowModel(),
  })
  return (
    <UsageLogsProvider>
      <UsageLogsMobileList table={table} logCategory='common' />
    </UsageLogsProvider>
  )
}

function renderTokensColumn(log: UsageLog) {
  render(
    <Providers>
      <TokensCell log={log} />
    </Providers>
  )
}

function renderMobileCard(log: UsageLog) {
  render(
    <Providers>
      <MobileFixture log={log} />
    </Providers>
  )
}

function renderDetails(log: UsageLog) {
  render(
    <Providers>
      <DetailsDialog
        log={log}
        isAdmin={false}
        isRoot={false}
        open
        onOpenChange={() => undefined}
      />
    </Providers>
  )
}

function rowValues(label: string): string[] {
  return screen
    .getAllByText(label)
    .map((node) => node.nextElementSibling?.textContent ?? '')
}

function expectTokenButtons(names: string[], pressed: boolean) {
  for (const name of names) {
    expect(screen.getByRole('button', { name, pressed })).toBeVisible()
  }
}

test('keeps usage-log token column exact by default and toggles input, output and cache together', async () => {
  const user = userEvent.setup()
  renderTokensColumn(
    makeLog(
      { cache_tokens: 3_456_789, cache_creation_tokens: 4_567_890 },
      { prompt_tokens: 1_234_567, completion_tokens: 2_345_678 }
    )
  )

  expectTokenButtons(['1,234,567', '2,345,678', '3,456,789', '4,567,890'], true)
  expect(
    screen.getByRole('button', { name: '1,234,567' }).parentElement
  ).toHaveTextContent('1,234,567 / 2,345,678')
  expect(
    screen.getByRole('button', { name: '3,456,789' }).parentElement?.textContent
  ).toContain('Cache↓ 3,456,789')
  expect(
    screen.getByRole('button', { name: '4,567,890' }).parentElement?.textContent
  ).toBe('↑ 4,567,890')

  await user.click(screen.getByRole('button', { name: '1,234,567' }))
  expectTokenButtons(['1.23M', '2.35M', '3.46M', '4.57M'], false)
  expect(
    screen.getByRole('button', { name: '3.46M' }).parentElement?.textContent
  ).toContain('Cache↓ 3.46M')

  await user.click(screen.getByRole('button', { name: '2.35M' }))
  expectTokenButtons(['1,234,567', '2,345,678', '3,456,789', '4,567,890'], true)
})

test('keeps a zero input token visible next to a non-zero output token', async () => {
  const user = userEvent.setup()
  renderTokensColumn(makeLog({}, { prompt_tokens: 0, completion_tokens: 123 }))

  const zero = screen.getByRole('button', { name: '0', pressed: true })
  expect(zero.parentElement).toHaveTextContent('0 / 123')

  await user.click(zero)
  expect(
    screen.getByRole('button', { name: '0', pressed: false })
  ).toBeVisible()
  expect(
    screen.getByRole('button', { name: '0', pressed: false }).parentElement
  ).toHaveTextContent('0 / 123')

  await user.click(screen.getByRole('button', { name: '123', pressed: false }))
  expect(
    screen.getByRole('button', { name: '0', pressed: true }).parentElement
  ).toHaveTextContent('0 / 123')
})

test('uses K, M, B and T suffixes when compacting usage-log token counts', async () => {
  const user = userEvent.setup()
  renderTokensColumn(
    makeLog(
      { cache_tokens: 1_234_000_000_000, cache_creation_tokens: 2_500_000_000 },
      { prompt_tokens: 12_345, completion_tokens: 1_234_000_000 }
    )
  )

  expectTokenButtons(
    ['12,345', '1,234,000,000', '1,234,000,000,000', '2,500,000,000'],
    true
  )

  await user.click(screen.getByRole('button', { name: '12,345' }))
  expectTokenButtons(['12.35K', '1.23B', '1.23T', '2.5B'], false)
})

test('keeps mobile card token counts exact by default and toggles all four together', async () => {
  const user = userEvent.setup()
  renderMobileCard(
    makeLog(
      { cache_tokens: 3_456_789, cache_creation_tokens_5m: 4_567_890 },
      { prompt_tokens: 1_234_567, completion_tokens: 2_345_678 }
    )
  )

  expectTokenButtons(['1,234,567', '2,345,678', '3,456,789', '4,567,890'], true)
  expect(screen.getByText(/Cache ↓/)).toBeVisible()
  expect(screen.getByText(/Cache ↑/)).toBeVisible()

  await user.click(screen.getByRole('button', { name: '1,234,567' }))
  expectTokenButtons(['1.23M', '2.35M', '3.46M', '4.57M'], false)

  await user.click(screen.getByRole('button', { name: '3.46M' }))
  expectTokenButtons(['1,234,567', '2,345,678', '3,456,789', '4,567,890'], true)
})

const detailOther = {
  cache_tokens: 3_456_789,
  cache_creation_tokens_5m: 456_789,
  image_cache_tokens: 0,
  image: true,
  image_output: 7_890,
  audio: true,
  audio_input: 1_234_000,
  audio_output: 123_456,
  text_input: 42_000,
  text_output: 999,
  billing_tokens: {
    p: 1_111_111,
    cr: 2_222_222,
    img: 3_333_333,
    img_cr: 4_444_444,
    c: 5_555_555,
  },
} satisfies LogOtherData

function detailLog(): UsageLog {
  return makeLog(detailOther, {
    prompt_tokens: 1_234_567,
    completion_tokens: 2_345_678,
  })
}

test('keeps detail token breakdown exact and audio token rows compact by default', () => {
  renderDetails(detailLog())

  expect(rowValues('Input Tokens')).toContain('1,234,567')
  expect(rowValues('Output Tokens')).toContain('2,345,678')
  expect(rowValues('Cache Read')).toContain('3,456,789')
  expect(rowValues('Image Cache')).toContain('0')
  expect(rowValues('Cache Write (5m)')).toContain('456,789')
  expect(rowValues('Image Tokens')).toContain('7,890')

  const billable = within(
    screen.getByRole('group', { name: 'Billable token breakdown' })
  )
  expect(billable.getByText('Input').nextElementSibling).toHaveTextContent(
    '1,111,111'
  )
  expect(billable.getByText('Output').nextElementSibling).toHaveTextContent(
    '5,555,555'
  )
  expect(billable.getByText('Cache Read').nextElementSibling).toHaveTextContent(
    '2,222,222'
  )
  expect(
    billable.getByText('Image Cache').nextElementSibling
  ).toHaveTextContent('4,444,444')
  expect(billable.getByText('Image In').nextElementSibling).toHaveTextContent(
    '3,333,333'
  )

  expect(rowValues('Audio Input')).toEqual(['1.23M'])
  expect(rowValues('Audio Output')).toEqual(['123.5K'])
  expect(rowValues('Text Input')).toEqual(['42.0K'])
  expect(rowValues('Text Output')).toEqual(['999'])
})

test('expands compact audio rows to exact on click and collapses the breakdown on the next click', async () => {
  const user = userEvent.setup()
  renderDetails(detailLog())

  const audioInput = screen.getByRole('button', {
    name: '1.23M',
    pressed: false,
  })
  expect(rowValues('Audio Input')).toEqual(['1.23M'])

  await user.click(audioInput)
  expectTokenButtons(['123,456', '42,000', '999'], true)
  expect(rowValues('Audio Input')).toEqual(['1,234,000'])
  expect(rowValues('Audio Output')).toEqual(['123,456'])
  expect(rowValues('Text Input')).toEqual(['42,000'])
  expect(rowValues('Text Output')).toEqual(['999'])
  expect(rowValues('Input Tokens')).toContain('1,234,567')

  await user.click(
    screen.getByRole('button', { name: '1,234,567', pressed: true })
  )
  expect(rowValues('Audio Input')).toEqual(['1.23M'])
  expect(rowValues('Audio Output')).toEqual(['123.5K'])
  expect(rowValues('Text Input')).toEqual(['42.0K'])
  expect(rowValues('Text Output')).toEqual(['999'])
  expect(rowValues('Input Tokens')).toContain('1.23M')
  expect(rowValues('Output Tokens')).toContain('2.35M')
  expect(rowValues('Cache Read')).toContain('3.46M')
  expect(rowValues('Image Cache')).toContain('0')
  expect(rowValues('Image Tokens')).toContain('7.89K')

  const billable = within(
    screen.getByRole('group', { name: 'Billable token breakdown' })
  )
  expect(billable.getByText('Input').nextElementSibling).toHaveTextContent(
    '1.11M'
  )
  expect(billable.getByText('Cache Read').nextElementSibling).toHaveTextContent(
    '2.22M'
  )
})

test('compacts the exact detail breakdown together on click and restores it on the next click', async () => {
  const user = userEvent.setup()
  renderDetails(detailLog())

  const inputTokens = screen.getByRole('button', {
    name: '1,234,567',
    pressed: true,
  })
  expect(rowValues('Audio Input')).toEqual(['1.23M'])

  await user.click(inputTokens)
  expect(rowValues('Input Tokens')).toContain('1.23M')
  expect(rowValues('Output Tokens')).toContain('2.35M')
  expect(rowValues('Cache Read')).toContain('3.46M')
  expect(rowValues('Image Cache')).toContain('0')
  expect(rowValues('Cache Write (5m)')).toContain('456.79K')
  expect(rowValues('Image Tokens')).toContain('7.89K')

  const billable = within(
    screen.getByRole('group', { name: 'Billable token breakdown' })
  )
  expect(billable.getByText('Input').nextElementSibling).toHaveTextContent(
    '1.11M'
  )
  expect(billable.getByText('Output').nextElementSibling).toHaveTextContent(
    '5.56M'
  )
  expect(billable.getByText('Cache Read').nextElementSibling).toHaveTextContent(
    '2.22M'
  )
  expect(
    billable.getByText('Image Cache').nextElementSibling
  ).toHaveTextContent('4.44M')
  expect(billable.getByText('Image In').nextElementSibling).toHaveTextContent(
    '3.33M'
  )
  expect(rowValues('Audio Input')).toEqual(['1.23M'])

  await user.click(
    screen.getByRole('button', { name: '2.35M', pressed: false })
  )
  expect(rowValues('Input Tokens')).toContain('1,234,567')
  expect(rowValues('Output Tokens')).toContain('2,345,678')
  expect(rowValues('Cache Read')).toContain('3,456,789')
  expect(rowValues('Image Tokens')).toContain('7,890')
  expect(billable.getByText('Output').nextElementSibling).toHaveTextContent(
    '5,555,555'
  )
})
