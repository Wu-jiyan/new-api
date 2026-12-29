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
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Dialog } from '@/components/dialog'
import { Button } from '@/components/ui/button'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { requireServerSuccess } from '@/lib/server-error-message'

import { getCandyBank } from '../api'
import { formatInterval } from '../lib/format'
import type { Intervals } from '../lib/quality'

type QualityRulesDialogProps = {
  open: boolean
  onClose: () => void
  intervals: Intervals
  pelicanInterval: number
  threshold: number
}

const ALL = 'all'

export function QualityRulesDialog(props: QualityRulesDialogProps) {
  const { t } = useTranslation()
  const [category, setCategory] = useState(ALL)
  const bankQuery = useQuery({
    queryKey: ['gpt-quality', 'bank'],
    queryFn: async () => requireServerSuccess(await getCandyBank()),
    enabled: props.open,
    staleTime: Infinity,
  })

  useEffect(() => {
    if (!props.open) setCategory(ALL)
  }, [props.open])

  if (!props.open) return null

  const bank = bankQuery.data?.data?.candy_bank ?? []
  const categories = [
    ALL,
    ...new Set(bank.map((question) => question.category).filter(Boolean)),
  ] as string[]
  const shown =
    category === ALL
      ? bank
      : bank.filter((question) => question.category === category)

  const unified = formatInterval(props.intervals.unified, t)
  const pelicanInterval = formatInterval(props.pelicanInterval, t)
  const jevInterval = formatInterval(props.intervals.jev, t)
  const candyInterval = formatInterval(props.intervals.candy, t)
  const dubiasInterval = formatInterval(props.intervals.dubias, t)
  const threshold = props.threshold.toFixed(2)

  const rules: Array<{ title: string; body: string }> = [
    {
      title: t('jev check'),
      body: t(
        'Full score is 1.00; a round passes only when it is strictly above {{threshold}}. One check every {{interval}}; the last 30 rounds run left to right by time, and any bar opens its full report.',
        { threshold, interval: jevInterval }
      ),
    },
    {
      title: t('Candy logic'),
      body: t(
        'Every {{interval}} a worst-case drawer-principle puzzle is asked: the final answer is compared with the reference, and an independent judge verifies the reasoning. Open the card to read the model’s full derivation.',
        { interval: candyInterval }
      ),
    },
    {
      title: t('Fingerprint'),
      body: t(
        'Every {{interval}} three random number sequences are sampled and scored against the dubias reference bank to obtain the posterior probability of each candidate model, verifying the underlying model identity.',
        { interval: dubiasInterval }
      ),
    },
    {
      title: t('Pelican on a bicycle (SVG)'),
      body: t(
        'Tested on the hour every {{pelicanInterval}}: a multimodal judge awards up to 4 points on each of five dimensions — pelican features, bicycle structure, riding contact, animation continuity and composition — for a total of 20.',
        { pelicanInterval }
      ),
    },
  ]

  let bankBody = (
    <div className='space-y-2'>
      {shown.map((question, index) => (
        <details
          key={question.id || `${question.title ?? 'question'}-${index}`}
          className='rounded-lg border px-3 py-2'
        >
          <summary className='cursor-pointer text-xs font-medium'>
            {question.category ? `[${question.category}] ` : ''}
            {question.title || question.id || t('Candy logic question')}
          </summary>
          <div className='text-muted-foreground mt-2 space-y-2 text-xs leading-relaxed'>
            <p className='whitespace-pre-wrap'>{question.prompt}</p>
            <p>
              {t('Reference answer: {{answer}}', {
                answer: String(question.answer ?? '—'),
              })}
            </p>
            <p className='whitespace-pre-wrap'>
              {t('Reference proof: {{proof}}', {
                proof: question.proof || '—',
              })}
            </p>
          </div>
        </details>
      ))}
    </div>
  )
  if (bankQuery.isLoading) {
    bankBody = (
      <p className='text-muted-foreground text-xs'>
        {t('Loading the reference question bank…')}
      </p>
    )
  } else if (bankQuery.isError) {
    bankBody = (
      <div className='space-y-2'>
        <p className='text-destructive text-xs'>
          {t('Failed to load the question bank, please try again later.')}
        </p>
        <Button
          type='button'
          variant='outline'
          size='xs'
          onClick={() => void bankQuery.refetch()}
        >
          {t('Retry')}
        </Button>
      </div>
    )
  } else if (shown.length === 0) {
    bankBody = (
      <p className='text-muted-foreground text-xs'>
        {t('No questions in this category.')}
      </p>
    )
  }

  return (
    <Dialog
      open={props.open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) props.onClose()
      }}
      title={t('How checks work & question bank')}
      description={t(
        'jev, candy logic and fingerprint sync automatically every {{interval}} · pelican SVG is tested on the hour every {{pelicanInterval}}',
        { interval: unified, pelicanInterval }
      )}
      contentClassName='sm:max-w-2xl'
      contentHeight='min(62dvh, 560px)'
    >
      <div className='space-y-4'>
        <div className='space-y-3'>
          {rules.map((rule) => (
            <section key={rule.title} className='space-y-1'>
              <h3 className='text-xs font-semibold'>{rule.title}</h3>
              <p className='text-muted-foreground text-xs leading-relaxed'>
                {rule.body}
              </p>
            </section>
          ))}
        </div>

        <div className='space-y-2 border-t pt-3'>
          <div className='flex flex-wrap items-center justify-between gap-2'>
            <h3 className='text-xs font-semibold'>
              {t('Reference question bank · {{count}} questions', {
                count: shown.length,
              })}
            </h3>
            {categories.length > 1 && (
              <NativeSelect
                aria-label={t('Question category')}
                value={category}
                onChange={(event) => setCategory(event.target.value)}
                size='sm'
                className='max-w-[230px]'
              >
                {categories.map((entry) => (
                  <NativeSelectOption key={entry} value={entry}>
                    {entry === ALL ? t('All') : entry}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            )}
          </div>
          {bankBody}
        </div>
      </div>
    </Dialog>
  )
}
