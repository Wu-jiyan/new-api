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
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import {
  StaticDataTable,
  type StaticDataTableColumn,
} from '@/components/data-table'
import { formatLocalCurrencyAmount } from '@/lib/currency'
import { cn } from '@/lib/utils'

import {
  formatTaskUsageUnitPrice,
  type DynamicPriceOptions,
} from '../lib/dynamic-price'
import type { MediaPriceMatrix, MediaPriceUnit } from '../lib/media-pricing'
import {
  convertOriginalPriceAmount,
  type OriginalPriceContext,
} from '../lib/original-price'
import { formatTaskConditionValue } from '../lib/tier-display'
import type { PricingModel } from '../types'
import {
  OriginalPriceAmount,
  OriginalPriceBadge,
} from './original-price-display'

const AMOUNT_FORMAT = {
  digitsLarge: 4,
  digitsSmall: 6,
  abbreviate: false,
} as const

type TableRow = {
  key: string
  label: string
  seconds: number | null
  durationFallback?: boolean
  paidMin: number | null
  paidMax: number | null
  paidUnit: MediaPriceUnit | null
  officialMin: number | null
  officialMax: number | null
  officialUnit: MediaPriceUnit | null
  discount: MediaPriceMatrix['rows'][number]['discount']
}

export function MediaPricingTable(props: {
  model: PricingModel
  matrix: MediaPriceMatrix
  context?: OriginalPriceContext
  options: Pick<
    DynamicPriceOptions,
    | 'tokenUnit'
    | 'showRechargePrice'
    | 'priceRate'
    | 'usdExchangeRate'
    | 'groupRatioMultiplier'
  >
  variant: 'card' | 'detail'
  className?: string
}) {
  const { t, i18n } = useTranslation()
  const language = i18n.resolvedLanguage || i18n.language
  const detailRows =
    props.matrix.rows.length <= 16
      ? props.matrix.rows.map((row) => ({
          key: row.key,
          label: row.label,
          seconds: row.seconds,
          durationFallback: row.durationFallback,
          paidMin: row.paidAmount,
          paidMax: row.paidAmount,
          paidUnit: row.paidUnit,
          officialMin: row.officialAmount,
          officialMax: row.officialAmount,
          officialUnit: row.officialUnit,
          discount: row.discount,
        }))
      : props.matrix.summaryRows.map((row) => ({
          ...row,
          seconds: null,
        }))
  const rows: TableRow[] =
    props.variant === 'detail'
      ? detailRows
      : props.matrix.summaryRows.map((row) => ({ ...row, seconds: null }))
  if (rows.length === 0) return null
  const original = props.model.original_price
  const showOfficial =
    Boolean(props.context && original) &&
    rows.some((row) => row.officialMin !== null)

  const unitLabel = (unit: MediaPriceUnit | null): string => {
    if (unit === 'second') return t('s')
    if (unit === 'image') return t('image')
    if (unit === 'request') return t('request')
    return ''
  }

  const formatPaid = (row: TableRow): string => {
    if (row.paidMin === null) return '-'
    const min = formatTaskUsageUnitPrice(row.paidMin, props.options)
    const max =
      row.paidMax !== null && row.paidMax !== row.paidMin
        ? formatTaskUsageUnitPrice(row.paidMax, props.options)
        : null
    const amount = max ? `${min} – ${max}` : min
    const unit = unitLabel(row.paidUnit)
    return unit ? `${amount} / ${unit}` : amount
  }

  const renderOfficial = (row: TableRow): ReactNode => {
    if (row.officialMin === null || !original) return '-'
    const range =
      row.officialMax !== null && row.officialMax !== row.officialMin
    const unit = unitLabel(row.officialUnit)
    if (props.variant === 'card' && props.context) {
      const min = convertOriginalPriceAmount(
        row.officialMin,
        original,
        props.context
      )
      if (min === null) return '-'
      const max = range
        ? convertOriginalPriceAmount(
            row.officialMax as number,
            original,
            props.context
          )
        : null
      const amount =
        max !== null && max !== min
          ? `${formatLocalCurrencyAmount(min, AMOUNT_FORMAT)} – ${formatLocalCurrencyAmount(max, AMOUNT_FORMAT)}`
          : formatLocalCurrencyAmount(min, AMOUNT_FORMAT)
      return (
        <span className='font-mono tabular-nums'>
          {amount}
          {unit ? ` / ${unit}` : ''}
        </span>
      )
    }
    return (
      <span className='font-mono tabular-nums'>
        <OriginalPriceAmount
          amount={row.officialMin}
          currency={original.currency}
        />
        {range && (
          <>
            {' – '}
            <OriginalPriceAmount
              amount={row.officialMax as number}
              currency={original.currency}
            />
          </>
        )}
        {unit ? ` / ${unit}` : ''}
      </span>
    )
  }

  const columns: StaticDataTableColumn<TableRow>[] = [
    {
      id: 'spec',
      header: t('Spec'),
      cell: (row) => {
        let label = row.label || t('Default')
        let seconds = ''
        if (row.seconds !== null) {
          seconds = ` · ${formatTaskConditionValue(
            { field: 'seconds', value: String(row.seconds) },
            language
          )}`
        } else if (row.durationFallback) {
          if (row.label) seconds = ` · ${t('Other')}`
          else label = t('Other')
        }
        return (
          <span className='font-medium whitespace-nowrap'>
            {label}
            {seconds}
          </span>
        )
      },
    },
    {
      id: 'paid',
      header: t('Price'),
      className: 'text-right',
      cellClassName: 'text-right whitespace-nowrap',
      cell: (row) => (
        <span className='font-mono text-xs font-semibold tabular-nums'>
          {formatPaid(row)}
        </span>
      ),
    },
  ]
  if (showOfficial) {
    columns.push({
      id: 'official',
      header: t('Official price'),
      className: 'text-right',
      cellClassName: 'text-right whitespace-nowrap',
      cell: (row) => (
        <div className='flex min-w-0 flex-col items-end gap-0.5'>
          {renderOfficial(row)}
          {props.variant === 'card' && row.discount && (
            <OriginalPriceBadge
              discount={row.discount}
              className='px-1.5 py-0 text-[10px]'
            />
          )}
        </div>
      ),
    })
    if (props.variant === 'detail') {
      columns.push({
        id: 'discount',
        header: t('Discount'),
        className: 'text-right',
        cellClassName: 'text-right whitespace-nowrap',
        cell: (row) =>
          row.discount ? (
            <OriginalPriceBadge discount={row.discount} />
          ) : (
            <span className='text-muted-foreground'>-</span>
          ),
      })
    }
  }

  return (
    <StaticDataTable<TableRow>
      className={cn('overflow-hidden rounded-lg border', props.className)}
      tableClassName={
        props.variant === 'card'
          ? '[&_td]:px-2.5 [&_td]:py-1.5 [&_th]:px-2.5 [&_th]:py-1.5 text-xs'
          : 'text-sm'
      }
      headerRowClassName='hover:bg-transparent'
      data={rows}
      getRowKey={(row) => row.key}
      columns={columns}
    />
  )
}
