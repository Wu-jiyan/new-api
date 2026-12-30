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
import { Link } from '@tanstack/react-router'
import type {
  ColumnDef,
  PaginationState,
  Row,
  VisibilityState,
} from '@tanstack/react-table'
import { useState, useCallback, useMemo, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'

import {
  DataTablePagination,
  DataTableRow,
  DataTableView,
  useDataTable,
  type DataTablePinnedColumn,
} from '@/components/data-table'
import { useMediaQuery } from '@/hooks'
import { getLobeIcon } from '@/lib/lobe-icon'

import { DEFAULT_PRICING_PAGE_SIZE, DEFAULT_TOKEN_UNIT } from '../constants'
import type { OriginalPriceContext } from '../lib/original-price'
import type { PricingModel, TokenUnit } from '../types'
import { usePricingColumns } from './pricing-columns'

// Below md the table keeps only the columns needed to pick a model (name,
// billing type, price); the rest stay available in the card view and on wider
// screens. The first column is pinned so the model name stays visible while
// the remaining columns scroll inside the table container.
const MOBILE_HIDDEN_COLUMNS: VisibilityState = {
  cached_price: false,
  vendor_name: false,
  tags: false,
  supported_endpoint_types: false,
  enable_groups: false,
}

const PINNED_COLUMNS: DataTablePinnedColumn[] = [
  { columnId: 'model_name', side: 'left' },
]

function PricingModelNameLink(props: { model: PricingModel }) {
  const model = props.model
  const modelIconKey = model.icon || model.vendor_icon
  const modelIcon = modelIconKey ? getLobeIcon(modelIconKey, 14) : null

  return (
    <div className='flex max-w-full min-w-0 items-center gap-2'>
      {modelIcon}
      <Link
        to='/pricing/$modelId'
        params={{ modelId: model.model_name }}
        title={model.model_name}
        aria-label={model.model_name}
        onClick={(event) => event.stopPropagation()}
        className='focus-visible:ring-ring/50 min-w-0 truncate rounded-sm font-mono text-sm font-medium underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:outline-none'
      >
        {model.model_name}
      </Link>
    </div>
  )
}

export interface PricingTableProps {
  models: PricingModel[]
  isLoading?: boolean
  priceRate?: number
  usdExchangeRate?: number
  tokenUnit?: TokenUnit
  showRechargePrice?: boolean
  selectedGroup?: string
  /** Groups that charge one flat USD price per request instead of a model price */
  groupForcedPrice?: Record<string, number>
  /** Original-price scope; undefined hides the feature in the price column */
  originalPrice?: OriginalPriceContext
  onModelClick?: (modelName: string) => void
}

export function PricingTable(props: PricingTableProps) {
  const { t } = useTranslation()
  const {
    models,
    isLoading = false,
    priceRate = 1,
    usdExchangeRate = 1,
    tokenUnit = DEFAULT_TOKEN_UNIT,
    showRechargePrice = false,
    selectedGroup,
    groupForcedPrice,
    originalPrice,
    onModelClick,
  } = props

  const [pagination, setPagination] = useState<PaginationState>({
    pageIndex: 0,
    pageSize: DEFAULT_PRICING_PAGE_SIZE,
  })

  const columns = usePricingColumns({
    tokenUnit,
    priceRate,
    usdExchangeRate,
    showRechargePrice,
    selectedGroup,
    groupForcedPrice,
    originalPrice,
  }).map((column): ColumnDef<PricingModel> => {
    // The model name is the keyboard/screen-reader entry point; the row click
    // below only stays as a pointer convenience.
    if (!('accessorKey' in column) || column.accessorKey !== 'model_name') {
      return column
    }
    return {
      ...column,
      cell: ({ row }) => <PricingModelNameLink model={row.original} />,
    }
  })

  const isMediumUp = useMediaQuery('(min-width: 768px)')
  const columnVisibility = useMemo<VisibilityState>(
    () => (isMediumUp ? {} : MOBILE_HIDDEN_COLUMNS),
    [isMediumUp]
  )

  const { table } = useDataTable({
    data: models,
    columns,
    pageCount: Math.ceil(models.length / pagination.pageSize),
    pagination,
    onPaginationChange: setPagination,
    manualPagination: false,
    withFilteredRowModel: false,
    withSortedRowModel: false,
    withFacetedRowModel: false,
    columnVisibility,
  })

  const handleRowClick = useCallback(
    (model: PricingModel) => {
      onModelClick?.(model.model_name)
    },
    [onModelClick]
  )

  const handleRowKeyDown = useCallback(
    (event: KeyboardEvent<HTMLTableRowElement>, model: PricingModel) => {
      // Link clicks/keystrokes and any other inner control handle themselves.
      if (event.target !== event.currentTarget) return
      if (event.key !== 'Enter' && event.key !== ' ') return
      event.preventDefault()
      onModelClick?.(model.model_name)
    },
    [onModelClick]
  )

  return (
    <div className='max-w-full min-w-0 space-y-4'>
      <DataTableView
        table={table}
        isLoading={isLoading}
        emptyTitle={t('No Models Found')}
        emptyDescription={t('No models match your current filters.')}
        skeletonKeyPrefix='pricing-skeleton'
        applyHeaderSize
        pinnedColumns={PINNED_COLUMNS}
        containerClassName='min-w-0 max-w-full overflow-hidden rounded-lg border'
        getColumnClassName={(_columnId, kind) =>
          kind === 'header' ? 'text-muted-foreground font-medium' : undefined
        }
        renderRow={(row: Row<PricingModel>, helpers) => (
          <DataTableRow
            key={row.id}
            row={row}
            // renderRow replaces the default row, so carry the resolved
            // pinned-column classes onto every cell explicitly.
            getColumnClassName={(columnId) =>
              helpers.getCellClassName(columnId)
            }
            tabIndex={0}
            className='hover:bg-muted/30 focus-visible:bg-muted/30 focus-visible:ring-ring/50 cursor-pointer transition-colors focus-visible:ring-2 focus-visible:outline-none focus-visible:ring-inset'
            onClick={() => handleRowClick(row.original)}
            onKeyDown={(event) => handleRowKeyDown(event, row.original)}
          />
        )}
      />

      {!isLoading && models.length > 0 && <DataTablePagination table={table} />}
    </div>
  )
}
