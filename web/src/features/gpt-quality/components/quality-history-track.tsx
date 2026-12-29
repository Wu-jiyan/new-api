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
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { cn } from '@/lib/utils'

import {
  formatInterval,
  formatMonthDayTime,
  formatPercent,
} from '../lib/format'
import {
  buildTrack,
  TONE_FILL,
  TONE_TEXT,
  tileLabelKey,
  tileTone,
} from '../lib/quality'
import type { QualityRound } from '../types'

type QualityHistoryTrackProps = {
  rounds: QualityRound[]
  intervalMinutes: number
  onOpenRound: (index: number) => void
}

type Tip = { index: number; left: number }

const LEGEND: Array<{ tone: 'good' | 'warn' | 'bad'; labelKey: string }> = [
  { tone: 'good', labelKey: 'Healthy' },
  { tone: 'warn', labelKey: 'Fluctuating' },
  { tone: 'bad', labelKey: 'Degraded' },
]

/**
 * Last 30 synchronized rounds as one green/yellow/red bar per round. Hover or
 * keyboard focus reveals the round facts; a click opens that round's report.
 */
export function QualityHistoryTrack(props: QualityHistoryTrackProps) {
  const { t } = useTranslation()
  const [tip, setTip] = useState<Tip | null>(null)
  const slots = buildTrack(props.rounds)
  const latest = props.rounds.at(-1)
  const tipRound = tip ? props.rounds[tip.index] : null

  const showTip = (index: number) => {
    const left = ((index + 0.5) / slots.length) * 100
    setTip({ index, left: Math.min(88, Math.max(12, left)) })
  }

  return (
    <div className='space-y-1.5'>
      <div className='flex flex-wrap items-center justify-between gap-x-3 gap-y-1'>
        <span className='text-muted-foreground text-[11px]'>
          {t('Last {{count}} rounds (every {{interval}})', {
            count: props.rounds.length,
            interval: formatInterval(props.intervalMinutes, t),
          })}
        </span>
        <div className='text-muted-foreground flex items-center gap-2.5 text-[10px]'>
          {LEGEND.map((entry) => (
            <span key={entry.tone} className='inline-flex items-center gap-1'>
              <i
                className={cn('size-1.5 rounded-full', TONE_FILL[entry.tone])}
              />
              {t(entry.labelKey)}
            </span>
          ))}
        </div>
      </div>

      <div className='relative' onMouseLeave={() => setTip(null)}>
        {tip && tipRound && (
          <div
            role='tooltip'
            style={{ left: `${tip.left}%` }}
            className='bg-popover text-popover-foreground pointer-events-none absolute bottom-full z-20 mb-2 w-60 -translate-x-1/2 rounded-lg border px-2.5 py-2 text-[11px] shadow-md'
          >
            <div className='flex items-center justify-between gap-2'>
              <span className='tabular-nums'>
                {formatMonthDayTime(tipRound.checked_at)}
              </span>
              <strong className={TONE_TEXT[tileTone(tipRound.tile_status)]}>
                {t(tileLabelKey(tipRound.tile_status))}
              </strong>
            </div>
            <p className='text-muted-foreground mt-1'>
              {t('jev {{score}} · candy {{answer}} · fingerprint {{percent}}', {
                score:
                  tipRound.jev?.score != null
                    ? Number(tipRound.jev.score).toFixed(2)
                    : '—',
                answer: tipRound.candy?.answer || '—',
                percent: formatPercent(tipRound.dubias?.probability, 1),
              })}
            </p>
          </div>
        )}

        <div className='flex items-end gap-[2px]'>
          {slots.map((slot) => {
            if (slot.kind === 'pad') {
              return (
                <span
                  key={slot.key}
                  aria-hidden='true'
                  className='bg-muted/50 h-7 flex-1 rounded-[2px]'
                />
              )
            }
            const tone = tileTone(slot.round.tile_status)
            const time = formatMonthDayTime(slot.round.checked_at)
            return (
              <button
                key={slot.key}
                type='button'
                aria-label={t('{{time}} {{status}}, open the round report', {
                  time,
                  status: t(tileLabelKey(slot.round.tile_status)),
                })}
                onPointerEnter={() => showTip(slot.index)}
                onFocus={() => showTip(slot.index)}
                onPointerLeave={() => setTip(null)}
                onBlur={() => setTip(null)}
                onClick={() => props.onOpenRound(slot.index)}
                className={cn(
                  'h-7 min-w-0 flex-1 rounded-[2px] transition-opacity hover:opacity-80 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none',
                  TONE_FILL[tone]
                )}
              />
            )
          })}
        </div>

        <div className='text-muted-foreground mt-1.5 flex justify-between gap-2 text-[10px]'>
          <time className='tabular-nums'>
            {props.rounds.length
              ? formatMonthDayTime(props.rounds[0].checked_at)
              : t('Waiting for the first round')}
          </time>
          {latest && (
            <time className='tabular-nums'>
              {t('Latest · {{time}}', {
                time: formatMonthDayTime(latest.checked_at),
              })}
            </time>
          )}
        </div>
      </div>
    </div>
  )
}
