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

import { cn } from '@/lib/utils'

import { formatDurationMs, formatRunClock } from '../lib/format'
import {
  RUN_STATUS_DOT_TONES,
  RUN_STATUS_LABEL_KEYS,
  RUN_STATUS_TONES,
} from '../lib/runs'
import type { GptQualityRun } from '../types'

type QualityRunListProps = {
  runs: GptQualityRun[]
  selectedRunId: string | null
  onSelect: (runId: string) => void
}

/** Detection records of one group, newest first. */
export function QualityRunList(props: QualityRunListProps) {
  const { t } = useTranslation()

  if (props.runs.length === 0) {
    return (
      <p className='text-muted-foreground px-1 py-6 text-center text-xs'>
        {t('No detection records in the last 24 hours.')}
      </p>
    )
  }

  const referenceCreatedAt = props.runs[0].created_at

  return (
    <ul className='space-y-1'>
      {props.runs.map((run) => {
        const selected = run.id === props.selectedRunId
        return (
          <li key={run.id}>
            <button
              type='button'
              aria-current={selected ? 'true' : undefined}
              onClick={() => props.onSelect(run.id)}
              className={cn(
                'focus-visible:ring-ring/40 w-full rounded-lg border px-2.5 py-2 text-left transition-colors focus-visible:ring-2 focus-visible:outline-none',
                selected
                  ? 'border-primary/40 bg-primary/5'
                  : 'border-transparent hover:bg-muted/60'
              )}
            >
              <span className='flex items-center justify-between gap-2'>
                <span className='text-sm font-medium tabular-nums'>
                  {formatRunClock(run.created_at, referenceCreatedAt)}
                </span>
                <span
                  className={cn(
                    'inline-flex shrink-0 items-center gap-1 text-[11px]',
                    RUN_STATUS_TONES[run.status]
                  )}
                >
                  <span
                    aria-hidden
                    className={cn(
                      'size-1.5 rounded-full',
                      RUN_STATUS_DOT_TONES[run.status]
                    )}
                  />
                  {t(RUN_STATUS_LABEL_KEYS[run.status])}
                </span>
              </span>
              <span className='text-muted-foreground mt-1 flex items-center justify-between gap-2 text-[11px]'>
                <span className='truncate'>{run.model}</span>
                <span className='shrink-0 tabular-nums'>
                  {t('First token {{seconds}}', {
                    seconds: formatDurationMs(run.ttft_ms),
                  })}
                  {' · '}
                  {t('Total {{seconds}}', {
                    seconds: formatDurationMs(run.duration_ms),
                  })}
                </span>
              </span>
            </button>
          </li>
        )
      })}
    </ul>
  )
}
