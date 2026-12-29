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
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { CopyButton } from '@/components/copy-button'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

import { formatInterval, formatLatency, formatPercent } from '../lib/format'
import { uniqueRowKeys } from '../lib/keys'
import type { CandyCheck } from '../types'
import { QualityReasoning } from './quality-reasoning'

type QualityReportCandyProps = {
  candy: CandyCheck
  intervalMinutes: number
  reasoningLoading: boolean
  reasoningError: string | null
  onRetryReasoning: () => void
}

export function QualityReportCandy(props: QualityReportCandyProps) {
  const { t } = useTranslation()
  const candy = props.candy
  const question = candy.question
  const passed = candy.passed === true
  const reasoning = candy.reasoning || ''
  const tableHead = uniqueRowKeys(
    (question?.table?.[0] ?? []).map(String),
    'candy-head'
  )
  const tableRows = (question?.table ?? []).slice(1)

  let reasoningBody: ReactNode
  if (props.reasoningLoading) {
    reasoningBody = (
      <p className='text-muted-foreground text-xs'>
        {t('Loading the full reasoning…')}
      </p>
    )
  } else if (props.reasoningError) {
    reasoningBody = (
      <div className='space-y-1'>
        <p className='text-destructive text-xs'>{props.reasoningError}</p>
        <Button
          type='button'
          variant='outline'
          size='xs'
          onClick={props.onRetryReasoning}
        >
          {t('Retry')}
        </Button>
      </div>
    )
  } else if (reasoning !== '') {
    reasoningBody = <QualityReasoning text={reasoning} />
  } else {
    reasoningBody = (
      <p className='text-muted-foreground text-xs leading-relaxed'>
        {candy.summary || t('No raw reasoning recorded for this round.')}
      </p>
    )
  }

  return (
    <div className='space-y-3'>
      <div className='bg-muted/40 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border px-3 py-2.5'>
        <b className='text-xl leading-none font-semibold tabular-nums'>
          {candy.answer || '—'}
        </b>
        <span
          className={cn(
            'text-[11px] font-medium',
            passed
              ? 'text-emerald-600 dark:text-emerald-400'
              : 'text-destructive'
          )}
        >
          {t('Answer {{answer}} · {{result}}', {
            answer: candy.expected || '—',
            result: passed ? t('Correct reasoning') : t('Wrong answer'),
          })}
        </span>
        <span className='text-muted-foreground ml-auto text-[11px] tabular-nums'>
          {candy.confidence != null &&
            t('Jev confidence {{confidence}} · ', {
              confidence: formatPercent(candy.confidence, 0),
            })}
          {t('Took {{latency}}', { latency: formatLatency(candy.latency_ms) })}
        </span>
      </div>

      {question && (question.intro || tableHead.length > 0) && (
        <section className='space-y-2'>
          <h3 className='text-xs font-semibold'>
            {t('The candy logic question')}
          </h3>
          {question.intro && (
            <p className='text-muted-foreground text-xs leading-relaxed whitespace-pre-wrap'>
              {question.intro}
              {question.note ? `\n${question.note}` : ''}
            </p>
          )}
          <div className='overflow-x-auto'>
            <table className='w-full text-left text-[11px]'>
              <thead>
                <tr className='border-b'>
                  {tableHead.map((cell) => (
                    <th key={cell.key} className='py-1 pr-3 font-medium'>
                      {String(cell.value)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {tableRows.map((row) => {
                  const cells = uniqueRowKeys(row.map(String), 'candy-cell')
                  return (
                    <tr
                      key={cells.map((cell) => cell.key).join('|')}
                      className='border-b last:border-0'
                    >
                      {cells.map((cell) => (
                        <td key={cell.key} className='py-1 pr-3'>
                          {cell.value}
                        </td>
                      ))}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <section className='space-y-2'>
        <div className='flex items-center justify-between gap-2'>
          <h3 className='text-xs font-semibold'>{t('Full model reasoning')}</h3>
          <div className='flex items-center gap-1.5'>
            <span className='text-muted-foreground text-[10px]'>
              {t('Every {{interval}}', {
                interval: formatInterval(props.intervalMinutes, t),
              })}
            </span>
            {reasoning !== '' && (
              <CopyButton
                value={reasoning}
                variant='outline'
                size='sm'
                className='gap-1 text-[11px]'
                tooltip={t('Copy reasoning')}
              >
                {t('Copy reasoning')}
              </CopyButton>
            )}
          </div>
        </div>
        {reasoningBody}
      </section>
    </div>
  )
}
