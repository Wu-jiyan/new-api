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
import type { PricingModel } from '../types'
import type { ParsedTaskTier, ParsedTier } from './billing-expr'
import { getDynamicPricingTiers } from './dynamic-price'
import {
  computeOfficialTierDiscounts,
  getModelBillingUsageSchema,
  type ModelDiscount,
  type OriginalPriceContext,
} from './original-price'
import {
  getOfficialPriceExpressionTiers,
  tierConditionSignature,
  type OfficialPriceTier,
} from './original-price-expr'
import { getTaskPricingDisplayTiers } from './task-matrix-display'
import {
  canonicalResolutionLabel,
  detectMediaKind,
  displayTierLabel,
  inferFallbackTaskConditions,
  isResolutionLikeLabel,
  resolutionSortRank,
  sortTiersForDisplay,
  taskTierPrice,
  taskTierResolution,
  taskTierSeconds,
} from './tier-display'

export type MediaPriceKind = 'image' | 'video'
export type MediaPriceUnit = 'second' | 'request' | 'image'

export type MediaPriceRow = {
  key: string
  /** Primary resolution / quality / mode label. Empty means "default". */
  label: string
  resolution: string
  /** Duration condition for the row; null when price does not depend on duration. */
  seconds: number | null
  /** True when the row is the "any other duration" fallback of a duration chain. */
  durationFallback?: boolean
  paidAmount: number | null
  paidUnit: MediaPriceUnit | null
  officialAmount: number | null
  officialUnit: MediaPriceUnit | null
  discount: ModelDiscount | null
}

export type MediaPriceSummaryRow = {
  key: string
  label: string
  paidMin: number | null
  paidMax: number | null
  paidUnit: MediaPriceUnit | null
  officialMin: number | null
  officialMax: number | null
  officialUnit: MediaPriceUnit | null
  discount: ModelDiscount | null
}

export type MediaPriceMatrix = {
  kind: MediaPriceKind
  rows: MediaPriceRow[]
  /** One row per resolution/quality; prices that vary by duration become a range. */
  summaryRows: MediaPriceSummaryRow[]
}

type PriceAmount = { amount: number; unit: MediaPriceUnit }

type TierMeta = {
  key: string
  signature: string
  label: string
  resolution: string
  seconds: number | null
  durationFallback?: boolean
  price: PriceAmount | null
  discount: ModelDiscount | null
  explicit: boolean
}

function isExplicit(
  tier: { conditions?: readonly unknown[]; conditionText?: string } | undefined
): boolean {
  if (!tier) return false
  return (
    (tier.conditions?.length ?? 0) > 0 ||
    Boolean(tier.conditionText && tier.conditionText.trim())
  )
}

function usagePriceUnit(field: string): MediaPriceUnit {
  if (/second|duration/i.test(field)) return 'second'
  if (/image/i.test(field)) return 'image'
  return 'request'
}

function taskOfficialPrice(tier: OfficialPriceTier): PriceAmount | null {
  if (tier.kind === 'request') {
    if (tier.requestPrice === undefined) return null
    return {
      amount: tier.requestPrice,
      unit: tier.imageCount ? 'image' : 'request',
    }
  }
  const usagePrices = tier.usagePrices ?? {}
  const seconds = Number(usagePrices.seconds)
  if (Number.isFinite(seconds) && seconds > 0) {
    return { amount: seconds, unit: 'second' }
  }
  for (const [field, raw] of Object.entries(usagePrices)) {
    const amount = Number(raw)
    if (!(amount > 0)) continue
    return { amount, unit: usagePriceUnit(field) }
  }
  if (tier.constant && tier.constant > 0) {
    return { amount: tier.constant, unit: 'request' }
  }
  return null
}

function requestTierPrice(tier: ParsedTier): PriceAmount | null {
  if (
    tier.billingUnit !== 'request' ||
    typeof tier.fixedPrice !== 'number' ||
    !Number.isFinite(tier.fixedPrice)
  ) {
    return null
  }
  return {
    amount: tier.fixedPrice,
    unit: tier.imageCount ? 'image' : 'request',
  }
}

function paidTaskMeta(
  tier: ParsedTaskTier,
  index: number,
  language: string
): TierMeta {
  const label = displayTierLabel(tier, language)
  const resolution = taskTierResolution(tier)
  const paid = taskTierPrice(tier)
  return {
    key: `paid-${index}`,
    signature: tierConditionSignature(tier),
    label: resolution || label,
    resolution,
    seconds: taskTierSeconds(tier),
    price: paid
      ? { amount: paid.amount, unit: paid.unit as MediaPriceUnit }
      : null,
    discount: null,
    explicit: isExplicit(tier),
  }
}

function officialTaskMeta(
  tier: OfficialPriceTier,
  index: number,
  language: string,
  discounts: Map<string, ModelDiscount>
): TierMeta {
  const label = displayTierLabel(tier, language)
  const resolution = taskTierResolution(tier)
  return {
    key: tier.key || `official-${index}`,
    signature: tier.signature,
    label: resolution || label,
    resolution,
    seconds: taskTierSeconds(tier),
    price: taskOfficialPrice(tier),
    discount: discounts.get(tier.key) ?? null,
    explicit: isExplicit(tier),
  }
}

function paidRequestMeta(
  tier: ParsedTier,
  index: number,
  language: string
): TierMeta {
  const label = displayTierLabel(tier, language)
  const resolution = isResolutionLikeLabel(label)
    ? canonicalResolutionLabel(label)
    : ''
  return {
    key: `paid-${index}`,
    signature: tierConditionSignature(tier),
    label: resolution || label,
    resolution,
    seconds: null,
    price: requestTierPrice(tier),
    discount: null,
    explicit: isExplicit(tier),
  }
}

function officialRequestMeta(
  tier: OfficialPriceTier,
  index: number,
  language: string,
  discounts: Map<string, ModelDiscount>
): TierMeta {
  const label = displayTierLabel(tier, language)
  const resolution = isResolutionLikeLabel(label)
    ? canonicalResolutionLabel(label)
    : ''
  return {
    key: tier.key || `official-${index}`,
    signature: tier.signature,
    label: resolution || label,
    resolution,
    seconds: null,
    price: taskOfficialPrice(tier),
    discount: discounts.get(tier.key) ?? null,
    explicit: isExplicit(tier),
  }
}

function sameLabel(left: TierMeta, right: TierMeta): boolean {
  const a = left.label.trim().toLowerCase()
  const b = right.label.trim().toLowerCase()
  return Boolean(a && b && a === b)
}

function findPaidForOfficial(
  official: TierMeta,
  paid: TierMeta[],
  usedPaid: Set<number>
): number {
  const exact = paid.findIndex(
    (tier, index) =>
      !usedPaid.has(index) && tier.signature === official.signature
  )
  if (exact >= 0) return exact
  const byLabel = paid.findIndex(
    (tier, index) => !usedPaid.has(index) && sameLabel(tier, official)
  )
  if (byLabel >= 0) return byLabel
  if (paid.length === 1 && !usedPaid.has(0)) {
    if (!paid[0].explicit || official.explicit) return 0
  }
  return -1
}

function combineTiers(paid: TierMeta[], official: TierMeta[]): MediaPriceRow[] {
  const rows: MediaPriceRow[] = []
  const usedPaid = new Set<number>()
  const flatPaid =
    paid.length === 1 && !paid[0].explicit && official.length > 1
      ? paid[0]
      : null
  for (let index = 0; index < official.length; index += 1) {
    const off = official[index]
    const paidIndex = flatPaid ? 0 : findPaidForOfficial(off, paid, usedPaid)
    const paidTier = paidIndex >= 0 ? paid[paidIndex] : null
    if (paidTier) usedPaid.add(paidIndex)
    const base = paidTier ?? off
    rows.push({
      key: off.key,
      label: off.label || paidTier?.label || '',
      resolution: off.resolution || paidTier?.resolution || '',
      seconds: paidTier?.seconds ?? off.seconds,
      paidAmount: paidTier?.price?.amount ?? null,
      paidUnit: paidTier?.price?.unit ?? null,
      officialAmount: off.price?.amount ?? null,
      officialUnit: off.price?.unit ?? null,
      discount: off.discount,
    })
    if (!base) continue
  }
  for (let index = 0; index < paid.length; index += 1) {
    if (usedPaid.has(index)) continue
    const tier = paid[index]
    rows.push({
      key: tier.key,
      label: tier.label,
      resolution: tier.resolution,
      seconds: tier.seconds,
      paidAmount: tier.price?.amount ?? null,
      paidUnit: tier.price?.unit ?? null,
      officialAmount: null,
      officialUnit: null,
      discount: null,
    })
  }
  return sortRows(markDurationFallbacks(rows))
}

/**
 * A fixed request price with no duration condition, sitting beside explicit
 * duration prices for the same resolution, is the chain's catch-all branch
 * ("any other seconds"). Flag it so the table can say "Other" instead of
 * showing a second, unexplained row with the same resolution label.
 */
function markDurationFallbacks(rows: MediaPriceRow[]): MediaPriceRow[] {
  const explicitDurationLabels = new Set(
    rows
      .filter((row) => row.seconds !== null)
      .map((row) => row.label || row.resolution)
  )
  return rows.map((row) => {
    const label = row.label || row.resolution
    if (
      row.seconds === null &&
      (row.paidUnit === 'request' || row.officialUnit === 'request') &&
      explicitDurationLabels.has(label)
    ) {
      return { ...row, durationFallback: true }
    }
    return row
  })
}

function sortRows(rows: MediaPriceRow[]): MediaPriceRow[] {
  const hasResolution = rows.some(
    (row) => resolutionSortRank(row.resolution) !== null
  )
  if (!hasResolution) return rows
  return rows
    .map((row, index) => ({ row, index }))
    .sort((left, right) => {
      const leftRank = resolutionSortRank(left.row.resolution)
      const rightRank = resolutionSortRank(right.row.resolution)
      const leftValue = leftRank ?? Number.POSITIVE_INFINITY
      const rightValue = rightRank ?? Number.POSITIVE_INFINITY
      if (leftValue !== rightValue) return leftValue - rightValue
      const leftSeconds = left.row.seconds ?? Number.POSITIVE_INFINITY
      const rightSeconds = right.row.seconds ?? Number.POSITIVE_INFINITY
      if (leftSeconds !== rightSeconds) return leftSeconds - rightSeconds
      return left.index - right.index
    })
    .map(({ row }) => row)
}

function mergeDiscounts(rows: MediaPriceRow[]): ModelDiscount | null {
  const discounts = rows
    .map((row) => row.discount)
    .filter((discount): discount is ModelDiscount => discount !== null)
  if (discounts.length === 0) return null
  let min = discounts[0].ratio
  let max = discounts[0].ratio
  for (const discount of discounts) {
    if (discount.ratio < min) min = discount.ratio
    if (discount.ratio > max) max = discount.ratio
  }
  const ratio = Math.round(min * 100) / 100
  if (!(ratio < 1)) return null
  return {
    ratio,
    exact: max - min <= 0.001,
    group: discounts[0].group,
    priceType: discounts[0].priceType,
  }
}

export function summarizeMediaPriceRows(
  rows: MediaPriceRow[]
): MediaPriceSummaryRow[] {
  if (rows.length === 0) return []
  const groups = new Map<
    string,
    {
      label: string
      rows: MediaPriceRow[]
      order: number
      unit: string
    }
  >()
  for (const [index, row] of rows.entries()) {
    const label = row.label || row.resolution
    const unit = `${row.paidUnit ?? ''}/${row.officialUnit ?? ''}`
    const key = `${row.resolution || label}|${row.paidUnit === 'second' || row.officialUnit === 'second' ? 'second' : 'other'}`
    const existing = groups.get(key)
    if (existing) {
      existing.rows.push(row)
      continue
    }
    groups.set(key, { label, rows: [row], order: index, unit })
  }
  const summary: MediaPriceSummaryRow[] = []
  for (const group of groups.values()) {
    const paid = group.rows.filter((row) => row.paidAmount !== null)
    const official = group.rows.filter((row) => row.officialAmount !== null)
    const paidUnit = paid[0]?.paidUnit ?? null
    const officialUnit = official[0]?.officialUnit ?? null
    const paidAmounts = paid
      .filter((row) => row.paidUnit === paidUnit)
      .map((row) => row.paidAmount as number)
    const officialAmounts = official
      .filter((row) => row.officialUnit === officialUnit)
      .map((row) => row.officialAmount as number)
    summary.push({
      key: `${group.label || 'default'}-${paidUnit ?? 'none'}-${officialUnit ?? 'none'}-${group.order}`,
      label: group.label,
      paidMin: paidAmounts.length > 0 ? Math.min(...paidAmounts) : null,
      paidMax: paidAmounts.length > 0 ? Math.max(...paidAmounts) : null,
      paidUnit,
      officialMin:
        officialAmounts.length > 0 ? Math.min(...officialAmounts) : null,
      officialMax:
        officialAmounts.length > 0 ? Math.max(...officialAmounts) : null,
      officialUnit,
      discount: mergeDiscounts(group.rows),
    })
  }
  if (summary.some((row) => resolutionSortRank(row.label) !== null)) {
    return summary
      .map((row, index) => ({ row, index }))
      .sort((left, right) => {
        const leftRank = resolutionSortRank(left.row.label)
        const rightRank = resolutionSortRank(right.row.label)
        const diff =
          (leftRank ?? Number.POSITIVE_INFINITY) -
          (rightRank ?? Number.POSITIVE_INFINITY)
        return diff !== 0 ? diff : left.index - right.index
      })
      .map(({ row }) => row)
  }
  return summary
}

function buildTaskMatrix(
  model: PricingModel,
  schema: NonNullable<PricingModel['billing_usage_schema']>,
  context: OriginalPriceContext | undefined,
  language: string
): MediaPriceMatrix | null {
  const rawPaid = getTaskPricingDisplayTiers(model.billing_expr, schema)
  if (rawPaid.length === 0) return null
  const paidTiers = sortTiersForDisplay(
    inferFallbackTaskConditions(rawPaid, schema)
  )
  const paid = paidTiers.map((tier, index) =>
    paidTaskMeta(tier, index, language)
  )
  const expression = model.original_price?.expr?.trim()
  const officialTiers =
    context && expression
      ? sortTiersForDisplay(getOfficialPriceExpressionTiers(expression, schema))
      : []
  const discounts =
    context && expression
      ? computeOfficialTierDiscounts(model, context)
      : new Map<string, ModelDiscount>()
  const official = officialTiers.map((tier, index) =>
    officialTaskMeta(tier, index, language, discounts)
  )
  const rows = combineTiers(paid, official)
  if (rows.length === 0) return null
  return {
    kind: detectMediaKind(model) ?? 'video',
    rows,
    summaryRows: summarizeMediaPriceRows(rows),
  }
}

function buildRequestMatrix(
  model: PricingModel,
  context: OriginalPriceContext | undefined,
  language: string
): MediaPriceMatrix | null {
  const paidTiers = sortTiersForDisplay(
    getDynamicPricingTiers(model).filter(
      (tier): tier is ParsedTier =>
        !('unitPrices' in tier) &&
        tier.billingUnit === 'request' &&
        typeof tier.fixedPrice === 'number' &&
        Number.isFinite(tier.fixedPrice)
    )
  )
  const paid = paidTiers.map((tier, index) =>
    paidRequestMeta(tier, index, language)
  )
  const expression = model.original_price?.expr?.trim()
  const officialTiers =
    context && expression
      ? sortTiersForDisplay(
          getOfficialPriceExpressionTiers(expression).filter(
            (tier) => tier.kind === 'request' && tier.requestPrice !== undefined
          )
        )
      : []
  const discounts =
    context && expression
      ? computeOfficialTierDiscounts(model, context)
      : new Map<string, ModelDiscount>()
  const official = officialTiers.map((tier, index) =>
    officialRequestMeta(tier, index, language, discounts)
  )
  const rows = combineTiers(paid, official)
  if (rows.length === 0) return null
  const kind = detectMediaKind(model)
  if (!kind) return null
  return {
    kind,
    rows,
    summaryRows: summarizeMediaPriceRows(rows),
  }
}

/**
 * Build the public price matrix for image and video models. Returns null for
 * text models or when the model has no readable tiered price (those keep the
 * existing token / simple price rendering).
 */
export function buildMediaPriceMatrix(
  model: PricingModel,
  context?: OriginalPriceContext,
  language = 'en'
): MediaPriceMatrix | null {
  const kind = detectMediaKind(model)
  if (!kind) return null
  const schema = getModelBillingUsageSchema(model)
  if (schema && Object.keys(schema).length > 0) {
    const matrix = buildTaskMatrix(model, schema, context, language)
    if (matrix) return matrix
  }
  return buildRequestMatrix(model, context, language)
}
