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
import type { BillingUsageSchema, PricingModel } from '../types'

export type DisplayCondition = { field: string; value: string }

export type DisplayTierLike = {
  label?: string
  conditions?: readonly { field?: string; value?: unknown }[]
}

function normalizeConditions(
  conditions: readonly { field?: string; value?: unknown }[] | undefined
): DisplayCondition[] {
  return (conditions ?? [])
    .filter(
      (condition): condition is { field: string; value: unknown } =>
        typeof condition.field === 'string' && condition.field.length > 0
    )
    .map((condition) => ({
      field: condition.field,
      value: String(condition.value),
    }))
}

/** Human names for the resolution / quality enum values used in expressions. */
export function canonicalResolutionLabel(value: string): string {
  const raw = String(value || '')
    .trim()
    .toLowerCase()
  if (!raw) return ''
  const upscaled = /^up(\d+(?:\.\d+)?p)$/.exec(raw)
  if (upscaled) return `up${upscaled[1]}`
  if (raw === '4k') return '4K'
  if (raw === '8k') return '8K'
  if (raw === '2k') return '2K'
  if (raw === '1k') return '1K'
  if (raw === '1.5k') return '1.5K'
  return raw
}

export function isResolutionLikeLabel(value: string): boolean {
  const raw = String(value || '')
    .trim()
    .toLowerCase()
  return /^\d+(?:\.\d+)?[kp]$/.test(raw) || /^up\d+(?:\.\d+)?p$/.test(raw)
}

/** Numeric ordering for resolution-like values: 480p < 720p < 1080p < 4K. */
export function resolutionSortRank(value: string): number | null {
  const raw = String(value || '')
    .trim()
    .toLowerCase()
  const upscaled = /^up(\d+(?:\.\d+)?)p$/.exec(raw)
  if (upscaled) return Number(upscaled[1]) + 0.5
  const match = /^(\d+(?:\.\d+)?)([kp])$/.exec(raw)
  if (!match) return null
  const amount = Number(match[1])
  if (!Number.isFinite(amount)) return null
  return match[2] === 'k' ? amount * 1000 : amount
}

export function isGenericTierLabel(label: string | undefined): boolean {
  const raw = String(label || '')
    .trim()
    .toLowerCase()
  return !raw || raw === 'base' || raw === 'default'
}

function isResolutionField(field: string): boolean {
  return /^(resolution|quality|size|output_resolution|video_resolution)$/i.test(
    field
  )
}

function isSecondsField(field: string): boolean {
  return /^(seconds|duration|duration_seconds|video_seconds)$/i.test(field)
}

/** Resolution/quality a task tier is conditioned on, canonicalized for display. */
export function taskTierResolution(tier: DisplayTierLike): string {
  const condition = normalizeConditions(tier.conditions).find((item) =>
    isResolutionField(item.field)
  )
  if (condition) return canonicalResolutionLabel(condition.value)
  if (tier.label && isResolutionLikeLabel(tier.label)) {
    return canonicalResolutionLabel(tier.label)
  }
  return ''
}

/** Duration in seconds a task tier is conditioned on, or null when unconditional. */
export function taskTierSeconds(tier: DisplayTierLike): number | null {
  const condition = normalizeConditions(tier.conditions).find((item) =>
    isSecondsField(item.field)
  )
  if (!condition) return null
  const value = Number(condition.value)
  return Number.isFinite(value) ? value : null
}

export type TaskTierPrice = {
  amount: number
  unit: 'second' | 'request' | 'image'
}

/**
 * The single headline amount a task tier charges: an explicit per-second
 * price when it has one, otherwise its fixed total, otherwise the first
 * positive usage price. Constant-only duration tiers therefore keep their
 * total per-request price instead of disappearing from summaries.
 */
export function taskTierPrice(tier: {
  unitPrices?: Record<string, number>
  constant?: number
}): TaskTierPrice | null {
  const seconds = Number(tier.unitPrices?.seconds)
  if (Number.isFinite(seconds) && seconds > 0) {
    return { amount: seconds, unit: 'second' }
  }
  if (tier.constant && tier.constant > 0) {
    return { amount: tier.constant, unit: 'request' }
  }
  for (const [field, raw] of Object.entries(tier.unitPrices ?? {})) {
    const amount = Number(raw)
    if (!(amount > 0)) continue
    if (/second|duration/i.test(field)) return { amount, unit: 'second' }
    if (/image/i.test(field)) return { amount, unit: 'image' }
    return { amount, unit: 'request' }
  }
  return null
}

/** Image/video output kind of a media model, or null for other models. */
export function detectMediaKind(
  model: Pick<
    PricingModel,
    'output_modalities' | 'supported_endpoint_types' | 'tags'
  >
): 'image' | 'video' | null {
  const outputs = model.output_modalities ?? []
  if (outputs.includes('video')) return 'video'
  if (outputs.includes('image')) return 'image'
  const endpoints = model.supported_endpoint_types ?? []
  if (endpoints.includes('openai-video')) return 'video'
  if (endpoints.includes('image-generation')) return 'image'
  const tags = (model.tags ?? '').toLowerCase()
  if (tags.includes('视频') || tags.includes('video')) return 'video'
  if (tags.includes('图片') || tags.includes('image')) return 'image'
  return null
}

/** Localized value for a task-tier condition. */
export function formatTaskConditionValue(
  condition: DisplayCondition,
  language = 'en'
): string {
  if (isResolutionField(condition.field)) {
    return canonicalResolutionLabel(condition.value)
  }
  if (isSecondsField(condition.field)) {
    return /^zh/i.test(language)
      ? `${condition.value} 秒`
      : `${condition.value}s`
  }
  return String(condition.value)
}

function conditionsLabel(
  conditions: readonly DisplayCondition[],
  language: string
): string {
  const resolution = conditions.find((condition) =>
    isResolutionField(condition.field)
  )
  const seconds = conditions.find((condition) =>
    isSecondsField(condition.field)
  )
  const others = conditions.filter(
    (condition) =>
      condition !== resolution &&
      condition !== seconds &&
      !isResolutionField(condition.field) &&
      !isSecondsField(condition.field)
  )
  const parts: string[] = []
  if (resolution) parts.push(canonicalResolutionLabel(resolution.value))
  if (seconds) parts.push(formatTaskConditionValue(seconds, language))
  for (const other of others) parts.push(String(other.value))
  return parts.join(' · ')
}

/** Readable name of a task tier from its resolution / duration conditions. */
export function taskTierDisplayLabel(
  tier: DisplayTierLike,
  language = 'en'
): string {
  const fromConditions = conditionsLabel(
    normalizeConditions(tier.conditions),
    language
  )
  if (fromConditions) return fromConditions
  if (!isGenericTierLabel(tier.label)) return String(tier.label)
  return ''
}

function tierResolutionRank(tier: DisplayTierLike): number | null {
  for (const condition of normalizeConditions(tier.conditions)) {
    if (!isResolutionField(condition.field)) continue
    const rank = resolutionSortRank(condition.value)
    if (rank !== null) return rank
  }
  if (tier.label && isResolutionLikeLabel(tier.label)) {
    return resolutionSortRank(tier.label)
  }
  return null
}

function tierSecondsValue(tier: DisplayTierLike): number | null {
  for (const condition of normalizeConditions(tier.conditions)) {
    if (!isSecondsField(condition.field)) continue
    const value = Number(condition.value)
    if (Number.isFinite(value)) return value
  }
  return null
}

/**
 * Infer the remaining enum value for an unconditional fallback task tier.
 * Example: paid tiers enumerate 1080p and 480p with schema [480p,720p,1080p];
 * the trailing fallback is 720p. Assigning that condition lets official and
 * paid tiers pair by the same concrete condition instead of positional order.
 */
export function inferFallbackTaskConditions<
  T extends { conditions: DisplayCondition[] },
>(tiers: T[], schema?: BillingUsageSchema | null): T[] {
  const inferred = tiers.map((tier) => ({
    ...tier,
    conditions: [...(tier.conditions ?? [])],
  }))
  if (inferred.length < 2 || !schema) return inferred

  for (const [field, definition] of Object.entries(schema)) {
    if (!Array.isArray(definition.enum) || definition.enum.length < 1) continue
    const enumValues = definition.enum.map(String)
    const explicit = new Set(
      inferred.flatMap((tier) =>
        tier.conditions
          .filter((condition) => condition.field === field)
          .map((condition) => String(condition.value))
      )
    )
    if (explicit.size === 0 && enumValues.length !== 1) continue
    const missing = enumValues.filter((value) => !explicit.has(value))
    if (missing.length !== 1) continue
    const value = missing[0]
    const candidates = inferred.filter(
      (tier) => !tier.conditions.some((condition) => condition.field === field)
    )
    // Only infer when the explicit branches cover the rest of the enum, so a
    // flat price with no branch structure is never relabelled.
    for (const tier of candidates) {
      tier.conditions.push({ field, value })
    }
  }
  return inferred
}

/**
 * Display order shared by paid and official tiers: ascending resolution
 * (480p → 720p → 768p → 1080p → 4k; 1K → 2K → 4K → 8K), then ascending
 * duration. Non-resolution tiers keep their original order.
 */
export function sortTiersForDisplay<T extends DisplayTierLike>(
  tiers: T[]
): T[] {
  const indexed = tiers.map((tier, index) => ({ tier, index }))
  if (!indexed.some(({ tier }) => tierResolutionRank(tier) !== null)) {
    return tiers
  }
  indexed.sort((left, right) => {
    const leftRank = tierResolutionRank(left.tier)
    const rightRank = tierResolutionRank(right.tier)
    const leftKey = leftRank ?? Number.POSITIVE_INFINITY
    const rightKey = rightRank ?? Number.POSITIVE_INFINITY
    if (leftKey !== rightKey) return leftKey - rightKey
    const leftSeconds = tierSecondsValue(left.tier)
    const rightSeconds = tierSecondsValue(right.tier)
    const leftSecondsKey = leftSeconds ?? Number.POSITIVE_INFINITY
    const rightSecondsKey = rightSeconds ?? Number.POSITIVE_INFINITY
    if (leftSecondsKey !== rightSecondsKey) {
      return leftSecondsKey - rightSecondsKey
    }
    return left.index - right.index
  })
  return indexed.map(({ tier }) => tier)
}

/** A tier label for official or request tiers, never the generic "base". */
export function displayTierLabel(
  tier: DisplayTierLike & { conditionText?: string },
  language = 'en'
): string {
  if (tier.conditions && tier.conditions.length > 0) {
    const label = taskTierDisplayLabel(tier, language)
    if (label) return label
  }
  if (tier.label && !isGenericTierLabel(tier.label)) {
    return isResolutionLikeLabel(tier.label)
      ? canonicalResolutionLabel(tier.label)
      : String(tier.label)
  }
  const conditionText = tier.conditionText ?? ''
  const resolution =
    /(?:resolution|quality|size)\s*==\s*["']?([\w.]+)["']?/i.exec(conditionText)
  if (resolution) return canonicalResolutionLabel(resolution[1])
  return ''
}
