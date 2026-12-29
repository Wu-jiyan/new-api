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

import { cn } from '@/lib/utils'

import { formatPercent } from '../lib/format'
import type { DubiasCheck } from '../types'
import { ScoreBar } from './quality-charts'

type QualityReportDubiasProps = {
  dubias: DubiasCheck
  loading: boolean
}

export function QualityReportDubias(props: QualityReportDubiasProps) {
  const { t } = useTranslation()
  const dubias = props.dubias
  const candidates = dubias.top_candidates ?? []
  const diagnostics = dubias.diagnostics ?? []
  const samples = dubias.samples ?? []
  const sequence = dubias.sequence ?? null
  const passed = dubias.passed === true
  const acceptedCount = diagnostics.filter((item) => item.accepted).length

  let sequenceLike = '—'
  if (sequence?.model_like === true) {
    sequenceLike = t('Matches the real distribution')
  } else if (sequence?.model_like === false) {
    sequenceLike = t('Abnormal distribution')
  }

  return (
    <div className='space-y-3'>
      <div className='bg-muted/40 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border px-3 py-2.5'>
        <b className='text-xl leading-none font-semibold tabular-nums'>
          {formatPercent(dubias.probability, 1)}
        </b>
        <span
          className={cn(
            'text-[11px] font-medium',
            passed
              ? 'text-emerald-600 dark:text-emerald-400'
              : 'text-destructive'
          )}
        >
          {t('{{model}} · {{result}}', {
            model: dubias.detected_model || '—',
            result: passed ? t('Authentic') : t('Fingerprint mismatch'),
          })}
        </span>
        <span className='text-muted-foreground ml-auto text-[11px] tabular-nums'>
          {t('{{count}} samples · threshold ≥ {{threshold}}', {
            count: dubias.used_outputs ?? diagnostics.length,
            threshold: formatPercent(dubias.min_prob ?? 0.35, 0),
          })}
        </span>
      </div>

      {props.loading && (
        <p className='text-muted-foreground text-xs'>
          {t('Loading the full candidate distribution and sample diagnostics…')}
        </p>
      )}

      {candidates.length > 0 && (
        <section className='space-y-2'>
          <h3 className='text-xs font-semibold'>
            {t('Candidate probability distribution')}
          </h3>
          <div className='space-y-2'>
            {candidates.map((candidate, index) => {
              const percent = Number(candidate.probability || 0) * 100
              const label = `${candidate.display_name || candidate.model || '—'}${candidate.family_name ? ` (${candidate.family_name})` : ''}`
              return (
                <ScoreBar
                  key={`${candidate.model || index}`}
                  label={
                    candidate.score != null
                      ? `${label} · ${t('log-likelihood {{score}}', { score: Number(candidate.score).toFixed(2) })}`
                      : label
                  }
                  percent={percent}
                  right={`${percent.toFixed(2)}%`}
                  tone={index === 0 && passed ? 'good' : 'warn'}
                />
              )
            })}
          </div>
        </section>
      )}

      {!props.loading && (sequence !== null || dubias.built_at != null) && (
        <section className='space-y-2'>
          <h3 className='text-xs font-semibold'>{t('Sequence statistics')}</h3>
          <dl className='grid grid-cols-2 gap-2 sm:grid-cols-4'>
            <div className='rounded-lg border px-2.5 py-2'>
              <dt className='text-muted-foreground text-[10px]'>
                {t('Model likelihood')}
              </dt>
              <dd className='mt-1 text-[11px] font-medium'>{sequenceLike}</dd>
            </div>
            <div className='rounded-lg border px-2.5 py-2'>
              <dt className='text-muted-foreground text-[10px]'>
                {t('Sequence autocorrelation')}
              </dt>
              <dd className='mt-1 text-[11px] font-medium tabular-nums'>
                {sequence?.autocorrelation != null
                  ? Number(sequence.autocorrelation).toFixed(4)
                  : '—'}
              </dd>
            </div>
            <div className='rounded-lg border px-2.5 py-2'>
              <dt className='text-muted-foreground text-[10px]'>
                {t('Small-step share')}
              </dt>
              <dd className='mt-1 text-[11px] font-medium tabular-nums'>
                {sequence?.small_step_share != null
                  ? formatPercent(sequence.small_step_share, 2)
                  : '—'}
              </dd>
            </div>
            <div className='rounded-lg border px-2.5 py-2'>
              <dt className='text-muted-foreground text-[10px]'>
                {t('Reference bank version')}
              </dt>
              <dd className='mt-1 text-[11px] font-medium tabular-nums'>
                {dubias.built_at ? String(dubias.built_at).slice(0, 10) : '—'}
              </dd>
            </div>
          </dl>
        </section>
      )}

      <section className='space-y-1'>
        <h3 className='text-xs font-semibold'>
          {t('Fingerprint diagnostics')}
        </h3>
        <p className='text-muted-foreground text-xs leading-relaxed whitespace-pre-wrap'>
          {dubias.summary || '—'}
          {dubias.evidence_reason
            ? `\n${t('Statistical note: {{reason}}', { reason: dubias.evidence_reason })}`
            : ''}
        </p>
      </section>

      {diagnostics.length > 0 && (
        <section className='space-y-2'>
          <h3 className='text-xs font-semibold'>
            {t('Sample diagnostics ({{accepted}} / {{total}} valid)', {
              accepted: acceptedCount,
              total: diagnostics.length,
            })}
          </h3>
          <div className='overflow-x-auto'>
            <table className='w-full text-left text-[11px]'>
              <thead>
                <tr className='border-b'>
                  <th className='py-1 pr-3 font-medium'>{t('Sample')}</th>
                  <th className='py-1 pr-3 font-medium'>{t('Status')}</th>
                  <th className='py-1 pr-3 font-medium'>
                    {t('Parsed numbers')}
                  </th>
                  <th className='py-1 pr-3 font-medium'>
                    {t('Minimum required')}
                  </th>
                  <th className='py-1 pr-3 font-medium'>{t('Out of range')}</th>
                </tr>
              </thead>
              <tbody>
                {diagnostics.map((diagnostic) => (
                  <tr key={diagnostic.index} className='border-b last:border-0'>
                    <td className='py-1 pr-3'>
                      {t('Sample #{{index}}', {
                        index: Number(diagnostic.index) + 1,
                      })}
                    </td>
                    <td
                      className={cn(
                        'py-1 pr-3',
                        diagnostic.accepted
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-destructive'
                      )}
                    >
                      {diagnostic.accepted ? t('Accepted') : t('Rejected')}
                    </td>
                    <td className='py-1 pr-3 tabular-nums'>
                      {t('{{count}} numbers', {
                        count: diagnostic.parsed_numbers ?? 0,
                      })}
                    </td>
                    <td className='py-1 pr-3 tabular-nums'>
                      {t('≥ {{count}}', {
                        count: diagnostic.minimum_numbers ?? 0,
                      })}
                    </td>
                    <td className='py-1 pr-3 tabular-nums'>
                      {diagnostic.raw_out_of_range_count ?? 0}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {samples.length > 0 && (
        <details className='rounded-lg border px-3 py-2'>
          <summary className='cursor-pointer text-xs font-medium'>
            {t('Show the raw sampled sequences')}
          </summary>
          <div className='mt-2 space-y-2'>
            {samples.map((sample) => (
              <div key={`${sample.index}-${sample.header ?? ''}`}>
                <p className='text-muted-foreground mb-1 text-[10px]'>
                  {t('Sample #{{index}} · {{header}}', {
                    index: sample.index,
                    header: sample.header ?? '',
                  })}
                </p>
                <pre className='bg-muted/40 max-h-[130px] overflow-auto rounded p-2.5 font-mono text-[10px] whitespace-pre-wrap'>
                  {sample.preview}
                  {sample.truncated ? ' …' : ''}
                </pre>
              </div>
            ))}
          </div>
        </details>
      )}
    </div>
  )
}
