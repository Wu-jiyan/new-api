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
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { memo, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import type { CharacterView } from '@/features/character/types'
import { getPerfMetricsSummary } from '@/features/performance-metrics/api'
import { useMediaQuery } from '@/hooks'
import { requireServerSuccess } from '@/lib/server-error-message'

import { DEFAULT_TOKEN_UNIT, FILTER_ALL } from '../constants'
import type { OriginalPriceContext } from '../lib/original-price'
import { cardPageSizeForColumns, gridColumnsFor } from '../lib/page-size'
import type { ScoreDimension } from '../lib/scores'
import type { PricingModel, TokenUnit } from '../types'
import { ModelCard } from './model-card'
import type { ModelPerfBadgeData } from './model-perf-badge'

export interface ModelCardGridProps {
  models: PricingModel[]
  onModelClick: (modelName: string) => void
  priceRate?: number
  usdExchangeRate?: number
  tokenUnit?: TokenUnit
  showRechargePrice?: boolean
  selectedGroup?: string
  /** Groups that charge one flat USD price per request instead of a model price */
  groupForcedPrice?: Record<string, number>
  characterMap?: ReadonlyMap<string, CharacterView>
  dimension?: ScoreDimension
  /** Original-price scope; undefined hides the feature on every card */
  originalPrice?: OriginalPriceContext
}

const EMPTY_CHARACTER_MAP = new Map<string, CharacterView>()

export const ModelCardGrid = memo(function ModelCardGrid(
  props: ModelCardGridProps
) {
  const { t } = useTranslation()
  const [page, setPage] = useState(1)
  // 每页卡片数跟随实际渲染的列数（1 / 2 / 3 列），保证翻页后最后一行是满的。
  const isWide = useMediaQuery('(min-width: 1280px)')
  const isMedium = useMediaQuery('(min-width: 768px)')
  const columns = gridColumnsFor(isMedium, isWide)
  const pageSize = cardPageSizeForColumns(columns)
  const tokenUnit = props.tokenUnit ?? DEFAULT_TOKEN_UNIT

  // 筛选、搜索或排序会产出新的模型列表，断点变化会改变每页容量；两者都
  // 让旧页码失去意义，回到第 1 页。直接跟踪输入来源而不是在 effect 里补
  // 一步，避免新列表先闪一帧旧页码。
  const [pageSource, setPageSource] = useState({
    models: props.models,
    pageSize,
  })
  if (pageSource.models !== props.models || pageSource.pageSize !== pageSize) {
    setPageSource({ models: props.models, pageSize })
    setPage(1)
  }

  const totalPages = Math.max(1, Math.ceil(props.models.length / pageSize))
  const currentPage = Math.min(page, totalPages)

  const pagedModels = useMemo(() => {
    const start = (currentPage - 1) * pageSize
    return props.models.slice(start, start + pageSize)
  }, [currentPage, pageSize, props.models])
  const recentModels = pagedModels.map((model) => model.model_name || '')
  // 卡片上的成功率跟随当前分组筛选：选中某个分组就只看它，否则看自动分组链。
  const perfScopeGroup =
    props.selectedGroup && props.selectedGroup !== FILTER_ALL
      ? props.selectedGroup
      : undefined
  const perfQuery = useQuery({
    // 未筛选分组时保持原来的 key，切换分组才另起一份缓存。
    queryKey: [
      'perf-metrics-summary',
      24,
      recentModels,
      ...(perfScopeGroup ? [perfScopeGroup] : []),
    ],
    queryFn: async () =>
      requireServerSuccess(
        await getPerfMetricsSummary(24, recentModels, perfScopeGroup)
      ),
    enabled: recentModels.length > 0,
    staleTime: 60 * 1000,
    retry: false,
  })

  const perfMap = useMemo(() => {
    const map = new Map<string, ModelPerfBadgeData>()
    for (const model of perfQuery.data?.data?.models ?? []) {
      map.set(model.model_name, {
        ...model,
        // Older backends omit TTFT and the cache rate; the badge then shows
        // its em dash placeholders instead of a fabricated number.
        avg_ttft_ms: model.avg_ttft_ms ?? 0,
        cache: model.cache ?? { rate: 0, users: 0, requests: 0, known: false },
        window_start: perfQuery.data?.data.window_start,
        window_end: perfQuery.data?.data.window_end,
      })
    }
    for (const [name, series] of Object.entries(
      perfQuery.data?.data?.recent_success_series ?? {}
    )) {
      const existing = map.get(name)
      map.set(name, {
        avg_latency_ms: existing?.avg_latency_ms ?? Number.NaN,
        avg_ttft_ms: existing?.avg_ttft_ms ?? Number.NaN,
        avg_tps: existing?.avg_tps ?? Number.NaN,
        success_rate: existing?.success_rate ?? Number.NaN,
        cache: existing?.cache ?? {
          rate: 0,
          users: 0,
          requests: 0,
          known: false,
        },
        window_start: existing?.window_start,
        window_end: existing?.window_end,
        recent_success_series: series,
      })
    }
    return map
  }, [perfQuery.data])

  const characterMap = props.characterMap ?? EMPTY_CHARACTER_MAP

  if (props.models.length === 0) {
    return null
  }

  return (
    <div className='flex flex-col gap-4 sm:gap-5'>
      <div className='grid grid-cols-1 gap-3 sm:gap-4 md:grid-cols-2 xl:grid-cols-3'>
        {pagedModels.map((model) => (
          <ModelCard
            key={model.id ?? model.model_name}
            model={model}
            tokenUnit={tokenUnit}
            priceRate={props.priceRate}
            usdExchangeRate={props.usdExchangeRate}
            showRechargePrice={props.showRechargePrice}
            selectedGroup={props.selectedGroup}
            groupForcedPrice={props.groupForcedPrice}
            perf={perfMap.get(model.model_name || '')}
            character={characterMap.get(model.model_name || '')}
            dimension={props.dimension}
            originalPrice={props.originalPrice}
            onClick={props.onModelClick}
          />
        ))}
      </div>

      {totalPages > 1 && (
        <div className='text-muted-foreground flex flex-col items-center justify-between gap-3 border-t px-4 py-3 text-sm sm:flex-row'>
          <p className='text-muted-foreground'>
            {t('Page {{current}} of {{total}}', {
              current: currentPage,
              total: totalPages,
            })}
          </p>
          <div className='flex items-center gap-2'>
            <Button
              type='button'
              variant='outline'
              size='sm'
              onClick={() => setPage((current) => Math.max(1, current - 1))}
              disabled={currentPage <= 1}
              className='gap-1.5'
            >
              <ChevronLeft className='size-4' />
              {t('Previous page')}
            </Button>
            <Button
              type='button'
              variant='outline'
              size='sm'
              onClick={() =>
                setPage((current) => Math.min(totalPages, current + 1))
              }
              disabled={currentPage >= totalPages}
              className='gap-1.5'
            >
              {t('Next page')}
              <ChevronRight className='size-4' />
            </Button>
          </div>
        </div>
      )}
    </div>
  )
})
