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
import {
  ArrowRight,
  ArrowUpRight,
  Candy,
  CircleAlert,
  CircleCheck,
  Clock3,
  Fingerprint,
  Gauge,
  ShieldCheck,
} from 'lucide-react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { getLobeIcon } from '@/lib/lobe-icon'
import { cn } from '@/lib/utils'

import {
  formatInterval,
  formatLatency,
  formatPercent,
  formatRemaining,
  formatClock,
  nextRoundSeconds,
} from '../lib/format'
import {
  jevLabelKey,
  jevTone,
  passTone,
  TONE_TEXT,
  type DisplayGroup,
  type Intervals,
} from '../lib/quality'
import type { CheckTone, ReportTab } from '../types'
import { QualityHistoryTrack } from './quality-history-track'
import { QualityPelicanPanel } from './quality-pelican-panel'

type QualityGroupCardProps = {
  group: DisplayGroup
  intervals: Intervals
  threshold: number
  pelicanInterval: number
  now: number
  onOpenReport: (
    group: DisplayGroup,
    roundIndex: number | null,
    tab: ReportTab
  ) => void
  onOpenGallery: (group: DisplayGroup) => void
  onOpenFrame: (group: DisplayGroup, index: number) => void
}

const PLATFORM_ICONS: Record<string, string> = {
  openai: 'OpenAI',
  anthropic: 'Anthropic',
  claude: 'Anthropic',
  gemini: 'Gemini',
  google: 'Gemini',
}

type MetricProps = {
  icon: ReactNode
  label: string
  value: string
  tone: CheckTone
  resultLabel: string
  passed?: boolean | null
  infoLeft: string
  infoRight: string
  onClick: () => void
}

function MetricButton(props: MetricProps) {
  const { t } = useTranslation()
  return (
    <button
      type='button'
      title={t('View {{label}} details', { label: props.label })}
      onClick={props.onClick}
      className='group focus-visible:ring-ring/50 hover:bg-muted/50 min-w-0 rounded-lg border p-2.5 text-left transition-colors focus-visible:ring-2 focus-visible:outline-none'
    >
      <span className='text-muted-foreground flex items-center gap-1.5 text-[11px]'>
        {props.icon}
        <span className='truncate'>{props.label}</span>
        <ArrowUpRight
          aria-hidden
          className='ml-auto size-3 opacity-0 transition-opacity group-hover:opacity-60'
        />
      </span>
      <span className='mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1'>
        <b className='truncate text-lg leading-none font-semibold tabular-nums'>
          {props.value}
        </b>
        <span
          className={cn(
            'inline-flex items-center gap-1 text-[10px]',
            TONE_TEXT[props.tone]
          )}
        >
          {props.passed === false ? (
            <CircleAlert aria-hidden className='size-3' />
          ) : (
            <CircleCheck aria-hidden className='size-3' />
          )}
          {props.resultLabel}
        </span>
      </span>
      <span className='text-muted-foreground mt-1 flex flex-wrap items-center gap-x-1.5 text-[10px]'>
        <span className='truncate'>{props.infoLeft}</span>
        <span aria-hidden className='opacity-40'>
          |
        </span>
        <span className='truncate'>{props.infoRight}</span>
      </span>
    </button>
  )
}

export function QualityGroupCard(props: QualityGroupCardProps) {
  const { t } = useTranslation()
  const group = props.group
  const sync = group.sync
  const jev = sync?.jev ?? null
  const candy = sync?.candy ?? null
  const dubias = sync?.dubias ?? null
  const rounds = sync?.rounds ?? []
  const threshold = Number(jev?.threshold ?? props.threshold ?? 0.6)
  const degraded = group.status === 'degraded'
  const hasPelicans = group.pelicans.length > 0
  const brandIcon = PLATFORM_ICONS[group.platform.toLowerCase()] ?? 'OpenAI'

  const remaining = nextRoundSeconds(
    sync?.last_checked_at,
    props.intervals.unified,
    props.now
  )
  let nextText = ''
  if (remaining != null) {
    nextText =
      remaining > 0
        ? t('Next round {{time}}', { time: formatRemaining(remaining) })
        : t('Update due')
  }

  let candyResultKey = 'Pending'
  if (candy?.passed === true) candyResultKey = 'Correct answer'
  else if (candy?.passed === false) candyResultKey = 'Wrong answer'

  let dubiasResultKey = 'Pending'
  if (dubias?.passed === true) dubiasResultKey = 'Authentic'
  else if (dubias?.passed === false) dubiasResultKey = 'Fingerprint mismatch'

  return (
    <Card className='gap-0 py-0'>
      <CardHeader className='flex flex-col gap-2 border-b py-3 sm:flex-row sm:items-start sm:justify-between'>
        <div className='min-w-0 space-y-1.5'>
          <div className='flex flex-wrap items-center gap-2'>
            <span className='text-foreground shrink-0'>
              {getLobeIcon(brandIcon, 18)}
            </span>
            <h2 className='min-w-0 truncate text-sm font-semibold'>
              {group.name}
            </h2>
            {group.subtitle !== '' && (
              <Badge variant='outline' className='font-normal'>
                {group.subtitle}
              </Badge>
            )}
            <Badge
              variant={degraded ? 'destructive' : 'secondary'}
              className='gap-1 font-normal'
            >
              <i
                aria-hidden
                className={cn(
                  'size-1.5 rounded-full',
                  degraded ? 'bg-destructive' : 'bg-emerald-500'
                )}
              />
              {degraded ? t('Abnormal degradation') : t('Clear and healthy')}
            </Badge>
          </div>
          <div className='text-muted-foreground flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px]'>
            <span className='max-w-full truncate'>{group.model}</span>
            <span aria-hidden>·</span>
            <span>{t('Reasoning {{effort}}', { effort: group.effort })}</span>
            {sync && (
              <span className='inline-flex items-center gap-1 rounded-full border px-2 py-0.5'>
                <Clock3 aria-hidden className='size-3' />
                {t('Every {{interval}}', {
                  interval: formatInterval(props.intervals.unified, t),
                })}
              </span>
            )}
            {sync?.auto_schedule_active && (
              <span className='inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400'>
                <ShieldCheck aria-hidden className='size-3.5' />
                {t('Auto-scheduling on')}
              </span>
            )}
          </div>
        </div>

        <div className='flex shrink-0 flex-wrap items-center gap-2'>
          {sync?.last_checked_at && (
            <span className='text-muted-foreground text-[11px] tabular-nums'>
              {nextText
                ? t('Synced {{time}} · {{next}}', {
                    time: formatClock(sync.last_checked_at),
                    next: nextText,
                  })
                : t('Synced {{time}}', {
                    time: formatClock(sync.last_checked_at),
                  })}
            </span>
          )}
          {sync?.latest_round_token && (
            <Button
              type='button'
              variant='outline'
              size='sm'
              className='gap-1'
              onClick={() => props.onOpenReport(group, null, 'jev')}
            >
              {t('This round')}
              <ArrowRight aria-hidden />
            </Button>
          )}
        </div>
      </CardHeader>

      <CardContent className='grid gap-4 py-4 xl:grid-cols-[minmax(0,1fr)_320px] xl:items-start'>
        {sync ? (
          <div className='min-w-0 space-y-4'>
            <div className='grid grid-cols-3 gap-2'>
              <MetricButton
                icon={<Gauge aria-hidden className='size-3.5' />}
                label={t('jev check')}
                value={jev?.score != null ? Number(jev.score).toFixed(2) : '—'}
                tone={jevTone(jev?.passed, group.status)}
                resultLabel={t(jevLabelKey(jev?.passed, group.status))}
                passed={jev?.passed}
                infoLeft={t('Pass above {{threshold}}', {
                  threshold: threshold.toFixed(2),
                })}
                infoRight={t('Every {{interval}} · {{latency}}', {
                  interval: formatInterval(props.intervals.jev, t),
                  latency: formatLatency(jev?.latency_ms),
                })}
                onClick={() => props.onOpenReport(group, null, 'jev')}
              />
              <MetricButton
                icon={<Candy aria-hidden className='size-3.5' />}
                label={t('Candy logic')}
                value={candy?.answer || '—'}
                tone={passTone(candy?.passed)}
                resultLabel={t(candyResultKey)}
                passed={candy?.passed}
                infoLeft={t('Answer {{answer}}', {
                  answer: candy?.expected || '—',
                })}
                infoRight={t('Every {{interval}} · {{latency}}', {
                  interval: formatInterval(props.intervals.candy, t),
                  latency: formatLatency(candy?.latency_ms),
                })}
                onClick={() => props.onOpenReport(group, null, 'candy')}
              />
              <MetricButton
                icon={<Fingerprint aria-hidden className='size-3.5' />}
                label={t('Fingerprint')}
                value={
                  dubias?.probability != null
                    ? formatPercent(dubias.probability, 1)
                    : '—'
                }
                tone={passTone(dubias?.passed)}
                resultLabel={t(dubiasResultKey)}
                passed={dubias?.passed}
                infoLeft={t('{{count}} samples · every {{interval}}', {
                  count: dubias?.used_outputs ?? 3,
                  interval: formatInterval(props.intervals.dubias, t),
                })}
                infoRight={dubias?.detected_model || group.model}
                onClick={() => props.onOpenReport(group, null, 'dubias')}
              />
            </div>

            <QualityHistoryTrack
              rounds={rounds}
              intervalMinutes={props.intervals.unified}
              onOpenRound={(index) => props.onOpenReport(group, index, 'jev')}
            />
          </div>
        ) : (
          <div className='border-border/60 flex min-h-24 items-center rounded-lg border border-dashed px-4 py-6 text-center'>
            <p className='text-muted-foreground w-full text-xs leading-relaxed'>
              {t(
                'This group is under live monitoring; the first hourly pelican test is pending (every {{interval}}).',
                {
                  interval: formatInterval(props.pelicanInterval, t),
                }
              )}
            </p>
          </div>
        )}

        {hasPelicans && (
          <div className='border-border/60 border-t pt-4 xl:border-t-0 xl:border-l xl:pt-0 xl:pl-4'>
            <QualityPelicanPanel
              group={group}
              pelicanInterval={props.pelicanInterval}
              onOpenGallery={() => props.onOpenGallery(group)}
              onOpenFrame={(index) => props.onOpenFrame(group, index)}
            />
          </div>
        )}
      </CardContent>
    </Card>
  )
}
