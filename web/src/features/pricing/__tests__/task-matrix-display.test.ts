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
import assert from 'node:assert/strict'

import { describe, expect, test } from 'vitest'

import { parseTaskTiersFromExpr } from '../lib/billing-expr'
import { evaluateBillingExpression } from '../lib/billing-expression/runtime'
import { getDynamicPriceEntries } from '../lib/dynamic-price'
import { buildMediaPriceMatrix } from '../lib/media-pricing'
import { createOriginalPriceDisplay } from '../lib/original-price'
import {
  getTaskMatrixDisplayTiers,
  getTaskPricingDisplayTiers,
} from '../lib/task-matrix-display'
import type { BillingUsageSchema, PricingModel } from '../types'

const resolutionSchema: BillingUsageSchema = {
  seconds: { type: 'number', unit: 'second' },
  resolution: { enum: ['480P', '720P', '1080P'] },
}

const doubleEnumSchema: BillingUsageSchema = {
  quality: { enum: ['high', 'low'] },
  seconds: { type: 'number', unit: 'second' },
  mode: { enum: ['std', 'pro'] },
}

const numberOnlySchema: BillingUsageSchema = {
  seconds: { type: 'number', unit: 'second' },
}

describe('conditional task price display', () => {
  const schema: BillingUsageSchema = {
    seconds: { type: 'number', unit: 'second' },
    resolution: { enum: ['768P', '1080P', '2K', '4K'] },
  }
  const expression =
    'tier("standard", u("seconds") * (hour("Asia/Shanghai") >= 18 && hour("Asia/Shanghai") < 22 ? (u("resolution") == "1080P" || u("resolution") == "2K" ? 0.096 : u("resolution") == "4K" ? 0.12 : 0.072) : (u("resolution") == "1080P" || u("resolution") == "2K" ? 0.12 : u("resolution") == "4K" ? 0.15 : 0.09)))'

  test('expands nested time and resolution prices without changing the editable expression contract', () => {
    const tiers = getTaskPricingDisplayTiers(expression, schema)
    expect(tiers).toHaveLength(8)
    expect(tiers.map((tier) => tier.unitPrices.seconds)).toEqual([
      0.072, 0.09, 0.096, 0.12, 0.096, 0.12, 0.12, 0.15,
    ])
    expect(parseTaskTiersFromExpr(expression, schema)).toEqual([])
    for (const clock of ['17:59:00', '18:00:00', '21:59:00', '22:00:00']) {
      const now = new Date(`2026-09-18T${clock}+08:00`)
      for (const resolution of ['768P', '1080P', '2K', '4K']) {
        const usage = { seconds: 10, resolution }
        const matches = tiers.filter((tier) => {
          if (
            !tier.conditions.every(
              (condition) => condition.value === resolution
            )
          ) {
            return false
          }
          const result = evaluateBillingExpression(
            `(${tier.conditionText}) ? 1 : 0`,
            { now }
          )
          return result.status === 'success' && result.cost === 1
        })
        expect(matches).toHaveLength(1)
        const actual = evaluateBillingExpression(expression, { usage, now })
        expect(actual.status).toBe('success')
        if (actual.status === 'success') {
          expect(matches[0].unitPrices.seconds * 10).toBeCloseTo(
            actual.cost,
            12
          )
        }
      }
    }
  })

  test('supports reversed multiplication, enum OR and token scaling while preserving zero prices', () => {
    const tiers = getTaskPricingDisplayTiers(
      'tier("base", 0.1 + (u("resolution") == "1080P" || u("resolution") == "2K" ? 9.8 : 0) * u("tokens") / 1000000)',
      { ...schema, tokens: { type: 'number', unit: 'token' } }
    )
    expect(tiers.map((tier) => tier.unitPrices.tokens)).toEqual([
      0, 9.8, 9.8, 0,
    ])
    expect(tiers.every((tier) => tier.constant === 0.1)).toBe(true)
  })

  test.each([
    'tier("base", u("seconds") * u("seconds"))',
    'tier("base", u("seconds") / u("seconds"))',
    'tier("base", u("seconds") * (u("seconds") > 30 ? 0.15 : 0.09))',
    'tier("base", u("seconds") * (u("missing") == "4K" ? 0.15 : 0.09))',
    'tier("base", u("seconds") * (u("resolution") == "4K" ? 0.15 : 1 / 0))',
    'tier("base", u("seconds") * (u("resolution") == "4K" ? 0.15 : -0.09))',
    'tier("base", u("seconds") * (hour("UTC") > "18" ? 0.15 : 0.09))',
  ])('keeps the entire unsupported expression as a fallback: %s', (source) => {
    expect(getTaskPricingDisplayTiers(source, schema)).toEqual([])
  })

  test('keeps enum defaults, boolean facts, constants and multiple usage units exact', () => {
    const rows = getTaskPricingDisplayTiers(
      'u("audio") == true && u("resolution") != "4K" ? tier("base", 0.1 + (u("seconds") * 0.2 + u("clips") * 0.5) * 2) : tier("base", u("seconds") * 0)',
      {
        ...schema,
        audio: { type: 'boolean' },
        clips: { type: 'number', unit: 'count' },
      }
    )
    expect(rows).toHaveLength(8)
    const paid = rows.filter((row) => row.constant === 0.1)
    expect(paid).toHaveLength(3)
    expect(
      paid.every(
        (row) => row.unitPrices.seconds === 0.4 && row.unitPrices.clips === 1
      )
    ).toBe(true)
    expect(
      rows
        .filter((row) => row.constant === 0)
        .every(
          (row) => row.unitPrices.seconds === 0 && row.unitPrices.clips === 0
        )
    ).toBe(true)
  })

  test.each([
    {
      expression: 'tier("base", u("count") * 0 + u("seconds") * 0.7)',
      unitPrices: { seconds: 0.7 },
    },
    {
      expression: 'tier("free", u("count") * 0 + u("seconds") * 0)',
      unitPrices: { count: 0, seconds: 0 },
    },
  ])(
    'shows a usage price that is zero in every tier only when no other usage price is set: $expression',
    ({ expression, unitPrices }) => {
      expect(
        getTaskPricingDisplayTiers(expression, {
          count: { type: 'number', unit: 'count' },
          seconds: { type: 'number', unit: 'second' },
        }).map((tier) => tier.unitPrices)
      ).toEqual([unitPrices])
    }
  )

  test('treats a nested condition on an undeclared enum value as never matching', () => {
    const tiers = getTaskPricingDisplayTiers(expression, {
      ...schema,
      resolution: { enum: ['768P', '1080P'] },
    })
    expect(tiers).toHaveLength(4)
    expect(tiers.map((tier) => tier.unitPrices.seconds)).toEqual([
      0.072, 0.09, 0.096, 0.12,
    ])
  })

  test('falls back completely when categorical expansion exceeds the display limit', () => {
    expect(
      getTaskPricingDisplayTiers(
        'tier("base", u("seconds") * (u("resolution") == "0" ? 0.1 : 0.2))',
        {
          ...schema,
          resolution: {
            enum: Array.from({ length: 129 }, (_, index) => String(index)),
          },
        }
      )
    ).toEqual([])
  })
})

describe('task matrix marketplace display rows', () => {
  test('expands a uniform flat expression into every enum combination', () => {
    const rows = getTaskMatrixDisplayTiers(
      'tier("base", u("seconds") * 0.4)',
      resolutionSchema
    )

    assert.deepEqual(rows, [
      {
        label: '480P',
        conditions: [{ field: 'resolution', value: '480P' }],
        constant: 0,
        unitPrices: { seconds: 0.4 },
      },
      {
        label: '720P',
        conditions: [{ field: 'resolution', value: '720P' }],
        constant: 0,
        unitPrices: { seconds: 0.4 },
      },
      {
        label: '1080P',
        conditions: [{ field: 'resolution', value: '1080P' }],
        constant: 0,
        unitPrices: { seconds: 0.4 },
      },
    ])
  })

  test('expands a full non-uniform partition in canonical order with combination labels', () => {
    const expression =
      'u("mode") == "std" && u("quality") == "high" ? tier("std·high", 0.1 + u("seconds") * 0.2) : u("mode") == "std" && u("quality") == "low" ? tier("std·low", 0.2 + u("seconds") * 0.3) : u("mode") == "pro" && u("quality") == "high" ? tier("pro·high", 0.3 + u("seconds") * 0.4) : tier("pro·low", 0.4 + u("seconds") * 0.5)'

    assert.deepEqual(getTaskMatrixDisplayTiers(expression, doubleEnumSchema), [
      {
        label: 'std·high',
        conditions: [
          { field: 'mode', value: 'std' },
          { field: 'quality', value: 'high' },
        ],
        constant: 0.1,
        unitPrices: { seconds: 0.2 },
      },
      {
        label: 'std·low',
        conditions: [
          { field: 'mode', value: 'std' },
          { field: 'quality', value: 'low' },
        ],
        constant: 0.2,
        unitPrices: { seconds: 0.3 },
      },
      {
        label: 'pro·high',
        conditions: [
          { field: 'mode', value: 'pro' },
          { field: 'quality', value: 'high' },
        ],
        constant: 0.3,
        unitPrices: { seconds: 0.4 },
      },
      {
        label: 'pro·low',
        conditions: [
          { field: 'mode', value: 'pro' },
          { field: 'quality', value: 'low' },
        ],
        constant: 0.4,
        unitPrices: { seconds: 0.5 },
      },
    ])
  })

  test('returns null for a number-only schema so the single-row display stays', () => {
    assert.equal(
      getTaskMatrixDisplayTiers(
        'tier("base", u("seconds") * 0.4)',
        numberOnlySchema
      ),
      null
    )
  })

  test('returns null for an unrecognizable sparse expression', () => {
    assert.equal(
      getTaskMatrixDisplayTiers(
        'u("seconds") > 30 ? tier("long", u("seconds") * 0.3) : tier("short", u("seconds") * 0.4)',
        resolutionSchema
      ),
      null
    )
  })

  test('returns null when there is no usage schema', () => {
    assert.equal(
      getTaskMatrixDisplayTiers('tier("base", p * 2 + c * 8)', undefined),
      null
    )
  })

  test('keeps group-ratio multiplication on expanded display-row unit prices', () => {
    const rows = getTaskMatrixDisplayTiers(
      'tier("base", 0.1 + u("seconds") * 0.4)',
      resolutionSchema
    )
    assert.ok(rows)
    assert.equal(rows.length, 3)

    const baseEntries = getDynamicPriceEntries(rows[0], {
      tokenUnit: 'K',
      showRechargePrice: false,
      usageSchema: resolutionSchema,
      groupRatioMultiplier: 1,
    })
    const doubledEntries = getDynamicPriceEntries(rows[0], {
      tokenUnit: 'K',
      showRechargePrice: false,
      usageSchema: resolutionSchema,
      groupRatioMultiplier: 2,
    })

    assert.equal(baseEntries[0]?.value, 0.4)
    assert.equal(doubledEntries[0]?.value, 0.4)
    assert.match(baseEntries[0]?.formatted ?? '', /0[.,]4/)
    assert.match(doubledEntries[0]?.formatted ?? '', /0[.,]8/)
    assert.equal(baseEntries.at(-1)?.value, 0.1)
    assert.match(doubledEntries.at(-1)?.formatted ?? '', /0[.,]2/)
  })

  test('expands a request-param branch into readable rows with per-image prices', () => {
    const schema: BillingUsageSchema = {
      image_count: { type: 'number', unit: 'count' },
    }
    const expression =
      'param("quality") == "4k" ? tier("4K", u("image_count") * 0.16) : param("quality") == "2k" ? tier("2K", u("image_count") * 0.12) : tier("1K", u("image_count") * 0.06)'

    const tiers = getTaskPricingDisplayTiers(expression, schema)

    expect(tiers.map((tier) => tier.label)).toEqual(['4K', '2K', '1K'])
    expect(tiers.map((tier) => tier.unitPrices.image_count)).toEqual([
      0.16, 0.12, 0.06,
    ])
    // The fallback row spells out the negated earlier branches, so a request that
    // omits the field cannot read as a 4K match.
    expect(tiers.map((tier) => tier.conditionText)).toEqual([
      '(param("quality") == "4k")',
      '!(param("quality") == "4k") && (param("quality") == "2k")',
      '!(param("quality") == "4k") && !(param("quality") == "2k")',
    ])
    // The editable matrix grammar keeps rejecting request probes.
    expect(parseTaskTiersFromExpr(expression, schema)).toEqual([])
  })

  test('expands a request-param price factor inside one tier', () => {
    const tiers = getTaskPricingDisplayTiers(
      'tier("base", u("seconds") * (param("resolution") == "1080P" ? 0.15 : 0.09))',
      resolutionSchema
    )

    expect(tiers.map((tier) => tier.unitPrices.seconds)).toEqual([0.15, 0.09])
    expect(tiers.map((tier) => tier.conditionText)).toEqual([
      '(param("resolution") == "1080P")',
      '!(param("resolution") == "1080P")',
    ])
  })

  test('expands a fixed() tier chain multiplied by the request image count', () => {
    const tiers = getTaskPricingDisplayTiers(
      '(param("quality") == "4k" ? tier("4K", fixed(0.16)) : param("quality") == "2k" ? tier("2K", fixed(0.12)) : tier("1K", fixed(0.06))) * image_count',
      { image_count: { type: 'number', unit: 'count' } }
    )

    expect(tiers.map((tier) => tier.label)).toEqual(['4K', '2K', '1K'])
    expect(tiers.map((tier) => tier.unitPrices.image_count)).toEqual([
      0.16, 0.12, 0.06,
    ])
    expect(tiers.every((tier) => tier.constant === 0)).toBe(true)
  })
})

describe('media price matrix', () => {
  const originalContext = {
    display: createOriginalPriceDisplay({
      quotaDisplayType: 'USD',
      usdExchangeRate: 7,
      customCurrencyExchangeRate: 0.9,
    }),
    usdCnyRate: 7.2,
  }
  const mediaModel = (overrides: Partial<PricingModel>): PricingModel => ({
    id: 1,
    model_name: 'media-model',
    quota_type: 0,
    model_ratio: 0,
    completion_ratio: 0,
    enable_groups: ['default'],
    group_ratio: { default: 1 },
    billing_mode: 'tiered_expr',
    ...overrides,
  })

  test.each([
    {
      name: 'gemini-nano-banana-pro',
      expression:
        '(lower(string(param("quality") ?? "1K")) == "4k" ? tier("4K", fixed(0.200000)) : lower(string(param("quality") ?? "1K")) == "2k" ? tier("2K", fixed(0.080000)) : tier("1K", fixed(0.080000))) * image_count',
      expected: [
        { label: '1K', amount: 0.08 },
        { label: '2K', amount: 0.08 },
        { label: '4K', amount: 0.2 },
      ],
    },
    {
      name: 'gemini-nano-banana-3',
      expression:
        '(lower(string(param("quality") ?? "1K")) == "8k" ? tier("8K", fixed(0.270000)) : lower(string(param("quality") ?? "1K")) == "4k" ? tier("4K", fixed(0.120000)) : lower(string(param("quality") ?? "1K")) == "2k" ? tier("2K", fixed(0.090000)) : tier("1K", fixed(0.090000))) * image_count',
      expected: [
        { label: '1K', amount: 0.09 },
        { label: '2K', amount: 0.09 },
        { label: '4K', amount: 0.12 },
        { label: '8K', amount: 0.27 },
      ],
    },
  ])(
    'lists $name quality tiers in ascending order with per-image prices',
    ({ name, expression, expected }) => {
      const matrix = buildMediaPriceMatrix(
        mediaModel({
          model_name: name,
          tags: '图片',
          billing_expr: expression,
        })
      )

      expect(matrix?.kind).toBe('image')
      expect(
        matrix?.rows.map((row) => [row.label, row.paidAmount, row.paidUnit])
      ).toEqual(expected.map((row) => [row.label, row.amount, 'image']))
      expect(
        matrix?.summaryRows.map((row) => [
          row.label,
          row.paidMin,
          row.paidMax,
          row.paidUnit,
        ])
      ).toEqual(
        expected.map((row) => [row.label, row.amount, row.amount, 'image'])
      )
    }
  )

  test('keeps per-image units and the image kind for a schema-priced image model', () => {
    const matrix = buildMediaPriceMatrix(
      mediaModel({
        model_name: 'gemini-image-schema',
        tags: '图片',
        billing_expr:
          '(param("quality") == "4k" ? tier("4K", fixed(0.16)) : param("quality") == "2k" ? tier("2K", fixed(0.12)) : tier("1K", fixed(0.06))) * image_count',
        billing_usage_schema: {
          image_count: {
            type: 'number',
            unit: 'count',
            unitLabel: { en: 'image' },
          },
        } as BillingUsageSchema,
      })
    )

    expect(matrix?.kind).toBe('image')
    expect(
      matrix?.rows.map((row) => [row.label, row.paidAmount, row.paidUnit])
    ).toEqual([
      ['1K', 0.06, 'image'],
      ['2K', 0.12, 'image'],
      ['4K', 0.16, 'image'],
    ])
  })

  test.each([
    {
      name: 'happywan-mc',
      resolutionEnum: ['480p', '720p', '1080p'],
      paid: 'u("resolution") == "1080p" ? tier("base", u("seconds") * 0.6) : u("resolution") == "480p" ? tier("base", u("seconds") * 0.15) : tier("base", u("seconds") * 0.35)',
      official:
        'u("resolution") == "480p" ? tier("base", u("seconds") * 0.30) : u("resolution") == "720p" ? tier("base", u("seconds") * 0.60) : tier("base", u("seconds") * 1.20)',
      expected: [
        { label: '480p', paid: 0.15, official: 0.3, ratio: 0.5 },
        { label: '720p', paid: 0.35, official: 0.6, ratio: 0.58 },
        { label: '1080p', paid: 0.6, official: 1.2, ratio: 0.5 },
      ],
    },
    {
      name: 'doubao-seedance-2-6-mc',
      resolutionEnum: ['720p', '1080p', '4k'],
      paid: 'u("resolution") == "1080p" ? tier("base", u("seconds") * 2.6) : u("resolution") == "4k" ? tier("base", u("seconds") * 3.95) : tier("base", u("seconds") * 0.7)',
      official:
        'u("resolution") == "4k" ? tier("base", u("seconds") * 6.03) : u("resolution") == "1080p" ? tier("base", u("seconds") * 3.74) : tier("base", u("seconds") * 1.51)',
      expected: [
        { label: '720p', paid: 0.7, official: 1.51, ratio: 0.46 },
        { label: '1080p', paid: 2.6, official: 3.74, ratio: 0.7 },
        { label: '4K', paid: 3.95, official: 6.03, ratio: 0.66 },
      ],
    },
  ])(
    'lists $name resolution tiers in ascending order with each tier paired to its own official price and discount',
    ({ name, resolutionEnum, paid, official, expected }) => {
      const matrix = buildMediaPriceMatrix(
        mediaModel({
          model_name: name,
          tags: '视频',
          billing_expr: paid,
          billing_usage_schema: {
            resolution: { enum: resolutionEnum },
            seconds: { type: 'number', unit: 'second' },
          } as BillingUsageSchema,
          original_price: { currency: 'USD', expr: official },
        }),
        originalContext
      )

      expect(matrix?.kind).toBe('video')
      expect(
        matrix?.rows.map((row) => [
          row.label,
          row.paidAmount,
          row.paidUnit,
          row.officialAmount,
          row.officialUnit,
          row.discount?.ratio,
        ])
      ).toEqual(
        expected.map((row) => [
          row.label,
          row.paid,
          'second',
          row.official,
          'second',
          row.ratio,
        ])
      )
      expect(matrix?.summaryRows.map((row) => row.label)).toEqual(
        expected.map((row) => row.label)
      )
    }
  )

  test('marks fallback duration rows and keeps them last within their resolution', () => {
    const matrix = buildMediaPriceMatrix(
      mediaModel({
        model_name: 'gemini-omni-flash-1.2',
        tags: '视频',
        billing_expr:
          'u("resolution") == "up720p" ? u("seconds") == 4 ? tier("base", 0.2) : u("seconds") == 6 ? tier("base", 0.25) : u("seconds") == 8 ? tier("base", 0.3) : tier("base", 0.5) : u("seconds") == 4 ? tier("base", 0.45) : u("seconds") == 6 ? tier("base", 0.5) : u("seconds") == 8 ? tier("base", 0.6) : tier("base", 1)',
        billing_usage_schema: {
          resolution: { enum: ['720p', 'up720p'] },
          seconds: { type: 'number', unit: 'second' },
        } as BillingUsageSchema,
      })
    )
    const rows = matrix?.rows ?? []

    expect(
      rows
        .filter((row) => row.durationFallback)
        .map((row) => [row.label, row.seconds, row.paidAmount])
    ).toEqual([
      ['720p', null, 1],
      ['up720p', null, 0.5],
    ])
    for (const label of ['720p', 'up720p']) {
      const group = rows.filter((row) => row.label === label)
      expect(group.at(-1)?.durationFallback).toBe(true)
      expect(group.slice(0, -1).every((row) => row.seconds !== null)).toBe(true)
    }
  })
})
