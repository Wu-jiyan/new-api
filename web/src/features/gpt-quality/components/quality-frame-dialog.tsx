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
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  LayoutGrid,
  Minus,
  Plus,
} from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { Dialog } from '@/components/dialog'
import { Button } from '@/components/ui/button'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible'
import { cn } from '@/lib/utils'

import { fetchSvgMarkup } from '../api'
import { formatDateTime } from '../lib/format'
import type { DisplayGroup } from '../lib/quality'
import { ScoreBar } from './quality-charts'

const PELICAN_DIMS: Array<{ key: string; labelKey: string }> = [
  { key: 'pelican', labelKey: 'Pelican features' },
  { key: 'bicycle', labelKey: 'Bicycle structure' },
  { key: 'contact', labelKey: 'Riding contact' },
  { key: 'animation', labelKey: 'Animation continuity' },
  { key: 'polish', labelKey: 'Composition & polish' },
]

type FrameMode = 'motion' | 'image' | 'code'

type QualityFrameDialogProps = {
  open: boolean
  group: DisplayGroup | null
  index: number
  pelicanPrompt: string
  onClose: () => void
  onIndexChange: (index: number) => void
  onOpenGallery: () => void
}

export function QualityFrameDialog(props: QualityFrameDialogProps) {
  const { t } = useTranslation()
  const frames = props.group?.pelicans ?? []
  const safeIndex =
    frames.length === 0
      ? 0
      : Math.max(0, Math.min(props.index, frames.length - 1))
  const frame = frames[safeIndex] ?? null
  const [mode, setMode] = useState<FrameMode>('motion')
  const [zoom, setZoom] = useState(1)

  const artworkUrl = frame?.artwork_url ?? ''
  const frameId = frame?.id ?? ''

  useEffect(() => {
    setMode(artworkUrl ? 'motion' : 'image')
    setZoom(1)
  }, [frameId, artworkUrl])

  const codeQuery = useQuery({
    queryKey: ['gpt-quality', 'svg-source', frameId],
    queryFn: () => fetchSvgMarkup(artworkUrl),
    enabled: props.open && mode === 'code' && artworkUrl !== '',
    staleTime: 5 * 60 * 1000,
  })

  if (!props.open || !props.group || !frame) return null

  const score = frame.judge_score
  const dims = frame.judge_scores ?? {}
  const elapsed =
    frame.duration_ms != null && frame.duration_ms > 0
      ? `${(Number(frame.duration_ms) / 1000).toFixed(1)}s`
      : null

  const downloadSvg = () => {
    if (!artworkUrl) return
    void fetchSvgMarkup(artworkUrl)
      .then((markup) => {
        const blob = new Blob([markup], {
          type: 'image/svg+xml;charset=utf-8',
        })
        const href = URL.createObjectURL(blob)
        const link = document.createElement('a')
        link.href = href
        link.download = `pelican-${frame.id}.svg`
        link.rel = 'noopener'
        document.body.append(link)
        link.click()
        link.remove()
        window.setTimeout(() => URL.revokeObjectURL(href), 2000)
      })
      .catch(() => toast.error(t('Failed to download the SVG')))
  }

  const modes: Array<{ id: FrameMode; labelKey: string }> = []
  if (artworkUrl) modes.push({ id: 'motion', labelKey: 'Dynamic SVG' })
  modes.push({ id: 'image', labelKey: 'Thumbnail' })
  if (artworkUrl) modes.push({ id: 'code', labelKey: 'SVG source' })

  const subtitleParts = [
    frame.slot_key || formatDateTime(frame.slot_at),
    t('Visual review {{score}} / 20', {
      score: score != null ? String(score) : '—',
    }),
  ]
  if (frame.judge_confidence != null) {
    subtitleParts.push(
      t('Confidence {{confidence}}%', {
        confidence: frame.judge_confidence,
      })
    )
  }
  if (elapsed) {
    subtitleParts.push(t('Took {{latency}}', { latency: elapsed }))
  }

  let stage: ReactNode = null
  if (mode === 'code') {
    let codeText = codeQuery.data || t('No source available.')
    if (codeQuery.isLoading) codeText = t('Reading the SVG source…')
    else if (codeQuery.isError) {
      codeText = t('The SVG source is temporarily unavailable.')
    }
    stage = (
      <pre className='bg-muted/20 size-full overflow-auto p-3 font-mono text-[10px] leading-relaxed whitespace-pre'>
        {codeText}
      </pre>
    )
  } else if (mode === 'motion' && artworkUrl !== '') {
    stage = (
      <iframe
        src={artworkUrl}
        title={t('Pelican riding a bicycle')}
        sandbox=''
        referrerPolicy='no-referrer'
        className='size-full border-0'
      />
    )
  } else if (frame.thumb_url) {
    stage = (
      <img
        src={frame.thumb_url}
        alt={t('Pelican riding a bicycle')}
        decoding='async'
        className='mx-auto block h-auto'
        style={{ width: `${zoom * 100}%` }}
      />
    )
  }

  return (
    <Dialog
      open={props.open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) props.onClose()
      }}
      title={t('{{group}} · Pelican rider', { group: props.group.name })}
      description={subtitleParts.join(' · ')}
      contentClassName='sm:max-w-3xl'
      contentHeight='min(62dvh, 620px)'
      footerClassName='justify-between sm:justify-between'
      footer={
        <>
          <Button
            type='button'
            variant='ghost'
            size='sm'
            className='gap-1'
            onClick={props.onOpenGallery}
          >
            <LayoutGrid aria-hidden />
            {t('All {{count}} frames', { count: frames.length })}
          </Button>
          <div className='flex items-center gap-2'>
            <Button
              type='button'
              variant='outline'
              size='sm'
              disabled={safeIndex <= 0}
              onClick={() => props.onIndexChange(safeIndex - 1)}
            >
              <ChevronLeft aria-hidden />
              {t('Previous frame')}
            </Button>
            <Button
              type='button'
              variant='outline'
              size='sm'
              disabled={safeIndex >= frames.length - 1}
              onClick={() => props.onIndexChange(safeIndex + 1)}
            >
              {t('Next frame')}
              <ChevronRight aria-hidden />
            </Button>
          </div>
        </>
      }
    >
      <div className='space-y-3'>
        <div className='flex flex-wrap items-center justify-between gap-2'>
          <div
            role='tablist'
            aria-label={t('Artwork view')}
            className='flex items-center gap-1'
          >
            {modes.map((entry) => {
              const active = mode === entry.id
              return (
                <button
                  key={entry.id}
                  type='button'
                  role='tab'
                  aria-selected={active}
                  onClick={() => setMode(entry.id)}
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
          </div>
          <div className='flex items-center gap-1'>
            {mode === 'image' && (
              <>
                <Button
                  type='button'
                  variant='outline'
                  size='icon-xs'
                  aria-label={t('Zoom out')}
                  disabled={zoom <= 1}
                  onClick={() => setZoom(Math.max(1, zoom - 0.5))}
                >
                  <Minus aria-hidden />
                </Button>
                <Button
                  type='button'
                  variant='outline'
                  size='icon-xs'
                  aria-label={t('Zoom in')}
                  disabled={zoom >= 3}
                  onClick={() => setZoom(Math.min(3, zoom + 0.5))}
                >
                  <Plus aria-hidden />
                </Button>
              </>
            )}
            {artworkUrl !== '' && (
              <Button
                type='button'
                variant='outline'
                size='icon-xs'
                aria-label={t('Download the real SVG')}
                title={t('Download the real SVG')}
                onClick={downloadSvg}
              >
                <Download aria-hidden />
              </Button>
            )}
          </div>
        </div>

        <div className='grid gap-4 sm:grid-cols-[minmax(0,2fr)_minmax(170px,1fr)]'>
          <div className='bg-muted/20 aspect-[236/148] w-full overflow-auto rounded-lg border'>
            {stage}
          </div>

          <section className='space-y-2'>
            <h3 className='text-xs font-semibold'>
              {t('Five-dimension score')}
            </h3>
            <div className='space-y-2'>
              {PELICAN_DIMS.map((dim) => {
                const value = dims[dim.key]
                return (
                  <ScoreBar
                    key={dim.key}
                    label={t(dim.labelKey)}
                    percent={value != null ? Number(value) * 25 : 0}
                    right={value != null ? `${value} / 4` : '—'}
                    tone='good'
                  />
                )
              })}
            </div>
          </section>
        </div>

        {frame.judge_reason && (
          <section className='space-y-1 border-t pt-3'>
            <h3 className='text-xs font-semibold'>
              {frame.judge_model
                ? t('Judge note ({{model}})', { model: frame.judge_model })
                : t('Judge note')}
            </h3>
            <p className='text-muted-foreground text-xs leading-relaxed whitespace-pre-wrap'>
              {frame.judge_reason}
            </p>
          </section>
        )}

        {props.pelicanPrompt !== '' && (
          <Collapsible className='rounded-lg border px-3 py-2'>
            <CollapsibleTrigger
              render={
                <Button
                  type='button'
                  variant='ghost'
                  size='sm'
                  className='gap-1'
                />
              }
            >
              <ChevronDown aria-hidden />
              {t('Show the creation prompt')}
            </CollapsibleTrigger>
            <CollapsibleContent>
              <p className='text-muted-foreground mt-2 text-xs leading-relaxed whitespace-pre-wrap'>
                {props.pelicanPrompt}
              </p>
            </CollapsibleContent>
          </Collapsible>
        )}
      </div>
    </Dialog>
  )
}
