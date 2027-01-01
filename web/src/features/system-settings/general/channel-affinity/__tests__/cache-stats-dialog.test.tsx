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
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { api } from '@/lib/api'
import { useTokenCountDisplayStore } from '@/stores/token-count-display-store'

import { CacheStatsDialog } from '../cache-stats-dialog'

const target = {
  rule_name: 'affinity-rule',
  using_group: 'default',
  key_hint: 'sk-...abcd',
  key_fp: 'fingerprint-1',
}

function statsResponse(overrides: Record<string, unknown> = {}) {
  return {
    data: {
      success: true,
      data: {
        rule_name: 'affinity-rule',
        using_group: 'default',
        key_fp: 'fingerprint-1',
        hit: 5,
        total: 10,
        window_seconds: 3600,
        last_seen_at: 1_700_000_000,
        prompt_tokens: 1_500_000,
        cached_tokens: 2500,
        completion_tokens: 3_500_000_000,
        total_tokens: 1_234_567_890_123,
        ...overrides,
      },
    },
  }
}

function resetTokenCountDisplay() {
  useTokenCountDisplayStore.setState({ expanded: false, collapsed: false })
}

/** The token values are the only buttons in the dialog body with aria-pressed. */
function tokenButtons(dialog: HTMLElement) {
  return within(dialog)
    .getAllByRole('button')
    .filter((button) => button.hasAttribute('aria-pressed'))
}

beforeEach(() => {
  resetTokenCountDisplay()
})

afterEach(() => {
  resetTokenCountDisplay()
  vi.restoreAllMocks()
})

describe('cache stats dialog token counts', () => {
  it('keeps the four token rows as ungrouped raw numbers by default, then compacts only those rows on click', async () => {
    vi.spyOn(api, 'get').mockResolvedValue(statsResponse())
    const user = userEvent.setup()
    render(<CacheStatsDialog open onOpenChange={vi.fn()} target={target} />)

    const dialog = await screen.findByRole('dialog')
    const prompt = await within(dialog).findByRole('button', {
      name: '1500000',
      pressed: true,
    })
    const cached = within(dialog).getByRole('button', {
      name: '2500',
      pressed: true,
    })
    const completion = within(dialog).getByRole('button', {
      name: '3500000000',
      pressed: true,
    })
    const total = within(dialog).getByRole('button', {
      name: '1234567890123',
      pressed: true,
    })
    // Rule, group, key summary, fingerprint, TTL seconds and hit rate are not
    // token counts and must stay plain text.
    expect(tokenButtons(dialog)).toEqual([prompt, cached, completion, total])
    expect(within(dialog).getByText('3600')).toBeVisible()
    expect(within(dialog).getByText('5/10 (50.00%)')).toBeVisible()
    expect(within(dialog).getByText('sk-...abcd')).toBeVisible()

    await user.click(prompt)

    expect(useTokenCountDisplayStore.getState()).toMatchObject({
      expanded: false,
      collapsed: true,
    })
    expect(
      within(dialog).getByRole('button', { name: '1.5M', pressed: false })
    ).toBeVisible()
    expect(
      within(dialog).getByRole('button', { name: '2.5K', pressed: false })
    ).toBeVisible()
    expect(
      within(dialog).getByRole('button', { name: '3.5B', pressed: false })
    ).toBeVisible()
    expect(
      within(dialog).getByRole('button', { name: '1.23T', pressed: false })
    ).toBeVisible()
    expect(within(dialog).getByText('3600')).toBeVisible()
    expect(within(dialog).getByText('5/10 (50.00%)')).toBeVisible()
    expect(within(dialog).getByText('sk-...abcd')).toBeVisible()

    await user.click(cached)

    expect(useTokenCountDisplayStore.getState()).toMatchObject({
      expanded: true,
      collapsed: false,
    })
    expect(
      within(dialog).getByRole('button', { name: '1500000', pressed: true })
    ).toBeVisible()
    expect(
      within(dialog).getByRole('button', { name: '2500', pressed: true })
    ).toBeVisible()
  })

  it('keeps zero-valued token rows hidden and leaves non-token rows non-interactive', async () => {
    vi.spyOn(api, 'get').mockResolvedValue(
      statsResponse({
        prompt_tokens: 0,
        cached_tokens: 0,
        completion_tokens: 0,
        total_tokens: 0,
      })
    )
    render(<CacheStatsDialog open onOpenChange={vi.fn()} target={target} />)

    const dialog = await screen.findByRole('dialog')
    expect(await within(dialog).findByText('5/10 (50.00%)')).toBeVisible()
    expect(within(dialog).queryByText('Prompt tokens')).toBeNull()
    expect(within(dialog).queryByText('Cached tokens')).toBeNull()
    expect(within(dialog).queryByText('Completion tokens')).toBeNull()
    expect(within(dialog).queryByText('Total tokens')).toBeNull()
    expect(tokenButtons(dialog)).toHaveLength(0)
  })
})
