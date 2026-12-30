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
import { useTranslation } from 'react-i18next'

import { useNow } from '../hooks/use-now'
import { formatClock, formatRemaining } from '../lib/format'
import { resolveNextRunState } from '../lib/quality'

type QualityPelicanCountdownProps = {
  nextRunAt: string | null
  running: boolean
  configEnabled: boolean
}

/** Live countdown leaf for the pelican summary tile. */
export function QualityPelicanCountdown(props: QualityPelicanCountdownProps) {
  const { t } = useTranslation()
  const now = useNow()
  const state = resolveNextRunState({
    nextRunAt: props.nextRunAt,
    running: props.running,
    active: props.configEnabled,
    nowMs: now,
  })

  if (state.kind === 'paused') return <>{t('Automatic checks paused')}</>
  if (state.kind === 'running') return <>{t('Hourly test running…')}</>
  if (state.kind === 'due') return <>{t('Update due')}</>
  if (state.kind === 'countdown') {
    return (
      <>
        {t('Next check in {{time}}', {
          time: formatRemaining(state.seconds),
        })}
      </>
    )
  }
  return <>{t('Hourly on the hour')}</>
}

type QualityGroupScheduleNoteProps = {
  lastCheckedAt: string | null | undefined
  nextRunAt: string | null
  running: boolean
  configEnabled: boolean
  autoScheduleActive: boolean | undefined
}

/**
 * Live synced/next-run text for one group card. The countdown comes from the
 * server's next_run_at and pauses with the group's own auto-scheduling flag.
 */
export function QualityGroupScheduleNote(props: QualityGroupScheduleNoteProps) {
  const { t } = useTranslation()
  const now = useNow()
  if (!props.lastCheckedAt) return null

  const state = resolveNextRunState({
    nextRunAt: props.nextRunAt,
    running: props.running,
    active: props.configEnabled && props.autoScheduleActive !== false,
    nowMs: now,
  })
  let next: string | null = null
  if (state.kind === 'paused') next = t('Automatic checks paused')
  else if (state.kind === 'running') next = t('Hourly test running…')
  else if (state.kind === 'due') next = t('Update due')
  else if (state.kind === 'countdown') {
    next = t('Next round {{time}}', { time: formatRemaining(state.seconds) })
  }

  const synced = formatClock(props.lastCheckedAt)
  return (
    <span className='text-muted-foreground max-w-full text-[11px] whitespace-normal tabular-nums sm:text-right'>
      {next
        ? t('Synced {{time}} · {{next}}', { time: synced, next })
        : t('Synced {{time}}', { time: synced })}
    </span>
  )
}
