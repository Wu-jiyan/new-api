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
import { Bird, ChevronRight } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'

import { formatInterval } from '../lib/format'
import type { DisplayGroup } from '../lib/quality'
import { PelicanFrame } from './quality-pelican-frame'

type QualityPelicanPanelProps = {
  group: DisplayGroup
  pelicanInterval: number
  priority?: boolean
  onOpenGallery: () => void
  onOpenFrame: (index: number) => void
}

/** Latest pelican SVG with its judge note and the three newest frames. */
export function QualityPelicanPanel(props: QualityPelicanPanelProps) {
  const { t } = useTranslation()
  const frames = props.group.pelicans
  const hero = frames[0] ?? null
  const minis = frames.slice(1, 4)
  const average = Number(props.group.stats.pelican_avg_score || 0)

  if (!hero) return null

  return (
    <section
      aria-label={t('Pelican on a bicycle (SVG)')}
      className='space-y-2.5'
    >
      <div className='flex items-center justify-between gap-2'>
        <span className='flex min-w-0 items-center gap-1.5 text-[11px] font-medium'>
          <Bird aria-hidden className='size-3.5' />
          <span className='truncate'>{t('Pelican on a bicycle (SVG)')}</span>
          <span className='text-muted-foreground font-normal'>
            ·{' '}
            {t('Every {{interval}}', {
              interval: formatInterval(props.pelicanInterval, t),
            })}
          </span>
        </span>
        <Button
          type='button'
          variant='ghost'
          size='xs'
          className='shrink-0 gap-0.5'
          onClick={props.onOpenGallery}
        >
          {t('All {{count}} frames', { count: frames.length })}
          <ChevronRight aria-hidden />
        </Button>
      </div>

      <PelicanFrame
        result={hero}
        showTime
        loading={props.priority ? 'eager' : 'lazy'}
        fetchPriority={props.priority ? 'high' : 'low'}
        className='aspect-[236/148] w-full'
        onClick={() => props.onOpenFrame(0)}
      />

      <div className='flex items-start justify-between gap-2'>
        <span className='text-muted-foreground text-[11px]'>
          {t('Average')}
        </span>
        <span className='text-sm font-semibold tabular-nums'>
          {average > 0 ? average.toFixed(1) : '—'}
          <span className='text-muted-foreground ml-0.5 text-[11px] font-normal'>
            {t('/ 20')}
          </span>
        </span>
      </div>
      <p className='text-muted-foreground line-clamp-3 text-[11px] leading-relaxed'>
        {hero.judge_reason ||
          t(
            'A dynamic SVG is generated every hour and scored by an independent multimodal judge.'
          )}
      </p>

      {minis.length > 0 && (
        <div className='grid grid-cols-3 gap-1.5'>
          {minis.map((mini, index) => (
            <PelicanFrame
              key={mini.id}
              result={mini}
              loading='lazy'
              fetchPriority='low'
              className='aspect-[236/148] w-full'
              onClick={() => props.onOpenFrame(index + 1)}
            />
          ))}
        </div>
      )}
    </section>
  )
}
