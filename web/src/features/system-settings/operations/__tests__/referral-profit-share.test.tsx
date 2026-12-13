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
along with this program. If not, see <http://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { api } from '@/lib/api'

import { SettingsPageProvider } from '../../components/settings-page-context'
import type { UpdateOptionRequest } from '../../types'
import { ReferralProfitShareSection } from '../referral-profit-share-section'

// JSDOM does not implement the pointer-capture API the select trigger uses.
const pointerCapture = Object.getOwnPropertyDescriptor(
  HTMLElement.prototype,
  'setPointerCapture'
)

function renderSection(enabled: boolean, ratio: number, mode: string) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })

  // The save button renders through a portal into the page-level actions bar,
  // so the section only exposes it when that container is provided.
  const actionsContainer = document.createElement('div')
  document.body.appendChild(actionsContainer)

  render(
    <QueryClientProvider client={client}>
      <SettingsPageProvider actionsContainer={actionsContainer}>
        <ReferralProfitShareSection
          defaultValues={{
            'referral_profit_share_setting.enabled': enabled,
            'referral_profit_share_setting.ratio': ratio,
            'referral_profit_share_setting.display_mode': mode,
          }}
        />
      </SettingsPageProvider>
    </QueryClientProvider>
  )
}

/** Records every option the section persists, in call order. */
function recordOptionSaves(): UpdateOptionRequest[] {
  const sent: UpdateOptionRequest[] = []
  vi.spyOn(api, 'put').mockImplementation(async (_url, body) => {
    sent.push(body as UpdateOptionRequest)
    return { data: { success: true, message: '' } } as never
  })
  return sent
}

beforeEach(() => {
  vi.spyOn(api, 'put').mockResolvedValue({ data: { success: true } })
  Object.defineProperty(HTMLElement.prototype, 'setPointerCapture', {
    configurable: true,
    value: () => undefined,
  })
})

afterEach(() => {
  if (pointerCapture) {
    Object.defineProperty(
      HTMLElement.prototype,
      'setPointerCapture',
      pointerCapture
    )
  } else {
    Reflect.deleteProperty(HTMLElement.prototype, 'setPointerCapture')
  }
})

describe('Referral profit share', () => {
  it('keeps the rate and the display mode read-only while the share is off', () => {
    renderSection(false, 30, 'vague')

    expect(
      screen.getByRole('spinbutton', { name: /Profit share ratio/ })
    ).toBeDisabled()
    expect(screen.getByRole('combobox')).toBeDisabled()
    expect(
      screen.getByRole('spinbutton', { name: /Profit share ratio/ })
    ).toHaveValue(30)
  })

  it('enables the rate and the display mode when the share is switched on', async () => {
    const user = userEvent.setup()
    renderSection(false, 30, 'vague')

    await user.click(
      screen.getByRole('switch', { name: /Enable referral profit share/ })
    )

    await waitFor(() =>
      expect(
        screen.getByRole('spinbutton', { name: /Profit share ratio/ })
      ).toBeEnabled()
    )
    expect(screen.getByRole('combobox')).toBeEnabled()
  })

  it('persists the switch and the rate before the display mode', async () => {
    const sent = recordOptionSaves()
    const user = userEvent.setup()
    renderSection(false, 30, 'vague')

    await user.click(
      screen.getByRole('switch', { name: /Enable referral profit share/ })
    )
    fireEvent.change(
      screen.getByRole('spinbutton', { name: /Profit share ratio/ }),
      { target: { value: '25' } }
    )
    await user.click(screen.getByRole('button', { name: /Save Changes/ }))

    await waitFor(() => expect(sent).toHaveLength(2))
    expect(sent).toEqual([
      { key: 'referral_profit_share_setting.enabled', value: true },
      { key: 'referral_profit_share_setting.ratio', value: 25 },
    ])
  })

  it('persists only the display mode when it is the edited field', async () => {
    const sent = recordOptionSaves()
    const user = userEvent.setup()
    renderSection(true, 30, 'vague')

    await user.click(screen.getByRole('combobox'))
    await user.click(
      await screen.findByRole('option', { name: 'The exact percentage' })
    )
    await user.click(screen.getByRole('button', { name: /Save Changes/ }))

    await waitFor(() => expect(sent).toHaveLength(1))
    expect(sent).toEqual([
      { key: 'referral_profit_share_setting.display_mode', value: 'percent' },
    ])
  })

  it('rejects a rate above 100 percent with a field error instead of saving it', async () => {
    const user = userEvent.setup()
    renderSection(true, 30, 'vague')

    const ratio = screen.getByRole('spinbutton', { name: /Profit share ratio/ })
    fireEvent.change(ratio, { target: { value: '150' } })
    await user.click(screen.getByRole('button', { name: /Save Changes/ }))

    await waitFor(() => expect(ratio).toHaveAttribute('aria-invalid', 'true'))
    expect(
      screen.getByText('Profit share ratio must be at most 100')
    ).toBeVisible()
    expect(api.put).not.toHaveBeenCalled()
  })

  it('reports no changes and saves nothing when the form was not edited', async () => {
    const infoToast = vi.spyOn(toast, 'info')
    const user = userEvent.setup()
    renderSection(true, 30, 'percent')

    await user.click(screen.getByRole('button', { name: /Save Changes/ }))

    await waitFor(() =>
      expect(infoToast).toHaveBeenCalledWith('No changes to save')
    )
    expect(api.put).not.toHaveBeenCalled()
  })
})
