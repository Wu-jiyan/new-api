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
import { render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, test, vi } from 'vitest'

import type { ReferralUpgradeProgress } from '../../types'
import { ReferralUpgradeCard } from '../referral-upgrade-card'

const mock = vi.hoisted(() => ({
  progress: null as ReferralUpgradeProgress | null,
  failure: false,
}))

vi.mock('@/features/wallet/api', () => ({
  getReferralUpgrade: () => {
    if (mock.failure) {
      return Promise.reject(new Error('network'))
    }
    return Promise.resolve({ success: true, data: mock.progress })
  },
}))

const DISABLED: ReferralUpgradeProgress = {
  enabled: false,
  current_group: 'default',
  topup_total: 0,
  earned_total: 0,
  rules: [],
  next: null,
}

const ENABLED: ReferralUpgradeProgress = {
  enabled: true,
  current_group: 'vip',
  topup_total: 120,
  earned_total: 0.5,
  rules: [
    {
      metric: 'topup',
      threshold: 100,
      group: 'vip',
      current: 120,
      reached: true,
    },
    {
      metric: 'referral_earned',
      threshold: 2,
      group: 'svip',
      current: 0.5,
      reached: false,
    },
  ],
  next: {
    metric: 'referral_earned',
    threshold: 2,
    group: 'svip',
    current: 0.5,
    reached: false,
  },
}

function renderCard() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return render(
    <QueryClientProvider client={client}>
      <ReferralUpgradeCard />
    </QueryClientProvider>
  )
}

describe('referral upgrade card', () => {
  beforeEach(() => {
    mock.progress = null
    mock.failure = false
  })

  test('renders nothing while the platform has no tiers configured', async () => {
    mock.progress = DISABLED
    const { container } = renderCard()
    await waitFor(() =>
      expect(container.querySelector('[data-card-hover]')).toBeNull()
    )
  })

  test('shows the current group, milestones, and the abuse warning', async () => {
    mock.progress = ENABLED
    renderCard()

    expect(await screen.findByText('Referral tier progress')).toBeVisible()
    expect(screen.getAllByText('vip').length).toBeGreaterThan(0)
    expect(screen.getByText('svip')).toBeInTheDocument()
    expect(screen.getByText('Reached')).toBeInTheDocument()
    expect(screen.getByText('Lifetime top-ups')).toBeInTheDocument()
    expect(screen.getByText('Referral earnings')).toBeInTheDocument()
    expect(
      screen.getByText(/Referral abuse is strictly prohibited/)
    ).toBeVisible()
  })

  test('renders nothing when the API fails', async () => {
    mock.failure = true
    const { container } = renderCard()
    await waitFor(() =>
      expect(container.querySelector('[data-card-hover]')).toBeNull()
    )
  })
})
