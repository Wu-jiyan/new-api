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
import { describe, expect, it, vi } from 'vitest'

import type { PricingModel } from '../../types'
import { getDynamicPricingSummary } from '../dynamic-price'
import {
  computeOfficialTierDiscounts,
  computeModelDiscount,
  createOriginalPriceDisplay,
  discountLabelValue,
  discountPercentOff,
  getActiveOfficialPriceTier,
  getOriginalPriceAmounts,
  type OriginalPriceContext,
} from '../original-price'
import { getOfficialPriceExpressionTiers } from '../original-price-expr'
import { getTaskPricingDisplayTiers } from '../task-matrix-display'
import {
  displayTierLabel,
  inferFallbackTaskConditions,
  sortTiersForDisplay,
  type DisplayTierLike,
} from '../tier-display'

// model_ratio 1 with completion_ratio 3 prices input at 2 USD / 1M and output
// at 6 USD / 1M before the group ratio, which keeps the expectations readable.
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

function context(
  overrides: Partial<OriginalPriceContext> = {}
): OriginalPriceContext {
  return { display: USD_DISPLAY, usdCnyRate: 7.2, ...overrides }
}

describe('computeModelDiscount', () => {
  it('takes the deepest discount of the price types the model prices', () => {
    const model = pricingModel({
      original_price: { currency: 'USD', input: 2.5, output: 8 },
    })

    // Input is 2 / 2.5 = 0.8 and output is 6 / 8 = 0.75.
    expect(computeModelDiscount(model, context())).toEqual({
      ratio: 0.75,
      exact: false,
      group: 'default',
      priceType: 'output',
    })
  })

  it('reports an exact discount when every price type agrees', () => {
    const model = pricingModel({
      original_price: { currency: 'USD', input: 2.5, output: 7.5 },
    })

    expect(computeModelDiscount(model, context())).toEqual({
      ratio: 0.8,
      exact: true,
      group: 'default',
      priceType: 'input',
    })
  })

  it('treats a difference inside the rounding tolerance as exact', () => {
    const model = pricingModel({
      original_price: { currency: 'USD', input: 2.5, output: 7.495 },
    })

    // 2 / 2.5 = 0.8 versus 6 / 7.495 = 0.8005.
    expect(computeModelDiscount(model, context())?.exact).toBe(true)
  })

  it('compares an official CNY price in the canonical currency regardless of display currency', () => {
    const cnyDisplay = createOriginalPriceDisplay({
      quotaDisplayType: 'CNY',
      usdExchangeRate: 7,
      customCurrencyExchangeRate: 0.9,
    })
    const model = pricingModel({
      original_price: { currency: 'CNY', input: 20 },
    })

    // Paid 2 USD against official 20 CNY = 20 / 9 USD, in every display.
    expect(
      computeModelDiscount(
        model,
        context({ display: USD_DISPLAY, usdCnyRate: 9 })
      )?.ratio
    ).toBe(0.9)
    expect(
      computeModelDiscount(
        model,
        context({ display: cnyDisplay, usdCnyRate: 9 })
      )?.ratio
    ).toBe(0.9)
  })

  it('compares an official USD price in USD while the displayed official price uses the market rate', () => {
    const cnyDisplay = createOriginalPriceDisplay({
      quotaDisplayType: 'CNY',
      usdExchangeRate: 7.3,
      customCurrencyExchangeRate: 0.9,
    })
    const model = pricingModel({
      original_price: { currency: 'USD', input: 5 },
    })

    // Paid 2 USD / official 5 USD is 40% off in both display currencies.
    expect(
      computeModelDiscount(
        model,
        context({ display: cnyDisplay, usdCnyRate: 6.682196 })
      )?.ratio
    ).toBe(0.4)
    expect(
      computeModelDiscount(
        model,
        context({ display: USD_DISPLAY, usdCnyRate: 6.682196 })
      )?.ratio
    ).toBe(0.4)
    // The official CNY display still quotes the market rate, not 7.3.
    expect(
      getOriginalPriceAmounts(model.original_price, {
        display: cnyDisplay,
        usdCnyRate: 6.682196,
      })?.input
    ).toBeCloseTo(5 * 6.682196, 6)
  })

  it('keeps the discount invariant across CNY/USD and recharge on/off', () => {
    const cnyDisplay = createOriginalPriceDisplay({
      quotaDisplayType: 'CNY',
      usdExchangeRate: 7.3,
      customCurrencyExchangeRate: 0.9,
    })
    const marketRate = 6.682196
    const usdOfficial = pricingModel({
      original_price: { currency: 'USD', input: 2.5, output: 7.5 },
    })
    const cnyOfficial = pricingModel({
      original_price: {
        currency: 'CNY',
        input: 2.5 * marketRate,
        output: 7.5 * marketRate,
      },
    })
    const base = {
      usdCnyRate: marketRate,
      usdExchangeRate: 7.3,
      priceRate: 4,
    }
    const expected = (showRechargePrice: boolean) => {
      // Compare both sides in the same site-CNY units: a $2.50 official
      // price becomes 2.50 * marketRate; the site's ¥7.3 display rate turns
      // the paid side into 2 * 7.3, or 2 * 4 when recharge display is on.
      const paid = showRechargePrice ? 2 * 4 : 2 * 7.3
      const official = 2.5 * marketRate
      return Math.round((paid / official) * 100) / 100
    }

    for (const display of [USD_DISPLAY, cnyDisplay]) {
      for (const showRechargePrice of [false, true]) {
        const shared = context({
          ...base,
          display,
          showRechargePrice,
        })
        expect(computeModelDiscount(usdOfficial, shared)?.ratio).toBe(
          expected(showRechargePrice)
        )
        expect(computeModelDiscount(cnyOfficial, shared)?.ratio).toBe(
          expected(showRechargePrice)
        )
      }
    }
  })

  it('keeps a USD and a CNY official price equivalent at a 1:1 site rate', () => {
    const display = createOriginalPriceDisplay({
      quotaDisplayType: 'CNY',
      usdExchangeRate: 1,
      customCurrencyExchangeRate: 0.9,
    })
    const shared = context({ display, usdCnyRate: 1 })

    const usdModel = pricingModel({
      original_price: { currency: 'USD', input: 2.5 },
    })
    const cnyModel = pricingModel({
      original_price: { currency: 'CNY', input: 2.5 },
    })

    expect(computeModelDiscount(usdModel, shared)?.ratio).toBe(0.8)
    expect(computeModelDiscount(cnyModel, shared)?.ratio).toBe(0.8)
  })

  it('hides the discount when the market rate is unknown', () => {
    const display = createOriginalPriceDisplay({
      quotaDisplayType: 'CNY',
      usdExchangeRate: 7,
      customCurrencyExchangeRate: 0.9,
    })
    const model = pricingModel({
      original_price: { currency: 'USD', input: 2.5 },
    })
    const unknownRate = context({ display, usdCnyRate: 0 })

    expect(computeModelDiscount(model, unknownRate)).toBeNull()
    expect(
      getOriginalPriceAmounts(model.original_price, {
        display,
        usdCnyRate: 0,
      })
    ).toBeNull()
  })

  it('quotes no discount instead of a 10折 when the paid price reaches the official one', () => {
    const atCost = pricingModel({
      original_price: { currency: 'USD', input: 2 },
    })
    // 2 / 2.01 = 0.995, which rounds to a full price.
    const roundsUp = pricingModel({
      original_price: { currency: 'USD', input: 2.01 },
    })

    expect(computeModelDiscount(atCost, context())).toBeNull()
    expect(computeModelDiscount(roundsUp, context())).toBeNull()
  })

  it('keeps a free group at a full discount', () => {
    const model = pricingModel({
      group_ratio: { default: 0 },
      original_price: { currency: 'USD', input: 2.5 },
    })

    expect(computeModelDiscount(model, context())).toEqual({
      ratio: 0,
      exact: true,
      group: 'default',
      priceType: 'input',
    })
  })

  it('compares a forced price group with the per-request official price', () => {
    const model = pricingModel({
      original_price: { currency: 'USD', input: 2.5, request: 0.05 },
    })

    expect(
      computeModelDiscount(
        model,
        context({ groupForcedPrice: { default: 0.02 } })
      )
    ).toEqual({
      ratio: 0.4,
      exact: true,
      group: 'default',
      priceType: 'request',
    })
  })

  it('invents no discount for a forced price group without a per-request official price', () => {
    const model = pricingModel({
      original_price: { currency: 'USD', input: 2.5 },
    })

    expect(
      computeModelDiscount(
        model,
        context({ groupForcedPrice: { default: 0.02 } })
      )
    ).toBeNull()
  })

  it('compares a per-request model with its per-request official price', () => {
    const model = pricingModel({
      quota_type: 1,
      model_price: 0.04,
      group_ratio: { default: 0.5 },
      original_price: { currency: 'USD', request: 0.04 },
    })

    expect(computeModelDiscount(model, context())).toEqual({
      ratio: 0.5,
      exact: true,
      group: 'default',
      priceType: 'request',
    })
  })

  it('scopes the candidates to the group selected in the toolbar', () => {
    const model = pricingModel({
      enable_groups: ['default', 'premium'],
      group_ratio: { default: 0.5, premium: 1 },
      original_price: { currency: 'USD', input: 4 },
    })

    // Paid 1 / 4 in default, 2 / 4 in premium.
    expect(computeModelDiscount(model, context())?.ratio).toBe(0.25)
    expect(
      computeModelDiscount(model, context({ selectedGroup: 'premium' }))
    ).toEqual({
      ratio: 0.5,
      exact: true,
      group: 'premium',
      priceType: 'input',
    })
  })

  it('limits the candidates to the Auto Group Chain when one is configured', () => {
    const model = pricingModel({
      enable_groups: ['default', 'free'],
      group_ratio: { default: 1, free: 0 },
      original_price: { currency: 'USD', input: 2 },
    })

    // The free group is outside the chain, so the paid price reaches the
    // official price and there is no discount to show.
    expect(
      computeModelDiscount(model, context({ autoGroups: ['default'] }))
    ).toBeNull()
    // Selecting the free group explicitly still quotes its own discount.
    expect(
      computeModelDiscount(
        model,
        context({ autoGroups: ['default'], selectedGroup: 'free' })
      )?.ratio
    ).toBe(0)
  })

  // Task-plugin prices are quoted per usage unit (seconds, credits, images), so
  // they have no per-token official price to compare against.
  it('shows nothing for a task-usage priced model', () => {
    const model = pricingModel({
      billing_mode: 'tiered_expr',
      billing_expr: 'tier("base", seconds * 0.1)',
      billing_usage_schema: {
        seconds: { type: 'number', unit: 'second', description: 'Duration' },
      },
      original_price: { currency: 'USD', input: 2.5 },
    })

    expect(computeModelDiscount(model, context())).toBeNull()
  })

  it('shows nothing when the model has no original price', () => {
    expect(computeModelDiscount(pricingModel(), context())).toBeNull()
  })
})

describe('discountPercentOff', () => {
  it.each([
    { ratio: 0.7, expected: 30 },
    { ratio: 0.81, expected: 19 },
    { ratio: 0.333, expected: 66.7 },
  ])('reports $ratio as $expected percent off', ({ ratio, expected }) => {
    expect(discountPercentOff(ratio)).toBe(expected)
  })
})

// Chinese prints 折, so the label number has to follow the interface language
// while every locale keeps the same {{value}} placeholder.
describe('discountLabelValue', () => {
  it.each([
    { language: 'zh', ratio: 0.8, expected: 8 },
    { language: 'zh', ratio: 0.004, expected: 0.1 },
    { language: 'zh-CN', ratio: 0.8, expected: 8 },
    { language: 'zh-CN', ratio: 0, expected: 0 },
    { language: 'zh-TW', ratio: 0.73, expected: 7.3 },
    { language: 'zh-TW', ratio: 0.004, expected: 0.1 },
    { language: 'zh-Hant-TW', ratio: 0.73, expected: 7.3 },
    { language: 'en', ratio: 0.8, expected: 20 },
    { language: 'en', ratio: 0.004, expected: 99.6 },
    { language: 'ja', ratio: 0.73, expected: 27 },
    { language: 'vi', ratio: 0.5, expected: 50 },
  ])(
    'reports $ratio as $expected in $language',
    ({ language, ratio, expected }) => {
      expect(discountLabelValue(ratio, language)).toBe(expected)
    }
  )
})

// The billing expression already quotes system USD per 1M tokens, so the
// discount compares the evaluated tier against the official price instead of
// model_ratio. This is what most of the catalogue is billed by.
describe('computeModelDiscount for expression-priced models', () => {
  const expressionModel = (overrides: Partial<PricingModel> = {}) =>
    pricingModel({
      model_ratio: 0,
      completion_ratio: 0,
      billing_mode: 'tiered_expr',
      billing_expr: 'tier("base", p * 10 + c * 50 + cr * 1)',
      original_price: { currency: 'USD', input: 20, output: 100 },
      ...overrides,
    })

  it('compares the evaluated tier price with the official price', () => {
    expect(computeModelDiscount(expressionModel(), context())).toEqual({
      ratio: 0.5,
      exact: true,
      group: 'default',
      priceType: 'input',
    })
  })

  it('applies the group ratio to the evaluated price', () => {
    const discount = computeModelDiscount(
      expressionModel(),
      context({ groupRatio: { default: 0.8 } })
    )

    expect(discount?.ratio).toBe(0.4)
  })

  it('reports a free group as a zero ratio for expression-priced models', () => {
    const discount = computeModelDiscount(
      expressionModel(),
      context({ groupRatio: { default: 0 } })
    )

    expect(discount?.ratio).toBe(0)
    expect(discount?.exact).toBe(true)
  })

  it('compares a fixed per-request expression with the official request price', () => {
    const model = expressionModel({
      quota_type: 1,
      billing_expr: 'tier("image", fixed(0.06)) * image_count',
      original_price: { currency: 'USD', request: 0.12 },
    })

    expect(computeModelDiscount(model, context())?.ratio).toBe(0.5)
  })

  it('stays hidden when the expression cannot be read', () => {
    expect(
      computeModelDiscount(
        expressionModel({ billing_expr: 'tier("base", p * ' }),
        context()
      )
    ).toBeNull()
  })

  // Time-of-use models publish a separate official price for the discounted
  // bracket; quoting the peak price there would understate the discount.
  const timeOfUseModel = (tierLabel: string, inputPrice: number) =>
    expressionModel({
      billing_expr: `tier("${tierLabel}", p * ${inputPrice} + c * ${inputPrice * 4})`,
      original_price: {
        currency: 'USD',
        input: 4,
        output: 16,
        off_peak: { input: 2, output: 8 },
      },
    })

  it('uses the off-peak official price when the active tier is off-peak', () => {
    const discount = computeModelDiscount(
      timeOfUseModel('空闲时段', 1),
      context()
    )

    // 1 / 2 = 0.5 against the off-peak baseline, not 1 / 4 against the peak one.
    expect(discount?.ratio).toBe(0.5)
    expect(discount?.offPeak).toBe(true)
  })

  it('keeps the standard official price on the peak tier', () => {
    const discount = computeModelDiscount(
      timeOfUseModel('高峰时段', 3),
      context()
    )

    // 3 / 4 = 0.75 against the peak baseline.
    expect(discount?.ratio).toBe(0.75)
    expect(discount?.offPeak).toBeUndefined()
  })

  it('falls back to the standard price when only the peak bracket is configured', () => {
    const discount = computeModelDiscount(
      expressionModel({
        billing_expr: 'tier("空闲时段", p * 1 + c * 4)',
        original_price: { currency: 'USD', input: 4, output: 16 },
      }),
      context()
    )

    expect(discount?.ratio).toBe(0.25)
    expect(discount?.offPeak).toBeUndefined()
  })
})

describe('official price expressions', () => {
  const fixedImageModel = (overrides: Partial<PricingModel> = {}) =>
    pricingModel({
      quota_type: 1,
      model_price: 0.04,
      billing_mode: 'tiered_expr',
      billing_expr: 'tier("image", fixed(0.04)) * image_count',
      ...overrides,
    })

  it('prefers the expression over fixed official fields and compares per image', () => {
    const model = fixedImageModel({
      original_price: {
        currency: 'USD',
        request: 999,
        input: 999,
        expr: 'tier("image", fixed(0.08)) * image_count',
      },
    })

    expect(computeModelDiscount(model, context())).toEqual({
      ratio: 0.5,
      exact: true,
      group: 'default',
      priceType: 'request',
    })
    const [tier] = getOfficialPriceExpressionTiers(model.original_price?.expr)
    expect(tier.kind).toBe('request')
    expect(tier.imageCount).toBe(true)
    expect(tier.requestPrice).toBe(0.08)
  })

  it('quotes every request-parameter tier with its own discount', () => {
    const model = pricingModel({
      model_ratio: 0,
      completion_ratio: 0,
      billing_mode: 'tiered_expr',
      billing_expr:
        'param("quality") == "HD" ? tier("HD", fixed(0.08)) : tier("standard", fixed(0.04))',
      original_price: {
        currency: 'USD',
        expr: 'param("quality") == "HD" ? tier("HD", fixed(0.16)) : tier("standard", fixed(0.05))',
      },
    })

    // standard is the default branch (0.8); HD's 0.5 is quoted on its tier.
    expect(computeModelDiscount(model, context())).toEqual({
      ratio: 0.8,
      exact: true,
      group: 'default',
      priceType: 'request',
    })

    const tiers = getOfficialPriceExpressionTiers(model.original_price?.expr)
    expect(tiers.map((tier) => [tier.label, tier.requestPrice])).toEqual([
      ['HD', 0.16],
      ['standard', 0.05],
    ])
    const perTier = computeOfficialTierDiscounts(model, context())
    expect(perTier.get(tiers[0].key)?.ratio).toBe(0.5)
    expect(perTier.get(tiers[1].key)?.ratio).toBe(0.8)
  })

  it('matches official CNY token tiers through the market rate', () => {
    const model = pricingModel({
      model_ratio: 0,
      completion_ratio: 0,
      billing_mode: 'tiered_expr',
      billing_expr:
        'len <= 128000 ? tier("short", p * 2 + c * 8) : tier("long", p * 4 + c * 16)',
      original_price: {
        currency: 'CNY',
        expr: 'len <= 128000 ? tier("short", p * 28.8 + c * 115.2) : tier("long", p * 57.6 + c * 230.4)',
      },
    })

    // At 7.2 CNY/USD the official tiers are $4/$16 and $8/$32, so both match
    // the paid expression at exactly 50% off.
    expect(computeModelDiscount(model, context())).toEqual({
      ratio: 0.5,
      exact: true,
      group: 'default',
      priceType: 'input',
    })
    const tiers = getOfficialPriceExpressionTiers(model.original_price?.expr)
    expect(tiers).toHaveLength(2)
    expect(tiers[0].tokenPrices?.inputPrice).toBe(28.8)
    expect(computeOfficialTierDiscounts(model, context()).size).toBe(2)
  })

  it('compares per-second task usage expressions and applies the group ratio', () => {
    const model = pricingModel({
      model_ratio: 0,
      completion_ratio: 0,
      billing_mode: 'tiered_expr',
      billing_expr: 'tier("base", u("seconds") * 0.4)',
      billing_usage_schema: {
        seconds: { type: 'number', unit: 'second', description: 'Duration' },
      },
      original_price: {
        currency: 'USD',
        expr: 'tier("base", u("seconds") * 0.8)',
      },
    })

    expect(computeModelDiscount(model, context())).toEqual({
      ratio: 0.5,
      exact: true,
      group: 'default',
      priceType: 'usage',
    })
    expect(
      computeModelDiscount(model, context({ groupRatio: { default: 0.5 } }))
        ?.ratio
    ).toBe(0.25)
    const [tier] = getOfficialPriceExpressionTiers(
      model.original_price?.expr,
      model.billing_usage_schema
    )
    expect(tier.kind).toBe('task')
    expect(tier.usagePrices).toEqual({ seconds: 0.8 })
    expect(tier.usageUnits).toEqual({ seconds: 'second' })
  })

  it('pairs task usage enum tiers by their shared conditions', () => {
    const schema = {
      mode: { enum: ['pro', 'std'] },
      seconds: { type: 'number' as const, unit: 'second' as const },
    }
    const model = pricingModel({
      model_ratio: 0,
      completion_ratio: 0,
      billing_mode: 'tiered_expr',
      billing_expr:
        'u("mode") == "pro" ? tier("pro", u("seconds") * 0.8) : tier("std", u("seconds") * 0.4)',
      billing_usage_schema: schema,
      original_price: {
        currency: 'USD',
        expr: 'u("mode") == "pro" ? tier("pro", u("seconds") * 1) : tier("std", u("seconds") * 0.5)',
      },
    })

    expect(computeModelDiscount(model, context())).toEqual({
      ratio: 0.8,
      exact: true,
      group: 'default',
      priceType: 'usage',
    })
    const tiers = getOfficialPriceExpressionTiers(
      model.original_price?.expr,
      schema
    )
    expect(tiers.map((tier) => tier.usagePrices?.seconds)).toEqual([1, 0.5])
    const perTier = computeOfficialTierDiscounts(model, context())
    expect([...perTier.values()].map((discount) => discount.ratio)).toEqual([
      0.8, 0.8,
    ])
  })

  it('compares expression official prices against legacy ratio pricing', () => {
    const model = pricingModel({
      original_price: {
        currency: 'USD',
        expr: 'tier("base", p * 4 + c * 12)',
      },
    })

    // Paid input 2 / official 4 and paid output 6 / official 12.
    expect(computeModelDiscount(model, context())).toEqual({
      ratio: 0.5,
      exact: true,
      group: 'default',
      priceType: 'input',
    })
  })

  it('compares a forced group price with the request tier of the expression', () => {
    const model = fixedImageModel({
      original_price: {
        currency: 'USD',
        // Fixed fields are ignored once an expression exists.
        request: 999,
        expr: 'tier("image", fixed(0.08)) * image_count',
      },
    })

    expect(
      computeModelDiscount(
        model,
        context({ groupForcedPrice: { default: 0.02 } })
      )
    ).toEqual({
      ratio: 0.25,
      exact: true,
      group: 'default',
      priceType: 'request',
    })
  })

  it('invents no discount when paid costs more than the official expression', () => {
    const model = fixedImageModel({
      original_price: {
        currency: 'USD',
        expr: 'tier("image", fixed(0.02)) * image_count',
      },
    })

    expect(computeModelDiscount(model, context())).toBeNull()
    expect(computeOfficialTierDiscounts(model, context()).size).toBe(0)
  })

  it('hides unreadable official expressions instead of falling back to fixed fields', () => {
    const model = fixedImageModel({
      original_price: {
        currency: 'USD',
        request: 0.08,
        expr: 'max(p * 2, 100)',
      },
    })

    expect(getOfficialPriceExpressionTiers(model.original_price?.expr)).toEqual(
      []
    )
    expect(computeModelDiscount(model, context())).toBeNull()
  })
})

describe('resolution-priced task tiers', () => {
  const resolutionSchema = {
    resolution: { enum: ['480p', '720p', '1080p'] },
    seconds: { type: 'number' as const, unit: 'second' as const },
  }
  const taskModel = (billingExpr: string, officialExpr: string) =>
    pricingModel({
      model_ratio: 0,
      completion_ratio: 0,
      billing_mode: 'tiered_expr',
      billing_expr: billingExpr,
      billing_usage_schema: resolutionSchema,
      original_price: { currency: 'USD', expr: officialExpr },
    })

  // happywan-mc: paid lists 1080p and 480p and leaves the 720p fallback
  // unconditional; official lists the three resolutions in a different order.
  const happywan = taskModel(
    'u("resolution") == "1080p" ? tier("base", u("seconds") * 0.6) : u("resolution") == "480p" ? tier("base", u("seconds") * 0.15) : tier("base", u("seconds") * 0.35)',
    'u("resolution") == "480p" ? tier("base", u("seconds") * 0.30) : u("resolution") == "720p" ? tier("base", u("seconds") * 0.60) : tier("base", u("seconds") * 1.20)'
  )
  // doubao-seedance-2-0-sx: the official fallback is the 1080p tier.
  const seedance = taskModel(
    'u("resolution") == "1080p" ? tier("base", u("seconds") * 0.6) : u("resolution") == "480p" ? tier("base", u("seconds") * 0.15) : tier("base", u("seconds") * 0.25)',
    'u("resolution") == "480p" ? tier("base", u("seconds") * 0.46) : u("resolution") == "720p" ? tier("base", u("seconds") * 0.99) : tier("base", u("seconds") * 2.48)'
  )

  it('labels paid and official task tiers with their resolution and ascending order, never generic base', () => {
    const model = happywan
    const schema = model.billing_usage_schema
    const officialTiers = getOfficialPriceExpressionTiers(
      model.original_price?.expr,
      schema
    )
    const paidTiers = sortTiersForDisplay(
      inferFallbackTaskConditions(
        getTaskPricingDisplayTiers(model.billing_expr || '', schema),
        schema
      )
    )
    const labelsOf = (tiers: DisplayTierLike[]) =>
      sortTiersForDisplay(tiers).map((tier) => displayTierLabel(tier, 'en'))

    expect(officialTiers).toHaveLength(3)
    expect(labelsOf(officialTiers)).toEqual(['480p', '720p', '1080p'])
    expect(labelsOf(paidTiers)).toEqual(['480p', '720p', '1080p'])
    expect(
      labelsOf(officialTiers).every((label) => label && label !== 'base')
    ).toBe(true)
  })

  it('uses the deepest resolution discount for the task summary badge', () => {
    const discount = computeModelDiscount(happywan, context())

    expect(discount?.ratio).toBe(0.5)
    expect(discount?.exact).toBe(false)
  })

  it.each([
    {
      name: 'happywan-mc',
      model: happywan,
      expectedRatios: { '480p': 0.5, '720p': 0.58, '1080p': 0.5 },
      expectedOfficial: { '480p': 0.3, '720p': 0.6, '1080p': 1.2 },
    },
    {
      name: 'doubao-seedance-2-0-sx',
      model: seedance,
      expectedRatios: { '480p': 0.33, '720p': 0.25, '1080p': 0.24 },
      expectedOfficial: { '480p': 0.46, '720p': 0.99, '1080p': 2.48 },
    },
  ])(
    'quotes every $name resolution tier its own discount from the same-resolution official price',
    ({ model, expectedRatios, expectedOfficial }) => {
      const officialTiers = getOfficialPriceExpressionTiers(
        model.original_price?.expr,
        model.billing_usage_schema
      )
      const perTier = computeOfficialTierDiscounts(model, context())

      expect(
        Object.fromEntries(
          officialTiers.map((tier) => [
            displayTierLabel(tier, 'en'),
            perTier.get(tier.key)?.ratio,
          ])
        )
      ).toEqual(expectedRatios)
      expect(
        Object.fromEntries(
          officialTiers.map((tier) => [
            displayTierLabel(tier, 'en'),
            tier.usagePrices?.seconds,
          ])
        )
      ).toEqual(expectedOfficial)
    }
  )
})

// Production DeepSeek expressions label their cheap bracket "谷期" instead of
// "off_peak". A fixed clock must pick the same bracket for the price summary
// and for the discount, including at the exact minute boundary.
describe('DeepSeek off-peak tier', () => {
  const DEEPSEEK_EXPR =
    '(weekday("Asia/Shanghai") >= 1 && weekday("Asia/Shanghai") <= 5 && ((hour("Asia/Shanghai") >= 0 && hour("Asia/Shanghai") < 9) || (hour("Asia/Shanghai") >= 12 && hour("Asia/Shanghai") < 14) || (hour("Asia/Shanghai") >= 18 && hour("Asia/Shanghai") < 24))) ? tier("谷期", p * 1 + c * 4 + cr * 0.02) : tier("峰期", p * 2 + c * 8 + cr * 0.04)'
  const MARKET_RATE = 6.682196
  const deepSeekModel = pricingModel({
    model_ratio: 0,
    completion_ratio: 0,
    enable_groups: ['default'],
    group_ratio: { default: 0.05 },
    billing_mode: 'tiered_expr',
    billing_expr: DEEPSEEK_EXPR,
    original_price: {
      currency: 'CNY',
      input: 2,
      output: 8,
      cache_read: 0.04,
      off_peak: { input: 1, output: 4, cache_read: 0.02 },
    },
  })
  const deepSeekContext = (now: string) =>
    context({ now: new Date(now), usdCnyRate: MARKET_RATE })

  it.each([
    ['2026-09-07T10:00:00+08:00', '峰期', false],
    ['2026-09-07T11:59:59+08:00', '峰期', false],
    ['2026-09-07T12:00:00+08:00', '谷期', true],
    ['2026-09-07T13:59:59+08:00', '谷期', true],
    ['2026-09-07T14:00:00+08:00', '峰期', false],
    ['2026-09-07T19:00:00+08:00', '谷期', true],
    ['2026-09-12T10:00:00+08:00', '峰期', false],
  ])(
    'quotes the same 谷期 bracket in summary and discount at %s',
    (now, tierLabel, isOffPeak) => {
      const shared = deepSeekContext(now)
      const summary = getDynamicPricingSummary(deepSeekModel, {
        tokenUnit: 'M',
        now: shared.now,
      })
      const discount = computeModelDiscount(deepSeekModel, shared)

      expect(summary?.tier?.label).toBe(tierLabel)
      expect(discount?.ratio).toBe(0.33)
      expect(discount?.exact).toBe(true)
      if (isOffPeak) expect(discount?.offPeak).toBe(true)
      else expect(discount?.offPeak).toBeUndefined()
    }
  )

  it('uses the caller fixed clock rather than the browser clock at a minute boundary', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-09-07T12:00:00+08:00'))
    try {
      const peak = computeModelDiscount(
        deepSeekModel,
        deepSeekContext('2026-09-07T11:59:59+08:00')
      )
      const valley = computeModelDiscount(
        deepSeekModel,
        deepSeekContext('2026-09-07T12:00:00+08:00')
      )
      expect(peak?.ratio).toBe(0.33)
      expect(peak?.offPeak).toBeUndefined()
      expect(valley?.ratio).toBe(0.33)
      expect(valley?.offPeak).toBe(true)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('media request-probe discount badge', () => {
  const nanoBananaPro = pricingModel({
    model_name: 'gemini-nano-banana-pro',
    model_ratio: 0,
    completion_ratio: 0,
    tags: '图片',
    billing_mode: 'tiered_expr',
    billing_expr:
      '(lower(string(param("quality") ?? "1K")) == "4k" ? tier("4K", fixed(0.200000)) : lower(string(param("quality") ?? "1K")) == "2k" ? tier("2K", fixed(0.080000)) : tier("1K", fixed(0.080000))) * image_count',
    original_price: {
      currency: 'USD',
      expr: '(lower(string(param("quality") ?? "1K")) == "4k" ? tier("4K", fixed(0.24)) : lower(string(param("quality") ?? "1K")) == "2k" ? tier("2K", fixed(0.1344)) : tier("1K", fixed(0.1344))) * image_count',
    },
  })

  it('aggregates every quality tier so the badge says from the deepest discount', () => {
    const usd = computeModelDiscount(nanoBananaPro, context())
    const cny = computeModelDiscount(
      nanoBananaPro,
      context({
        display: createOriginalPriceDisplay({
          quotaDisplayType: 'CNY',
          usdExchangeRate: 7.3,
          customCurrencyExchangeRate: 0.9,
        }),
        usdCnyRate: 6.682196,
      })
    )

    // 1K/2K are 0.08 / 0.1344 = 40% off, 4K is 0.2 / 0.24 = 17% off.
    expect(usd).toMatchObject({
      ratio: 0.6,
      exact: false,
      priceType: 'request',
    })
    expect(cny?.ratio).toBe(0.6)
    expect(cny?.exact).toBe(false)
    // The compact official-price summary still quotes the default paid tier.
    const officialTiers = getOfficialPriceExpressionTiers(
      nanoBananaPro.original_price?.expr
    )
    expect(
      getActiveOfficialPriceTier(nanoBananaPro, officialTiers)?.label
    ).toBe('1K')
  })

  it('aggregates a flat paid request price across official CNY quality tiers', () => {
    const seedream = pricingModel({
      model_name: 'doubao-seedream-5-5',
      model_ratio: 0,
      completion_ratio: 0,
      tags: '图片',
      group_ratio: { default: 0.02 },
      billing_mode: 'tiered_expr',
      billing_expr: 'tier("base", fixed(0.3))',
      original_price: {
        currency: 'CNY',
        expr: 'lower(string(param("size") ?? "2k")) == "1k" ? tier("1K", fixed(0.13)) : lower(string(param("size") ?? "2k")) == "1.5k" ? tier("1.5K", fixed(0.13)) : tier("2K", fixed(0.23))',
      },
    })
    const discount = computeModelDiscount(
      seedream,
      context({ usdCnyRate: 6.682196 })
    )

    // Paid 0.3 * 0.02 USD across official 1K/1.5K ¥0.13 and 2K ¥0.23 at
    // 6.682196: 1K is 0.31, 2K is 0.17, so the badge reports the deeper 83% off.
    expect(discount?.ratio).toBe(0.17)
    expect(discount?.exact).toBe(false)
  })
})
