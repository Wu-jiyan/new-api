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
import { Bird, Candy, Gauge, Layers } from 'lucide-react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { Card } from '@/components/ui/card'
import { cn } from '@/lib/utils'

import {
  formatInterval,
  formatRemaining,
  remainingSeconds,
} from '../lib/format'
import { TONE_TEXT, type Intervals, type SummaryStats } from '../lib/quality'
import type { CheckTone } from '../types'
import { Sparkline, SummaryBars, SummaryRing } from './quality-charts'

type QualitySummaryProps = {
  stats: SummaryStats
  intervals: Intervals
  threshold: number
  nextRunAt: string | null
  running: boolean
  configEnabled: boolean
  now: number
}

type TileProps = {
  icon: ReactNode
  label: string
  value: string
  unit?: string
  note: ReactNode
  visual?: ReactNode
  border: string
}

function cellBorder(index: number): string {
  if (index === 0) return ''
  if (index === 1) return 'border-l'
  if (index === 2) return 'border-t sm:border-t-0 sm:border-l'
  return 'border-l border-t sm:border-t-0'
}

export function QualitySummary(props: QualitySummaryProps) {
  const { t } = useTranslation()
  const stats = props.stats
  const rate = stats.count ? (stats.good / stats.count) * 100 : 0

  let pelicanCountdown = t('Hourly on the hour')
  const seconds = remainingSeconds(props.nextRunAt, props.now)
  if (props.running) {
    pelicanCountdown = t('Hourly test running…')
  } else if (!props.configEnabled) {
    pelicanCountdown = t('Automatic checks paused')
  } else if (seconds != null) {
    pelicanCountdown = t('Next check in {{time}}', {
      time: formatRemaining(seconds),
    })
  }

  const tile = (tileProps: TileProps) => (
    <div
      className={cn(
        'border-border/60 relative min-w-0 px-4 py-4 sm:px-5',
        tileProps.border
      )}
    >
      <span className='text-muted-foreground flex items-center gap-1.5 text-[11px] font-medium'>
        {tileProps.icon}
        {tileProps.label}
      </span>
      <div className='mt-2 flex items-end justify-between gap-2'>
        <div className='text-2xl leading-none font-semibold tracking-tight tabular-nums sm:text-[1.7rem]'>
          {tileProps.value}
          {tileProps.unit != null && (
            <span className='text-muted-foreground ml-1 text-xs font-normal'>
              {tileProps.unit}
            </span>
          )}
        </div>
        {stats.count > 0 && tileProps.visual}
      </div>
      <p className='text-muted-foreground mt-1.5 min-h-4 text-[11px]'>
        {tileProps.note}
      </p>
    </div>
  )

  const healthyTone: CheckTone = stats.bad > 0 ? 'bad' : 'good'
  let healthyNote: ReactNode = t('No enabled group')
  if (stats.bad > 0) {
    healthyNote = (
      <span className={TONE_TEXT[healthyTone]}>
        {t('{{count}} degraded', { count: stats.bad })}
      </span>
    )
  } else if (stats.count > 0) {
    healthyNote = t('No degraded group')
  }

  return (
    <Card className='grid grid-cols-2 gap-0 overflow-hidden py-0 sm:grid-cols-4'>
      {tile({
        icon: <Layers aria-hidden className='size-3.5' />,
        label: t('Healthy groups'),
        value: String(stats.good),
        unit: t('/ {{total}}', { total: stats.count }),
        note: healthyNote,
        visual: <SummaryRing percent={rate} />,
        border: cellBorder(0),
      })}
      {tile({
        icon: <Gauge aria-hidden className='size-3.5' />,
        label: t('Average jev score'),
        value: stats.jevAvg != null ? stats.jevAvg.toFixed(2) : '—',
        unit: t('/ 1.00'),
        note: t('Every {{interval}} · pass above {{threshold}}', {
          interval: formatInterval(props.intervals.jev, t),
          threshold: props.threshold.toFixed(2),
        }),
        visual: <Sparkline values={stats.jevSeries} />,
        border: cellBorder(1),
      })}
      {tile({
        icon: <Candy aria-hidden className='size-3.5' />,
        label: t('Candy & fingerprint pass rate'),
        value: stats.cdRate != null ? `${stats.cdRate}%` : '—',
        note: t('Every {{interval}} · {{passed}} / {{total}} passed', {
          interval: formatInterval(props.intervals.candy, t),
          passed: stats.cdPass,
          total: stats.cdTotal,
        }),
        visual: <SummaryBars values={stats.cdBars} />,
        border: cellBorder(2),
      })}
      {tile({
        icon: <Bird aria-hidden className='size-3.5' />,
        label: t('Average pelican SVG score'),
        value: stats.pelAvg != null ? stats.pelAvg.toFixed(1) : '—',
        unit: t('/ 20'),
        note: pelicanCountdown,
        visual: <Sparkline values={stats.pelSeries} />,
        border: cellBorder(3),
      })}
    </Card>
  )
}
