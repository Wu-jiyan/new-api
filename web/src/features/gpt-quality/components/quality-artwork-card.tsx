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
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'

import { formatDurationMs, formatRunDateTime } from '../lib/format'
import type { RunNeighbors } from '../lib/runs'
import type { GptQualityGroup, GptQualityRun } from '../types'
import { QualityArtworkPreview } from './quality-artwork-preview'
import { QualityJudgeNote } from './quality-judge-note'

type QualityArtworkCardProps = {
  group: GptQualityGroup
  run: GptQualityRun
  neighbors: RunNeighbors
  onSelectRun: (runId: string) => void
}

/** Detail workspace: run facts, the selected artwork and its judge note. */
export function QualityArtworkCard(props: QualityArtworkCardProps) {
  const { t } = useTranslation()
  const newer = props.neighbors.newer
  const older = props.neighbors.older

  return (
    <Card className='gap-0 py-0'>
      <CardHeader className='flex flex-row flex-wrap items-start justify-between gap-3 border-b py-3'>
        <div className='min-w-0 space-y-1'>
          <CardTitle className='flex flex-wrap items-center gap-2 text-sm'>
            <span className='truncate'>{props.group.name}</span>
            {props.group.subtitle !== '' && (
              <Badge variant='secondary' className='font-normal'>
                {props.group.subtitle}
              </Badge>
            )}
          </CardTitle>
          <CardDescription className='flex flex-wrap items-center gap-x-2 gap-y-1 text-xs tabular-nums'>
            <span className='truncate'>{props.run.model}</span>
            <span aria-hidden>·</span>
            <span>{formatRunDateTime(props.run.created_at)}</span>
            <span aria-hidden>·</span>
            <span>
              {t('First token {{seconds}}', {
                seconds: formatDurationMs(props.run.ttft_ms),
              })}
            </span>
            <span aria-hidden>·</span>
            <span>
              {t('Total {{seconds}}', {
                seconds: formatDurationMs(props.run.duration_ms),
              })}
            </span>
          </CardDescription>
        </div>

        <div className='flex shrink-0 items-center gap-1'>
          <Button
            type='button'
            variant='outline'
            size='icon-sm'
            aria-label={t('Newer record')}
            title={t('Newer record')}
            disabled={newer == null}
            onClick={() => newer && props.onSelectRun(newer.id)}
          >
            <ChevronLeft aria-hidden />
          </Button>
          <Button
            type='button'
            variant='outline'
            size='icon-sm'
            aria-label={t('Older record')}
            title={t('Older record')}
            disabled={older == null}
            onClick={() => older && props.onSelectRun(older.id)}
          >
            <ChevronRight aria-hidden />
          </Button>
        </div>
      </CardHeader>

      <CardContent className='space-y-3 py-3'>
        <QualityArtworkPreview key={props.run.id} run={props.run} />
        {props.run.judge && <QualityJudgeNote judge={props.run.judge} />}
      </CardContent>
    </Card>
  )
}
