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
  ImageOff,
  Maximize2,
  Minus,
  Plus,
  RefreshCw,
  RotateCcw,
} from 'lucide-react'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'

import type { GptQualityRun } from '../types'
import { QualitySourcePanel } from './quality-source-panel'

const ZOOM_MIN = 0.5
const ZOOM_MAX = 2
const ZOOM_STEP = 0.25

type PreviewMode = 'artwork' | 'source'

const PREVIEW_MODES: { id: PreviewMode; labelKey: string }[] = [
  { id: 'artwork', labelKey: 'Artwork' },
  { id: 'source', labelKey: 'Artwork source' },
]

type QualityArtworkPreviewProps = {
  run: GptQualityRun
}

/** Preview canvas: the rendered SVG or its markup, plus zoom and fullscreen. */
export function QualityArtworkPreview(props: QualityArtworkPreviewProps) {
  const { t } = useTranslation()
  const containerRef = useRef<HTMLDivElement>(null)
  const [mode, setMode] = useState<PreviewMode>('artwork')
  const [zoom, setZoom] = useState(1)
  const [frameState, setFrameState] = useState<'loading' | 'loaded' | 'error'>(
    'loading'
  )
  const [reloadToken, setReloadToken] = useState(0)

  const hasArtwork =
    props.run.status === 'success' &&
    props.run.has_result &&
    props.run.artwork_url !== ''

  if (!hasArtwork) {
    return <ArtworkUnavailable run={props.run} />
  }

  const fullscreenSupported =
    typeof document !== 'undefined' &&
    typeof document.documentElement.requestFullscreen === 'function'

  const changeZoom = (next: number) => {
    setZoom(Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, next)))
  }

  const toggleFullscreen = () => {
    const container = containerRef.current
    if (!container || typeof container.requestFullscreen !== 'function') return
    if (document.fullscreenElement) {
      void document.exitFullscreen()
      return
    }
    void container.requestFullscreen()
  }

  const reloadArtwork = () => {
    setFrameState('loading')
    setReloadToken((current) => current + 1)
  }

  return (
    <div className='space-y-3'>
      <div className='flex flex-wrap items-center justify-between gap-2'>
        <div
          role='tablist'
          aria-label={t('Preview mode')}
          className='bg-muted/60 inline-flex items-center gap-0.5 rounded-lg p-0.5'
        >
          {PREVIEW_MODES.map((previewMode) => (
            <button
              key={previewMode.id}
              type='button'
              role='tab'
              aria-selected={mode === previewMode.id}
              onClick={() => setMode(previewMode.id)}
              className={cn(
                'focus-visible:ring-ring/40 inline-flex h-7 items-center rounded-md px-2.5 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none',
                mode === previewMode.id
                  ? 'bg-background text-foreground shadow-sm ring-1 ring-border/60'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              {t(previewMode.labelKey)}
            </button>
          ))}
        </div>

        {mode === 'artwork' && (
          <div className='flex items-center gap-1'>
            <Button
              type='button'
              variant='outline'
              size='icon-xs'
              aria-label={t('Zoom out')}
              title={t('Zoom out')}
              disabled={zoom <= ZOOM_MIN}
              onClick={() => changeZoom(zoom - ZOOM_STEP)}
            >
              <Minus aria-hidden />
            </Button>
            <span className='text-muted-foreground w-11 text-center text-[11px] tabular-nums'>
              {Math.round(zoom * 100)}%
            </span>
            <Button
              type='button'
              variant='outline'
              size='icon-xs'
              aria-label={t('Zoom in')}
              title={t('Zoom in')}
              disabled={zoom >= ZOOM_MAX}
              onClick={() => changeZoom(zoom + ZOOM_STEP)}
            >
              <Plus aria-hidden />
            </Button>
            <Button
              type='button'
              variant='outline'
              size='icon-xs'
              aria-label={t('Reset zoom')}
              title={t('Reset zoom')}
              disabled={zoom === 1}
              onClick={() => setZoom(1)}
            >
              <RotateCcw aria-hidden />
            </Button>
            <Button
              type='button'
              variant='outline'
              size='icon-xs'
              aria-label={t('Fullscreen')}
              title={t('Fullscreen')}
              disabled={!fullscreenSupported}
              onClick={toggleFullscreen}
            >
              <Maximize2 aria-hidden />
            </Button>
          </div>
        )}
      </div>

      {mode === 'source' ? (
        <QualitySourcePanel run={props.run} />
      ) : (
        <div
          ref={containerRef}
          className='bg-muted/20 relative aspect-[3/2] w-full overflow-auto rounded-lg border'
        >
          <iframe
            key={`${props.run.id}-${reloadToken}`}
            src={props.run.artwork_url}
            title={t('Artwork')}
            sandbox=''
            referrerPolicy='no-referrer'
            onLoad={() => setFrameState('loaded')}
            onError={() => setFrameState('error')}
            className='block border-0'
            style={{ width: `${zoom * 100}%`, height: `${zoom * 100}%` }}
          />
          {frameState === 'loading' && (
            <Skeleton className='pointer-events-none absolute inset-0 rounded-none' />
          )}
          {frameState === 'error' && (
            <div className='bg-background/85 absolute inset-0 flex flex-col items-center justify-center gap-2 backdrop-blur-sm'>
              <ImageOff aria-hidden className='text-muted-foreground size-6' />
              <p className='text-muted-foreground text-xs'>
                {t('Failed to load the artwork.')}
              </p>
              <Button
                type='button'
                variant='outline'
                size='xs'
                onClick={reloadArtwork}
              >
                <RefreshCw aria-hidden />
                {t('Reload')}
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function ArtworkUnavailable(props: { run: GptQualityRun }) {
  const { t } = useTranslation()

  let message = t('No artwork is available for this record.')
  if (props.run.status === 'running') {
    message = t('This record is still generating, so there is no artwork yet.')
  } else if (props.run.status === 'failed') {
    message = t(
      'This request failed and produced no artwork. A failed request is not a judgment on the model.'
    )
  }

  return (
    <div className='bg-muted/20 flex aspect-[3/2] w-full flex-col items-center justify-center gap-2 rounded-lg border border-dashed px-6 text-center'>
      <ImageOff aria-hidden className='text-muted-foreground size-6' />
      <p className='text-muted-foreground max-w-sm text-xs'>{message}</p>
    </div>
  )
}
