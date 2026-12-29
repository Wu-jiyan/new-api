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

import { Dialog } from '@/components/dialog'

import type { DisplayGroup } from '../lib/quality'
import { PelicanFrame } from './quality-pelican-frame'

type QualityGalleryDialogProps = {
  open: boolean
  group: DisplayGroup | null
  configEnabled: boolean
  pelicanInterval: number
  onClose: () => void
  onOpenFrame: (index: number) => void
}

/** All pelican SVG frames of one group, newest first. */
export function QualityGalleryDialog(props: QualityGalleryDialogProps) {
  const { t } = useTranslation()
  if (!props.open || !props.group) return null

  const frames = props.group.pelicans
  const average = Number(props.group.stats.pelican_avg_score || 0)

  return (
    <Dialog
      open={props.open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) props.onClose()
      }}
      title={t('{{group}} · Pelican on a bicycle (SVG)', {
        group: props.group.name,
      })}
      description={t('{{count}} frames · average {{avg}} / 20 · newest first', {
        count: frames.length,
        avg: average > 0 ? average.toFixed(1) : '—',
      })}
      contentClassName='sm:max-w-3xl'
      contentHeight='min(60dvh, 560px)'
      footer={
        <span className='text-muted-foreground text-xs'>
          {props.configEnabled
            ? t('Checked on the hour every {{minutes}} minutes', {
                minutes: props.pelicanInterval,
              })
            : t('Automatic checks paused')}
        </span>
      }
      footerClassName='justify-start'
    >
      <div className='grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4'>
        {frames.map((frame, index) => (
          <PelicanFrame
            key={frame.id}
            result={frame}
            showTime
            className='aspect-[236/148] w-full'
            onClick={() => props.onOpenFrame(index)}
          />
        ))}
      </div>
    </Dialog>
  )
}
