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
import { ListFilter } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet'
import { cn } from '@/lib/utils'

import type { GptQualityRun } from '../types'
import { QualityRunList } from './quality-run-list'

type QualityRecordsSheetProps = {
  runs: GptQualityRun[]
  selectedRunId: string | null
  onSelectRun: (runId: string) => void
  className?: string
}

/** Phone-sized access to the detection records that sit in the side column. */
export function QualityRecordsSheet(props: QualityRecordsSheetProps) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)

  const selectRun = (runId: string) => {
    props.onSelectRun(runId)
    setOpen(false)
  }

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger
        render={
          <Button
            type='button'
            variant='outline'
            size='sm'
            className={cn('shrink-0 gap-1.5', props.className)}
          />
        }
      >
        <ListFilter aria-hidden className='size-3.5' />
        {t('Detection records')}
      </SheetTrigger>
      <SheetContent
        side='bottom'
        className='max-h-[80dvh] gap-0 rounded-t-xl p-0'
      >
        <SheetHeader className='gap-1 border-b px-4 py-3 pr-10'>
          <SheetTitle>{t('Detection records')}</SheetTitle>
          <SheetDescription>
            {t('Runs from the last 24 hours, newest first.')}
          </SheetDescription>
        </SheetHeader>
        <div className='min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-2'>
          <QualityRunList
            runs={props.runs}
            selectedRunId={props.selectedRunId}
            onSelect={selectRun}
          />
        </div>
      </SheetContent>
    </Sheet>
  )
}
