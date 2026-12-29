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

import { Button } from '@/components/ui/button'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible'

import type { GptQualityJudge } from '../types'

type QualityJudgeNoteProps = {
  judge: GptQualityJudge
}

/**
 * One restrained line under the artwork. The reason stays behind an explicit
 * disclosure so the judge never competes with the observation itself.
 */
export function QualityJudgeNote(props: QualityJudgeNoteProps) {
  const { t } = useTranslation()

  return (
    <Collapsible className='border-t pt-3'>
      <div className='flex flex-wrap items-center justify-between gap-2'>
        <p className='text-muted-foreground text-xs tabular-nums'>
          {t('Judge observation: {{score}}/20 · {{confidence}}% confidence', {
            score: props.judge.score,
            confidence: props.judge.confidence,
          })}
        </p>
        <CollapsibleTrigger
          render={
            <Button
              type='button'
              variant='ghost'
              size='xs'
              className='text-muted-foreground'
            />
          }
        >
          {t('Details')}
        </CollapsibleTrigger>
      </div>
      <CollapsibleContent className='text-muted-foreground mt-2 space-y-1 text-xs'>
        <p className='break-words whitespace-pre-wrap'>{props.judge.reason}</p>
        <p className='text-[11px] opacity-80'>
          {t('Judged by {{model}}', { model: props.judge.model })}
        </p>
      </CollapsibleContent>
    </Collapsible>
  )
}
