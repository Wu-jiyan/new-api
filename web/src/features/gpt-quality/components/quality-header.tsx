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
import { BookOpen, RefreshCw } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

import { formatClock, formatInterval } from '../lib/format'

type QualityHeaderProps = {
  unifiedInterval: number
  pelicanInterval: number
  refreshing: boolean
  stale: boolean
  lastSyncAt: string | null
  configEnabled: boolean
  onOpenRules: () => void
  onRefresh: () => void
}

export function QualityHeader(props: QualityHeaderProps) {
  const { t } = useTranslation()
  const interval = formatInterval(props.unifiedInterval, t)
  const pelicanInterval = formatInterval(props.pelicanInterval, t)
  let statusDot = 'bg-emerald-500 motion-safe:animate-pulse'
  let statusText = t(
    'Synced with the scheduler · 3 core checks every {{interval}}',
    { interval }
  )
  let statusTone = 'text-muted-foreground'
  if (props.stale) {
    statusDot = 'bg-destructive'
    statusText = t('Connection interrupted · last sync {{time}}', {
      time: formatClock(props.lastSyncAt),
    })
    statusTone = 'text-destructive'
  } else if (!props.configEnabled) {
    statusDot = 'bg-muted-foreground/50'
    statusText = t(
      'Automatic checks paused · 3 core checks every {{interval}}',
      { interval }
    )
  }

  return (
    <header className='flex flex-wrap items-center justify-between gap-4'>
      <div className='min-w-0 space-y-2'>
        <div className='flex flex-wrap items-center gap-x-3 gap-y-1'>
          <h1 className='text-[clamp(1.75rem,4vw,2.5rem)] leading-[1.15] font-bold tracking-tight'>
            {t('Degradation check')}
          </h1>
          <span
            role='status'
            aria-live='polite'
            className={cn(
              'inline-flex items-center gap-1.5 text-xs',
              statusTone
            )}
          >
            <i aria-hidden className={cn('size-1.5 rounded-full', statusDot)} />
            {statusText}
          </span>
        </div>
        <p className='text-muted-foreground/80 max-w-3xl text-sm'>
          {t(
            'Monitored GPT groups: reasoning quality and model authenticity on each active route · jev, candy logic and fingerprint every {{interval}} · pelican SVG every {{pelicanInterval}} on the hour',
            { interval, pelicanInterval }
          )}
        </p>
      </div>

      <div className='flex shrink-0 items-center gap-2'>
        <Button
          type='button'
          variant='ghost'
          size='sm'
          className='gap-1.5'
          onClick={props.onOpenRules}
        >
          <BookOpen aria-hidden />
          {t('How checks work')}
        </Button>
        <Button
          type='button'
          variant='outline'
          size='sm'
          className='gap-1.5'
          disabled={props.refreshing}
          onClick={props.onRefresh}
        >
          <RefreshCw
            aria-hidden
            className={cn(props.refreshing && 'animate-spin')}
          />
          {props.refreshing ? t('Refreshing…') : t('Refresh')}
        </Button>
      </div>
    </header>
  )
}
