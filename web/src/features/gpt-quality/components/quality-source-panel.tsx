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
import { Download, RefreshCw } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'

import { fetchArtworkSource } from '../api'
import type { GptQualityRun } from '../types'

type QualitySourcePanelProps = {
  run: GptQualityRun
}

/** Read-only SVG markup of one artwork, with a local download. */
export function QualitySourcePanel(props: QualitySourcePanelProps) {
  const { t } = useTranslation()
  const sourceQuery = useQuery({
    queryKey: ['gpt-quality', 'source', props.run.id],
    queryFn: () => fetchArtworkSource(props.run.artwork_url),
    staleTime: 5 * 60 * 1000,
  })

  const handleDownload = () => {
    if (!sourceQuery.data) return
    const blob = new Blob([sourceQuery.data], { type: 'image/svg+xml' })
    const objectUrl = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = objectUrl
    link.download = `pelican-${props.run.id}.svg`
    link.rel = 'noopener'
    document.body.append(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(objectUrl)
  }

  let body = <Skeleton className='h-[min(48vh,360px)] w-full rounded-lg' />
  if (sourceQuery.isError) {
    body = (
      <div className='flex h-[min(48vh,360px)] flex-col items-center justify-center gap-2 rounded-lg border border-dashed'>
        <p className='text-muted-foreground text-xs'>
          {t('Failed to load the artwork source.')}
        </p>
        <Button
          type='button'
          variant='outline'
          size='xs'
          onClick={() => void sourceQuery.refetch()}
        >
          <RefreshCw aria-hidden />
          {t('Retry')}
        </Button>
      </div>
    )
  } else if (sourceQuery.data != null) {
    body = (
      <pre className='bg-muted/30 h-[min(48vh,360px)] overflow-auto rounded-lg border p-3 font-mono text-[11px] leading-relaxed whitespace-pre'>
        {sourceQuery.data}
      </pre>
    )
  }

  return (
    <div className='space-y-2'>
      <div className='flex items-center justify-between gap-2'>
        <p className='text-muted-foreground text-xs'>
          {t('Generated SVG markup, exactly as served.')}
        </p>
        <Button
          type='button'
          variant='outline'
          size='xs'
          disabled={sourceQuery.data == null}
          onClick={handleDownload}
        >
          <Download aria-hidden />
          {t('Download SVG')}
        </Button>
      </div>
      {body}
    </div>
  )
}
