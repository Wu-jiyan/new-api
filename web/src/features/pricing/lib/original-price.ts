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
import type { CurrencyDisplayType } from '@/stores/system-config-store'

import { FILTER_ALL, QUOTA_TYPE_VALUES } from '../constants'
import type {
  BillingUsageSchema,
  OriginalPrice,
  PriceType,
  PricingModel,
} from '../types'
import {
  parseTaskTiersFromExpr,
  parseTiersFromExpr,
  type ParsedTaskTier,
  type ParsedTier,
} from './billing-expr'
import {
  getDynamicPricingSummary,
  hasTaskUsageSchema,
  isDynamicPricingModel,
  type DynamicPricingSummary,
  type DynamicPricingTier,
} from './dynamic-price'
import {
  getAutoChainGroups,
  getConfiguredGroupRatio,
  getGroupForcedPrice,
} from './model-helpers'
import {
  getDefaultOfficialPriceTier,
  getOfficialPriceExpressionTiers,
  OFFICIAL_PRICE_TOKEN_FIELDS,
  tierConditionSignature,
  type OfficialPriceTier,
  type OfficialPriceTokenField,
} from './original-price-expr'
import { withOrdinaryPricing, withPluginPricing } from './plugin-pricing'
import { calculateTokenPrice } from './price'
import {
  detectMediaKind,
  inferFallbackTaskConditions,
  isGenericTierLabel,
} from './tier-display'

// ----------------------------------------------------------------------------
// Original (official) price and discount
// ----------------------------------------------------------------------------
//
// The discount a visitor sees is what they actually pay divided by the model's
// official price, both expressed in the site's display currency. Getting there
// needs two different exchange rates:
//
// - the site display rate (`usd_exchange_rate`), which is what the price list
//   already uses to show system USD as CNY, and
// - the real market rate (`usd_cny_rate`), the only correct way to turn an
//   official USD price into CNY. Using the display rate there would rescale the
//   official price by the operator's recharge margin and invent a discount.

/** Candidate discounts count as "exact" when they agree this closely. */
const DISCOUNT_TOLERANCE = 0.001

/** Price type a discount was computed for. */
export type DiscountPriceType =
  | 'input'
  | 'output'
  | 'cache'
  | 'create_cache'
  | 'request'
  | 'create_cache_1h'
  | 'create_cache_12h'
  | 'image'
  | 'image_output'
  | 'image_cache'
  | 'audio_input'
  | 'audio_output'
  | 'usage'

/** How the site shows money, mirroring `formatBillingCurrencyFromUSD`. */
export type OriginalPriceDisplay = {
  mode: CurrencyDisplayType
  /**
   * Multiplier from system USD to the display currency. 1 for USD and for
   * TOKENS, because billing displays never fall back to token units.
   */
  usdFactor: number
}

/** Which official-price bracket to quote for a time-of-use model. */
export type OriginalPriceLevel = 'standard' | 'off_peak'

/** Everything the discount math needs beyond the model itself. */
export type OriginalPriceContext = {
  display: OriginalPriceDisplay
  /** Real market CNY per USD; <= 0 while the hourly sync has no value. */
  usdCnyRate: number
  /** Whether the visitor sees recharge prices instead of list prices. */
  showRechargePrice?: boolean
  /** Recharge cost per 1 USD credit in the site's recharge currency. */
  priceRate?: number
  /** Site display exchange rate used when converting a recharge price. */
  usdExchangeRate?: number
  /** Clock shared with the dynamic price summary (time-of-use brackets). */
  now?: Date
  /** Group ratios of the pricing payload, keyed by group name. */
  groupRatio?: Record<string, number>
  /** Groups that charge one flat price per request instead of a model price. */
  groupForcedPrice?: Record<string, number>
  /** Group selected in the toolbar; scopes the discount to that single group. */
  selectedGroup?: string
  /** Auto Group Chain: defines what "all groups" means for the square. */
  autoGroups?: readonly string[]
}

/** Official price converted into the site's display currency. */
export type OriginalPriceAmounts = {
  input?: number
  output?: number
  cacheRead?: number
  cacheWrite?: number
  request?: number
}

export type ModelDiscount = {
  /**
   * Paid price / official price, rounded to the tenth of a 折 (two decimals),
   * which is the precision the label prints. Always < 1.
   */
  ratio: number
  /** Every candidate carries the same discount, so the label omits "from". */
  exact: boolean
  /** Group that produced the deepest discount. */
  group?: string
  /** Price type that produced the deepest discount. */
  priceType?: DiscountPriceType
  /**
   * True when the comparison used the off-peak official price of a time-of-use
   * model, so callers can quote the same bracket next to the discount.
   */
  offPeak?: boolean
}

type DiscountCandidate = {
  ratio: number
  group: string
  priceType: DiscountPriceType
  /** Official expression tier this candidate was compared against. */
  officialTierKey?: string
}

/** Token price types the legacy fixed official-price fields can compare. */
type TokenDiscountPriceType = 'input' | 'output' | 'cache' | 'create_cache'

/** Token price types and the official price field each one is compared with. */
const TOKEN_PRICE_TYPES: {
  priceType: TokenDiscountPriceType
  originalKey: keyof OriginalPriceAmounts
}[] = [
  { priceType: 'input', originalKey: 'input' },
  { priceType: 'output', originalKey: 'output' },
  { priceType: 'cache', originalKey: 'cacheRead' },
  { priceType: 'create_cache', originalKey: 'cacheWrite' },
]

/** Official amount field behind each price type, for the expression path. */
const OFFICIAL_FIELD_BY_PRICE_TYPE: Record<
  TokenDiscountPriceType,
  'input' | 'output' | 'cacheRead' | 'cacheWrite'
> = {
  input: 'input',
  output: 'output',
  cache: 'cacheRead',
  create_cache: 'cacheWrite',
}

/** Price type shown for every token field an official expression can quote. */
const OFFICIAL_TOKEN_PRICE_TYPE: Record<
  OfficialPriceTokenField,
  DiscountPriceType
> = {
  inputPrice: 'input',
  outputPrice: 'output',
  cacheReadPrice: 'cache',
  cacheCreatePrice: 'create_cache',
  cacheCreate1hPrice: 'create_cache_1h',
  cacheCreate12hPrice: 'create_cache_12h',
  imagePrice: 'image',
  imageOutputPrice: 'image_output',
  imageCachePrice: 'image_cache',
  audioInputPrice: 'audio_input',
  audioOutputPrice: 'audio_output',
}

/** Legacy ratio fields that have a paid counterpart for an official token field. */
const LEGACY_TOKEN_PRICE_TYPE: Partial<
  Record<OfficialPriceTokenField, PriceType>
> = {
  inputPrice: 'input',
  outputPrice: 'output',
  cacheReadPrice: 'cache',
  cacheCreatePrice: 'create_cache',
  imagePrice: 'image',
  audioInputPrice: 'audio_input',
  audioOutputPrice: 'audio_output',
}

/**
 * Build the display-currency descriptor from the site currency settings.
 *
 * CNY uses the status exchange rate, CUSTOM the custom-currency rate, and
 * TOKENS behaves like USD because billing displays are never shown in tokens.
 */
export function createOriginalPriceDisplay(config: {
  quotaDisplayType: CurrencyDisplayType
  usdExchangeRate: number
  customCurrencyExchangeRate: number
}): OriginalPriceDisplay {
  if (config.quotaDisplayType === 'CNY') {
    return { mode: 'CNY', usdFactor: config.usdExchangeRate }
  }
  if (config.quotaDisplayType === 'CUSTOM') {
    return { mode: 'CUSTOM', usdFactor: config.customCurrencyExchangeRate }
  }
  if (config.quotaDisplayType === 'TOKENS') {
    return { mode: 'TOKENS', usdFactor: 1 }
  }
  return { mode: 'USD', usdFactor: 1 }
}

/**
 * Convert an official amount into the display currency.
 *
 * Returns null when the conversion needs a market rate the sync has not
 * produced yet: a missing rate must hide the feature, never guess a number.
 */
function toDisplayCurrency(
  amount: number,
  currency: OriginalPrice['currency'],
  display: OriginalPriceDisplay,
  usdCnyRate: number
): number | null {
  // An official CNY price shown in CNY needs no rate at all.
  if (currency === 'CNY' && display.mode === 'CNY') return amount
  if (!(usdCnyRate > 0)) return null

  const amountCny = currency === 'CNY' ? amount : amount * usdCnyRate
  if (display.mode === 'CNY') return amountCny
  if (display.mode === 'CUSTOM') {
    return (amountCny / usdCnyRate) * display.usdFactor
  }
  // USD and TOKENS both display in USD.
  return amountCny / usdCnyRate
}

/**
 * Convert an official amount into the canonical comparison currency (site CNY
 * equivalent). USD list prices use the market rate, like the site's existing
 * CNY display; display mode never participates in the ratio.
 */
function toCanonicalCurrency(
  amount: number,
  currency: OriginalPrice['currency'],
  usdCnyRate: number
): number | null {
  if (!Number.isFinite(amount)) return null
  if (currency === 'CNY') return amount
  if (!(usdCnyRate > 0)) return null
  return amount * usdCnyRate
}

/**
 * Effective paid price in the same CNY-equivalent units as the official side.
 * The site's display rate scales paid prices; recharge display uses the
 * recharge cost instead, matching the price formatter. When an older caller
 * does not pass the site rate, use the market rate so the ratio still has a
 * single canonical meaning in both display modes.
 */
function toPaidCanonical(
  paidUSD: number,
  context: OriginalPriceContext
): number {
  const usdExchangeRate =
    context.usdExchangeRate ?? (context.usdCnyRate > 0 ? context.usdCnyRate : 1)
  if (!(usdExchangeRate > 0)) return paidUSD
  if (context.showRechargePrice) {
    const priceRate = context.priceRate ?? 1
    return priceRate > 0 ? paidUSD * priceRate : paidUSD
  }
  return paidUSD * usdExchangeRate
}

/**
 * Legacy official fields in the canonical currency. The exported
 * getOriginalPriceAmounts stays display-currency formatted; this internal
 * variant feeds the currency-invariant discount comparison.
 */
function getOriginalPriceCanonicalAmounts(
  original: OriginalPrice | undefined,
  usdCnyRate: number,
  level: OriginalPriceLevel = 'standard'
): OriginalPriceAmounts | null {
  if (!original) return null
  const offPeak = level === 'off_peak' ? original.off_peak : undefined
  const convert = (amount?: number): number | null | undefined => {
    if (amount === undefined) return undefined
    if (!Number.isFinite(amount)) return null
    return toCanonicalCurrency(amount, original.currency, usdCnyRate)
  }

  const input = convert(offPeak?.input ?? original.input)
  const output = convert(offPeak?.output ?? original.output)
  const cacheRead = convert(offPeak?.cache_read ?? original.cache_read)
  const cacheWrite = convert(original.cache_write)
  const request = convert(original.request)
  const values = [input, output, cacheRead, cacheWrite, request]
  if (values.every((value) => value === undefined)) return null
  if (values.some((value) => value === null)) return null

  return {
    input: input ?? undefined,
    output: output ?? undefined,
    cacheRead: cacheRead ?? undefined,
    cacheWrite: cacheWrite ?? undefined,
    request: request ?? undefined,
  }
}

/**
 * Official price converted into the display currency, or null when nothing is
 * configured or a configured amount cannot be converted.
 *
 * `level` picks the time-of-use bracket: `off_peak` swaps input/output/cache-read
 * to the configured off-peak amounts and keeps the peak amounts for anything the
 * off-peak bracket does not price.
 */
export function getOriginalPriceAmounts(
  original: OriginalPrice | undefined,
  context: Pick<OriginalPriceContext, 'display' | 'usdCnyRate'>,
  level: OriginalPriceLevel = 'standard'
): OriginalPriceAmounts | null {
  if (!original) return null
  const offPeak = level === 'off_peak' ? original.off_peak : undefined

  const convert = (amount?: number): number | null | undefined => {
    if (amount === undefined) return undefined
    if (!Number.isFinite(amount)) return null
    return toDisplayCurrency(
      amount,
      original.currency,
      context.display,
      context.usdCnyRate
    )
  }

  const input = convert(offPeak?.input ?? original.input)
  const output = convert(offPeak?.output ?? original.output)
  const cacheRead = convert(offPeak?.cache_read ?? original.cache_read)
  const cacheWrite = convert(original.cache_write)
  const request = convert(original.request)
  const values = [input, output, cacheRead, cacheWrite, request]

  if (values.every((value) => value === undefined)) return null
  // One unconvertible amount hides the whole feature: quoting the rest would
  // present a discount that was never verified.
  if (values.some((value) => value === null)) return null

  return {
    input: input ?? undefined,
    output: output ?? undefined,
    cacheRead: cacheRead ?? undefined,
    cacheWrite: cacheWrite ?? undefined,
    request: request ?? undefined,
  }
}

/** A candidate ratio, or null when the pair cannot describe a discount. */
function candidateRatio(
  paid: number,
  official: number | undefined
): number | null {
  if (official === undefined || !(official > 0)) return null
  if (!Number.isFinite(paid)) return null
  const ratio = paid / official
  return Number.isFinite(ratio) ? ratio : null
}

/**
 * Groups the discount is computed over.
 *
 * A group selected in the toolbar is the only group that matters; otherwise the
 * Auto Group Chain bounds the quote, and a model outside the chain falls back
 * to every group it is enabled in.
 */
function getDiscountGroups(
  model: PricingModel,
  context: OriginalPriceContext
): string[] {
  const enableGroups = Array.isArray(model.enable_groups)
    ? model.enable_groups
    : []
  const selected = context.selectedGroup
  if (selected && selected !== FILTER_ALL && enableGroups.includes(selected)) {
    return [selected]
  }

  const chain = getAutoChainGroups(model, context.autoGroups)
  if (chain.length > 0) return chain
  return enableGroups
}

/** Discount candidates one group offers for this model. */
function getGroupCandidates(
  model: PricingModel,
  group: string,
  official: OriginalPriceAmounts,
  context: OriginalPriceContext
): DiscountCandidate[] {
  // A forced price replaces model pricing, so only the flat per-request price
  // can be compared, and only with a configured per-request official price.
  const forced = getForcedPriceCandidates(group, official, context)
  if (forced) return forced

  const groupRatio = getConfiguredGroupRatio(
    context.groupRatio ?? model.group_ratio ?? {},
    group
  )

  if (model.quota_type === QUOTA_TYPE_VALUES.REQUEST) {
    const paid = toPaidCanonical(
      (model.model_price ?? Number.NaN) * groupRatio,
      context
    )
    const ratio = candidateRatio(paid, official.request)
    if (ratio === null) return []
    return [{ ratio, group, priceType: 'request' }]
  }

  const candidates: DiscountCandidate[] = []
  for (const entry of TOKEN_PRICE_TYPES) {
    // calculateTokenPrice already returns NaN for a price type this model does
    // not price, so no separate ratio check is needed.
    const paid = toPaidCanonical(
      calculateTokenPrice(model, entry.priceType, groupRatio),
      context
    )
    const ratio = candidateRatio(paid, official[entry.originalKey])
    if (ratio === null) continue
    candidates.push({ ratio, group, priceType: entry.priceType })
  }
  return candidates
}

/** Flat per-request group price, or null when the group charges normal pricing. */
function getForcedPriceCandidates(
  group: string,
  official: OriginalPriceAmounts,
  context: OriginalPriceContext
): DiscountCandidate[] | null {
  const forcedPrice = getGroupForcedPrice(context.groupForcedPrice, group)
  if (forcedPrice === undefined) return null
  const ratio = candidateRatio(
    toPaidCanonical(forcedPrice, context),
    official.request
  )
  return ratio === null ? [] : [{ ratio, group, priceType: 'request' }]
}

/**
 * Expression fields that describe the same price type as an official amount.
 * Cache-1h, image-input and image-output prices have no official counterpart in
 * the metadata form, so they are left out instead of being compared against a
 * different quantity.
 */
const EXPRESSION_TOKEN_FIELDS: Record<string, TokenDiscountPriceType> = {
  inputPrice: 'input',
  outputPrice: 'output',
  cacheReadPrice: 'cache',
  cacheCreatePrice: 'create_cache',
}

/**
 * Tier wording that marks the discounted bracket of a time-of-use model.
 *
 * The operator writes these tier labels in the billing expression ("高峰时段" /
 * "空闲时段", "peak" / "off-peak"), so they are the only signal available on the
 * client. A time-of-use model whose labels match nothing keeps quoting the
 * standard official price.
 */
const OFF_PEAK_TIER_LABEL = /空闲|平峰|低峰|低谷|谷期|off[\s_-]?peak|idle/i

function isOffPeakTier(tier: DynamicPricingTier | null): boolean {
  if (!tier) return false
  const label =
    'label' in tier && typeof tier.label === 'string' ? tier.label : ''
  const condition =
    'conditionText' in tier && typeof tier.conditionText === 'string'
      ? tier.conditionText
      : ''
  return OFF_PEAK_TIER_LABEL.test(`${label} ${condition}`)
}

/**
 * Discounts for expression-priced (tiered) models.
 *
 * These models have no model_ratio; their sold price is whatever the billing
 * expression evaluates to for the currently displayed tier. The expression is
 * already per 1M tokens in system USD, so the same comparison applies after the
 * group ratio.
 */
function getExpressionCandidates(
  model: PricingModel,
  group: string,
  official: OriginalPriceAmounts,
  context: OriginalPriceContext,
  summary: DynamicPricingSummary
): DiscountCandidate[] {
  const forced = getForcedPriceCandidates(group, official, context)
  if (forced) return forced

  const groupRatio = getConfiguredGroupRatio(
    context.groupRatio ?? model.group_ratio ?? {},
    group
  )
  const candidates: DiscountCandidate[] = []
  for (const entry of summary.entries) {
    let priceType: DiscountPriceType | undefined
    let officialAmount: number | undefined
    if (entry.unit === 'token') {
      priceType = EXPRESSION_TOKEN_FIELDS[entry.field]
      if (!priceType) continue
      officialAmount = official[OFFICIAL_FIELD_BY_PRICE_TYPE[priceType]]
    } else if (entry.unit === 'request' || entry.unit === 'image') {
      priceType = 'request'
      officialAmount = official.request
    } else {
      continue
    }
    const paid = toPaidCanonical(entry.value * groupRatio, context)
    const ratio = candidateRatio(paid, officialAmount)
    if (ratio === null) continue
    candidates.push({ ratio, group, priceType })
  }
  return candidates
}

// ----------------------------------------------------------------------------
// Official price expressions
// ----------------------------------------------------------------------------
//
// An official price expression uses the same billing-expression language as the
// paid price, so both sides can be parsed into the same tier shapes (token,
// request, or task usage) and compared under identical conditions. Amounts stay
// in the operator-configured currency until conversion, then go through the same
// display-currency rules as the legacy fixed fields.

type PaidTierSource =
  | { kind: 'task'; tiers: ParsedTaskTier[]; schema: BillingUsageSchema }
  | { kind: 'token-request'; tiers: ParsedTier[] }

export function getModelBillingUsageSchema(
  model: PricingModel
): BillingUsageSchema | undefined {
  if (
    model.billing_usage_schema &&
    Object.keys(model.billing_usage_schema).length > 0
  ) {
    return model.billing_usage_schema
  }
  return model.billing_plugin_variants?.find(
    (variant) =>
      variant.billing_usage_schema &&
      Object.keys(variant.billing_usage_schema).length > 0
  )?.billing_usage_schema
}

function collectPaidSourcesForModel(model: PricingModel): PaidTierSource[] {
  if (!isDynamicPricingModel(model) || !model.billing_expr?.trim()) return []
  const schema = model.billing_usage_schema
  if (schema && Object.keys(schema).length > 0) {
    const taskTiers = inferFallbackTaskConditions(
      parseTaskTiersFromExpr(model.billing_expr, schema, true),
      schema
    )
    if (taskTiers.length > 0) {
      return [{ kind: 'task', tiers: taskTiers, schema }]
    }
  }
  const tokenTiers = parseTiersFromExpr(model.billing_expr)
  if (tokenTiers.length > 0) {
    return [{ kind: 'token-request', tiers: tokenTiers }]
  }
  return []
}

/**
 * Paid price tiers that can be compared with an official expression, one
 * source per provider variant (plus the ordinary model price when it exists).
 */
function collectPaidTierSources(model: PricingModel): {
  sources: PaidTierSource[]
  includeLegacy: boolean
} {
  const sources: PaidTierSource[] = []
  let includeLegacy = false
  const variants = model.billing_plugin_variants
  if (variants?.length) {
    for (const variant of variants) {
      if (variant.billing_mode === 'ratio' || !variant.billing_expr?.trim()) {
        includeLegacy = true
        continue
      }
      sources.push(
        ...collectPaidSourcesForModel(withPluginPricing(model, variant))
      )
    }
    if (model.ordinary_pricing) {
      const ordinarySources = collectPaidSourcesForModel(
        withOrdinaryPricing(model)
      )
      if (ordinarySources.length > 0) sources.push(...ordinarySources)
      else includeLegacy = true
    }
  } else if (isDynamicPricingModel(model)) {
    sources.push(...collectPaidSourcesForModel(model))
  } else {
    includeLegacy = true
  }
  return { sources, includeLegacy }
}

/**
 * Paid tiers that describe the same request conditions as an official tier.
 * Exact condition fingerprints win; then labels, a single paid tier, or the
 * same chain order. An unconditional official price applies to every paid tier.
 */
function matchedPaidTiers<T extends ParsedTier | ParsedTaskTier>(
  officialTier: OfficialPriceTier,
  officialTiers: OfficialPriceTier[],
  paidTiers: T[]
): T[] {
  if (paidTiers.length === 0) return []
  const exact = paidTiers.filter(
    (tier) => tierConditionSignature(tier) === officialTier.signature
  )
  if (exact.length > 0) return exact
  const officialIsUnconditional =
    officialTier.signature === 'task:' || officialTier.signature === 'tier:|'
  if (officialIsUnconditional && officialTiers.length === 1) {
    return paidTiers
  }
  const label = officialTier.label.trim().toLowerCase()
  if (label && !isGenericTierLabel(label)) {
    const byLabel = paidTiers.filter(
      (tier) => (tier.label || '').trim().toLowerCase() === label
    )
    if (byLabel.length > 0) return byLabel
  }
  if (paidTiers.length === 1) return paidTiers
  const paidTaskTiers = paidTiers.some((tier) => 'unitPrices' in tier)
  if (!paidTaskTiers && paidTiers.length === officialTiers.length) {
    const index = officialTiers.findIndex(
      (tier) => tier.key === officialTier.key
    )
    if (index >= 0) return [paidTiers[index]]
  }
  return []
}

export function convertOriginalPriceAmount(
  amount: number,
  original: OriginalPrice,
  context: Pick<OriginalPriceContext, 'display' | 'usdCnyRate'>
): number | null {
  if (!Number.isFinite(amount) || amount < 0) return null
  return toDisplayCurrency(
    amount,
    original.currency,
    context.display,
    context.usdCnyRate
  )
}

function getOfficialExprGroupCandidates(
  model: PricingModel,
  group: string,
  original: OriginalPrice,
  context: OriginalPriceContext,
  officialTiers: OfficialPriceTier[],
  activeTierKeys: Set<string> | null,
  sources: PaidTierSource[],
  includeLegacy: boolean
): DiscountCandidate[] {
  const candidates: DiscountCandidate[] = []
  const addCandidate = (
    paidUSD: number,
    officialAmount: number | undefined,
    priceType: DiscountPriceType,
    officialTierKey: string
  ) => {
    if (officialAmount === undefined) return
    const officialUSD = toCanonicalCurrency(
      officialAmount,
      original.currency,
      context.usdCnyRate
    )
    if (officialUSD === null) return
    const ratio = candidateRatio(toPaidCanonical(paidUSD, context), officialUSD)
    if (ratio === null) return
    candidates.push({
      ratio,
      group,
      priceType,
      officialTierKey,
    })
  }

  // A forced group price replaces model pricing, so only request-priced
  // official tiers can be compared with it.
  const forcedPrice = getGroupForcedPrice(context.groupForcedPrice, group)
  if (forcedPrice !== undefined) {
    for (const officialTier of officialTiers) {
      if (activeTierKeys && !activeTierKeys.has(officialTier.key)) continue
      if (officialTier.kind !== 'request') continue
      addCandidate(
        forcedPrice,
        officialTier.requestPrice,
        'request',
        officialTier.key
      )
    }
    return candidates
  }

  const groupRatio = getConfiguredGroupRatio(
    context.groupRatio ?? model.group_ratio ?? {},
    group
  )
  for (const officialTier of officialTiers) {
    if (activeTierKeys && !activeTierKeys.has(officialTier.key)) continue
    if (officialTier.kind === 'task') {
      for (const source of sources) {
        if (source.kind !== 'task') continue
        const paidMatches = matchedPaidTiers(
          officialTier,
          officialTiers,
          source.tiers
        )
        for (const paidTier of paidMatches) {
          for (const [field, officialAmount] of Object.entries(
            officialTier.usagePrices ?? {}
          )) {
            const paidAmount = paidTier.unitPrices[field]
            const officialUnit = officialTier.usageUnits?.[field]
            if (paidAmount === undefined || !officialUnit) continue
            const paidUnit = source.schema[field]?.unit
            if (paidUnit && paidUnit !== officialUnit) continue
            addCandidate(
              paidAmount * groupRatio,
              officialAmount,
              'usage',
              officialTier.key
            )
          }
        }
      }
      continue
    }

    for (const source of sources) {
      if (source.kind !== 'token-request') continue
      const paidMatches = matchedPaidTiers(
        officialTier,
        officialTiers,
        source.tiers
      )
      for (const paidTier of paidMatches) {
        if (officialTier.kind === 'request') {
          if (
            paidTier.billingUnit !== 'request' ||
            typeof paidTier.fixedPrice !== 'number'
          ) {
            continue
          }
          addCandidate(
            paidTier.fixedPrice * groupRatio,
            officialTier.requestPrice,
            'request',
            officialTier.key
          )
          continue
        }
        if (paidTier.billingUnit === 'request') continue
        for (const field of OFFICIAL_PRICE_TOKEN_FIELDS) {
          const officialAmount = officialTier.tokenPrices?.[field]
          if (officialAmount === undefined) continue
          const paidValue = Number(paidTier[field])
          if (!Number.isFinite(paidValue)) continue
          addCandidate(
            paidValue * groupRatio,
            officialAmount,
            OFFICIAL_TOKEN_PRICE_TYPE[field],
            officialTier.key
          )
        }
      }
    }

    if (!includeLegacy) continue
    if (officialTier.kind === 'request') {
      if (
        model.quota_type === QUOTA_TYPE_VALUES.REQUEST &&
        typeof model.model_price === 'number'
      ) {
        addCandidate(
          model.model_price * groupRatio,
          officialTier.requestPrice,
          'request',
          officialTier.key
        )
      }
      continue
    }
    if (model.quota_type === QUOTA_TYPE_VALUES.REQUEST) continue
    for (const field of OFFICIAL_PRICE_TOKEN_FIELDS) {
      const officialAmount = officialTier.tokenPrices?.[field]
      const legacyType = LEGACY_TOKEN_PRICE_TYPE[field]
      if (officialAmount === undefined || !legacyType) continue
      const paidValue = calculateTokenPrice(model, legacyType, groupRatio)
      if (!Number.isFinite(paidValue)) continue
      addCandidate(
        paidValue,
        officialAmount,
        OFFICIAL_TOKEN_PRICE_TYPE[field],
        officialTier.key
      )
    }
  }
  return candidates
}

/**
 * Official tiers to use for the aggregate badge: the tier the paid summary
 * currently quotes (default request branch / current time bracket / base task
 * tier), so the badge matches the price shown beside it. Legacy paid prices
 * have no tiered summary, so they use the official expression's default tier.
 */
function getActiveOfficialExpressionTiers(
  model: PricingModel,
  officialTiers: OfficialPriceTier[],
  now?: Date
): OfficialPriceTier[] {
  if (officialTiers.length <= 1) return officialTiers
  // Task-usage models quote several resolutions/durations at once; their
  // summary badge must reflect the deepest discount across all of them rather
  // than whichever resolution happens to be the default branch.
  if (
    getModelBillingUsageSchema(model) &&
    officialTiers.some((tier) => tier.kind === 'task')
  ) {
    return officialTiers
  }
  if (isDynamicPricingModel(model)) {
    const paidTier = getDynamicPricingSummary(model, {
      tokenUnit: 'M',
      now,
    })?.tier
    if (paidTier) {
      const signature = tierConditionSignature(paidTier)
      const matched = officialTiers.filter(
        (tier) => tier.signature === signature
      )
      if (matched.length > 0) return matched
      const label = (paidTier.label || '').trim().toLowerCase()
      if (label) {
        const byLabel = officialTiers.filter(
          (tier) => (tier.label || '').trim().toLowerCase() === label
        )
        if (byLabel.length > 0) return byLabel
      }
    }
  }
  const defaultTier = getDefaultOfficialPriceTier(officialTiers)
  return defaultTier ? [defaultTier] : officialTiers
}

/** Official tier matching the paid summary (default branch / current period). */
export function getActiveOfficialPriceTier(
  model: PricingModel,
  officialTiers: OfficialPriceTier[],
  now?: Date
): OfficialPriceTier | null {
  return getActiveOfficialExpressionTiers(model, officialTiers, now)[0] ?? null
}

function collectOfficialExpressionCandidates(
  model: PricingModel,
  context: OriginalPriceContext,
  allTiers = false
): DiscountCandidate[] {
  const original = model.original_price
  const expression = original?.expr?.trim()
  if (!original || !expression) return []
  const officialTiers = getOfficialPriceExpressionTiers(
    expression,
    getModelBillingUsageSchema(model)
  )
  if (officialTiers.length === 0) return []
  // Media request-probe models quote every quality/resolution tier in their
  // price table, so the aggregate badge compares all of them. The compact
  // official-price summary still quotes the default paid branch.
  const aggregateRequestTiers =
    detectMediaKind(model) !== null &&
    officialTiers.some((tier) => tier.kind === 'request')
  const activeTierKeys =
    allTiers || aggregateRequestTiers
      ? null
      : new Set(
          getActiveOfficialExpressionTiers(
            model,
            officialTiers,
            context.now
          ).map((tier) => tier.key)
        )
  const { sources, includeLegacy } = collectPaidTierSources(model)
  const candidates: DiscountCandidate[] = []
  for (const group of getDiscountGroups(model, context)) {
    candidates.push(
      ...getOfficialExprGroupCandidates(
        model,
        group,
        original,
        context,
        officialTiers,
        activeTierKeys,
        sources,
        includeLegacy
      )
    )
  }
  return candidates
}

function aggregateDiscountCandidates(
  candidates: DiscountCandidate[]
): ModelDiscount | null {
  if (candidates.length === 0) return null
  let best = candidates[0]
  let minRatio = candidates[0].ratio
  let maxRatio = candidates[0].ratio
  for (const candidate of candidates) {
    if (candidate.ratio < best.ratio) best = candidate
    if (candidate.ratio < minRatio) minRatio = candidate.ratio
    if (candidate.ratio > maxRatio) maxRatio = candidate.ratio
  }
  const ratio = Math.round(best.ratio * 100) / 100
  if (!(ratio < 1)) return null
  return {
    ratio,
    exact: maxRatio - minRatio <= DISCOUNT_TOLERANCE,
    group: best.group,
    priceType: best.priceType,
  }
}

/**
 * Discount per official expression tier, keyed by `OfficialPriceTier.key`.
 * The details view uses this to quote each tier's own official price and
 * discount instead of repeating the deepest discount across every row.
 */
export function computeOfficialTierDiscounts(
  model: PricingModel,
  context: OriginalPriceContext
): Map<string, ModelDiscount> {
  const result = new Map<string, ModelDiscount>()
  if (!model.original_price?.expr?.trim()) return result
  const byTier = new Map<string, DiscountCandidate[]>()
  for (const candidate of collectOfficialExpressionCandidates(
    model,
    context,
    true
  )) {
    if (!candidate.officialTierKey) continue
    const list = byTier.get(candidate.officialTierKey) ?? []
    list.push(candidate)
    byTier.set(candidate.officialTierKey, list)
  }
  for (const [key, candidates] of byTier) {
    const discount = aggregateDiscountCandidates(candidates)
    if (discount) result.set(key, discount)
  }
  return result
}

/**
 * Deepest discount of a model in the scope the square currently shows.
 *
 * Returns null when the model has no original price, when no conversion is
 * possible, or when nothing is actually discounted (a "10折" is no discount).
 */
export function computeModelDiscount(
  model: PricingModel,
  context: OriginalPriceContext
): ModelDiscount | null {
  if (model.original_price?.expr?.trim()) {
    return aggregateDiscountCandidates(
      collectOfficialExpressionCandidates(model, context)
    )
  }

  // Task-plugin usage prices are quoted per unit of a usage schema (seconds,
  // credits, images), not per token or per request, so the ratio math below
  // cannot describe their discount.
  if (hasTaskUsageSchema(model)) return null

  const standard = getOriginalPriceCanonicalAmounts(
    model.original_price,
    context.usdCnyRate
  )
  if (!standard) return null

  // Expression-priced models quote the evaluated tier instead of model_ratio.
  // A time-of-use expression can land on the off-peak bracket, and then the
  // official baseline has to be that bracket too, or the discount is understated.
  const summary = isDynamicPricingModel(model)
    ? getDynamicPricingSummary(model, { tokenUnit: 'M', now: context.now })
    : null
  const offPeak =
    summary !== null &&
    model.original_price?.off_peak !== undefined &&
    isOffPeakTier(summary.tier)
      ? getOriginalPriceCanonicalAmounts(
          model.original_price,
          context.usdCnyRate,
          'off_peak'
        )
      : null
  const official = offPeak ?? standard

  const candidates: DiscountCandidate[] = []
  for (const group of getDiscountGroups(model, context)) {
    candidates.push(
      ...(summary
        ? getExpressionCandidates(model, group, official, context, summary)
        : getGroupCandidates(model, group, official, context))
    )
  }
  if (candidates.length === 0) return null

  let best = candidates[0]
  let minRatio = candidates[0].ratio
  let maxRatio = candidates[0].ratio
  for (const candidate of candidates) {
    if (candidate.ratio < best.ratio) best = candidate
    if (candidate.ratio < minRatio) minRatio = candidate.ratio
    if (candidate.ratio > maxRatio) maxRatio = candidate.ratio
  }

  // Round to the printed 折 precision (0.1折 = 1% of the official price) before
  // deciding there is no discount, so 0.996 reports nothing instead of "10折".
  const ratio = Math.round(best.ratio * 100) / 100
  if (!(ratio < 1)) return null

  return {
    ratio,
    exact: maxRatio - minRatio <= DISCOUNT_TOLERANCE,
    group: best.group,
    priceType: best.priceType,
    // Only set when the comparison used the off-peak bracket, so callers can
    // quote the same bracket without checking the model again.
    ...(offPeak !== null ? { offPeak: true } : {}),
  }
}

/**
 * Discount depth as percent off, rounded to one decimal for display.
 *
 * Kept numeric so no formatting precision leaks into the math.
 */
export function discountPercentOff(ratio: number): number {
  return Math.round((1 - ratio) * 1000) / 10
}

/**
 * The number interpolated into the discount label.
 *
 * Chinese quotes a discount as 折 (a tenth of the official price, so 0.8 reads
 * as 8折) and every other locale quotes percent off (20%). The label keys keep
 * the same `{{value}}` placeholder in every locale so the placeholder-integrity
 * check stays meaningful, which means the number itself has to be picked by the
 * interface language rather than by the translation.
 */
export function discountLabelValue(ratio: number, language: string): number {
  if (language.toLowerCase().startsWith('zh')) {
    // A zero paid price is genuinely free (shown as "免费"), not a tiny discount.
    if (ratio <= 0) return 0
    // 折 is printed to one decimal, so a tiny real discount must not round to
    // a misleading "0折"; keep it at the smallest value the label can quote.
    return Math.max(0.1, Math.round(ratio * 100) / 10)
  }
  return discountPercentOff(ratio)
}
