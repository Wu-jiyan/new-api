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
import { parseModalityFilter } from '@/lib/catalog-modalities'
import {
  decodeVendorFilter,
  fromUrlVendor,
  isCollectionFilter,
} from '@/lib/group-vendor-filter'

import {
  SORT_OPTIONS,
  MODEL_ORDER_SORTS,
  FILTER_ALL,
  QUOTA_TYPES,
  QUOTA_TYPE_VALUES,
  ENDPOINT_TYPES,
  MODEL_KINDS,
  MODEL_MODALITIES,
  type ModelKind,
  type QuotaTypeOption,
  type SortOption,
} from '../constants'
import type { ModelOrder, PricingModel } from '../types'
import { compileBillingExpression } from './billing-expression/parser'
import { visitExpression } from './billing-expression/types'
import {
  getCardExamplePrice,
  getDynamicPricingSummary,
  hasProviderGroups,
  hasTaskUsageSchema,
  isUnconfiguredTaskUsageModel,
} from './dynamic-price'
import {
  getAutoChainGroups,
  getDisplayGroupRatio,
  isTokenBasedModel,
} from './model-helpers'
import { withBasePricing } from './plugin-pricing'
import { calculateTokenPrice } from './price'
import {
  DEFAULT_SCORE_DIMENSION,
  fallbackScoreDimension,
  scoreForDimension,
  tierForDimension,
  type ScoreDimension,
} from './scores'

// ----------------------------------------------------------------------------
// Filter Utilities
// ----------------------------------------------------------------------------

/**
 * 可被搜索命中的字段范围。默认只搜索模型名：描述、标签与供应商名常包含与用户
 * 预期无关的文本，一次命中全部字段会让搜索结果产生误导。
 */
export const SEARCH_SCOPES = ['name', 'description', 'tags', 'vendor'] as const

export type SearchScope = (typeof SEARCH_SCOPES)[number]

export const DEFAULT_SEARCH_SCOPES: readonly SearchScope[] = ['name']

type SearchableField = 'model_name' | 'description' | 'tags' | 'vendor_name'

const SEARCH_SCOPE_FIELDS: Record<SearchScope, SearchableField> = {
  name: 'model_name',
  description: 'description',
  tags: 'tags',
  vendor: 'vendor_name',
}

/**
 * 解析检索范围：忽略未知值，空值或全部无效时回落到默认（仅模型名）。
 */
export function parseSearchScopes(
  value: string | readonly string[] | undefined
): SearchScope[] {
  const requested =
    typeof value === 'string'
      ? value.split(',').map((scope) => scope.trim())
      : (value ?? [])
  const scopes = SEARCH_SCOPES.filter((scope) => requested.includes(scope))
  return scopes.length > 0 ? [...scopes] : [...DEFAULT_SEARCH_SCOPES]
}

/**
 * Filter models by search query within the selected scopes
 */
export function filterBySearch(
  models: PricingModel[],
  query: string,
  scopes?: readonly string[]
): PricingModel[] {
  if (!query) return models

  const lowerQuery = query.toLowerCase()
  const fields = parseSearchScopes(scopes).map(
    (scope) => SEARCH_SCOPE_FIELDS[scope]
  )
  return models.filter((m) =>
    fields.some((field) => m[field]?.toLowerCase().includes(lowerQuery))
  )
}

/**
 * Filter models by vendor
 *
 * The vendor scope is the same encoded value the group-vendor chips use, so one
 * selection narrows both the group cards and this list:
 * - empty / FILTER_ALL — every model
 * - `vendor:<name>` — models of that vendor
 * - `collection:<name>` — models of every vendor in that bundle
 *
 * A bare name is also accepted because the URL stores names, not internal
 * encodings. A bare name that matches a configured bundle is resolved as that
 * bundle: 国模 is a bundle, so `vendorName === '国模'` can never match a model and
 * the filter would return nothing. Every entry point — a pasted link, the
 * sidebar, the top chips — therefore goes through the same resolution here
 * instead of each caller deciding what a name means.
 */
export function filterByVendor(
  models: PricingModel[],
  vendor: string,
  collections?: Record<string, string[]>
): PricingModel[] {
  if (!vendor || vendor === FILTER_ALL) return models

  const resolved = fromUrlVendor(vendor, collections ?? {})

  const single = decodeVendorFilter(resolved)
  if (single) return models.filter((m) => m.vendor_name === single)

  if (isCollectionFilter(resolved)) {
    const members = collections?.[resolved.slice('collection:'.length)]
    if (!members || members.length === 0) return models
    return models.filter(
      (m) => m.vendor_name != null && members.includes(m.vendor_name)
    )
  }

  return models
}

/**
 * Filter models by group
 *
 * "All groups" means the groups the square actually offers by default, i.e. the
 * Auto Group Chain. A model only reachable through an off-chain group (free,
 * promotional) would otherwise be quoted a price nobody defaults to, so it is
 * listed only when that group is selected explicitly.
 */
export function filterByGroup(
  models: PricingModel[],
  group: string,
  autoGroups?: readonly string[]
): PricingModel[] {
  if (group !== FILTER_ALL) {
    return models.filter((m) => m.enable_groups?.includes(group))
  }
  if (!autoGroups || autoGroups.length === 0) return models
  return models.filter((m) => getAutoChainGroups(m, autoGroups).length > 0)
}

/** Pricing category of the active configuration, shared by filters and counts. */
export function getModelQuotaType(
  listedModel: PricingModel,
  selectedGroup?: string
): Exclude<QuotaTypeOption, 'all'> | undefined {
  const model = withBasePricing(listedModel, selectedGroup)
  // Task-usage models retain their own category.
  if (model.price_unavailable || hasTaskUsageSchema(model)) {
    return QUOTA_TYPES.TASK
  }

  if (model.billing_mode === 'tiered_expr' && model.billing_expr) {
    const compiled = compileBillingExpression(model.billing_expr)
    if (compiled.status === 'ready') {
      if (!compiled.functions.has('fixed')) return QUOTA_TYPES.TOKEN

      // Only models whose pricing leaves are all fixed count as per-request.
      let hasTokenPricing = false
      visitExpression(compiled.ast, (node) => {
        if (node.kind !== 'call' || node.name !== 'tier') return
        const price = node.args[1]
        if (price.kind !== 'call' || price.name !== 'fixed') {
          hasTokenPricing = true
        }
      })
      return hasTokenPricing ? QUOTA_TYPES.TOKEN : QUOTA_TYPES.REQUEST
    }
  }

  // Preserve legacy classification when the expression cannot be parsed.
  if (model.quota_type === QUOTA_TYPE_VALUES.TOKEN) return QUOTA_TYPES.TOKEN
  if (model.quota_type === QUOTA_TYPE_VALUES.REQUEST) {
    return QUOTA_TYPES.REQUEST
  }
  return undefined
}

/**
 * Filter models by quota type
 */
export function filterByQuotaType(
  models: PricingModel[],
  quotaType: string,
  selectedGroup?: string
): PricingModel[] {
  if (quotaType === QUOTA_TYPES.ALL) return models
  return models.filter(
    (model) => getModelQuotaType(model, selectedGroup) === quotaType
  )
}

/**
 * Filter models by endpoint type
 */
export function filterByEndpointType(
  models: PricingModel[],
  endpointType: string
): PricingModel[] {
  if (endpointType === ENDPOINT_TYPES.ALL) return models
  return models.filter((m) =>
    m.supported_endpoint_types?.includes(endpointType)
  )
}

/**
 * Filter models by modality in the requested direction.
 *
 * `text_in` / `image_out` match one direction only, because "image input"
 * (vision) and "image output" (generation) are different capabilities. A bare
 * legacy value such as `image` keeps meaning "input or output" so bookmarked
 * URLs keep working, and an unparseable value filters nothing rather than
 * emptying the list.
 */
export function filterByModality(
  models: PricingModel[],
  modality: string
): PricingModel[] {
  if (modality === MODEL_MODALITIES.ALL) return models
  const parsed = parseModalityFilter(modality)
  if (!parsed) return models
  return models.filter((m) => {
    if (parsed.direction === 'either') {
      return (
        m.input_modalities?.includes(parsed.modality) ||
        m.output_modalities?.includes(parsed.modality)
      )
    }
    const declared =
      parsed.direction === 'in' ? m.input_modalities : m.output_modalities
    return declared?.includes(parsed.modality)
  })
}

/** 类型页签对应的模型标签。与侧栏标签筛选共用同一份中文词表。 */
const MODEL_KIND_TAGS = {
  [MODEL_KINDS.TEXT]: '文本',
  [MODEL_KINDS.IMAGE]: '图片',
  [MODEL_KINDS.VIDEO]: '视频',
} as const

export function parseModelKind(value: string | undefined): ModelKind {
  const kinds = Object.values(MODEL_KINDS) as string[]
  return value && kinds.includes(value) ? (value as ModelKind) : MODEL_KINDS.ALL
}

/**
 * Filter models by the square's type tab. Classification reads the model's
 * tags, so a model can belong to several tabs (e.g. text + image output).
 * The `other` tab is the complement: models whose tags carry none of the three
 * type words (tools, ASR, safety classifiers…), so every model stays reachable
 * from exactly one of the five tabs.
 */
export function filterByKind(
  models: PricingModel[],
  kind: string | undefined
): PricingModel[] {
  const variant = parseModelKind(kind)
  if (variant === MODEL_KINDS.ALL) return models
  if (variant === MODEL_KINDS.OTHER) {
    const typeTags = new Set(
      Object.values(MODEL_KIND_TAGS).map((tag) => tag.toLowerCase())
    )
    return models.filter((m) => {
      const tags = parseTags(m.tags).map((tag) => tag.toLowerCase())
      return !tags.some((tag) => typeTags.has(tag))
    })
  }
  const wanted = MODEL_KIND_TAGS[variant].toLowerCase()
  return models.filter((m) =>
    parseTags(m.tags).some((tag) => tag.toLowerCase() === wanted)
  )
}

/**
 * Groups that still offer at least one model under the current type tab.
 *
 * A group is shown only when one of its models survives the type filter, so
 * picking 图片 hides the text-only groups instead of offering a chip that would
 * empty the list. Callers also derive their vendor choices from this same
 * filtered set so a vendor without models in the active type is not offered.
 */
export function filterGroupsByKind(
  models: PricingModel[],
  groups: string[],
  kind: string | undefined
): string[] {
  if (parseModelKind(kind) === MODEL_KINDS.ALL) return groups
  const visible = filterByKind(models, kind)
  const offered = new Set<string>()
  for (const model of visible) {
    for (const group of model.enable_groups ?? []) offered.add(group)
  }
  return groups.filter((group) => offered.has(group))
}

/**
 * Vendors that actually have models under the current type tab, per group.
 *
 * The API's group_vendors map describes every vendor a group can ever serve.
 * Under a type tab that is too broad: for example 国模 官Key lists five vendors
 * that are text-only even when the 其它 tab only has DeepSeek tool models.
 * Deriving the vendor set from the visible models keeps vendor chips (and the
 * members shown after expanding a collection) in step with the model list.
 */
export function getGroupVendorsByKind(
  models: PricingModel[],
  groups: string[],
  kind: string | undefined
): Record<string, string[]> {
  const visibleGroups = new Set(filterGroupsByKind(models, groups, kind))
  const vendorsByGroup = new Map<string, Set<string>>()
  for (const model of filterByKind(models, kind)) {
    if (!model.vendor_name) continue
    for (const group of new Set(model.enable_groups ?? [])) {
      if (!visibleGroups.has(group)) continue
      const vendors = vendorsByGroup.get(group) ?? new Set<string>()
      vendors.add(model.vendor_name)
      vendorsByGroup.set(group, vendors)
    }
  }
  const result: Record<string, string[]> = {}
  for (const group of groups) {
    const vendors = vendorsByGroup.get(group)
    if (vendors && vendors.size > 0) {
      result[group] = [...vendors].sort((left, right) =>
        left.localeCompare(right)
      )
    }
  }
  return result
}

type SortPriceKind = 'input' | 'output' | 'request'

const PRICE_SORTS: Partial<
  Record<SortOption, { kind: SortPriceKind; dir: 1 | -1 }>
> = {
  [SORT_OPTIONS.INPUT_PRICE_LOW]: { kind: 'input', dir: 1 },
  [SORT_OPTIONS.INPUT_PRICE_HIGH]: { kind: 'input', dir: -1 },
  [SORT_OPTIONS.OUTPUT_PRICE_LOW]: { kind: 'output', dir: 1 },
  [SORT_OPTIONS.OUTPUT_PRICE_HIGH]: { kind: 'output', dir: -1 },
  [SORT_OPTIONS.REQUEST_PRICE_LOW]: { kind: 'request', dir: 1 },
  [SORT_OPTIONS.REQUEST_PRICE_HIGH]: { kind: 'request', dir: -1 },
}

/**
 * Filter models by grade (D / C / B / A / S / SS / SSS / EX) on the selected
 * dimension
 */
export function filterByRating(
  models: PricingModel[],
  rating: string,
  dimension: ScoreDimension = DEFAULT_SCORE_DIMENSION
): PricingModel[] {
  if (rating === FILTER_ALL) return models
  return models.filter((m) => tierForDimension(m, dimension) === rating)
}

/**
 * USD price shown on the model card: input/output per 1M tokens, request
 * per call (task models use their first usage example). Undefined when the
 * model has no price of that kind.
 */
function getSortPrice(
  listedModel: PricingModel,
  kind: SortPriceKind,
  selectedGroup?: string
): number | undefined {
  const model = withBasePricing(listedModel, selectedGroup)
  if (model.price_unavailable) return undefined
  const allGroups = !selectedGroup || selectedGroup === FILTER_ALL
  const useProviderGroups = allGroups && hasProviderGroups(model)
  // Provider summaries already include each provider's ratio. A selected
  // group has the same multiplier for all models, so keep its base ordering.
  const ratio =
    allGroups && !useProviderGroups ? getDisplayGroupRatio(model) : 1
  const options = { tokenUnit: 'M' as const, useProviderGroups }
  if (kind === 'request') {
    const example = getCardExamplePrice(model, options)
    if (example) return example.total * ratio
  }
  const summary = getDynamicPricingSummary(model, options)
  if (summary) {
    const field = kind === 'input' ? 'inputPrice' : 'outputPrice'
    const price = summary.entries.find((entry) =>
      kind === 'request'
        ? entry.field === 'fixedPrice' || entry.field === 'modelPrice'
        : entry.field === field && entry.unit === 'token'
    )
    return price && price.value * ratio
  }
  if (kind === 'request') {
    if (isTokenBasedModel(model) || model.model_price === undefined) {
      return undefined
    }
    return model.model_price * ratio
  }
  if (!isTokenBasedModel(model) || isUnconfiguredTaskUsageModel(model)) {
    return undefined
  }
  return calculateTokenPrice(model, kind, ratio)
}

/**
 * 按模型名比较。分数或价格相等时，后端返回顺序不可依赖，必须有确定的次序。
 */
function compareModelNames(a: PricingModel, b: PricingModel): number {
  return (a.model_name || '').localeCompare(b.model_name || '')
}

/**
 * Orders models for the usage sorts of the model square: most used first,
 * equal usage in plain string order like the server's list, and models
 * without usage by name like the rest of the square.
 */
export function compareModelUsage(
  a: { name: string; usage: number },
  b: { name: string; usage: number }
): number {
  if (a.usage !== b.usage) return b.usage - a.usage
  if (a.usage === 0) return a.name.localeCompare(b.name)
  if (a.name === b.name) return 0
  return a.name < b.name ? -1 : 1
}

/** 分数排序选项。 */
export interface ScoreSortOptions {
  /**
   * 当前维度缺分时是否按另一维度的分数接续，默认开启。
   * 关闭后缺分模型退回按名称排序（原有行为）。
   */
  allowScoreFallback?: boolean
  /** Group whose prices determine price ordering; undefined/all uses provider groups. */
  selectedGroup?: string
}

/**
 * 分数从高到低的比较键：有当前维度分的模型排最前（低分也优先于缺分），
 * 缺分模型开启回退时按另一维度分接续，两者都没有分则维持名称顺序。
 * 返回负数表示 a 应排在 b 前。
 */
function compareByScore(
  a: PricingModel,
  b: PricingModel,
  dimension: ScoreDimension,
  allowScoreFallback = true
): number {
  const scoreA = scoreForDimension(a, dimension)
  const scoreB = scoreForDimension(b, dimension)
  const hasA = scoreA > 0
  const hasB = scoreB > 0
  if (hasA !== hasB) return hasA ? -1 : 1
  if (hasA) return scoreA === scoreB ? compareModelNames(a, b) : scoreB - scoreA
  if (!allowScoreFallback) return compareModelNames(a, b)

  // 当前维度都缺分：按另一维度的分数接续，另一维度也缺分的排在后面。
  const fallback = fallbackScoreDimension(dimension)
  const fallbackA = scoreForDimension(a, fallback)
  const fallbackB = scoreForDimension(b, fallback)
  const hasFallbackA = fallbackA > 0
  const hasFallbackB = fallbackB > 0
  if (hasFallbackA !== hasFallbackB) return hasFallbackA ? -1 : 1
  if (hasFallbackA && fallbackA !== fallbackB) return fallbackB - fallbackA
  return compareModelNames(a, b)
}

/**
 * Sort models by specified option. Score sorting uses the selected dimension,
 * and unrated models are placed last; with `allowScoreFallback` (default on)
 * models missing the selected dimension are ordered by the other dimension's
 * score before falling back to the model name. Ties always fall back to the
 * model name so equal keys keep a deterministic order.
 */
export function sortModels(
  models: PricingModel[],
  sortBy: string,
  dimension: ScoreDimension = DEFAULT_SCORE_DIMENSION,
  modelOrder?: ModelOrder,
  options?: ScoreSortOptions
): PricingModel[] {
  const sorted = [...models]

  const priceSort = PRICE_SORTS[sortBy as SortOption]
  if (priceSort) {
    // Extracting the price parses the billing expression, so compute once
    const price = new Map(
      sorted.map((m) => [
        m,
        getSortPrice(m, priceSort.kind, options?.selectedGroup),
      ])
    )
    // Models without this kind of price stay last in both directions
    sorted.sort((a, b) => {
      const priceA = price.get(a)
      const priceB = price.get(b)
      if (priceA === undefined || priceB === undefined) {
        return Number(priceA === undefined) - Number(priceB === undefined)
      }
      return priceSort.dir * (priceA - priceB) || compareModelNames(a, b)
    })
    return sorted
  }

  if (MODEL_ORDER_SORTS.has(sortBy)) {
    // Models missing from the order follow it by name
    const order = modelOrder?.[sortBy as keyof ModelOrder] ?? []
    const rank = new Map(order.map((name, index) => [name, index]))
    sorted.sort(
      (a, b) =>
        (rank.get(a.model_name) ?? order.length) -
          (rank.get(b.model_name) ?? order.length) || compareModelNames(a, b)
    )
    return sorted
  }

  switch (sortBy) {
    case SORT_OPTIONS.NAME:
      sorted.sort(compareModelNames)
      break
    case SORT_OPTIONS.CONTEXT_HIGH:
    case SORT_OPTIONS.CONTEXT_LOW: {
      const direction = sortBy === SORT_OPTIONS.CONTEXT_HIGH ? -1 : 1
      // Models with no configured window sink to the bottom in both directions:
      // "unknown" is not the same as "smallest".
      sorted.sort((a, b) => {
        const contextA = a.context_length ?? 0
        const contextB = b.context_length ?? 0
        if (contextA === 0 || contextB === 0) {
          return Number(contextA === 0) - Number(contextB === 0)
        }
        return direction * (contextA - contextB) || compareModelNames(a, b)
      })
      break
    }
    case SORT_OPTIONS.SCORE_HIGH:
      sorted.sort((a, b) =>
        compareByScore(a, b, dimension, options?.allowScoreFallback ?? true)
      )
      break
  }

  return sorted
}

/**
 * Apply all filters and sorting to models
 */
export function filterAndSortModels(
  models: PricingModel[],
  filters: {
    search: string
    searchScopes?: readonly string[]
    vendor: string
    group: string
    quotaType: string
    endpointType: string
    modality: string
    /** Type tab; omitted or `all` means every model. */
    kind?: string
    tag: string
    rating: string
    sortBy: string
    dimension?: ScoreDimension
    /** 当前维度缺分时是否按另一维度分接续；默认开启。 */
    allowScoreFallback?: boolean
    /** Auto Group Chain; scopes what "all groups" means. */
    autoGroups?: readonly string[]
    /** Named vendor bundles; lets a collection value filter by its members */
    vendorCollections?: Record<string, string[]>
    /** Server-side recommended order and usage ranking */
    modelOrder?: ModelOrder
  }
): PricingModel[] {
  const dimension = filters.dimension ?? DEFAULT_SCORE_DIMENSION
  let result = filterBySearch(models, filters.search, filters.searchScopes)
  result = filterByVendor(result, filters.vendor, filters.vendorCollections)
  result = filterByGroup(result, filters.group, filters.autoGroups)
  result = filterByQuotaType(result, filters.quotaType, filters.group)
  result = filterByEndpointType(result, filters.endpointType)
  result = filterByModality(result, filters.modality)
  result = filterByKind(result, filters.kind)
  result = filterByTag(result, filters.tag)
  result = filterByRating(result, filters.rating, dimension)
  result = sortModels(result, filters.sortBy, dimension, filters.modelOrder, {
    allowScoreFallback: filters.allowScoreFallback,
    selectedGroup: filters.group,
  })

  return result
}

/**
 * Parse tags from comma-separated string
 */
export function parseTags(tagsString?: string): string[] {
  if (!tagsString) return []
  return tagsString
    .split(/[,;|\s]+/)
    .map((t) => t.trim())
    .filter(Boolean)
}

/**
 * Extract all unique tags from models
 */
export function extractAllTags(models: PricingModel[]): string[] {
  const tagSet = new Set<string>()

  models.forEach((model) => {
    if (model.tags) {
      const tags = parseTags(model.tags)
      tags.forEach((tag) => {
        tagSet.add(tag.toLowerCase())
      })
    }
  })

  return [...tagSet].sort((a, b) => a.localeCompare(b))
}

/**
 * Filter models by tag
 */
export function filterByTag(
  models: PricingModel[],
  tag: string
): PricingModel[] {
  if (tag === FILTER_ALL) return models

  const tagLower = tag.toLowerCase()
  return models.filter((m) => {
    if (!m.tags) return false
    const modelTags = parseTags(m.tags).map((t) => t.toLowerCase())
    return modelTags.includes(tagLower)
  })
}
