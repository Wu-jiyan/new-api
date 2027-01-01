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
import { useQuery } from '@tanstack/react-query'
import { useNavigate, useParams, useSearch } from '@tanstack/react-router'
import {
  ArrowLeft,
  CalendarClock,
  Code2,
  FileText,
  HeartPulse,
  Info,
  Layers,
  Maximize2,
  Sparkles,
  Timer,
} from 'lucide-react'
import { lazy, Suspense, useMemo, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { CopyButton } from '@/components/copy-button'
import { StaticDataTable } from '@/components/data-table'
import { sideDrawerContentClassName } from '@/components/drawer-layout'
import { GroupBadge } from '@/components/group-badge'
import { PublicLayout } from '@/components/layout'
import { Button } from '@/components/ui/button'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { getPerfMetrics } from '@/features/performance-metrics/api'
import {
  formatLatency,
  formatThroughput,
  formatUptimePct,
  getSuccessRateTextClass,
} from '@/features/performance-metrics/lib/format'
import { PluginIcon } from '@/features/task-plugins/components/plugin-icon'
import { toIntlLocale } from '@/i18n/languages'
import { catalogModalityLabelKey } from '@/lib/catalog-modalities'
import { formatBillingCurrencyFromUSD } from '@/lib/currency'
import { formatGroupRatioLabel } from '@/lib/group-ratio'
import { getLobeIcon } from '@/lib/lobe-icon'
import { requireServerSuccess } from '@/lib/server-error-message'
import { cn } from '@/lib/utils'
import { useSystemConfigStore } from '@/stores/system-config-store'

import { DEFAULT_TOKEN_UNIT, FILTER_ALL } from '../constants'
import { useBillingTime } from '../hooks/use-billing-time'
import { useOriginalPriceContext } from '../hooks/use-original-price-context'
import { useOriginalPriceToggle } from '../hooks/use-original-price-toggle'
import { usePricingData } from '../hooks/use-pricing-data'
import type { ParsedTaskTier, ParsedTier } from '../lib/billing-expr'
import { formatBillingCondition } from '../lib/billing-expression/condition-display'
import { getTierCachePricingMode } from '../lib/cache-pricing'
import {
  formatTaskUsageUnitPrice,
  getDynamicPriceEntries,
  getDynamicPriceUnitLabelKey,
  getDynamicPricingSummary,
  getDynamicPricingTiers,
  getSingleTierBillingUnit,
  getTaskUsageQuantityUnitLabelKey,
  isDynamicPricingModel,
  isUnconfiguredTaskUsageModel,
  type DynamicPriceEntry,
} from '../lib/dynamic-price'
import { parseTags } from '../lib/filters'
import { sortGroups, type GroupSortMode } from '../lib/group-sort'
import { buildMediaPriceMatrix } from '../lib/media-pricing'
import {
  getAvailableGroups,
  getConfiguredGroupRatio,
  getGroupForcedPrice,
  isTokenBasedModel,
} from '../lib/model-helpers'
import {
  computeOfficialTierDiscounts,
  computeModelDiscount,
  getModelBillingUsageSchema,
  type ModelDiscount,
  type OriginalPriceContext,
} from '../lib/original-price'
import {
  getOfficialPriceExpressionTiers,
  OFFICIAL_PRICE_TOKEN_FIELDS,
  OFFICIAL_TOKEN_FIELD_LABEL_KEYS,
  officialUsageUnitLabelKey,
} from '../lib/original-price-expr'
import {
  withBasePricing,
  withOrdinaryPricing,
  withPluginPricing,
} from '../lib/plugin-pricing'
import { formatFixedPrice, formatGroupPrice } from '../lib/price'
import {
  DEFAULT_SCORE_DIMENSION,
  isScoreDimension,
  tierForDimension,
  type ScoreDimension,
} from '../lib/scores'
import {
  evaluateTaskUsageExamples,
  getTaskEnumFields,
  getTaskNumberFields,
} from '../lib/task-expr'
import { getTaskPricingDisplayTiers } from '../lib/task-matrix-display'
import {
  hasSimpleTaskPricing,
  taskPriceLabel,
  taskUsageUnitLabel,
  taskTierConditions,
} from '../lib/task-price-display'
import {
  displayTierLabel,
  inferFallbackTaskConditions,
  sortTiersForDisplay,
} from '../lib/tier-display'
import type {
  ModelCapability,
  PriceType,
  PricingModel,
  TokenUnit,
} from '../types'
import { DynamicPricingBreakdown } from './dynamic-pricing-breakdown'
import { GroupSortControl } from './group-sort-control'
import { MediaPricingTable } from './media-pricing-table'
import { ModelBillingModeBadge } from './model-billing-mode-badge'
import { ModelScores } from './model-scores'
import {
  OriginalPriceAmount,
  OriginalPriceBadge,
} from './original-price-display'
import { RatingBadge } from './rating-badge'
import { TokenCountValue } from './token-count-value'

const LazyModelDetailsPerformance = lazy(() =>
  import('./model-details-performance').then((module) => ({
    default: module.ModelDetailsPerformance,
  }))
)
const LazyModelDetailsApi = lazy(() =>
  import('./model-details-api').then((module) => ({
    default: module.ModelDetailsApi,
  }))
)

// ----------------------------------------------------------------------------
// Local UI helpers
// ----------------------------------------------------------------------------

function SectionTitle(props: { children: React.ReactNode }) {
  return (
    <h2 className='text-muted-foreground mb-3 text-xs font-semibold tracking-wider uppercase'>
      {props.children}
    </h2>
  )
}

function DetailsPanelFallback() {
  return (
    <div className='space-y-3' aria-busy='true'>
      <Skeleton className='h-5 w-36' />
      <div className='grid gap-2 sm:grid-cols-2 lg:grid-cols-4'>
        {Array.from({ length: 4 }, (_, index) => (
          <Skeleton key={index} className='h-20 w-full rounded-lg' />
        ))}
      </div>
      <Skeleton className='h-48 w-full rounded-lg' />
    </div>
  )
}

/** 分组小节标题：同一行右侧可放排序控件，标题旁可放该小节的最佳折扣。 */
function GroupSectionHeading(props: {
  title: string
  control?: React.ReactNode
  discount?: ModelDiscount | null
}) {
  const title = (
    <div className='flex min-w-0 flex-wrap items-center gap-2'>
      <SectionTitle>{props.title}</SectionTitle>
      {props.discount && <OriginalPriceBadge discount={props.discount} />}
    </div>
  )
  if (!props.control) {
    return title
  }
  return (
    <div className='flex items-center justify-between gap-2'>
      {title}
      {props.control}
    </div>
  )
}

function DynamicPriceEntryLabel(props: { entry: DynamicPriceEntry }) {
  const { t, i18n } = useTranslation()
  if (props.entry.labelKind === 'schema') {
    return (
      <span className='break-words whitespace-normal'>
        {taskPriceLabel(
          props.entry.description,
          props.entry.shortLabel,
          i18n.language
        )}
      </span>
    )
  }
  return t(props.entry.shortLabel)
}

function UnconfiguredTaskPricingNotice(props: { model: PricingModel }) {
  const { t, i18n } = useTranslation()
  if (props.model.price_unavailable) {
    return (
      <p className='text-muted-foreground text-sm'>{t('No available price')}</p>
    )
  }
  const numberFields = getTaskNumberFields(props.model.billing_usage_schema)
  const enumFields = getTaskEnumFields(props.model.billing_usage_schema)

  return (
    <div className='bg-muted/20 flex flex-col gap-3 rounded-lg border p-3'>
      <p className='text-muted-foreground text-sm'>
        {t(
          'This model is billed by usage, but the administrator has not configured its pricing yet.'
        )}
      </p>
      {numberFields.length + enumFields.length > 0 ? (
        <dl className='grid gap-2 sm:grid-cols-2'>
          {numberFields.map(([field, definition]) => (
            <div
              key={field}
              className='flex items-baseline justify-between gap-3'
            >
              <dt className='text-sm'>
                {taskPriceLabel(definition.description, field, i18n.language)}
              </dt>
              <dd className='text-muted-foreground text-xs'>
                {taskUsageUnitLabel(
                  definition,
                  i18n.language,
                  t(getTaskUsageQuantityUnitLabelKey(definition.unit))
                )}
              </dd>
            </div>
          ))}
          {enumFields.map(([field, definition]) => (
            <div
              key={field}
              className='flex items-baseline justify-between gap-3'
            >
              <dt className='text-sm'>
                <code>{field}</code>
              </dt>
              <dd className='text-muted-foreground text-right text-xs'>
                {(definition.enum ?? []).join(', ')}
              </dd>
            </div>
          ))}
        </dl>
      ) : null}
    </div>
  )
}

const CAPABILITY_LABEL_KEYS: Record<ModelCapability, string> = {
  function_calling: 'Function calling',
  streaming: 'Streaming',
  vision: 'Vision',
  json_mode: 'JSON mode',
  structured_output: 'Structured output',
  reasoning: 'Reasoning',
  tools: 'Tools',
  system_prompt: 'System prompt',
  web_search: 'Web search',
  code_interpreter: 'Code interpreter',
  caching: 'Prompt caching',
  embeddings: 'Embeddings',
}

const MODEL_DETAILS_SKELETON_KEYS = ['first', 'second', 'third', 'fourth']

function formatCatalogYearMonth(
  value: string | undefined,
  locale: Intl.LocalesArgument
): string {
  if (!value) return ''
  const [yearStr, monthStr] = value.split('-')
  const year = Number(yearStr)
  const month = Number(monthStr)
  if (!Number.isFinite(year) || !Number.isFinite(month)) return value
  const date = new Date(Date.UTC(year, month - 1, 1))
  // 用 UTC 格式化：日期是按 UTC 构造的，按本地时区渲染时 UTC- 的时区会把
  // 1 月 1 日显示成上一年的 12 月。
  return date.toLocaleString(locale, {
    year: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  })
}

function normalizeCatalogItems(items?: readonly string[]): string[] {
  if (!items) return []
  return items.filter((item) => item.trim().length > 0)
}

function OverviewMetric(props: {
  icon: React.ComponentType<{ className?: string }>
  label: string
  value: React.ReactNode
  valueClassName?: string
}) {
  const Icon = props.icon

  return (
    <div className='flex min-w-0 items-center gap-2 px-3 py-2'>
      <Icon className='text-muted-foreground/70 size-3.5 shrink-0' />
      <div className='min-w-0 flex-1'>
        <div className='text-muted-foreground truncate text-[10px] font-medium tracking-wider uppercase'>
          {props.label}
        </div>
        <div
          className={cn(
            'text-foreground truncate font-mono text-sm font-semibold tabular-nums',
            props.valueClassName
          )}
        >
          {props.value}
        </div>
      </div>
    </div>
  )
}

function OverviewSummaryGrid(props: { model: PricingModel; group?: string }) {
  const { t } = useTranslation()
  const metricsQuery = useQuery({
    queryKey: [
      'perf-metrics',
      props.model.model_name,
      ...(props.group ? [props.group] : []),
    ],
    queryFn: async () =>
      requireServerSuccess(
        await getPerfMetrics(props.model.model_name, 24, props.group)
      ),
    staleTime: 60 * 1000,
  })

  const summary = metricsQuery.data?.data.summary
  const successRate = summary?.success_rate ?? Number.NaN
  const avgTps = summary?.avg_tps ?? 0
  const avgTtft = summary?.avg_ttft_ms ?? 0

  return (
    <div className='bg-muted/20 grid overflow-hidden rounded-lg border sm:grid-cols-3 sm:divide-x'>
      <OverviewMetric
        icon={Timer}
        label='TPS'
        value={formatThroughput(avgTps)}
      />
      <OverviewMetric
        icon={Timer}
        label={t('Average TTFT')}
        value={formatLatency(avgTtft)}
      />
      <OverviewMetric
        icon={HeartPulse}
        label={t('Success rate')}
        value={formatUptimePct(successRate)}
        valueClassName={getSuccessRateTextClass(successRate)}
      />
    </div>
  )
}

function CatalogPillList(props: { items: string[] }) {
  return (
    <div className='flex min-w-0 flex-wrap gap-1.5'>
      {props.items.map((item) => (
        <span
          key={item}
          className='bg-muted text-muted-foreground rounded-md px-2 py-1 text-xs font-medium'
        >
          {item}
        </span>
      ))}
    </div>
  )
}

function CatalogTextValue(props: { children: React.ReactNode }) {
  return (
    <span className='text-foreground min-w-0 truncate text-sm font-semibold'>
      {props.children}
    </span>
  )
}

function CatalogInfoCell(props: { label: string; children: React.ReactNode }) {
  return (
    <div className='bg-card flex min-w-0 flex-col gap-1 px-3 py-2.5'>
      <span className='text-muted-foreground text-[10px] font-medium tracking-wider uppercase'>
        {props.label}
      </span>
      {props.children}
    </div>
  )
}

/**
 * 模态用可换行的行内列表呈现。抽屉和详情页都远窄于视口，用一个不能换行的
 * inline-flex 时，同行的标签会被挤成逐字竖排、取值也会溢出色块边框。
 */
function ModalityLabels(props: { items: string[] }) {
  const { t } = useTranslation()
  if (props.items.length === 0) return null

  return (
    <span className='inline-flex flex-wrap items-center gap-x-1.5 gap-y-1'>
      {props.items.map((item) => (
        <span key={item} className='font-medium'>
          {t(catalogModalityLabelKey(item))}
        </span>
      ))}
    </span>
  )
}

function ModelBackendQuickStats(props: { model: PricingModel }) {
  const { t, i18n } = useTranslation()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const model = props.model
  const inputModalities = normalizeCatalogItems(model.input_modalities)
  const outputModalities = normalizeCatalogItems(model.output_modalities)
  const contextLength = model.context_length ?? 0
  const maxOutput = model.max_output_tokens ?? 0
  const knowledgeCutoff = formatCatalogYearMonth(model.knowledge_cutoff, locale)
  const releaseDate = formatCatalogYearMonth(model.release_date, locale)

  const stats: {
    key: string
    icon: React.ComponentType<{ className?: string }>
    label: string
    value: React.ReactNode
    hint?: string
    /** 取值是一组而不是一个标量：换行显示，不能像其他指标那样截断。 */
    wrap?: boolean
  }[] = []

  if (contextLength > 0) {
    stats.push({
      key: 'context',
      icon: Layers,
      label: t('Context'),
      value: <TokenCountValue tokens={contextLength} />,
      hint: t('Maximum input window'),
    })
  }

  if (maxOutput > 0) {
    stats.push({
      key: 'max-output',
      icon: Maximize2,
      label: t('Max output'),
      value: <TokenCountValue tokens={maxOutput} />,
      hint: t('Maximum tokens per response'),
    })
  }

  if (inputModalities.length > 0 || outputModalities.length > 0) {
    stats.push({
      key: 'modalities',
      icon: FileText,
      label: t('Modalities'),
      wrap: true,
      value: (
        <>
          <ModalityLabels items={inputModalities} />
          {inputModalities.length > 0 && outputModalities.length > 0 && (
            <span className='text-muted-foreground/40'>→</span>
          )}
          <ModalityLabels items={outputModalities} />
        </>
      ),
    })
  }

  if (knowledgeCutoff) {
    stats.push({
      key: 'knowledge',
      icon: Sparkles,
      label: t('Knowledge cutoff'),
      value: knowledgeCutoff,
    })
  }

  if (releaseDate) {
    stats.push({
      key: 'release',
      icon: CalendarClock,
      label: t('Released'),
      value: releaseDate,
    })
  }

  if (stats.length === 0) return null

  return (
    // auto-fit：指标有几项就铺几列。固定 grid-cols-5 会在只有 3 项时留下两格空白，
    // 看起来像「加载失败」而不是「这个模型没配那么多字段」。
    <div className='bg-muted/20 grid grid-cols-2 gap-px overflow-hidden rounded-lg border @md/details:grid-cols-[repeat(auto-fit,minmax(9rem,1fr))]'>
      {stats.map((stat) => {
        const Icon = stat.icon
        return (
          <div
            key={stat.key}
            className='bg-background flex min-w-0 flex-col gap-1 px-3.5 py-3'
          >
            <span className='text-muted-foreground inline-flex min-w-0 items-center gap-1.5 text-[11px] font-medium tracking-wider uppercase'>
              <Icon className='size-3.5 shrink-0' />
              <span className='truncate'>{stat.label}</span>
            </span>
            <span
              className={cn(
                'text-foreground text-base font-semibold tabular-nums',
                stat.wrap
                  ? 'flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5'
                  : 'truncate'
              )}
            >
              {stat.value}
            </span>
            {stat.hint && (
              <span className='text-muted-foreground/60 truncate text-[11px]'>
                {stat.hint}
              </span>
            )}
          </div>
        )
      })}
    </div>
  )
}

function ModelBackendSignalsSection(props: { model: PricingModel }) {
  const { t } = useTranslation()
  const capabilities = normalizeCatalogItems(props.model.capabilities)
  const inputModalities = normalizeCatalogItems(props.model.input_modalities)
  const outputModalities = normalizeCatalogItems(props.model.output_modalities)

  const hasModalities =
    inputModalities.length > 0 || outputModalities.length > 0
  if (capabilities.length === 0 && !hasModalities) {
    return null
  }

  const rows: { key: string; label: string; value: React.ReactNode }[] = []

  if (capabilities.length > 0) {
    rows.push({
      key: 'capabilities',
      label: t('Capabilities'),
      value: (
        <CatalogPillList
          items={capabilities.map((capability) =>
            t(
              CAPABILITY_LABEL_KEYS[capability as ModelCapability] ?? capability
            )
          )}
        />
      ),
    })
  }

  if (inputModalities.length > 0) {
    rows.push({
      key: 'input',
      label: t('Input'),
      value: <ModalityLabels items={inputModalities} />,
    })
  }

  if (outputModalities.length > 0) {
    rows.push({
      key: 'output',
      label: t('Output'),
      value: <ModalityLabels items={outputModalities} />,
    })
  }

  return (
    <section>
      <SectionTitle>
        {capabilities.length > 0
          ? `${t('Capabilities')} / ${t('Supported modalities')}`
          : t('Supported modalities')}
      </SectionTitle>
      {/* 这里用容器查询而不是视口断点：抽屉和详情页都比视口窄得多，sm: 起不到
          作用，会让两组取值硬挤成两列，再把「输入」逐字压成竖排。每行一格，
          标签固定宽度，取值自己换行。 */}
      <div className='border-border/60 bg-border/60 grid gap-px overflow-hidden rounded-xl border'>
        {rows.map((row) => (
          <div
            key={row.key}
            className='bg-background grid gap-x-4 gap-y-1 px-3.5 py-3 @md/details:grid-cols-[auto_minmax(0,1fr)] @md/details:items-baseline'
          >
            <span className='text-muted-foreground text-xs font-medium'>
              {row.label}
            </span>
            <div className='min-w-0 text-sm'>{row.value}</div>
          </div>
        ))}
      </div>
    </section>
  )
}

function ModelBackendProviderSection(props: { model: PricingModel }) {
  const { t } = useTranslation()
  const model = props.model
  const groups = normalizeCatalogItems(model.enable_groups)
  const endpoints = normalizeCatalogItems(model.supported_endpoint_types)
  const tags = parseTags(model.tags)
  const cells: React.ReactNode[] = []

  if (model.vendor_name) {
    cells.push(
      <CatalogInfoCell key='provider' label={t('Provider')}>
        <CatalogTextValue>{model.vendor_name}</CatalogTextValue>
      </CatalogInfoCell>
    )
  }

  cells.push(
    <CatalogInfoCell key='type' label={t('Type')}>
      <ModelBillingModeBadge model={model} />
    </CatalogInfoCell>
  )

  if (groups.length > 0) {
    cells.push(
      <CatalogInfoCell key='groups' label={t('Groups')}>
        <div className='flex min-w-0 flex-wrap gap-1.5'>
          {groups.map((group) => (
            <GroupBadge
              key={group}
              group={group}
              type='text'
              size='sm'
              copyable={false}
            />
          ))}
        </div>
      </CatalogInfoCell>
    )
  }

  if (endpoints.length > 0) {
    cells.push(
      <CatalogInfoCell key='endpoints' label={t('Endpoints')}>
        <CatalogPillList items={endpoints} />
      </CatalogInfoCell>
    )
  }

  if (tags.length > 0) {
    cells.push(
      <CatalogInfoCell key='tags' label={t('Tags')}>
        <CatalogPillList items={tags} />
      </CatalogInfoCell>
    )
  }

  if (model.parameter_count) {
    cells.push(
      <CatalogInfoCell key='parameters' label={t('Parameters')}>
        <CatalogTextValue>{model.parameter_count}</CatalogTextValue>
      </CatalogInfoCell>
    )
  }

  if (cells.length === 0) return null

  return (
    <section>
      <SectionTitle>{t('Model')}</SectionTitle>
      <div className='border-border/60 bg-border/60 grid grid-cols-1 gap-px overflow-hidden rounded-lg border sm:grid-cols-2'>
        {cells}
      </div>
    </section>
  )
}

function ModelBackendDetailsSection(props: { model: PricingModel }) {
  return <ModelBackendProviderSection model={props.model} />
}

// ----------------------------------------------------------------------------
// Model header (always visible above the detail sections)
// ----------------------------------------------------------------------------

function ModelHeader(props: {
  model: PricingModel
  dimension: ScoreDimension
}) {
  const { t } = useTranslation()
  const model = props.model
  const modelIconKey = model.icon || model.vendor_icon
  const modelIcon = modelIconKey ? getLobeIcon(modelIconKey, 20) : null
  const description = model.description || model.vendor_description || null

  return (
    <header className='pb-4'>
      <div className='flex items-center gap-2.5'>
        {modelIcon}
        <h1 className='font-mono text-xl font-bold tracking-tight sm:text-2xl'>
          {model.model_name}
        </h1>
        <RatingBadge rating={tierForDimension(model, props.dimension)} />
        <CopyButton
          value={model.model_name || ''}
          className='size-6'
          iconClassName='size-3'
          tooltip={t('Copy model name')}
          successTooltip={t('Copied!')}
          aria-label={t('Copy model name')}
        />
      </div>
      <div className='mt-1 flex flex-wrap items-center gap-1.5 text-xs'>
        {model.vendor_name && (
          <span className='text-muted-foreground'>{model.vendor_name}</span>
        )}
        <span className='text-muted-foreground/30'>·</span>
        <ModelBillingModeBadge model={model} />
      </div>
      <ModelScores
        model={model}
        dimension={props.dimension}
        showBadge
        className='mt-1.5'
      />
      {description && (
        <p className='text-muted-foreground mt-2 text-sm leading-relaxed'>
          {description}
        </p>
      )}
      {/* 目录元信息紧跟描述、Tab 之前：上下文窗口 / 输出上限 / 模态是判断一个模型能
          不能用的第一手信息，放进「概览」页底部要滚到底才看得到。 */}
      <div className='mt-3 space-y-3'>
        <ModelBackendQuickStats model={model} />
        <ModelBackendSignalsSection model={model} />
      </div>
    </header>
  )
}

// ----------------------------------------------------------------------------
// Base price card (used in the Overview tab)
// ----------------------------------------------------------------------------

function PriceSection(props: {
  model: PricingModel
  priceRate: number
  usdExchangeRate: number
  tokenUnit: TokenUnit
  showRechargePrice: boolean
}) {
  const { t, i18n } = useTranslation()
  const isTokenBased = isTokenBasedModel(props.model)
  const tokenUnitLabel = props.tokenUnit === 'K' ? '1K' : '1M'
  const baseGroupKey = '_base'
  const baseGroupRatioMap = { [baseGroupKey]: 1 }
  const currency = useSystemConfigStore((state) => state.config.currency)
  const billingTime = useBillingTime(props.model.billing_expr)
  const dynamicSummary = useMemo(
    () =>
      getDynamicPricingSummary(props.model, {
        now: billingTime === undefined ? undefined : new Date(billingTime),
        tokenUnit: props.tokenUnit,
        showRechargePrice: props.showRechargePrice,
        priceRate: props.priceRate,
        usdExchangeRate: props.usdExchangeRate,
        groupRatioMultiplier: 1,
      }),
    // Currency is read indirectly by the price formatter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      props.model,
      props.tokenUnit,
      props.showRechargePrice,
      props.priceRate,
      props.usdExchangeRate,
      billingTime,
      currency,
    ]
  )

  const primaryPriceTypes: { label: string; type: PriceType }[] = [
    { label: t('Input'), type: 'input' },
    { label: t('Output'), type: 'output' },
  ]
  const secondaryPriceTypes: {
    label: string
    type: PriceType
    available: boolean
  }[] = [
    {
      label: t('Cached input'),
      type: 'cache',
      available: props.model.cache_ratio != null,
    },
    {
      label: t('Cache write'),
      type: 'create_cache',
      available: props.model.create_cache_ratio != null,
    },
    {
      label: t('Image input'),
      type: 'image',
      available: props.model.image_ratio != null,
    },
    {
      label: t('Audio input'),
      type: 'audio_input',
      available: props.model.audio_ratio != null,
    },
    {
      label: t('Audio output'),
      type: 'audio_output',
      available:
        props.model.audio_ratio != null &&
        props.model.audio_completion_ratio != null,
    },
  ]

  if (dynamicSummary) {
    if (dynamicSummary.isSpecialExpression) {
      return (
        <section>
          <SectionTitle>{t('Base Price')}</SectionTitle>
          <p className='text-muted-foreground text-sm'>
            {t('Prices vary by usage tier and request conditions')}
          </p>
        </section>
      )
    }

    return (
      <section>
        <SectionTitle>{t('Base Price')}</SectionTitle>
        {dynamicSummary.providerCount && (
          <p className='text-muted-foreground mb-2 text-xs'>
            {t('{{count}} providers', { count: dynamicSummary.providerCount })}
            {dynamicSummary.hasUnconfiguredProviders &&
              ` · ${t('Not configured for some providers')}`}
          </p>
        )}
        {dynamicSummary.isMixedBilling && (
          <p className='text-muted-foreground mb-2 text-xs'>
            {t('Token or per-call pricing')}
          </p>
        )}
        {dynamicSummary.primaryEntries.length > 0 ? (
          <div
            className={cn(
              'grid gap-2',
              dynamicSummary.primaryEntries.length > 1 && 'grid-cols-2'
            )}
          >
            {dynamicSummary.primaryEntries.map((entry) => {
              const unitLabelKey = getDynamicPriceUnitLabelKey(entry)
              const unitLabel = taskUsageUnitLabel(
                entry,
                i18n.language,
                unitLabelKey ? t(unitLabelKey) : tokenUnitLabel
              )
              return (
                <div
                  key={entry.key}
                  className='bg-muted/20 rounded-lg border p-3'
                >
                  <div className='text-muted-foreground text-xs'>
                    <DynamicPriceEntryLabel entry={entry} />
                  </div>
                  <div className='text-foreground mt-1 font-mono text-base font-semibold tabular-nums'>
                    {entry.formattedRange ?? entry.formatted}
                    <span className='text-muted-foreground/40 ml-1 text-xs font-normal'>
                      / {unitLabel}
                    </span>
                  </div>
                </div>
              )
            })}
          </div>
        ) : (
          <p className='text-muted-foreground text-sm'>
            {dynamicSummary.hasUnconfiguredProviders
              ? t('Not configured')
              : t('Dynamic Pricing')}
          </p>
        )}
        {dynamicSummary.secondaryEntries.length > 0 && (
          <div className='bg-muted/20 mt-3 rounded-lg border px-3 py-2.5'>
            <div className='space-y-1.5'>
              {dynamicSummary.secondaryEntries.map((entry) => {
                const unitLabelKey = getDynamicPriceUnitLabelKey(entry)
                const unitLabel = taskUsageUnitLabel(
                  entry,
                  i18n.language,
                  unitLabelKey ? t(unitLabelKey) : tokenUnitLabel
                )
                return (
                  <div
                    key={entry.key}
                    className='flex items-baseline justify-between gap-4'
                  >
                    <span className='text-muted-foreground/70 text-sm'>
                      <DynamicPriceEntryLabel entry={entry} />
                    </span>
                    <span className='text-muted-foreground font-mono text-sm tabular-nums'>
                      {entry.formattedRange ?? entry.formatted}
                      <span className='text-muted-foreground/40 ml-1 text-xs font-normal'>
                        / {unitLabel}
                      </span>
                    </span>
                  </div>
                )
              })}
            </div>
          </div>
        )}
      </section>
    )
  }

  if (isUnconfiguredTaskUsageModel(props.model)) {
    return (
      <section>
        <SectionTitle>{t('Base Price')}</SectionTitle>
        <UnconfiguredTaskPricingNotice model={props.model} />
      </section>
    )
  }

  if (!isTokenBased) {
    return (
      <section>
        <SectionTitle>{t('Base Price')}</SectionTitle>
        <div className='flex items-baseline justify-between'>
          <span className='text-muted-foreground text-sm'>
            {t('Per request')}
          </span>
          <span className='text-foreground font-mono text-sm font-semibold tabular-nums'>
            {formatFixedPrice(
              props.model,
              baseGroupKey,
              props.showRechargePrice,
              props.priceRate,
              props.usdExchangeRate,
              baseGroupRatioMap
            )}
          </span>
        </div>
      </section>
    )
  }

  const secondaryItems = secondaryPriceTypes.filter((p) => p.available)
  const renderPrice = (type: PriceType) => (
    <>
      {formatGroupPrice(
        props.model,
        baseGroupKey,
        type,
        props.tokenUnit,
        props.showRechargePrice,
        props.priceRate,
        props.usdExchangeRate,
        baseGroupRatioMap
      )}
      <span className='text-muted-foreground/40 ml-1 text-xs font-normal'>
        / {tokenUnitLabel}
      </span>
    </>
  )

  return (
    <section>
      <SectionTitle>{t('Base Price')}</SectionTitle>
      <div className='grid grid-cols-2 gap-2'>
        {primaryPriceTypes.map((item) => (
          <div key={item.type} className='bg-muted/20 rounded-lg border p-3'>
            <div className='text-muted-foreground text-xs'>{item.label}</div>
            <div className='text-foreground mt-1 font-mono text-base font-semibold tabular-nums'>
              {renderPrice(item.type)}
            </div>
          </div>
        ))}
      </div>
      {secondaryItems.length > 0 && (
        <div className='bg-muted/20 mt-3 rounded-lg border px-3 py-2.5'>
          <div className='space-y-1.5'>
            {secondaryItems.map((item) => (
              <div
                key={item.type}
                className='flex items-baseline justify-between gap-4'
              >
                <span className='text-muted-foreground/70 text-sm'>
                  {item.label}
                </span>
                <span className='text-muted-foreground font-mono text-sm tabular-nums'>
                  {renderPrice(item.type)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  )
}

// ----------------------------------------------------------------------------
// Original (official) price
// ----------------------------------------------------------------------------

type OriginalPriceRow = {
  key: string
  label: string
  amount: number
}

/**
 * Official price block: what the model costs without the site discount, in the
 * currency the operator configured it in, plus the discount of the site price.
 *
 * Rendered whenever the model has an official price, so an operator can see the
 * baseline even when the paid price happens to match it.
 */
function OriginalPriceSection(props: {
  model: PricingModel
  discount: ModelDiscount | null
  tokenUnit: TokenUnit
  context: OriginalPriceContext
}) {
  const { t, i18n } = useTranslation()
  const original = props.model.original_price
  if (!original) return null
  const expression = original.expr?.trim()
  if (expression) {
    const schema = getModelBillingUsageSchema(props.model)
    const tiers = getOfficialPriceExpressionTiers(expression, schema)
    if (tiers.length === 0) return null
    const displayTiers = sortTiersForDisplay(tiers)
    const tierDiscounts = computeOfficialTierDiscounts(
      props.model,
      props.context
    )
    const language = i18n.resolvedLanguage || i18n.language
    const tokenUnitLabel = props.tokenUnit === 'K' ? '1K' : '1M'
    const tokenDivisor = props.tokenUnit === 'K' ? 1000 : 1
    let quotesTokens = false
    return (
      <section>
        <SectionTitle>{t('Official price')}</SectionTitle>
        <div className='overflow-hidden rounded-lg border'>
          <div className='bg-muted/20 flex items-center justify-between gap-3 border-b px-3 py-2'>
            <span className='text-muted-foreground font-mono text-xs'>
              {original.currency}
            </span>
            {props.discount && <OriginalPriceBadge discount={props.discount} />}
          </div>
          {displayTiers.map((tier) => {
            const tierDiscount = tierDiscounts.get(tier.key)
            const rows: React.ReactNode[] = []
            if (tier.kind === 'task') {
              for (const [field, amount] of Object.entries(
                tier.usagePrices ?? {}
              )) {
                const unit = tier.usageUnits?.[field]
                if (!unit) continue
                const unitLabel = taskUsageUnitLabel(
                  schema?.[field],
                  language,
                  t(officialUsageUnitLabelKey(unit))
                )
                rows.push(
                  <div
                    key={field}
                    className='flex min-w-0 items-baseline justify-between gap-4'
                  >
                    <span className='text-muted-foreground/70 text-sm'>
                      {taskPriceLabel(
                        schema?.[field]?.description,
                        field,
                        language
                      )}
                    </span>
                    <span className='text-muted-foreground min-w-0 text-right text-sm break-words'>
                      <OriginalPriceAmount
                        amount={amount}
                        currency={original.currency}
                      />
                      <span className='text-muted-foreground/40 ml-1 text-xs font-normal'>
                        / {unitLabel}
                      </span>
                    </span>
                  </div>
                )
              }
              if (tier.constant && tier.constant > 0) {
                rows.push(
                  <div
                    key='constant'
                    className='flex min-w-0 items-baseline justify-between gap-4'
                  >
                    <span className='text-muted-foreground/70 text-sm'>
                      {t('Additional charge')}
                    </span>
                    <span className='text-muted-foreground min-w-0 text-right text-sm break-words'>
                      <OriginalPriceAmount
                        amount={tier.constant}
                        currency={original.currency}
                      />
                    </span>
                  </div>
                )
              }
            } else if (tier.kind === 'request') {
              if (tier.requestPrice === undefined) return null
              rows.push(
                <div
                  key='request'
                  className='flex min-w-0 items-baseline justify-between gap-4'
                >
                  <span className='text-muted-foreground/70 text-sm'>
                    {tier.imageCount ? t('Per image') : t('Per request')}
                  </span>
                  <span className='text-muted-foreground min-w-0 text-right text-sm break-words'>
                    <OriginalPriceAmount
                      amount={tier.requestPrice}
                      currency={original.currency}
                    />
                    <span className='text-muted-foreground/40 ml-1 text-xs font-normal'>
                      {` / ${tier.imageCount ? t('image') : t('request')}`}
                    </span>
                  </span>
                </div>
              )
            } else {
              quotesTokens = true
              for (const field of OFFICIAL_PRICE_TOKEN_FIELDS) {
                const amount = tier.tokenPrices?.[field]
                if (amount === undefined) continue
                rows.push(
                  <div
                    key={field}
                    className='flex min-w-0 items-baseline justify-between gap-4'
                  >
                    <span className='text-muted-foreground/70 text-sm'>
                      {t(OFFICIAL_TOKEN_FIELD_LABEL_KEYS[field])}
                    </span>
                    <span className='text-muted-foreground min-w-0 text-right text-sm break-words'>
                      <OriginalPriceAmount
                        amount={amount / tokenDivisor}
                        currency={original.currency}
                      />
                      <span className='text-muted-foreground/40 ml-1 text-xs font-normal'>
                        / {tokenUnitLabel}
                      </span>
                    </span>
                  </div>
                )
              }
            }
            if (rows.length === 0) return null
            return (
              <div
                key={tier.key}
                className='space-y-1.5 border-t px-3 py-2.5 first:border-t-0'
              >
                <div className='flex items-start justify-between gap-2'>
                  <div className='min-w-0'>
                    <p className='text-sm font-medium break-words'>
                      {displayTierLabel(tier, language) || t('Default')}
                    </p>
                  </div>
                  {tierDiscount && (
                    <OriginalPriceBadge discount={tierDiscount} />
                  )}
                </div>
                {rows}
              </div>
            )
          })}
          {quotesTokens && (
            <p className='text-muted-foreground/40 border-t px-3 py-1.5 text-[10px]'>
              {t('Prices shown per {{unit}} tokens', {
                unit: tokenUnitLabel,
              })}
            </p>
          )}
        </div>
      </section>
    )
  }

  const tokenUnitLabel = props.tokenUnit === 'K' ? '1K' : '1M'
  const bracketRows = (source: Record<string, number | undefined>) =>
    [
      { key: 'input', label: t('Input'), amount: source.input },
      { key: 'output', label: t('Output'), amount: source.output },
      { key: 'cache', label: t('Cached input'), amount: source.cacheRead },
      {
        key: 'create-cache',
        label: t('Cache write'),
        amount: source.cacheWrite,
      },
      { key: 'request', label: t('Per request'), amount: source.request },
    ].filter((row): row is OriginalPriceRow => row.amount !== undefined)

  // 分时定价模型给出峰谷两档官方价，避免只看到高峰价却按平峰计费。
  const brackets = [
    {
      key: 'standard',
      label: t('Standard'),
      rows: bracketRows({
        input: original.input,
        output: original.output,
        cacheRead: original.cache_read,
        cacheWrite: original.cache_write,
        request: original.request,
      }),
    },
    ...(original.off_peak
      ? [
          {
            key: 'off_peak',
            label: t('Off-peak'),
            rows: bracketRows({
              input: original.off_peak.input ?? original.input,
              output: original.off_peak.output ?? original.output,
              cacheRead: original.off_peak.cache_read ?? original.cache_read,
            }),
          },
        ]
      : []),
  ]
  if (brackets[0].rows.length === 0) return null
  const quotesTokens = brackets[0].rows.some((row) => row.key !== 'request')

  return (
    <section>
      <SectionTitle>{t('Official price')}</SectionTitle>
      <div className='overflow-hidden rounded-lg border'>
        <div className='bg-muted/20 flex items-center justify-between gap-3 border-b px-3 py-2'>
          <span className='text-muted-foreground font-mono text-xs'>
            {original.currency}
          </span>
          {props.discount && <OriginalPriceBadge discount={props.discount} />}
        </div>
        {brackets.map((bracket, index) => {
          if (bracket.rows.length === 0) return null
          return (
            <div
              key={bracket.key}
              className={cn('space-y-1.5 px-3 py-2.5', index > 0 && 'border-t')}
            >
              {brackets.length > 1 && (
                <p className='text-muted-foreground text-[10px] font-medium tracking-wider uppercase'>
                  {bracket.label}
                </p>
              )}
              {bracket.rows.map((row) => (
                <div
                  key={row.key}
                  className='flex min-w-0 items-baseline justify-between gap-4'
                >
                  <span className='text-muted-foreground/70 text-sm'>
                    {row.label}
                  </span>
                  <span className='text-muted-foreground min-w-0 text-right text-sm break-words'>
                    <OriginalPriceAmount
                      amount={row.amount}
                      currency={original.currency}
                    />
                    <span className='text-muted-foreground/40 ml-1 text-xs font-normal'>
                      / {row.key === 'request' ? t('request') : tokenUnitLabel}
                    </span>
                  </span>
                </div>
              ))}
            </div>
          )
        })}
        {quotesTokens && (
          <p className='text-muted-foreground/40 border-t px-3 py-1.5 text-[10px]'>
            {t('Prices shown per {{unit}} tokens', { unit: tokenUnitLabel })}
          </p>
        )}
      </div>
    </section>
  )
}

// ----------------------------------------------------------------------------
// Auto group chain (used inside group pricing section)
// ----------------------------------------------------------------------------

function AutoGroupChain(props: { model: PricingModel; autoGroups: string[] }) {
  const { t } = useTranslation()
  const modelEnableGroups = Array.isArray(props.model.enable_groups)
    ? props.model.enable_groups
    : []
  const autoChain = props.autoGroups.filter((g) =>
    modelEnableGroups.includes(g)
  )

  if (autoChain.length === 0) return null

  return (
    <div className='text-muted-foreground mb-3 flex flex-wrap items-center gap-1 text-xs'>
      <span className='font-medium'>{t('Auto Group Chain')}</span>
      <span className='text-muted-foreground/40'>→</span>
      {autoChain.map((g, idx) => (
        <span key={g} className='flex items-center gap-1'>
          <GroupBadge group={g} size='sm' />
          {idx < autoChain.length - 1 && (
            <span className='text-muted-foreground/40'>→</span>
          )}
        </span>
      ))}
    </div>
  )
}

type DynamicPriceOptions = Parameters<typeof getDynamicPriceEntries>[1]
type DynamicPricingTier = ReturnType<typeof getDynamicPricingTiers>[number]
type DynamicFormattedPricesByTier = Map<DynamicPricingTier, Map<string, string>>

function getDynamicPriceFields(
  tiers: DynamicPricingTier[],
  options: DynamicPriceOptions
) {
  const cachePricingMode = getTierCachePricingMode(
    tiers.filter((tier): tier is ParsedTier => !('unitPrices' in tier)),
    options.modelName
  )
  return [
    ...new Map(
      tiers
        .flatMap((tier) =>
          getDynamicPriceEntries(tier, {
            ...options,
            cachePricingMode,
          })
        )
        .map((entry) => [entry.field, entry])
    ).values(),
  ]
}

function getDynamicFormattedPricesByTier(
  tiers: DynamicPricingTier[],
  options: DynamicPriceOptions
): DynamicFormattedPricesByTier {
  return new Map(
    tiers.map((tier) => [
      tier,
      new Map(
        getDynamicPriceEntries(tier, options).map((entry) => [
          entry.field,
          entry.formatted,
        ])
      ),
    ])
  )
}

// ----------------------------------------------------------------------------
// Group pricing table
// ----------------------------------------------------------------------------

type GroupPricingSectionProps = {
  model: PricingModel
  groupRatio: Record<string, number>
  /** Groups that charge one flat USD price per request instead of a model price */
  groupForcedPrice?: Record<string, number>
  usableGroup: Record<string, string>
  autoGroups: string[]
  priceRate: number
  usdExchangeRate: number
  tokenUnit: TokenUnit
  showRechargePrice?: boolean
  /** Original-price scope; undefined keeps discounts out of this section */
  originalPrice?: OriginalPriceContext
}

// Plugin keys cannot start with an underscore, so this tab value is free.
const ORDINARY_PRICING_TAB = '__model__'

function GroupPricingSection(props: GroupPricingSectionProps) {
  const { t } = useTranslation()
  const [groupSort, setGroupSort] = useState<GroupSortMode>('auto')
  const variants = props.model.billing_plugin_variants
  // 排序在这里算一次，下面的三个分组布局分支共用同一份顺序。
  const availableGroups = useMemo(
    () =>
      sortGroups(
        getAvailableGroups(props.model, props.usableGroup || {}),
        groupSort,
        {
          autoGroups: props.autoGroups,
          groupRatios: props.groupRatio,
        }
      ),
    [
      props.model,
      props.usableGroup,
      props.autoGroups,
      props.groupRatio,
      groupSort,
    ]
  )
  if (props.model.price_unavailable) return null
  const sortControl = (
    <GroupSortControl
      value={groupSort}
      onChange={setGroupSort}
      className='ml-auto'
    />
  )
  if (!variants?.length) {
    return (
      <ProviderGroupPricingSection
        {...props}
        availableGroups={availableGroups}
        sortControl={sortControl}
      />
    )
  }

  // 每个供应商变体的价格不同，标题展示所有变体中的最低折扣。
  let bestDiscount: ModelDiscount | null = null
  if (props.originalPrice) {
    for (const variant of variants) {
      const discount = computeModelDiscount(
        withPluginPricing(props.model, variant),
        props.originalPrice
      )
      if (discount && (!bestDiscount || discount.ratio < bestDiscount.ratio)) {
        bestDiscount = discount
      }
    }
  }

  const ordinary = props.model.ordinary_pricing
  return (
    <section>
      <GroupSectionHeading
        title={t('Pricing by Group')}
        discount={bestDiscount}
        control={sortControl}
      />
      <Tabs
        key={props.model.model_name}
        defaultValue={ordinary ? ORDINARY_PRICING_TAB : variants[0].plugin_key}
      >
        <TabsList
          aria-label={t('Provider')}
          className='max-w-full flex-wrap justify-start group-data-horizontal/tabs:h-auto'
        >
          {ordinary && (
            <TabsTrigger value={ORDINARY_PRICING_TAB}>
              {t('Default price')}
            </TabsTrigger>
          )}
          {variants.map((variant) => (
            <TabsTrigger
              key={variant.plugin_key}
              value={variant.plugin_key}
              className='max-w-full min-w-0'
            >
              <PluginIcon
                plugin={{
                  key: variant.plugin_key,
                  name: variant.plugin_name,
                  icon: variant.icon,
                }}
                size={16}
              />
              <span className='truncate' title={variant.plugin_name}>
                {variant.plugin_name}
              </span>
            </TabsTrigger>
          ))}
        </TabsList>
        {ordinary && (
          <TabsContent value={ORDINARY_PRICING_TAB}>
            <ProviderGroupPricingSection
              {...props}
              model={withOrdinaryPricing(props.model)}
              hideTitle
            />
          </TabsContent>
        )}
        {variants.map((variant) => (
          <TabsContent key={variant.plugin_key} value={variant.plugin_key}>
            {variant.billing_expr || variant.billing_mode === 'ratio' ? (
              <ProviderGroupPricingSection
                {...props}
                model={withPluginPricing(props.model, variant)}
                hideTitle
              />
            ) : (
              <UnconfiguredTaskPricingNotice
                model={withPluginPricing(props.model, variant)}
              />
            )}
          </TabsContent>
        ))}
      </Tabs>
    </section>
  )
}

function ProviderGroupPricingSection(
  props: GroupPricingSectionProps & {
    hideTitle?: boolean
    /** Group order decided by the parent so every layout branch agrees */
    availableGroups?: string[]
    sortControl?: ReactNode
  }
) {
  const { t, i18n } = useTranslation()
  const showRechargePrice = props.showRechargePrice ?? false

  const availableGroups = useMemo(
    () =>
      props.availableGroups ??
      sortGroups(
        getAvailableGroups(props.model, props.usableGroup || {}),
        'auto',
        { autoGroups: props.autoGroups, groupRatios: props.groupRatio }
      ),
    [
      props.availableGroups,
      props.model,
      props.usableGroup,
      props.autoGroups,
      props.groupRatio,
    ]
  )

  const isTokenBased = isTokenBasedModel(props.model)
  const tokenUnitLabel = props.tokenUnit === 'K' ? '1K' : '1M'

  const extraPriceTypes = useMemo(() => {
    const types: { label: string; type: PriceType }[] = []
    if (props.model.cache_ratio != null) {
      types.push({ label: t('Cache'), type: 'cache' })
    }
    if (props.model.create_cache_ratio != null) {
      types.push({ label: t('Cache Write'), type: 'create_cache' })
    }
    if (props.model.image_ratio != null) {
      types.push({ label: t('Image'), type: 'image' })
    }
    if (props.model.audio_ratio != null) {
      types.push({ label: t('Audio In'), type: 'audio_input' })
    }
    if (
      props.model.audio_ratio != null &&
      props.model.audio_completion_ratio != null
    ) {
      types.push({ label: t('Audio Out'), type: 'audio_output' })
    }
    return types
  }, [props.model, t])

  // 标题展示该模型的实际最低折扣，分组行展示各分组自己的折扣。
  const originalPrice = props.originalPrice
  const bestDiscount = originalPrice
    ? computeModelDiscount(props.model, originalPrice)
    : null

  if (availableGroups.length === 0) {
    return (
      <section>
        {!props.hideTitle && (
          <GroupSectionHeading
            title={t('Pricing by Group')}
            discount={bestDiscount}
            control={props.sortControl}
          />
        )}
        <AutoGroupChain model={props.model} autoGroups={props.autoGroups} />
        <p className='text-muted-foreground text-sm'>
          {t(
            'This model is not available in any group, or no group pricing information is configured.'
          )}
        </p>
      </section>
    )
  }

  const thClass = cn(
    'text-muted-foreground py-2 text-xs font-medium whitespace-normal break-words',
    !props.model.billing_usage_schema && 'tracking-wider uppercase'
  )

  if (isDynamicPricingModel(props.model)) {
    const dynamicTiers = sortTiersForDisplay(
      props.model.billing_usage_schema
        ? inferFallbackTaskConditions(
            getTaskPricingDisplayTiers(
              props.model.billing_expr,
              props.model.billing_usage_schema
            ),
            props.model.billing_usage_schema
          )
        : getDynamicPricingTiers(props.model)
    )
    const hasRequestPrice = dynamicTiers.some(
      (tier) => !('unitPrices' in tier) && tier.billingUnit === 'request'
    )

    if (dynamicTiers.length === 0) {
      return (
        <section>
          {!props.hideTitle && (
            <GroupSectionHeading
              title={t('Pricing by Group')}
              discount={bestDiscount}
              control={props.sortControl}
            />
          )}
          <AutoGroupChain model={props.model} autoGroups={props.autoGroups} />
          <p className='text-muted-foreground text-sm'>
            {t('Prices vary by usage tier and request conditions')}
          </p>
        </section>
      )
    }

    const usageExampleRows = evaluateTaskUsageExamples(
      props.model.billing_expr,
      props.model.billing_usage_schema,
      props.model.billing_usage_examples
    )
    const priceFields = getDynamicPriceFields(dynamicTiers, {
      modelName: props.model.model_name,
      tokenUnit: props.tokenUnit,
      showRechargePrice,
      priceRate: props.priceRate,
      usdExchangeRate: props.usdExchangeRate,
      groupRatioMultiplier: 1,
      usageSchema: props.model.billing_usage_schema,
    })
    const formattedPricesByGroup = new Map(
      availableGroups.map((group) => {
        const ratio = getConfiguredGroupRatio(props.groupRatio, group)
        return [
          group,
          getDynamicFormattedPricesByTier(dynamicTiers, {
            modelName: props.model.model_name,
            tokenUnit: props.tokenUnit,
            showRechargePrice,
            priceRate: props.priceRate,
            usdExchangeRate: props.usdExchangeRate,
            groupRatioMultiplier: ratio,
            usageSchema: props.model.billing_usage_schema,
          }),
        ] as const
      })
    )

    return (
      <section>
        {!props.hideTitle && (
          <GroupSectionHeading
            title={t('Pricing by Group')}
            discount={bestDiscount}
            control={props.sortControl}
          />
        )}
        <AutoGroupChain model={props.model} autoGroups={props.autoGroups} />
        <div className='space-y-3'>
          {availableGroups.map((group) => {
            const ratio = getConfiguredGroupRatio(props.groupRatio, group)
            const formattedPricesByTier =
              formattedPricesByGroup.get(group) ??
              new Map<DynamicPricingTier, Map<string, string>>()
            // 每个分组展示它自己的实际折扣（而不是标题里的最低折扣）。
            const groupDiscount = originalPrice
              ? computeModelDiscount(props.model, {
                  ...originalPrice,
                  selectedGroup: group,
                })
              : null

            return (
              <div key={group} className='overflow-hidden rounded-lg border'>
                <div className='bg-muted/20 flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 border-b px-3 py-2'>
                  <div className='flex min-w-0 flex-wrap items-center gap-2'>
                    <GroupBadge group={group} size='sm' />
                    {groupDiscount && (
                      <OriginalPriceBadge discount={groupDiscount} />
                    )}
                  </div>
                  <span className='text-muted-foreground font-mono text-xs'>
                    {formatGroupRatioLabel(ratio, t('Free of charge'))}
                  </span>
                </div>
                <StaticDataTable
                  className='rounded-none border-0'
                  tableClassName='text-sm'
                  headerRowClassName='hover:bg-transparent'
                  data={dynamicTiers}
                  getRowKey={(tier, tierIndex) =>
                    `${group}-${tier.label}-${tierIndex}`
                  }
                  columns={[
                    ...(hasSimpleTaskPricing(props.model)
                      ? []
                      : [
                          {
                            id: 'tier',
                            header: props.model.billing_usage_schema
                              ? t('Applicable conditions')
                              : t('Tier'),
                            className: thClass,
                            cellClassName:
                              'text-muted-foreground py-2.5 whitespace-normal break-words',
                            cell: (tier: DynamicPricingTier) => {
                              if ('unitPrices' in tier) {
                                return (
                                  taskTierConditions(
                                    tier as ParsedTaskTier,
                                    props.model.billing_usage_schema,
                                    i18n.language,
                                    t
                                  ) ||
                                  t(
                                    dynamicTiers.length > 1
                                      ? 'Other cases'
                                      : 'All requests'
                                  )
                                )
                              }
                              const label = displayTierLabel(
                                tier,
                                i18n.language
                              )
                              if (label) return label
                              if (tier.conditionText) {
                                return (
                                  formatBillingCondition(
                                    tier.conditionText,
                                    t,
                                    i18n.language
                                  ) || t('Default')
                                )
                              }
                              if (tier.label && tier.label !== 'base') {
                                return tier.label
                              }
                              return t('Default')
                            },
                          },
                        ]),
                    ...priceFields.map((fieldEntry) => {
                      const unitLabelKey =
                        getDynamicPriceUnitLabelKey(fieldEntry)
                      let unitLabel = taskUsageUnitLabel(
                        fieldEntry,
                        i18n.language,
                        unitLabelKey ? t(unitLabelKey) : ''
                      )
                      if (!unitLabel && hasRequestPrice) {
                        unitLabel = t('{{unit}} tokens', {
                          unit: tokenUnitLabel,
                        })
                      }
                      const fieldLabel =
                        fieldEntry.labelKind === 'schema' ? (
                          <DynamicPriceEntryLabel entry={fieldEntry} />
                        ) : (
                          t(fieldEntry.shortLabel)
                        )
                      return {
                        id: fieldEntry.field,
                        header: unitLabel ? (
                          <>
                            {fieldLabel}
                            {` / ${unitLabel}`}
                          </>
                        ) : (
                          fieldLabel
                        ),
                        className: `${thClass} text-right`,
                        cellClassName: 'py-2.5 text-right font-mono',
                        cell: (tier: (typeof dynamicTiers)[number]) =>
                          formattedPricesByTier
                            .get(tier)
                            ?.get(fieldEntry.field) ?? '-',
                      }
                    }),
                  ]}
                />
                {usageExampleRows.length > 0 ? (
                  <div className='border-t'>
                    <div className='text-muted-foreground px-3 pt-2 text-[10px] font-medium tracking-wider uppercase'>
                      {t('Price examples')}
                    </div>
                    <StaticDataTable
                      className='rounded-none border-0'
                      tableClassName='text-sm'
                      headerRowClassName='hover:bg-transparent'
                      data={usageExampleRows}
                      getRowKey={(row) => `${group}-${row.label}`}
                      columns={[
                        {
                          id: 'spec',
                          header: t('Spec'),
                          className: thClass,
                          cellClassName: 'text-muted-foreground py-2.5',
                          cell: (row) => row.label,
                        },
                        {
                          id: 'price',
                          header: t('Example price'),
                          className: `${thClass} text-right`,
                          cellClassName: 'py-2.5 text-right font-mono',
                          cell: (row) =>
                            `≈ ${formatTaskUsageUnitPrice(row.total, {
                              tokenUnit: props.tokenUnit,
                              showRechargePrice,
                              priceRate: props.priceRate,
                              usdExchangeRate: props.usdExchangeRate,
                              groupRatioMultiplier: ratio,
                            })}`,
                        },
                      ]}
                    />
                    <p className='text-muted-foreground/40 px-3 pb-2 text-[10px]'>
                      {t('Approximate prices for common specs.')}
                    </p>
                  </div>
                ) : null}
              </div>
            )
          })}
          <p className='text-muted-foreground/40 mt-1.5 text-[10px]'>
            {dynamicTiers.some(
              (tier) => 'unitPrices' in tier || tier.billingUnit === 'request'
            )
              ? t('Prices shown per usage unit')
              : t('Prices shown per {{unit}} tokens', { unit: tokenUnitLabel })}
          </p>
        </div>
      </section>
    )
  }

  if (isUnconfiguredTaskUsageModel(props.model)) {
    return (
      <section>
        {!props.hideTitle && (
          <GroupSectionHeading
            title={t('Pricing by Group')}
            discount={bestDiscount}
            control={props.sortControl}
          />
        )}
        <AutoGroupChain model={props.model} autoGroups={props.autoGroups} />
        <UnconfiguredTaskPricingNotice model={props.model} />
      </section>
    )
  }

  // A group forced price replaces the model's own pricing entirely, so the
  // per-token columns would otherwise quote a price nobody is charged.
  const formatForcedGroupPrice = (forcedPrice: number) =>
    formatBillingCurrencyFromUSD(
      showRechargePrice
        ? (forcedPrice * props.priceRate) / props.usdExchangeRate
        : forcedPrice,
      { digitsLarge: 4, digitsSmall: 6, abbreviate: false }
    )
  const forcedPriceGroups = availableGroups.filter(
    (group) => getGroupForcedPrice(props.groupForcedPrice, group) !== undefined
  )

  const renderGroupPrice = (group: string, type: PriceType) => {
    const forcedPrice = getGroupForcedPrice(props.groupForcedPrice, group)
    if (forcedPrice !== undefined) return formatForcedGroupPrice(forcedPrice)
    return formatGroupPrice(
      props.model,
      group,
      type,
      props.tokenUnit,
      showRechargePrice,
      props.priceRate,
      props.usdExchangeRate,
      props.groupRatio
    )
  }
  const renderFixedGroupPrice = (group: string) => {
    const forcedPrice = getGroupForcedPrice(props.groupForcedPrice, group)
    if (forcedPrice !== undefined) return formatForcedGroupPrice(forcedPrice)
    return formatFixedPrice(
      props.model,
      group,
      showRechargePrice,
      props.priceRate,
      props.usdExchangeRate,
      props.groupRatio
    )
  }

  return (
    <section>
      {!props.hideTitle && (
        <GroupSectionHeading
          title={t('Pricing by Group')}
          discount={bestDiscount}
          control={props.sortControl}
        />
      )}
      <AutoGroupChain model={props.model} autoGroups={props.autoGroups} />
      <StaticDataTable
        className='-mx-4 rounded-none border-0 sm:mx-0'
        tableClassName='text-sm'
        headerRowClassName='hover:bg-transparent'
        data={availableGroups}
        getRowKey={(group) => group}
        columns={[
          {
            id: 'group',
            header: t('Group'),
            className: thClass,
            cellClassName: 'py-2.5',
            cell: (group) => <GroupBadge group={group} size='sm' />,
          },
          {
            id: 'ratio',
            header: t('Ratio'),
            className: thClass,
            cellClassName: 'text-muted-foreground py-2.5 font-mono',
            cell: (group) =>
              formatGroupRatioLabel(
                getConfiguredGroupRatio(props.groupRatio, group),
                t('Free of charge')
              ),
          },
          ...(isTokenBased
            ? [
                {
                  id: 'input',
                  header: t('Input'),
                  className: `${thClass} text-right`,
                  cellClassName: 'py-2.5 text-right font-mono',
                  cell: (group: string) => renderGroupPrice(group, 'input'),
                },
                {
                  id: 'output',
                  header: t('Output'),
                  className: `${thClass} text-right`,
                  cellClassName: 'py-2.5 text-right font-mono',
                  cell: (group: string) => renderGroupPrice(group, 'output'),
                },
                ...extraPriceTypes.map((ep) => ({
                  id: ep.type,
                  header: ep.label,
                  className: `${thClass} text-right`,
                  cellClassName: 'py-2.5 text-right font-mono',
                  cell: (group: string) => renderGroupPrice(group, ep.type),
                })),
              ]
            : [
                {
                  id: 'price',
                  header: t('Price'),
                  className: `${thClass} text-right`,
                  cellClassName: 'py-2.5 text-right font-mono',
                  cell: renderFixedGroupPrice,
                },
              ]),
          ...(originalPrice
            ? [
                {
                  id: 'discount',
                  header: t('Discount'),
                  className: `${thClass} text-right`,
                  cellClassName: 'py-2.5 text-right',
                  // 每个分组展示它自己的实际折扣，而不是小节标题里的最低折扣。
                  cell: (group: string) => {
                    const discount = computeModelDiscount(props.model, {
                      ...originalPrice,
                      selectedGroup: group,
                    })
                    if (!discount) {
                      return <span className='text-muted-foreground/50'>—</span>
                    }
                    return <OriginalPriceBadge discount={discount} />
                  },
                },
              ]
            : []),
        ]}
      />
      <div className='-mx-4 sm:mx-0'>
        {isTokenBased && (
          <p className='text-muted-foreground/40 mt-1.5 px-4 text-[10px] sm:px-0'>
            {t('Prices shown per {{unit}} tokens', { unit: tokenUnitLabel })}
          </p>
        )}
        {forcedPriceGroups.length > 0 && (
          <p className='text-muted-foreground/40 mt-1.5 px-4 text-[10px] sm:px-0'>
            {t(
              'Groups with a forced price charge one flat amount per request: {{groups}}',
              {
                groups: forcedPriceGroups.join(', '),
              }
            )}
          </p>
        )}
      </div>
    </section>
  )
}

const TAB_VALUES = ['overview', 'performance', 'api'] as const
type TabValue = (typeof TAB_VALUES)[number]

const TAB_META: Record<
  TabValue,
  { icon: React.ComponentType<{ className?: string }>; labelKey: string }
> = {
  overview: { icon: Info, labelKey: 'Overview' },
  performance: { icon: HeartPulse, labelKey: 'Performance' },
  api: { icon: Code2, labelKey: 'API' },
}

export interface ModelDetailsContentProps {
  model: PricingModel
  groupRatio: Record<string, number>
  /** Groups that charge one flat USD price per request instead of a model price */
  groupForcedPrice?: Record<string, number>
  usableGroup: Record<string, string>
  endpointMap: Record<string, { path?: string; method?: string }>
  autoGroups: string[]
  priceRate: number
  usdExchangeRate: number
  tokenUnit: TokenUnit
  showRechargePrice?: boolean
  /** Group filter active in the model square; scopes the model-level success rate */
  selectedGroup?: string
  /** Whether the site configured an Auto Group Chain, which bounds the success rate */
  hasAutoGroupChain?: boolean
  /** Selected score dimension: drives the tier badge and the highlighted score */
  dimension?: ScoreDimension
  /**
   * Original-price scope. Undefined when the feature is off site-wide or the
   * visitor turned it off, which hides every original price and discount.
   */
  originalPrice?: OriginalPriceContext
}

export function ModelDetailsContent(props: ModelDetailsContentProps) {
  const { t, i18n } = useTranslation()
  const language = i18n.resolvedLanguage || i18n.language
  const showRechargePrice = props.showRechargePrice ?? false
  const scoreDimension = props.dimension ?? DEFAULT_SCORE_DIMENSION
  // 「全部分组」不带 group，让后端按自动分组链统计；选中某分组时只看该分组。
  const perfGroup =
    props.selectedGroup && props.selectedGroup !== FILTER_ALL
      ? props.selectedGroup
      : undefined
  // The group pricing tabs list a model-level base price beside the plugin
  // prices.
  const baseModel = useMemo(() => withBasePricing(props.model), [props.model])
  const billingTime = useBillingTime(baseModel.billing_expr)
  const originalPriceContext = useMemo(() => {
    if (!props.originalPrice) return undefined
    const now =
      billingTime === undefined
        ? props.originalPrice.now
        : new Date(billingTime)
    return {
      ...props.originalPrice,
      showRechargePrice,
      priceRate: props.priceRate,
      usdExchangeRate: props.usdExchangeRate,
      ...(now ? { now } : {}),
    }
  }, [
    props.originalPrice,
    billingTime,
    showRechargePrice,
    props.priceRate,
    props.usdExchangeRate,
  ])

  // A single flat tier already reads as ordinary usage-based pricing in the
  // price card above, so the tier/condition breakdown would only contradict
  // the badge.
  const isDynamic =
    isDynamicPricingModel(baseModel) &&
    getSingleTierBillingUnit(baseModel) === null

  const simpleTaskPricing = hasSimpleTaskPricing(baseModel)
  const taskTiers = getTaskPricingDisplayTiers(
    baseModel.billing_expr,
    baseModel.billing_usage_schema
  )
  const showBasePrices =
    !baseModel.billing_usage_schema ||
    simpleTaskPricing ||
    taskTiers.length === 0

  const originalDiscount = originalPriceContext
    ? computeModelDiscount(props.model, originalPriceContext)
    : null
  const mediaMatrix = useMemo(
    () => buildMediaPriceMatrix(baseModel, originalPriceContext, language),
    [baseModel, originalPriceContext, language]
  )
  const showMediaMatrix = Boolean(
    mediaMatrix &&
    (mediaMatrix.rows.length > 1 || mediaMatrix.summaryRows.length > 1)
  )

  return (
    <div className='@container/details space-y-4'>
      <ModelHeader model={props.model} dimension={scoreDimension} />

      <Tabs defaultValue='overview' className='gap-4'>
        <TabsList className='bg-muted/60 grid w-full grid-cols-3 gap-1 rounded-lg p-1 group-data-horizontal/tabs:h-auto'>
          {TAB_VALUES.map((value) => {
            const Icon = TAB_META[value].icon
            return (
              <TabsTrigger
                key={value}
                value={value}
                className='h-8 min-w-0 gap-1.5 rounded-md px-3 text-xs sm:text-sm'
              >
                <Icon className='size-3.5' />
                <span className='truncate'>{t(TAB_META[value].labelKey)}</span>
              </TabsTrigger>
            )
          })}
        </TabsList>

        <TabsContent value='overview' className='space-y-6 outline-none'>
          <OverviewSummaryGrid model={props.model} group={perfGroup} />

          <section className='bg-card/60 space-y-5 rounded-xl border p-4 shadow-sm'>
            <SectionTitle>{t('Pricing')}</SectionTitle>
            {showMediaMatrix && mediaMatrix && (
              <MediaPricingTable
                model={baseModel}
                matrix={mediaMatrix}
                context={originalPriceContext}
                options={{
                  tokenUnit: props.tokenUnit,
                  showRechargePrice,
                  priceRate: props.priceRate,
                  usdExchangeRate: props.usdExchangeRate,
                  groupRatioMultiplier: 1,
                }}
                variant='detail'
              />
            )}
            {!showMediaMatrix && showBasePrices && (
              <PriceSection
                model={baseModel}
                priceRate={props.priceRate}
                usdExchangeRate={props.usdExchangeRate}
                tokenUnit={props.tokenUnit}
                showRechargePrice={showRechargePrice}
              />
            )}
            {!showMediaMatrix && isDynamic && !simpleTaskPricing && (
              <DynamicPricingBreakdown
                modelName={baseModel.model_name}
                billingExpr={baseModel.billing_expr}
                usageSchema={baseModel.billing_usage_schema}
                taskPriceOptions={{
                  showRechargePrice,
                  priceRate: props.priceRate,
                  usdExchangeRate: props.usdExchangeRate,
                }}
              />
            )}
            {!showMediaMatrix && originalPriceContext && (
              <OriginalPriceSection
                model={props.model}
                discount={originalDiscount}
                tokenUnit={props.tokenUnit}
                context={originalPriceContext}
              />
            )}
            <GroupPricingSection
              model={props.model}
              groupRatio={props.groupRatio}
              groupForcedPrice={props.groupForcedPrice}
              usableGroup={props.usableGroup}
              autoGroups={props.autoGroups}
              priceRate={props.priceRate}
              usdExchangeRate={props.usdExchangeRate}
              tokenUnit={props.tokenUnit}
              showRechargePrice={showRechargePrice}
              originalPrice={originalPriceContext}
            />
          </section>

          <ModelBackendDetailsSection model={props.model} />
        </TabsContent>

        <TabsContent value='performance' className='outline-none'>
          <Suspense fallback={<DetailsPanelFallback />}>
            <LazyModelDetailsPerformance
              model={props.model}
              group={perfGroup}
              autoChainConfigured={props.hasAutoGroupChain}
              groupRatio={props.groupRatio}
            />
          </Suspense>
        </TabsContent>

        <TabsContent value='api' className='outline-none'>
          <Suspense fallback={<DetailsPanelFallback />}>
            <LazyModelDetailsApi
              model={props.model}
              endpointMap={props.endpointMap}
            />
          </Suspense>
        </TabsContent>
      </Tabs>
    </div>
  )
}

// ----------------------------------------------------------------------------
// Drawer & page wrappers
// ----------------------------------------------------------------------------

export interface ModelDetailsDrawerProps extends ModelDetailsContentProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function ModelDetailsDrawer(props: ModelDetailsDrawerProps) {
  const { t } = useTranslation()
  const { open, onOpenChange, ...contentProps } = props

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side='right'
        className={sideDrawerContentClassName(
          'sm:max-w-2xl lg:max-w-3xl xl:max-w-4xl 2xl:max-w-5xl'
        )}
      >
        <SheetHeader className='sr-only'>
          <SheetTitle>{props.model.model_name}</SheetTitle>
          <SheetDescription>{t('Model details')}</SheetDescription>
        </SheetHeader>
        <div className='flex-1 overflow-y-auto px-4 pt-11 pb-5 sm:px-6 sm:pt-12 sm:pb-6'>
          <ModelDetailsContent {...contentProps} />
        </div>
      </SheetContent>
    </Sheet>
  )
}

export function ModelDetails() {
  const { t } = useTranslation()
  const { modelId } = useParams({ from: '/pricing/$modelId/' })
  const search = useSearch({ from: '/pricing/$modelId/' })
  const navigate = useNavigate()

  const {
    models,
    groupRatio,
    groupForcedPrice,
    usableGroup,
    endpointMap,
    autoGroups,
    autoGroupChain,
    originalPriceSettings,
    isLoading,
    priceRate,
    usdExchangeRate,
    defaults,
  } = usePricingData()

  const [showOriginalPrice] = useOriginalPriceToggle(
    originalPriceSettings?.show_by_default === true
  )
  // 独立详情页没有工具栏，开关沿用访客在模型广场保存的显示偏好。
  const originalPriceContext = useOriginalPriceContext({
    settings: originalPriceSettings,
    visible: showOriginalPrice,
    usdExchangeRate,
    showRechargePrice: search.rechargePrice ?? false,
    priceRate,
    groupRatio,
    groupForcedPrice,
    selectedGroup: search.group,
    autoGroups: autoGroupChain,
  })

  const tokenUnit: TokenUnit =
    search.tokenUnit === 'K' ? 'K' : DEFAULT_TOKEN_UNIT

  // 维度取自 URL，其次是后台配置的默认维度：独立详情页因此与模型广场的口径一致，
  // 从广场带 ?dimension= 进来时也能保持同一视角。维度不在本页切换。
  const configuredDimension = isScoreDimension(defaults?.dimension)
    ? defaults.dimension
    : DEFAULT_SCORE_DIMENSION
  const scoreDimension = isScoreDimension(search.dimension)
    ? search.dimension
    : configuredDimension

  const model = useMemo(() => {
    if (!models || !modelId) return null
    return models.find((m) => m.model_name === modelId) || null
  }, [models, modelId])

  const handleBack = () => {
    navigate({ to: '/pricing', search })
  }

  if (isLoading) {
    return (
      <PublicLayout>
        <div className='mx-auto max-w-5xl px-4 sm:px-6'>
          <Skeleton className='mb-4 h-5 w-16' />
          <div className='space-y-2'>
            <Skeleton className='h-7 w-64' />
            <Skeleton className='h-4 w-40' />
            <Skeleton className='h-4 w-full max-w-md' />
          </div>
          <div className='mt-6 grid grid-cols-2 gap-2 sm:grid-cols-4'>
            {MODEL_DETAILS_SKELETON_KEYS.map((key) => (
              <Skeleton key={`metric-${key}`} className='h-16 w-full' />
            ))}
          </div>
          <div className='mt-6 space-y-3'>
            {MODEL_DETAILS_SKELETON_KEYS.map((key) => (
              <Skeleton key={`section-${key}`} className='h-24 w-full' />
            ))}
          </div>
        </div>
      </PublicLayout>
    )
  }

  if (!model) {
    return (
      <PublicLayout>
        <div className='mx-auto max-w-2xl px-4 text-center sm:px-6'>
          <h2 className='mb-1 text-base font-semibold'>
            {t('Model not found')}
          </h2>
          <p className='text-muted-foreground mb-4 text-sm'>
            {t("The model you're looking for doesn't exist.")}
          </p>
          <Button onClick={handleBack} variant='outline' size='sm'>
            {t('Back to Models')}
          </Button>
        </div>
      </PublicLayout>
    )
  }

  return (
    <PublicLayout>
      <div className='mx-auto max-w-5xl px-4 sm:px-6'>
        <Button
          variant='ghost'
          size='sm'
          onClick={handleBack}
          className='text-muted-foreground hover:text-foreground mb-4 h-auto gap-1 px-0 py-1 text-xs'
        >
          <ArrowLeft className='size-3.5' />
          {t('Back')}
        </Button>

        <ModelDetailsContent
          model={model}
          dimension={scoreDimension}
          groupRatio={groupRatio || {}}
          groupForcedPrice={groupForcedPrice || {}}
          usableGroup={usableGroup || {}}
          autoGroups={autoGroups || []}
          priceRate={priceRate ?? 1}
          usdExchangeRate={usdExchangeRate ?? 1}
          tokenUnit={tokenUnit}
          showRechargePrice={search.rechargePrice ?? false}
          selectedGroup={search.group}
          hasAutoGroupChain={(autoGroupChain || []).length > 0}
          originalPrice={originalPriceContext}
          endpointMap={
            (endpointMap as Record<
              string,
              { path?: string; method?: string }
            >) || {}
          }
        />
      </div>
    </PublicLayout>
  )
}
