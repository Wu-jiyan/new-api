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

import { formatSlotShort } from '../lib/format'
import type { PelicanResult } from '../types'

type PelicanFrameProps = {
  result: PelicanResult
  showTime?: boolean
  loading?: 'eager' | 'lazy'
  fetchPriority?: 'high' | 'low' | 'auto'
  className?: string
  onClick: () => void
}

/** One clickable thumbnail of a generated pelican SVG. */
export function PelicanFrame(props: PelicanFrameProps) {
  const { t } = useTranslation()
  const slot = formatSlotShort(props.result)
  const score = props.result.judge_score

  return (
    <button
      type='button'
      onClick={props.onClick}
      title={`${slot}${score != null ? ` · ${score} / 20` : ''}`}
      aria-label={t('View the {{time}} pelican SVG', { time: slot })}
      className={cn(
        'bg-muted/40 focus-visible:ring-ring/50 relative overflow-hidden rounded-lg border transition-colors hover:border-primary/40 focus-visible:ring-2 focus-visible:outline-none',
        props.className
      )}
    >
      {props.result.thumb_url ? (
        <img
          src={props.result.thumb_url}
          alt={t('Pelican riding a bicycle')}
          loading={props.loading ?? 'lazy'}
          decoding='async'
          fetchPriority={props.fetchPriority}
          className='size-full object-cover'
        />
      ) : (
        <span className='text-muted-foreground absolute inset-0 grid place-items-center text-[10px]'>
          SVG
        </span>
      )}
      {props.showTime && (
        <span className='absolute inset-x-0 bottom-0 flex items-center justify-between gap-1 bg-gradient-to-t from-black/60 to-transparent px-1.5 pt-4 pb-1 text-[10px] font-medium text-white'>
          <time className='tabular-nums'>{slot}</time>
          {score != null && (
            <span className='tabular-nums'>
              {t('{{score}} points', { score })}
            </span>
          )}
        </span>
      )}
    </button>
  )
}
