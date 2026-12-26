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
import { useNavigate, useSearch } from '@tanstack/react-router'
import { useMemo, useCallback, useEffect, useRef, useState } from 'react'

import { useDebounce } from '@/hooks/use-debounce'

import {
  FILTER_ALL,
  SORT_OPTIONS,
  QUOTA_TYPES,
  ENDPOINT_TYPES,
  MODEL_KINDS,
  MODEL_MODALITIES,
  DEFAULT_TOKEN_UNIT,
  VIEW_MODES,
  type ViewMode,
  type SortOption,
} from '../constants'
import {
  collapseEffortVariants,
  hiddenEffortVariantNames,
} from '../lib/effort-variants'
import {
  filterAndSortModels,
  filterByKind,
  extractAllTags,
  parseModelKind,
  parseSearchScopes,
} from '../lib/filters'
import {
  DEFAULT_SCORE_DIMENSION,
  getScoreDimensionsForKind,
  isScoreDimension,
  resolveScoreDimension,
  supportsScoreFallback,
  type ScoreDimension,
} from '../lib/scores'
import type { ModelOrder, PricingModel, TokenUnit } from '../types'

type FilterState = {
  search?: string
  searchScope?: string
  sort?: string
  vendor?: string
  group?: string
  quotaType?: string
  endpointType?: string
  modality?: string
  kind?: string
  variants?: boolean
  tag?: string
  rating?: string
  dimension?: string
  tokenUnit?: TokenUnit
  view?: ViewMode
  rechargePrice?: boolean
}

function normalizeViewMode(value: unknown): ViewMode {
  if (value === VIEW_MODES.TABLE) {
    return VIEW_MODES.TABLE
  }
  return VIEW_MODES.CARD
}

// 服务端返回的默认排序可能来自旧配置，只接受本地已知的排序项。
function isSortOption(value: unknown): value is SortOption {
  return (
    typeof value === 'string' &&
    (Object.values(SORT_OPTIONS) as string[]).includes(value)
  )
}

/** Shallow equality for two filter snapshots, ignoring undefined keys. */
function isSameFilterState(left: FilterState, right: FilterState): boolean {
  const keys = new Set([...Object.keys(left), ...Object.keys(right)])
  for (const key of keys) {
    const a = (left as Record<string, unknown>)[key]
    const b = (right as Record<string, unknown>)[key]
    if (a !== b) return false
  }
  return true
}

export function useFilters(
  models: PricingModel[],
  defaults?: { sort?: string; dimension?: ScoreDimension },
  /** Auto Group Chain: defines what "all groups" means for listing and pricing. */
  autoGroups?: readonly string[],
  /** Server-side recommended order and usage ranking. */
  modelOrder?: ModelOrder,
  /** Named vendor bundles; lets a collection value in `vendor` filter by members. */
  vendorCollections?: Record<string, string[]>
) {
  const search = useSearch({ from: '/pricing/' })
  const navigate = useNavigate()
  const [filterState, setFilterState] = useState<FilterState>(() => ({
    search: search.search,
    searchScope: search.searchScope,
    sort: search.sort,
    vendor: search.vendor,
    group: search.group,
    quotaType: search.quotaType,
    endpointType: search.endpointType,
    modality: search.modality,
    kind: search.kind,
    variants: search.variants,
    tag: search.tag,
    rating: search.rating,
    dimension: search.dimension,
    tokenUnit: search.tokenUnit,
    view: search.view,
    rechargePrice: search.rechargePrice,
  }))
  // The URL is written from event handlers. Keeping the latest snapshot in a
  // ref lets two filters set in one gesture (vendor + group reset) build on
  // each other, without calling navigate from inside a state updater.
  const filterStateRef = useRef(filterState)
  useEffect(() => {
    filterStateRef.current = filterState
  }, [filterState])

  // Back/forward and pasted links change the URL without going through
  // updateFilters, so the local state follows the route. Only keys the route
  // actually carries are read; an absent one means "not filtering". The update
  // is skipped when nothing differs, so the navigate() inside updateFilters
  // cannot bounce the state back through this effect.
  useEffect(() => {
    const fromRoute: FilterState = {
      search: search.search,
      searchScope: search.searchScope,
      sort: search.sort,
      vendor: search.vendor,
      group: search.group,
      quotaType: search.quotaType,
      endpointType: search.endpointType,
      modality: search.modality,
      kind: search.kind,
      variants: search.variants,
      tag: search.tag,
      rating: search.rating,
      dimension: search.dimension,
      tokenUnit: search.tokenUnit,
      view: search.view,
      rechargePrice: search.rechargePrice,
    }
    setFilterState((previous) =>
      isSameFilterState(previous, fromRoute) ? previous : fromRoute
    )
  }, [search])

  const searchInput = filterState.search || ''
  const debouncedSearchInput = useDebounce(searchInput, 200)
  const searchScopes = useMemo(
    () => parseSearchScopes(filterState.searchScope),
    [filterState.searchScope]
  )
  // URL 参数优先，其次是运营配置的默认排序，最后才是服务端给的推荐顺序。
  const requestedSortBy =
    filterState.sort ||
    (isSortOption(defaults?.sort) ? defaults.sort : SORT_OPTIONS.RECOMMENDED)
  const vendorFilter = filterState.vendor || FILTER_ALL
  const groupFilter = filterState.group || FILTER_ALL
  const quotaTypeFilter = filterState.quotaType || QUOTA_TYPES.ALL
  const endpointTypeFilter = filterState.endpointType || ENDPOINT_TYPES.ALL
  const modalityFilter = filterState.modality || MODEL_MODALITIES.ALL
  const kindFilter = parseModelKind(filterState.kind)
  const scoreDimensions = getScoreDimensionsForKind(kindFilter)
  // 其他类型没有可用的评分维度，分数排序只是按名称排列；改成显式的推荐顺序，
  // 避免工具栏还显示一个实际不起作用的“按分数”。
  const sortBy =
    scoreDimensions.length === 0 && requestedSortBy === SORT_OPTIONS.SCORE_HIGH
      ? SORT_OPTIONS.RECOMMENDED
      : requestedSortBy
  // 思维强度变体（-high/-low/-max…）默认收起：一个模型只占一张卡片、一次计数。
  const showVariants = filterState.variants === true
  const tagFilter = filterState.tag || FILTER_ALL
  const configuredDimension = isScoreDimension(defaults?.dimension)
    ? defaults.dimension
    : DEFAULT_SCORE_DIMENSION
  const scoreDimension = resolveScoreDimension(
    scoreDimensions,
    filterState.dimension,
    configuredDimension
  )
  const ratingFilter = filterState.rating || FILTER_ALL
  const tokenUnit: TokenUnit =
    filterState.tokenUnit === 'K' ? 'K' : DEFAULT_TOKEN_UNIT
  const viewMode = normalizeViewMode(filterState.view)
  const showRechargePrice = filterState.rechargePrice === true
  // 分数排序缺分时是否回退到另一维度。纯展示偏好，像原价开关一样只留在页面
  // 状态里，不写进 URL；默认开启。
  const [scoreFallback, setScoreFallback] = useState(true)

  // Every filter is mirrored into the URL, so a refresh keeps the view and the
  // address bar is a shareable link to exactly this selection. `replace` keeps
  // the browser history clean: filters are a view of one page, not a sequence of
  // pages to go back through.
  const updateFilters = useCallback(
    (updates: Record<string, unknown>) => {
      const next: Record<string, unknown> = {
        ...filterStateRef.current,
        ...updates,
      }
      for (const key of Object.keys(next)) {
        if (next[key] === undefined || next[key] === null) {
          delete next[key]
        }
      }
      const normalized = next as FilterState
      filterStateRef.current = normalized
      setFilterState(normalized)
      // The address bar keeps the same keys the route schema validates, with
      // defaults omitted so a clean view stays a clean URL.
      void navigate({
        to: '/pricing',
        // 筛选只是当前页面的视图状态，不是一次跳转：保持滚动位置，否则手机
        // 上每点一次筛选都会被弹回顶部，选完还要重新滚回原来的模型。
        resetScroll: false,
        search: {
          search: normalized.search,
          searchScope: normalized.searchScope,
          sort: normalized.sort,
          vendor:
            normalized.vendor === FILTER_ALL ? undefined : normalized.vendor,
          group: normalized.group === FILTER_ALL ? undefined : normalized.group,
          quotaType:
            normalized.quotaType === QUOTA_TYPES.ALL
              ? undefined
              : normalized.quotaType,
          endpointType:
            normalized.endpointType === ENDPOINT_TYPES.ALL
              ? undefined
              : normalized.endpointType,
          modality:
            normalized.modality === MODEL_MODALITIES.ALL
              ? undefined
              : normalized.modality,
          kind: (normalized.kind === MODEL_KINDS.ALL
            ? undefined
            : normalized.kind) as
            | 'all'
            | 'text'
            | 'image'
            | 'video'
            | 'other'
            | undefined,
          variants: normalized.variants || undefined,
          tag: normalized.tag === FILTER_ALL ? undefined : normalized.tag,
          rating:
            normalized.rating === FILTER_ALL ? undefined : normalized.rating,
          dimension: normalized.dimension as ScoreDimension | undefined,
          tokenUnit: normalized.tokenUnit,
          view: normalized.view,
          rechargePrice: normalized.rechargePrice || undefined,
        },
        replace: true,
      })
    },
    [navigate]
  )

  const setSearchInput = useCallback(
    (v: string) => updateFilters({ search: v || undefined }),
    [updateFilters]
  )
  const setSearchScopes = useCallback(
    // 用户显式选择的范围必须落库，即使与默认值相同；配置默认值只在 URL 缺参时生效。
    (v: string[]) =>
      updateFilters({ searchScope: parseSearchScopes(v).join(',') }),
    [updateFilters]
  )
  const setSortBy = useCallback(
    // 同上：选择“推荐顺序”或“按名称排序”都要写入，否则会回落到运营配置的默认排序。
    (v: string) => updateFilters({ sort: v }),
    [updateFilters]
  )
  const setVendorFilter = useCallback(
    (v: string) => updateFilters({ vendor: v === FILTER_ALL ? undefined : v }),
    [updateFilters]
  )
  const setGroupFilter = useCallback(
    (v: string) => updateFilters({ group: v === FILTER_ALL ? undefined : v }),
    [updateFilters]
  )
  const setQuotaTypeFilter = useCallback(
    (v: string) =>
      updateFilters({ quotaType: v === QUOTA_TYPES.ALL ? undefined : v }),
    [updateFilters]
  )
  const setEndpointTypeFilter = useCallback(
    (v: string) =>
      updateFilters({
        endpointType: v === ENDPOINT_TYPES.ALL ? undefined : v,
      }),
    [updateFilters]
  )
  const setModalityFilter = useCallback(
    // 与 vendor/tag 同样的哨兵纪律：'all' 不是值，映射回 undefined。
    (v: string) =>
      updateFilters({ modality: v === MODEL_MODALITIES.ALL ? undefined : v }),
    [updateFilters]
  )
  const setKindFilter = useCallback(
    (v: string) => {
      const kind = parseModelKind(v)
      const nextScoreDimensions = getScoreDimensionsForKind(kind)
      // Vendor and group choices belong to the previous type: carrying them
      // across would hide every model in the new tab without the user seeing
      // an active filter on a now-hidden chip.
      updateFilters({
        kind: kind === MODEL_KINDS.ALL ? undefined : kind,
        vendor: undefined,
        group: undefined,
        // A dimension that belongs to another type is not a choice for this
        // tab: drop it and let resolveScoreDimension pick the tab's default.
        dimension:
          isScoreDimension(filterState.dimension) &&
          nextScoreDimensions.includes(filterState.dimension)
            ? filterState.dimension
            : undefined,
        // Elo has no letter grades, and a stale grade must never empty a
        // newly selected type.
        rating: undefined,
        // The "other" tab has no scoring dimension, so its score sort would
        // only look like name order. Let the normal recommended order apply.
        sort:
          nextScoreDimensions.length === 0 &&
          filterState.sort === SORT_OPTIONS.SCORE_HIGH
            ? undefined
            : filterState.sort,
      })
    },
    [updateFilters, filterState.dimension, filterState.sort]
  )
  const setShowVariants = useCallback(
    (value: boolean) => {
      updateFilters({ variants: value || undefined })
    },
    [updateFilters]
  )
  const setTagFilter = useCallback(
    (v: string) => updateFilters({ tag: v === FILTER_ALL ? undefined : v }),
    [updateFilters]
  )
  const setRatingFilter = useCallback(
    (v: string) => updateFilters({ rating: v === FILTER_ALL ? undefined : v }),
    [updateFilters]
  )
  const setScoreDimension = useCallback(
    (v: ScoreDimension) =>
      updateFilters({
        // 显式选择必须写入，即使与运营配置的默认维度相同。
        dimension: v,
        // 档位筛选按维度生效，换维度后旧的档位选择不再适用。
        rating: undefined,
      }),
    [updateFilters]
  )
  const setTokenUnit = useCallback(
    (v: TokenUnit) =>
      updateFilters({ tokenUnit: v === DEFAULT_TOKEN_UNIT ? undefined : v }),
    [updateFilters]
  )
  const setViewMode = useCallback(
    (v: ViewMode) =>
      updateFilters({ view: v === VIEW_MODES.CARD ? undefined : v }),
    [updateFilters]
  )
  const setShowRechargePrice = useCallback(
    (v: boolean) => updateFilters({ rechargePrice: v || undefined }),
    [updateFilters]
  )

  const availableTags = useMemo(() => {
    if (!models || models.length === 0) return []
    return extractAllTags(models)
  }, [models])

  // 折叠与类型页签只作用于广场的列表与计数。开关关闭时搜索也不放宽：
  // 本来就是要「一个模型一张卡片」，想按 `-high` 这类后缀定位具体变体，
  // 先打开开关。厂商、分组等计数也只反映当前分类下的模型。
  const countedModels = useMemo(
    () =>
      filterByKind(
        collapseEffortVariants(models ?? [], showVariants),
        kindFilter
      ),
    [models, showVariants, kindFilter]
  )
  const variantCount = useMemo(
    () => hiddenEffortVariantNames(models ?? []).size,
    [models]
  )

  const filteredModels = useMemo(() => {
    if (!models || models.length === 0) return []

    const visible = showVariants ? models : countedModels

    return filterAndSortModels(visible, {
      search: debouncedSearchInput,
      searchScopes,
      vendor: vendorFilter,
      vendorCollections,
      group: groupFilter,
      quotaType: quotaTypeFilter,
      endpointType: endpointTypeFilter,
      modality: modalityFilter,
      kind: kindFilter,
      tag: tagFilter,
      rating: ratingFilter,
      sortBy,
      dimension: scoreDimension,
      allowScoreFallback:
        supportsScoreFallback(scoreDimension) && scoreFallback,
      autoGroups,
      modelOrder,
    })
  }, [
    models,
    countedModels,
    showVariants,
    modelOrder,
    debouncedSearchInput,
    searchScopes,
    vendorFilter,
    groupFilter,
    quotaTypeFilter,
    endpointTypeFilter,
    modalityFilter,
    kindFilter,
    tagFilter,
    ratingFilter,
    sortBy,
    scoreDimension,
    scoreFallback,
    autoGroups,
    vendorCollections,
  ])

  const hasActiveFilters = useMemo(
    () =>
      vendorFilter !== FILTER_ALL ||
      groupFilter !== FILTER_ALL ||
      quotaTypeFilter !== QUOTA_TYPES.ALL ||
      endpointTypeFilter !== ENDPOINT_TYPES.ALL ||
      modalityFilter !== MODEL_MODALITIES.ALL ||
      tagFilter !== FILTER_ALL ||
      ratingFilter !== FILTER_ALL,
    [
      vendorFilter,
      groupFilter,
      quotaTypeFilter,
      endpointTypeFilter,
      modalityFilter,
      tagFilter,
      ratingFilter,
    ]
  )

  const activeFilterCount = useMemo(
    () =>
      (vendorFilter !== FILTER_ALL ? 1 : 0) +
      (groupFilter !== FILTER_ALL ? 1 : 0) +
      (quotaTypeFilter !== QUOTA_TYPES.ALL ? 1 : 0) +
      (endpointTypeFilter !== ENDPOINT_TYPES.ALL ? 1 : 0) +
      (modalityFilter !== MODEL_MODALITIES.ALL ? 1 : 0) +
      (tagFilter !== FILTER_ALL ? 1 : 0) +
      (ratingFilter !== FILTER_ALL ? 1 : 0),
    [
      vendorFilter,
      groupFilter,
      quotaTypeFilter,
      endpointTypeFilter,
      modalityFilter,
      tagFilter,
      ratingFilter,
    ]
  )

  const clearFilters = useCallback(() => {
    updateFilters({
      vendor: undefined,
      group: undefined,
      quotaType: undefined,
      endpointType: undefined,
      modality: undefined,
      tag: undefined,
      rating: undefined,
    })
  }, [updateFilters])

  const clearSearch = useCallback(() => {
    updateFilters({ search: undefined })
  }, [updateFilters])

  return {
    searchInput,
    searchScopes,
    sortBy,
    vendorFilter,
    groupFilter,
    quotaTypeFilter,
    endpointTypeFilter,
    modalityFilter,
    kindFilter,
    showVariants,
    tagFilter,
    ratingFilter,
    scoreDimension,
    scoreDimensions,
    scoreFallback,
    tokenUnit,
    viewMode,
    showRechargePrice,
    setSearchInput,
    setSearchScopes,
    setSortBy,
    setVendorFilter,
    setGroupFilter,
    setQuotaTypeFilter,
    setEndpointTypeFilter,
    setModalityFilter,
    setKindFilter,
    setShowVariants,
    setTagFilter,
    setRatingFilter,
    setScoreDimension,
    setScoreFallback,
    setTokenUnit,
    setViewMode,
    setShowRechargePrice,
    filteredModels,
    countedModels,
    variantCount,
    hasActiveFilters,
    activeFilterCount,
    availableTags,
    clearFilters,
    clearSearch,
  }
}
