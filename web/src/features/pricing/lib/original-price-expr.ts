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
import type { BillingUsageSchema, BillingUsageUnit } from '../types'
import {
  parseTaskTiersFromExpr,
  parseTiersFromExpr,
  type ParsedTaskTier,
  type ParsedTier,
} from './billing-expr'
import {
  inferFallbackTaskConditions,
  type DisplayCondition,
} from './tier-display'

/**
 * Token fields an official price expression can quote. The names match the
 * parsed tier fields produced by the shared billing-expression display parser.
 */
export const OFFICIAL_PRICE_TOKEN_FIELDS = [
  'inputPrice',
  'outputPrice',
  'cacheReadPrice',
  'cacheCreatePrice',
  'cacheCreate1hPrice',
  'cacheCreate12hPrice',
  'imagePrice',
  'imageOutputPrice',
  'imageCachePrice',
  'audioInputPrice',
  'audioOutputPrice',
] as const

export type OfficialPriceTokenField =
  (typeof OFFICIAL_PRICE_TOKEN_FIELDS)[number]

/** i18n label key for every token field quoted by an official expression. */
export const OFFICIAL_TOKEN_FIELD_LABEL_KEYS: Record<
  OfficialPriceTokenField,
  string
> = {
  inputPrice: 'Input price',
  outputPrice: 'Output price',
  cacheReadPrice: 'Cache read price',
  cacheCreatePrice: 'Cache create price',
  cacheCreate1hPrice: 'Cache create (1h) price',
  cacheCreate12hPrice: 'Cache create (12h) price',
  imagePrice: 'Image input price',
  imageOutputPrice: 'Image output price',
  imageCachePrice: 'Image cache input price',
  audioInputPrice: 'Audio input price',
  audioOutputPrice: 'Audio output price',
}

/** i18n label key for the task usage unit an official price is quoted per. */
export function officialUsageUnitLabelKey(unit: BillingUsageUnit): string {
  if (unit === 'second') return 's'
  if (unit === 'token') return '1M token'
  if (unit === 'credit') return 'credit'
  return 'unit'
}

/**
 * One priced tier of an official price expression, still quoted in the
 * operator-configured official currency. Currency conversion and comparisons
 * against the paid price happen in `original-price.ts`.
 */
export type OfficialPriceTier = {
  key: string
  label: string
  conditionText?: string
  /** Concrete task conditions; inferred fallback keeps the trailing branch pair-able. */
  conditions?: DisplayCondition[]
  /** Canonical condition fingerprint used to pair with the paid expression. */
  signature: string
  kind: 'token' | 'request' | 'task'
  imageCount?: boolean
  requestDefault?: boolean
  tokenPrices?: Partial<Record<OfficialPriceTokenField, number>>
  requestPrice?: number
  usagePrices?: Record<string, number>
  usageUnits?: Record<string, BillingUsageUnit>
  /** Constant per-request surcharge, for task prices that include one. */
  constant?: number
}

function parseOfficialTokenTiers(expression: string): OfficialPriceTier[] {
  const tiers = parseTiersFromExpr(expression)
  const official: OfficialPriceTier[] = []
  for (const [index, tier] of tiers.entries()) {
    const signature = tierConditionSignature(tier)
    const key = `${index}:${signature}`
    if (
      tier.billingUnit === 'request' &&
      typeof tier.fixedPrice === 'number' &&
      Number.isFinite(tier.fixedPrice)
    ) {
      official.push({
        key,
        label: tier.label,
        ...(tier.conditionText ? { conditionText: tier.conditionText } : {}),
        signature,
        kind: 'request',
        ...(tier.imageCount ? { imageCount: true } : {}),
        ...(tier.requestDefault ? { requestDefault: true } : {}),
        requestPrice: tier.fixedPrice,
      })
      continue
    }
    const tokenPrices: Partial<Record<OfficialPriceTokenField, number>> = {}
    for (const field of OFFICIAL_PRICE_TOKEN_FIELDS) {
      const value = Number(tier[field])
      if (Number.isFinite(value) && value >= 0 && tier[field] !== undefined) {
        tokenPrices[field] = value
      }
    }
    if (Object.keys(tokenPrices).length === 0) continue
    official.push({
      key,
      label: tier.label,
      ...(tier.conditionText ? { conditionText: tier.conditionText } : {}),
      signature,
      kind: 'token',
      ...(tier.imageCount ? { imageCount: true } : {}),
      ...(tier.requestDefault ? { requestDefault: true } : {}),
      tokenPrices,
    })
  }
  return official
}

function parseOfficialTaskTiers(
  expression: string,
  schema: BillingUsageSchema
): OfficialPriceTier[] {
  const tiers = inferFallbackTaskConditions(
    parseTaskTiersFromExpr(expression, schema, true),
    schema
  )
  const official: OfficialPriceTier[] = []
  for (const [index, tier] of tiers.entries()) {
    const usagePrices: Record<string, number> = {}
    const usageUnits: Record<string, BillingUsageUnit> = {}
    for (const [field, price] of Object.entries(tier.unitPrices)) {
      const unit = schema[field]?.unit
      if (!unit || !Number.isFinite(price) || price < 0) continue
      usagePrices[field] = price
      usageUnits[field] = unit
    }
    if (Object.keys(usagePrices).length === 0 && !(tier.constant > 0)) continue
    const signature = tierConditionSignature(tier)
    const conditions = tier.conditions.map(
      (condition) =>
        ({
          field: condition.field,
          value: String(condition.value),
        }) as DisplayCondition
    )
    const conditionText = conditions
      .map((condition) => `${condition.field} == ${condition.value}`)
      .join(' && ')
    official.push({
      key: `${index}:${signature}`,
      label: tier.label,
      ...(conditions.length > 0 ? { conditions } : {}),
      ...(conditionText ? { conditionText } : {}),
      signature,
      kind: 'task',
      ...(Object.keys(usagePrices).length > 0
        ? { usagePrices, usageUnits }
        : {}),
      ...(tier.constant > 0 ? { constant: tier.constant } : {}),
    })
  }
  return official
}

/**
 * Parse an official price expression into displayable tiers. Token/request
 * tiers use the same parser and shape as paid expressions; task usage prices
 * (`u("seconds") * ...`) need the model's usage schema to know each unit.
 * Unrecognized special expressions return an empty list, so callers hide the
 * numeric quote instead of inventing a price.
 */
export function getOfficialPriceExpressionTiers(
  expression: string | undefined,
  schema?: BillingUsageSchema
): OfficialPriceTier[] {
  const trimmed = expression?.trim() ?? ''
  if (!trimmed) return []
  const tokenTiers = parseOfficialTokenTiers(trimmed)
  if (tokenTiers.length > 0) return tokenTiers
  if (schema && Object.keys(schema).length > 0) {
    return parseOfficialTaskTiers(trimmed, schema)
  }
  return []
}

/**
 * Stable condition fingerprint shared with paid tiers. Labels are deliberately
 * excluded so an official expression can name its tiers differently while
 * still pairing with the paid tier that uses the same request conditions.
 */
export function tierConditionSignature(
  tier: ParsedTier | ParsedTaskTier
): string {
  if ('unitPrices' in tier) {
    const taskTier = tier as ParsedTaskTier
    const conditions = [...(taskTier.conditions ?? [])]
      .map((condition) => `${condition.field}=${condition.value}`)
      .sort()
      .join('&&')
    return `task:${conditions}`
  }
  const conditions = [...(tier.conditions ?? [])]
    .map((condition) => `${condition.var}${condition.op}${condition.value}`)
    .sort()
    .join('&&')
  const conditionText = (tier.conditionText ?? '').replaceAll(/\s+/g, ' ')
  return `tier:${conditionText}|${conditions}`
}

/**
 * Tier the compact card summary should quote: the default request branch when
 * the chain depends on request fields, the final base tier for task usage
 * prices, and otherwise the first tier (matching paid token summaries).
 */
export function getDefaultOfficialPriceTier(
  tiers: OfficialPriceTier[]
): OfficialPriceTier | null {
  if (tiers.length === 0) return null
  const requestDefault = tiers.find((tier) => tier.requestDefault)
  if (requestDefault) return requestDefault
  if (tiers.some((tier) => tier.kind === 'task')) return tiers.at(-1) ?? null
  return tiers[0]
}
