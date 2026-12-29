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
import { cn } from '@/lib/utils'

const SCORE_FILL = {
  good: 'bg-emerald-500',
  warn: 'bg-amber-500',
  bad: 'bg-destructive',
} as const

type SparklineProps = {
  values: number[]
  className?: string
}

/** Tiny trend line for the summary tiles. Hidden until it has two points. */
export function Sparkline(props: SparklineProps) {
  const values = props.values.filter(
    (value) => value != null && !Number.isNaN(Number(value))
  )
  if (values.length < 2) return null

  const low = Math.min(...values)
  const high = Math.max(...values)
  const flat = high === low
  const span = high - low || 1
  const points = values.map((value, index) => {
    const x = Number(((index * 87) / (values.length - 1)).toFixed(1))
    const y = flat ? 18 : Number((30 - ((value - low) / span) * 24).toFixed(1))
    return [x, y] as const
  })
  const last = points.at(-1)
  if (!last) return null

  return (
    <svg
      viewBox='-2 0 96 36'
      aria-hidden='true'
      className={cn('text-primary/70 h-8 w-16 shrink-0', props.className)}
    >
      <polyline
        points={points.map((point) => point.join(',')).join(' ')}
        fill='none'
        stroke='currentColor'
        strokeWidth='1.7'
        strokeLinecap='round'
        strokeLinejoin='round'
      />
      <circle cx={last[0]} cy={last[1]} r='2.6' fill='currentColor' />
    </svg>
  )
}

/** Share of healthy groups as a small ring. */
export function SummaryRing(props: { percent: number }) {
  const safe = Math.max(0, Math.min(100, props.percent))
  return (
    <svg
      viewBox='0 0 48 48'
      aria-hidden='true'
      className='h-9 w-9 shrink-0 -rotate-90'
    >
      <circle
        cx='24'
        cy='24'
        r='19'
        fill='none'
        stroke='currentColor'
        className='text-muted'
        strokeWidth='4.5'
      />
      <circle
        cx='24'
        cy='24'
        r='19'
        fill='none'
        stroke='currentColor'
        className='text-emerald-500'
        pathLength={100}
        strokeDasharray={`${safe.toFixed(1)} 100`}
        strokeWidth='4.5'
        strokeLinecap='round'
      />
    </svg>
  )
}

/** Pass/fail micro bars for the candy + fingerprint tile. */
export function SummaryBars(props: { values: boolean[] }) {
  const values = props.values.length ? props.values.slice(0, 12) : []
  let passedCount = 0
  let failedCount = 0
  const bars = values.map((passed) => {
    if (passed) {
      passedCount += 1
      return { key: `ok-${passedCount}`, passed }
    }
    failedCount += 1
    return { key: `no-${failedCount}`, passed }
  })
  return (
    <span aria-hidden='true' className='flex h-6 items-end gap-0.5'>
      {bars.map((bar) => (
        <i
          key={bar.key}
          className={cn(
            'block w-1 rounded-full',
            bar.passed ? 'h-5 bg-emerald-500' : 'bg-muted-foreground/30 h-3'
          )}
        />
      ))}
    </span>
  )
}

type ScoreBarProps = {
  label: string
  percent: number
  right?: string
  tone?: 'good' | 'warn' | 'bad'
  markerPercent?: number
  markerLabel?: string
}

/** Labelled progress bar used by the report and frame bodies. */
export function ScoreBar(props: ScoreBarProps) {
  const percent = Math.max(0, Math.min(100, Number(props.percent) || 0))
  const marker =
    props.markerPercent == null
      ? null
      : Math.max(0, Math.min(100, props.markerPercent))
  const fill = SCORE_FILL[props.tone ?? 'good']
  return (
    <div className='space-y-1'>
      <div className='flex items-baseline justify-between gap-2 text-[11px]'>
        <span className='min-w-0 truncate'>{props.label}</span>
        {props.right != null && (
          <b className='text-muted-foreground shrink-0 font-medium tabular-nums'>
            {props.right}
          </b>
        )}
      </div>
      <div
        role='progressbar'
        aria-label={props.label}
        aria-valuenow={Math.round(percent)}
        aria-valuemin={0}
        aria-valuemax={100}
        className='bg-muted relative h-1.5 w-full overflow-hidden rounded-full'
      >
        <div
          className={cn('h-full rounded-full transition-all', fill)}
          style={{ width: `${percent.toFixed(1)}%` }}
        />
        {marker != null && (
          <span
            aria-hidden='true'
            className='bg-foreground/60 absolute top-0 h-full w-px'
            style={{ left: `${marker.toFixed(1)}%` }}
          />
        )}
      </div>
      {marker != null && props.markerLabel != null && (
        <div className='relative h-3 text-[10px]'>
          <span
            className='text-muted-foreground absolute -translate-x-1/2 whitespace-nowrap'
            style={{ left: `${marker.toFixed(1)}%` }}
          >
            {props.markerLabel}
          </span>
        </div>
      )}
    </div>
  )
}
