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
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createJSONStorage } from 'zustand/middleware'

import {
  DEFAULT_CURRENCY_CONFIG,
  useSystemConfigStore,
} from '@/stores/system-config-store'

import { ModelCard } from '../components/model-card'
import {
  createOriginalPriceDisplay,
  type OriginalPriceContext,
} from '../lib/original-price'
import type { PricingModel } from '../types'

// model_ratio 1 prices input at 2 USD / 1M and output at 6 USD / 1M.
function pricingModel(overrides: Partial<PricingModel> = {}): PricingModel {
  return {
    id: 1,
    model_name: 'example-model',
    quota_type: 0,
    model_ratio: 1,
    completion_ratio: 3,
    enable_groups: ['default'],
    group_ratio: { default: 1 },
    ...overrides,
  }
}

const USD_DISPLAY = createOriginalPriceDisplay({
  quotaDisplayType: 'USD',
  usdExchangeRate: 7,
  customCurrencyExchangeRate: 0.9,
})

function originalPriceContext(): OriginalPriceContext {
  // The card receives the site exchange rate as a prop. Use a 1:1 market rate
  // in these display-format fixtures so the ratio isolates display formatting.
  return { display: USD_DISPLAY, usdCnyRate: 1, groupRatio: { default: 1 } }
}

const originalStorage = useSystemConfigStore.persist.getOptions().storage

beforeEach(() => {
  const storage = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
    clear: () => storage.clear(),
    key: (index: number) => [...storage.keys()][index] ?? null,
    get length() {
      return storage.size
    },
  })
  useSystemConfigStore.persist.setOptions({
    storage: createJSONStorage(() => localStorage),
  })
  useSystemConfigStore.getState().setConfig({
    currency: { ...DEFAULT_CURRENCY_CONFIG, quotaDisplayType: 'USD' },
  })
})

afterEach(() => {
  useSystemConfigStore
    .getState()
    .setConfig({ currency: { ...DEFAULT_CURRENCY_CONFIG } })
  vi.unstubAllGlobals()
  useSystemConfigStore.persist.setOptions({ storage: originalStorage })
})

describe('model card original price', () => {
  it('shows the discount and the official price when the visitor asked for it', () => {
    render(
      <ModelCard
        model={pricingModel({
          original_price: { currency: 'USD', input: 2.5, output: 7.5 },
        })}
        onClick={vi.fn()}
        originalPrice={originalPriceContext()}
      />
    )

    // 2 / 2.5 = 6 / 7.5 = 0.8, so every price type agrees on 20% off.
    expect(screen.getByText('20% off')).toBeVisible()
    expect(screen.getByText(/Official price/)).toBeVisible()
    expect(screen.getByText(/\$2\.5 \/ \$7\.5/)).toBeVisible()
  })

  it('labels a free group as free instead of rounding its discount to 0.1折', () => {
    render(
      <ModelCard
        model={pricingModel({
          original_price: { currency: 'USD', input: 2.5, output: 7.5 },
        })}
        onClick={vi.fn()}
        originalPrice={{
          ...originalPriceContext(),
          groupRatio: { default: 0 },
        }}
      />
    )

    expect(screen.getByText('Free of charge')).toBeVisible()
    expect(screen.queryByText(/0\.1|off/)).not.toBeInTheDocument()
    expect(screen.getByText(/Official price/)).toBeVisible()
  })

  it('says the discount starts at a value when the price types differ', () => {
    render(
      <ModelCard
        model={pricingModel({
          original_price: { currency: 'USD', input: 2.5, output: 8 },
        })}
        onClick={vi.fn()}
        originalPrice={originalPriceContext()}
      />
    )

    // Input is 20% off and output 25% off, so the card quotes the deeper one.
    expect(screen.getByText('From 25% off')).toBeVisible()
  })

  it('renders nothing when the feature is off', () => {
    render(
      <ModelCard
        model={pricingModel({
          original_price: { currency: 'USD', input: 2.5, output: 7.5 },
        })}
        onClick={vi.fn()}
      />
    )

    expect(screen.queryByText('20% off')).not.toBeInTheDocument()
    expect(screen.queryByText(/Official price/)).not.toBeInTheDocument()
  })

  it('renders nothing when the model has no original price', () => {
    render(
      <ModelCard
        model={pricingModel()}
        onClick={vi.fn()}
        originalPrice={originalPriceContext()}
      />
    )

    expect(screen.queryByText(/Official price/)).not.toBeInTheDocument()
  })

  it('quotes an expression official price tier and its discount on the card', () => {
    render(
      <ModelCard
        model={pricingModel({
          model_ratio: 0,
          completion_ratio: 0,
          billing_mode: 'tiered_expr',
          billing_expr: 'tier("base", p * 2 + c * 8)',
          original_price: {
            currency: 'USD',
            input: 999,
            output: 999,
            expr: 'tier("base", p * 4 + c * 16)',
          },
        })}
        onClick={vi.fn()}
        originalPrice={originalPriceContext()}
      />
    )

    expect(screen.getByText('50% off')).toBeVisible()
    expect(screen.getByText(/Official price.*\$4 \/ \$16 \/ 1M/)).toBeVisible()
  })

  it('quotes a per-second official expression with its usage unit on the card', () => {
    render(
      <ModelCard
        model={pricingModel({
          model_ratio: 0,
          completion_ratio: 0,
          billing_mode: 'tiered_expr',
          billing_expr: 'tier("base", u("seconds") * 0.4)',
          billing_usage_schema: {
            seconds: {
              type: 'number',
              unit: 'second',
              description: 'Duration',
            },
          },
          original_price: {
            currency: 'USD',
            expr: 'tier("base", u("seconds") * 0.8)',
          },
        })}
        onClick={vi.fn()}
        originalPrice={originalPriceContext()}
      />
    )

    expect(screen.getByText('50% off')).toBeVisible()
    expect(
      screen.getByText(/Official price.*Duration: \$0\.8 \/ s/)
    ).toBeVisible()
  })

  it('shows the official price without a discount badge when a fixed price is not discounted', () => {
    const { container } = render(
      <ModelCard
        model={pricingModel({
          // Paid 2 / 6 USD exceeds the official 1.5 / 5 USD per 1M tokens.
          original_price: { currency: 'USD', input: 1.5, output: 5 },
        })}
        onClick={vi.fn()}
        originalPrice={originalPriceContext()}
      />
    )

    expect(screen.getByText(/Official price/)).toBeVisible()
    expect(screen.getByText(/\$1\.5 \/ \$5 \/ 1M/)).toBeVisible()
    expect(screen.queryByText(/% off/)).not.toBeInTheDocument()
    expect(container.textContent).not.toContain('NaN')
  })

  it('shows the official price without a discount badge when paid equals it', () => {
    const { container } = render(
      <ModelCard
        model={pricingModel({
          original_price: { currency: 'USD', input: 2, output: 6 },
        })}
        onClick={vi.fn()}
        originalPrice={originalPriceContext()}
      />
    )

    expect(screen.getByText(/Official price/)).toBeVisible()
    expect(screen.getByText(/\$2 \/ \$6 \/ 1M/)).toBeVisible()
    expect(screen.queryByText(/% off/)).not.toBeInTheDocument()
    expect(container.textContent).not.toContain('NaN')
  })

  it('shows an undiscounted expression official price without a discount badge', () => {
    const { container } = render(
      <ModelCard
        model={pricingModel({
          model_ratio: 0,
          completion_ratio: 0,
          billing_mode: 'tiered_expr',
          billing_expr: 'tier("base", fixed(4.25))',
          original_price: {
            currency: 'USD',
            expr: 'tier("base", fixed(3.02))',
          },
        })}
        onClick={vi.fn()}
        originalPrice={originalPriceContext()}
      />
    )

    // Paid 4.25 exceeds the official 3.02, so no discount is claimed.
    expect(screen.getByText(/Official price/)).toBeVisible()
    expect(screen.getByText(/\$3\.02 \/ request/)).toBeVisible()
    expect(screen.queryByText(/% off/)).not.toBeInTheDocument()
    expect(container.textContent).not.toContain('NaN')
  })

  it('renders no official price when the configured expression cannot be parsed', () => {
    const { container } = render(
      <ModelCard
        model={pricingModel({
          original_price: { currency: 'USD', expr: 'not a tier(' },
        })}
        onClick={vi.fn()}
        originalPrice={originalPriceContext()}
      />
    )

    expect(screen.queryByText(/Official price/)).not.toBeInTheDocument()
    expect(screen.queryByText(/% off/)).not.toBeInTheDocument()
    expect(container.textContent).not.toContain('NaN')
  })

  it('quotes the 谷期 off-peak official price at the card billing time', () => {
    vi.useFakeTimers()
    try {
      vi.setSystemTime(new Date('2026-09-07T12:00:00+08:00'))
      render(
        <ModelCard
          model={pricingModel({
            model_ratio: 0,
            completion_ratio: 0,
            enable_groups: ['default'],
            group_ratio: { default: 0.05 },
            billing_mode: 'tiered_expr',
            billing_expr:
              '(weekday("Asia/Shanghai") >= 1 && weekday("Asia/Shanghai") <= 5 && ((hour("Asia/Shanghai") >= 0 && hour("Asia/Shanghai") < 9) || (hour("Asia/Shanghai") >= 12 && hour("Asia/Shanghai") < 14) || (hour("Asia/Shanghai") >= 18 && hour("Asia/Shanghai") < 24))) ? tier("谷期", p * 1 + c * 4 + cr * 0.02) : tier("峰期", p * 2 + c * 8 + cr * 0.04)',
            original_price: {
              currency: 'CNY',
              input: 2,
              output: 8,
              cache_read: 0.04,
              off_peak: { input: 1, output: 4, cache_read: 0.02 },
            },
          })}
          onClick={vi.fn()}
          originalPrice={{
            ...originalPriceContext(),
            usdCnyRate: 6.682196,
            groupRatio: { default: 0.05 },
          }}
        />
      )

      expect(screen.getByText('95% off')).toBeVisible()
      expect(screen.getByText(/Official price.*Off-peak/)).toBeVisible()
    } finally {
      cleanup()
      vi.useRealTimers()
    }
  })
})
