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
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { Dialog } from '@/components/dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { requireServerSuccess } from '@/lib/server-error-message'
import { cn } from '@/lib/utils'

import { getRoundDetail } from '../api'
import { formatDateTime, formatInterval, formatLatency } from '../lib/format'
import {
  TONE_FILL,
  tileLabelKey,
  tileTone,
  type DisplayGroup,
  type Intervals,
} from '../lib/quality'
import type { ReportTab, RoundDetail } from '../types'
import { ScoreBar } from './quality-charts'
import { QualityReportCandy } from './quality-report-candy'
import { QualityReportDubias } from './quality-report-dubias'

const REPORT_TABS: Array<{ id: ReportTab; labelKey: string }> = [
  { id: 'jev', labelKey: 'jev check' },
  { id: 'candy', labelKey: 'Candy logic' },
  { id: 'dubias', labelKey: 'Fingerprint' },
]

type QualityReportDialogProps = {
  open: boolean
  group: DisplayGroup | null
  index: number
  tab: ReportTab
  intervals: Intervals
  threshold: number
  onTabChange: (tab: ReportTab) => void
  onIndexChange: (index: number) => void
  onClose: () => void
}

export function QualityReportDialog(props: QualityReportDialogProps) {
  const { t } = useTranslation()
  const rounds = props.group?.sync?.rounds ?? []
  const safeIndex =
    rounds.length === 0
      ? 0
      : Math.max(0, Math.min(props.index, rounds.length - 1))
  const fallback = rounds[safeIndex] ?? null
  const token = fallback?.round_token ?? ''

  const detailQuery = useQuery({
    queryKey: ['gpt-quality', 'round-detail', token],
    queryFn: async () => requireServerSuccess(await getRoundDetail(token)),
    enabled: props.open && token !== '',
    staleTime: 5 * 60 * 1000,
  })

  if (!props.group) return null

  const detail: RoundDetail | null = detailQuery.data?.data ?? null
  const jev = detail?.jev ?? fallback?.jev ?? null
  const candy = detail?.candy ?? fallback?.candy ?? null
  const dubias = detail?.dubias ?? fallback?.dubias ?? null
  const checkedAt = detail?.checked_at ?? fallback?.checked_at ?? ''
  const tile = detail?.tile_status ?? fallback?.tile_status ?? 'green'
  const tileToneValue = tileTone(tile)
  const loading = token !== '' && detailQuery.isLoading
  let error: string | null = null
  if (detailQuery.isError) {
    error =
      detailQuery.error instanceof Error
        ? detailQuery.error.message
        : t('Failed to load the full round details')
  }

  let tabBody: ReactNode
  if (props.tab === 'jev') {
    if (jev) {
      const score = Number(jev.score ?? 0)
      const ok = jev.passed === true
      const threshold = Number(jev.threshold ?? props.threshold ?? 0.6)
      const thresholdPercent = Math.max(5, Math.min(95, threshold * 100))
      tabBody = (
        <div className='space-y-3'>
          <div className='bg-muted/40 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border px-3 py-2.5'>
            <b className='text-xl leading-none font-semibold tabular-nums'>
              {jev.score != null ? score.toFixed(2) : '—'}
            </b>
            <span
              className={cn(
                'text-[11px] font-medium',
                ok
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-destructive'
              )}
            >
              {ok ? t('Pass') : t('Below threshold')}
            </span>
            <span className='text-muted-foreground ml-auto text-[11px] tabular-nums'>
              {t('Every {{interval}} · {{latency}}', {
                interval: formatInterval(props.intervals.jev, t),
                latency: formatLatency(jev.latency_ms),
              })}
            </span>
          </div>
          <ScoreBar
            label={t('jev composite score')}
            percent={score * 100}
            right={`${score.toFixed(2)} / 1.00`}
            tone={ok ? 'good' : 'bad'}
            markerPercent={thresholdPercent}
            markerLabel={t('Threshold {{threshold}}', {
              threshold: threshold.toFixed(2),
            })}
          />
          <section className='space-y-1'>
            <h3 className='text-xs font-semibold'>{t('Score details')}</h3>
            <p className='text-muted-foreground text-xs leading-relaxed'>
              {jev.summary ||
                t(
                  'This round scored {{score}} (pass above {{threshold}}). Judge engine: {{model}}.',
                  {
                    score: score.toFixed(2),
                    threshold: threshold.toFixed(2),
                    model: jev.judge_model || 'jev-1.14.0',
                  }
                )}
            </p>
          </section>
        </div>
      )
    } else {
      tabBody = (
        <p className='text-muted-foreground mt-3 text-xs'>
          {t('Jev check is off for this round.')}
        </p>
      )
    }
  } else if (props.tab === 'candy') {
    tabBody = candy ? (
      <QualityReportCandy
        candy={candy}
        intervalMinutes={props.intervals.candy}
        reasoningLoading={loading}
        reasoningError={error}
        onRetryReasoning={() => void detailQuery.refetch()}
      />
    ) : (
      <p className='text-muted-foreground mt-3 text-xs'>
        {t('Candy logic is off for this round.')}
      </p>
    )
  } else {
    tabBody = dubias ? (
      <QualityReportDubias dubias={dubias} loading={loading} />
    ) : (
      <p className='text-muted-foreground mt-3 text-xs'>
        {t('Fingerprint check is off for this round.')}
      </p>
    )
  }

  const title = (
    <span className='flex flex-wrap items-center gap-2'>
      {t('{{group}} · Round report', { group: props.group.name })}
      <Badge variant='secondary' className='gap-1 font-normal'>
        <i
          aria-hidden
          className={cn('size-1.5 rounded-full', TONE_FILL[tileToneValue])}
        />
        {t(tileLabelKey(tile))}
      </Badge>
    </span>
  )

  const subtitle = t(
    '{{time}} · {{model}} · reasoning {{effort}} · every {{interval}}',
    {
      time: formatDateTime(checkedAt),
      model: detail?.target_model || props.group.model,
      effort: detail?.reasoning_effort || props.group.effort,
      interval: formatInterval(props.intervals.unified, t),
    }
  )

  return (
    <Dialog
      open={props.open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) props.onClose()
      }}
      title={title}
      description={subtitle}
      contentClassName='sm:max-w-3xl'
      contentHeight='min(62dvh, 600px)'
      footerClassName='justify-between sm:justify-between'
      footer={
        <>
          <span className='text-muted-foreground text-xs tabular-nums'>
            {rounds.length
              ? t('Round {{index}} / {{total}}', {
                  index: safeIndex + 1,
                  total: rounds.length,
                })
              : t('Live round')}
          </span>
          <div className='flex items-center gap-2'>
            <Button
              type='button'
              variant='outline'
              size='sm'
              disabled={safeIndex <= 0 || rounds.length <= 1}
              onClick={() => props.onIndexChange(safeIndex - 1)}
            >
              <ChevronLeft aria-hidden />
              {t('Previous round')}
            </Button>
            <Button
              type='button'
              variant='outline'
              size='sm'
              disabled={safeIndex >= rounds.length - 1 || rounds.length <= 1}
              onClick={() => props.onIndexChange(safeIndex + 1)}
            >
              {t('Next round')}
              <ChevronRight aria-hidden />
            </Button>
          </div>
        </>
      }
    >
      <div className='space-y-3'>
        <div className='flex flex-wrap items-center gap-1'>
          {REPORT_TABS.map((entry) => {
            const active = props.tab === entry.id
            return (
              <button
                key={entry.id}
                type='button'
                role='tab'
                aria-selected={active}
                onClick={() => props.onTabChange(entry.id)}
                className={cn(
                  'focus-visible:ring-ring/50 inline-flex h-7 items-center rounded-md border px-2.5 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none',
                  active
                    ? 'bg-background text-foreground border-border shadow-sm'
                    : 'text-muted-foreground hover:text-foreground border-transparent'
                )}
              >
                {t(entry.labelKey)}
              </button>
            )
          })}
          {loading && (
            <span className='text-muted-foreground ml-auto text-[10px]'>
              {t('Loading full details…')}
            </span>
          )}
        </div>
        {tabBody}
      </div>
    </Dialog>
  )
}
