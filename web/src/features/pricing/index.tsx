import { AlertTriangle } from 'lucide-react'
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
import { lazy, Suspense, useCallback, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { ErrorState } from '@/components/error-state'
import { PublicLayout } from '@/components/layout'
import { LoadingState } from '@/components/loading-state'
import { PageTransition } from '@/components/page-transition'
import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
} from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { fromUrlVendor, toUrlVendor } from '@/lib/group-vendor-filter'
import { getServerErrorMessage } from '@/lib/server-error-message'

import { EmptyState } from './components/empty-state'
import { GroupCardStrip } from './components/group-card-strip'
import { LoadingSkeleton } from './components/loading-skeleton'
import { ModelCardGrid } from './components/model-card-grid'
import { ModelKindTabs } from './components/model-kind-tabs'
import { PricingSidebar } from './components/pricing-sidebar'
import { PricingTable } from './components/pricing-table'
import { PricingToolbar } from './components/pricing-toolbar'
import { SearchBar } from './components/search-bar'
import { EXCLUDED_GROUPS, FILTER_ALL, VIEW_MODES } from './constants'
import {
  useCharacterMap,
  useFilters,
  useOriginalPriceContext,
  useOriginalPriceToggle,
  usePricingData,
} from './hooks'
import { filterGroupsByKind, getGroupVendorsByKind } from './lib/filters'
import { sortGroups, type GroupSortMode } from './lib/group-sort'

const ModelDetailsDrawer = lazy(() =>
  import('./components/model-details').then((module) => ({
    default: module.ModelDetailsDrawer,
  }))
)

function ModelDetailsDrawerFallback() {
  const { t } = useTranslation()
  return (
    <div
      className='bg-background fixed inset-y-0 right-0 z-50 w-full max-w-2xl border-l shadow-xl'
      aria-busy='true'
    >
      <LoadingState className='h-full' message={t('Loading...')} />
    </div>
  )
}

export function Pricing() {
  const { t } = useTranslation()
  const [selectedModelName, setSelectedModelName] = useState<string | null>(
    null
  )
  // 分组排序同时作用于左栏筛选与模型详情，两处共用同一个状态。
  const [groupSort, setGroupSort] = useState<GroupSortMode>('auto')

  const {
    models,
    vendors,
    groupRatio,
    groupForcedPrice,
    usableGroup,
    groupMeta,
    vendorCollections,
    vendorIcons,
    endpointMap,
    autoGroups,
    autoGroupChain,
    defaults,
    filterDefaults,
    originalPriceSettings,
    modelOrder,
    isLoading,
    isError,
    isFetching,
    hasData,
    error,
    refetch,
    priceRate,
    usdExchangeRate,
  } = usePricingData()

  const {
    searchInput,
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
    searchScopes,
    tokenUnit,
    viewMode,
    showRechargePrice,
    setSearchInput,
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
    setSearchScopes,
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
  } = useFilters(
    models || [],
    defaults,
    autoGroupChain,
    modelOrder,
    vendorCollections
  )

  const originalPriceEnabled = originalPriceSettings?.enabled === true
  const [showOriginalPrice, setShowOriginalPrice] = useOriginalPriceToggle(
    originalPriceSettings?.show_by_default === true
  )
  // 原价与折扣只在后台开启且访客打开开关时计算；作用域跟随工具栏选中的分组。
  const originalPriceContext = useOriginalPriceContext({
    settings: originalPriceSettings,
    visible: showOriginalPrice,
    usdExchangeRate,
    showRechargePrice,
    priceRate,
    groupRatio,
    groupForcedPrice,
    selectedGroup: groupFilter,
    autoGroups: autoGroupChain,
  })

  // 角色 model_name 为前缀（如 deepseek），匹配该前缀下所有模型；多个角色覆盖同一模型时取最长前缀。
  const characterMap = useCharacterMap(models ?? [])

  const handleModelClick = useCallback((modelName: string) => {
    setSelectedModelName(modelName)
  }, [])

  const selectedModel = useMemo(
    () =>
      selectedModelName
        ? (models || []).find(
            (model) => model.model_name === selectedModelName
          ) || null
        : null,
    [models, selectedModelName]
  )

  const availableGroups = useMemo(
    () =>
      Object.keys(usableGroup || {}).filter(
        (g) => !EXCLUDED_GROUPS.includes(g)
      ),
    [usableGroup]
  )

  // Group cards carry the administrator's description, so they show the same
  // wording the API-key picker uses instead of a bare group name.
  // `/api/pricing` exposes usable_group as { group: description }, so the
  // description is the value itself.
  const groupDescriptions = useMemo(() => {
    const descriptions: Record<string, string> = {}
    for (const [group, description] of Object.entries(usableGroup || {})) {
      const text = typeof description === 'string' ? description.trim() : ''
      if (text) descriptions[group] = text
    }
    return descriptions
  }, [usableGroup])

  // Type tabs also narrow the group selectors: a group with no model of the
  // chosen type would be a chip that empties the list when clicked. Vendor
  // selectors follow the same scope, so a provider without models in this
  // category is not offered as a dead filter.
  const kindGroups = useMemo(
    () => filterGroupsByKind(models || [], availableGroups, kindFilter),
    [models, availableGroups, kindFilter]
  )
  const orderedGroups = useMemo(
    () =>
      sortGroups(kindGroups, groupSort, {
        autoGroups,
        groupRatios: groupRatio,
      }),
    [kindGroups, groupSort, autoGroups, groupRatio]
  )
  const kindGroupVendors = useMemo(
    () => getGroupVendorsByKind(models || [], availableGroups, kindFilter),
    [models, availableGroups, kindFilter]
  )

  // 侧栏折叠配置来自后台。开关关闭或数量非正时不折叠，退回「一次显示全部」。
  const filterCollapse = useMemo(
    () => ({
      enabled: filterDefaults?.collapsible === true,
      visibleOptions: filterDefaults?.visible_options ?? 0,
    }),
    [filterDefaults]
  )

  const handleClearAll = useCallback(() => {
    clearFilters()
    clearSearch()
  }, [clearFilters, clearSearch])

  // The vendor scope lives in the URL as a bare name (`vendor=Gemini` or
  // `vendor=国模`); the components work with an encoded value so a vendor and a
  // bundle never collide in one state slot. `fromUrlVendor` disambiguates using
  // the configured bundle list.
  const groupVendorScope = useMemo(
    () => fromUrlVendor(vendorFilter, vendorCollections),
    [vendorFilter, vendorCollections]
  )

  // The group-vendor chips also scope the model list: picking one vendor is the
  // same intent as the sidebar's vendor filter, and leaving the two disagreeing
  // would show groups whose models the list has already excluded.
  //
  // The group selection is reset in the same step. A group belongs to one
  // vendor, so carrying the previous group across a vendor switch would filter
  // the list to a group that serves none of the new vendor's models, and the
  // page would look inexplicably empty.
  const handleGroupVendorScopeChange = useCallback(
    (value: string) => {
      setVendorFilter(toUrlVendor(value) ?? FILTER_ALL)
      setGroupFilter(FILTER_ALL)
    },
    [setGroupFilter, setVendorFilter]
  )

  const renderPricingContent = () => {
    if (filteredModels.length === 0) {
      return (
        <EmptyState
          searchQuery={searchInput}
          hasActiveFilters={hasActiveFilters}
          onClearFilters={handleClearAll}
        />
      )
    }

    if (viewMode === VIEW_MODES.CARD) {
      return (
        <ModelCardGrid
          models={filteredModels}
          onModelClick={handleModelClick}
          priceRate={priceRate}
          usdExchangeRate={usdExchangeRate}
          tokenUnit={tokenUnit}
          showRechargePrice={showRechargePrice}
          selectedGroup={groupFilter}
          groupForcedPrice={groupForcedPrice}
          characterMap={characterMap}
          dimension={scoreDimension}
          originalPrice={originalPriceContext}
        />
      )
    }

    return (
      <PricingTable
        models={filteredModels}
        priceRate={priceRate}
        usdExchangeRate={usdExchangeRate}
        tokenUnit={tokenUnit}
        showRechargePrice={showRechargePrice}
        selectedGroup={groupFilter}
        groupForcedPrice={groupForcedPrice}
        originalPrice={originalPriceContext}
        onModelClick={handleModelClick}
      />
    )
  }

  if (isLoading) {
    return (
      <PublicLayout showMainContainer={false}>
        <div className='mx-auto w-full max-w-[1800px] px-3 pt-16 pb-8 sm:px-6 sm:pt-20 sm:pb-10 xl:px-8'>
          <LoadingSkeleton viewMode={viewMode} />
        </div>
      </PublicLayout>
    )
  }

  if (isError && !hasData) {
    return (
      <PublicLayout showMainContainer={false}>
        <div className='mx-auto flex min-h-[60vh] w-full max-w-[1800px] items-center justify-center px-3 pt-16 pb-8 sm:px-6 sm:pt-20 sm:pb-10 xl:px-8'>
          <ErrorState
            className='w-full max-w-2xl'
            title={t('Failed to load model pricing')}
            description={getServerErrorMessage(
              error,
              t('Failed to load model pricing')
            )}
            onRetry={
              isFetching
                ? undefined
                : () => {
                    void refetch()
                  }
            }
          />
        </div>
      </PublicLayout>
    )
  }

  return (
    <PublicLayout showMainContainer={false}>
      <div className='relative'>
        <div
          aria-hidden
          className='pointer-events-none absolute inset-x-0 top-0 h-[600px] opacity-20 dark:opacity-[0.10]'
          style={{
            background: [
              'radial-gradient(ellipse 60% 50% at 20% 20%, oklch(0.72 0.18 250 / 80%) 0%, transparent 70%)',
              'radial-gradient(ellipse 50% 40% at 80% 15%, oklch(0.65 0.15 200 / 60%) 0%, transparent 70%)',
              'radial-gradient(ellipse 40% 35% at 50% 70%, oklch(0.70 0.12 280 / 40%) 0%, transparent 70%)',
            ].join(', '),
            maskImage:
              'linear-gradient(to bottom, black 40%, transparent 100%)',
            WebkitMaskImage:
              'linear-gradient(to bottom, black 40%, transparent 100%)',
          }}
        />
        <PageTransition className='relative mx-auto w-full max-w-[1800px] px-3 pt-14 pb-8 sm:px-6 sm:pt-20 sm:pb-10 xl:px-8'>
          {/* Phones pay for the whole header before reaching a single model, so
              the copy tightens up sharply below sm and the description, which a
              returning user does not need, is dropped there entirely. */}
          <header className='mx-auto mb-4 max-w-3xl pt-3 text-center sm:mb-10 sm:pt-10'>
            <h1 className='text-[clamp(1.75rem,5.5vw,3.5rem)] leading-[1.15] font-bold tracking-tight'>
              {t('Model Square')}
            </h1>
            <p className='text-muted-foreground/80 mt-2 text-sm sm:mt-4 sm:text-base'>
              {t('This site currently has {{count}} models enabled', {
                count: models?.length || 0,
              })}
            </p>
            <p className='text-muted-foreground/60 mx-auto mt-2 hidden max-w-2xl text-xs leading-relaxed sm:block sm:text-sm'>
              {t(
                'Discover curated AI models, compare pricing and capabilities, and choose the right model for every scenario.'
              )}
            </p>
            <SearchBar
              value={searchInput}
              onChange={setSearchInput}
              onClear={clearSearch}
              placeholder={t(
                'Search model name, provider, endpoint, or tag...'
              )}
              className='mx-auto mt-3 max-w-2xl sm:mt-6'
            />
          </header>

          {/* The kind tabs scroll horizontally on phones instead of wrapping,
              and the variants switch drops to its own row so the two controls
              never fight for the same line. */}
          <div className='mb-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-2 sm:mb-6'>
            <div className='min-w-0 flex-1'>
              <ModelKindTabs
                value={kindFilter}
                onChange={setKindFilter}
                className='w-full'
              />
            </div>

            {variantCount > 0 && (
              // 放在页签行的最右端：属于“想看到更多”的次级操作，不该抢主视觉。
              <label className='text-muted-foreground/60 hover:text-muted-foreground order-last flex w-full shrink-0 cursor-pointer items-center gap-1.5 text-[11px] select-none sm:order-none sm:ml-auto sm:w-auto sm:text-xs'>
                <Switch
                  id='pricing-show-effort-variants'
                  size='sm'
                  checked={showVariants}
                  onCheckedChange={setShowVariants}
                />
                {t('Show reasoning-effort variants ({{count}})', {
                  count: variantCount,
                })}
              </label>
            )}
          </div>

          {orderedGroups.length > 0 && (
            <GroupCardStrip
              groups={orderedGroups}
              selectedGroup={groupFilter}
              onSelect={setGroupFilter}
              groupRatios={groupRatio}
              groupForcedPrice={groupForcedPrice}
              groupMeta={groupMeta}
              groupDescriptions={groupDescriptions}
              groupVendors={kindGroupVendors}
              vendorCollections={vendorCollections}
              vendorIcons={vendorIcons}
              visibleCount={filterCollapse.visibleOptions || 8}
              onVendorScopeChange={handleGroupVendorScopeChange}
              vendorScope={groupVendorScope}
              selectedGroupName={
                groupFilter === FILTER_ALL ? undefined : groupFilter
              }
              groupSort={groupSort}
              onGroupSortChange={setGroupSort}
            />
          )}

          <div className='mt-4 grid gap-4 xl:grid-cols-[280px_minmax(0,1fr)]'>
            <PricingSidebar
              quotaTypeFilter={quotaTypeFilter}
              endpointTypeFilter={endpointTypeFilter}
              modalityFilter={modalityFilter}
              vendorFilter={vendorFilter}
              groupFilter={groupFilter}
              tagFilter={tagFilter}
              ratingFilter={ratingFilter}
              dimension={scoreDimension}
              onQuotaTypeChange={setQuotaTypeFilter}
              onEndpointTypeChange={setEndpointTypeFilter}
              onModalityChange={setModalityFilter}
              onVendorChange={setVendorFilter}
              onGroupChange={setGroupFilter}
              onTagChange={setTagFilter}
              onRatingChange={setRatingFilter}
              vendors={vendors || []}
              vendorCollections={vendorCollections}
              groups={kindGroups}
              groupRatios={groupRatio}
              groupForcedPrice={groupForcedPrice}
              autoGroups={autoGroups || []}
              groupSort={groupSort}
              onGroupSortChange={setGroupSort}
              tags={availableTags}
              models={countedModels}
              hasActiveFilters={hasActiveFilters}
              onClearFilters={clearFilters}
              collapse={filterCollapse}
              className='hover-scrollbar sticky top-20 hidden max-h-[calc(100dvh-6rem)] self-start overflow-y-auto xl:block'
            />

            <main className='min-w-0 space-y-4'>
              {isError && hasData && (
                <Alert variant='destructive'>
                  <AlertTriangle aria-hidden='true' />
                  <AlertTitle>{t('Failed to load model pricing')}</AlertTitle>
                  <AlertDescription>
                    {t('Refresh failed. Showing the last successful snapshot.')}
                  </AlertDescription>
                  <AlertAction>
                    <Button
                      variant='outline'
                      size='sm'
                      disabled={isFetching}
                      onClick={() => {
                        void refetch()
                      }}
                    >
                      {t('Retry')}
                    </Button>
                  </AlertAction>
                </Alert>
              )}

              <PricingToolbar
                filteredCount={filteredModels.length}
                totalCount={countedModels.length}
                sortBy={sortBy}
                onSortChange={setSortBy}
                searchScopes={searchScopes}
                onSearchScopesChange={setSearchScopes}
                dimension={scoreDimension}
                scoreDimensions={scoreDimensions}
                onDimensionChange={setScoreDimension}
                scoreFallback={scoreFallback}
                onScoreFallbackChange={setScoreFallback}
                tokenUnit={tokenUnit}
                onTokenUnitChange={setTokenUnit}
                showRechargePrice={showRechargePrice}
                onRechargePriceChange={setShowRechargePrice}
                showOriginalPrice={showOriginalPrice}
                onOriginalPriceChange={
                  originalPriceEnabled ? setShowOriginalPrice : undefined
                }
                viewMode={viewMode}
                onViewModeChange={setViewMode}
                quotaTypeFilter={quotaTypeFilter}
                endpointTypeFilter={endpointTypeFilter}
                modalityFilter={modalityFilter}
                vendorFilter={vendorFilter}
                groupFilter={groupFilter}
                tagFilter={tagFilter}
                ratingFilter={ratingFilter}
                onQuotaTypeChange={setQuotaTypeFilter}
                onEndpointTypeChange={setEndpointTypeFilter}
                onModalityChange={setModalityFilter}
                onVendorChange={setVendorFilter}
                onGroupChange={setGroupFilter}
                onTagChange={setTagFilter}
                onRatingChange={setRatingFilter}
                vendors={vendors || []}
                vendorCollections={vendorCollections}
                groups={kindGroups}
                groupRatios={groupRatio}
                autoGroups={autoGroups || []}
                groupSort={groupSort}
                onGroupSortChange={setGroupSort}
                tags={availableTags}
                models={countedModels}
                hasActiveFilters={hasActiveFilters}
                activeFilterCount={activeFilterCount}
                onClearFilters={clearFilters}
                collapse={filterCollapse}
              />

              {renderPricingContent()}
            </main>
          </div>

          {selectedModel && (
            <Suspense fallback={<ModelDetailsDrawerFallback />}>
              <ModelDetailsDrawer
                open={Boolean(selectedModel)}
                onOpenChange={(open) => {
                  if (!open) setSelectedModelName(null)
                }}
                model={selectedModel}
                dimension={scoreDimension}
                groupRatio={groupRatio || {}}
                groupForcedPrice={groupForcedPrice || {}}
                usableGroup={usableGroup || {}}
                endpointMap={
                  (endpointMap as Record<
                    string,
                    { path?: string; method?: string }
                  >) || {}
                }
                autoGroups={autoGroups || []}
                selectedGroup={groupFilter}
                hasAutoGroupChain={(autoGroupChain || []).length > 0}
                priceRate={priceRate ?? 1}
                usdExchangeRate={usdExchangeRate ?? 1}
                tokenUnit={tokenUnit}
                showRechargePrice={showRechargePrice}
                originalPrice={originalPriceContext}
              />
            </Suspense>
          )}
        </PageTransition>
      </div>
    </PublicLayout>
  )
}
