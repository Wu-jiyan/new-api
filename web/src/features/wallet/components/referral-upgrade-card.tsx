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
import { AlertTriangle, CheckCircle2, TrendingUp } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import i18n from '@/i18n/config'
import { toIntlLocale } from '@/i18n/languages'

import { getReferralUpgrade } from '../api'

function usd(value: number): string {
  return new Intl.NumberFormat(
    toIntlLocale(i18n.resolvedLanguage || i18n.language) ?? 'en',
    { style: 'currency', currency: 'USD', maximumFractionDigits: 2 }
  ).format(value)
}

function TierRow({
  group,
  label,
  threshold,
  current,
  reached,
  isNext,
}: {
  group: string
  label: string
  threshold: number
  current: number
  reached: boolean
  isNext: boolean
}) {
  const { t } = useTranslation()
  const percent = Math.min(100, Math.max(0, (current / threshold) * 100))
  return (
    <div
      className={
        isNext
          ? 'border-primary/40 bg-primary/5 rounded-lg border p-3'
          : 'rounded-lg p-3'
      }
    >
      <div className='flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1'>
        <span className='text-foreground font-mono text-xs font-semibold'>
          {group}
        </span>
        <span className='text-muted-foreground text-xs'>
          {label} ≥ {usd(threshold)}
        </span>
        {reached ? (
          <span className='text-primary inline-flex items-center gap-1 text-xs font-medium'>
            <CheckCircle2 className='size-3.5' />
            {t('Reached')}
          </span>
        ) : null}
      </div>
      <div className='bg-muted mt-2 h-1.5 w-full overflow-hidden rounded-full'>
        <div
          className={
            reached
              ? 'bg-primary h-full rounded-full'
              : 'bg-primary/60 h-full rounded-full'
          }
          style={{ width: `${percent}%` }}
          role='progressbar'
          aria-valuenow={Math.round(percent)}
          aria-valuemin={0}
          aria-valuemax={100}
        />
      </div>
      <div className='text-muted-foreground mt-1 text-[11px] tabular-nums'>
        {usd(current)} / {usd(threshold)}
      </div>
    </div>
  )
}

/**
 * The referral tier card: which group the user is in, what the milestones are,
 * and how far the totals have progressed. Nothing renders while the platform
 * has no tiers configured.
 */
export function ReferralUpgradeCard() {
  const { t } = useTranslation()
  const query = useQuery({
    queryKey: ['referral-upgrade'],
    queryFn: getReferralUpgrade,
    staleTime: 60 * 1000,
  })

  const progress = query.data?.data
  if (query.isLoading) {
    return (
      <Card data-card-hover='false' className='bg-muted/20 py-0'>
        <CardContent className='grid gap-3 p-3 sm:p-4'>
          <Skeleton className='h-5 w-40' />
          <Skeleton className='h-16 w-full rounded-lg' />
        </CardContent>
      </Card>
    )
  }
  if (!progress?.enabled || progress.rules.length === 0) {
    return null
  }

  return (
    <Card data-card-hover='false' className='bg-muted/20 py-0'>
      <CardContent className='grid gap-3 p-3 sm:gap-4 sm:p-4'>
        <div className='flex flex-wrap items-center gap-2'>
          <TrendingUp className='text-primary size-4 shrink-0' />
          <h3 className='text-sm font-semibold'>
            {t('Referral tier progress')}
          </h3>
          <span className='bg-primary/10 text-primary rounded-full px-2 py-0.5 font-mono text-xs font-medium'>
            {progress.current_group}
          </span>
        </div>

        <div className='grid grid-cols-2 gap-2'>
          <div className='border-border/60 bg-background/70 rounded-lg border p-3'>
            <div className='text-muted-foreground truncate text-[10px] font-medium tracking-wider uppercase'>
              {t('Lifetime top-ups')}
            </div>
            <div className='mt-0.5 truncate font-mono text-sm font-semibold tabular-nums'>
              {usd(progress.topup_total)}
            </div>
          </div>
          <div className='border-border/60 bg-background/70 rounded-lg border p-3'>
            <div className='text-muted-foreground truncate text-[10px] font-medium tracking-wider uppercase'>
              {t('Referral earnings')}
            </div>
            <div className='mt-0.5 truncate font-mono text-sm font-semibold tabular-nums'>
              {usd(progress.earned_total)}
            </div>
          </div>
        </div>

        <div className='grid gap-1.5'>
          {progress.rules.map((rule) => (
            <TierRow
              key={`${rule.metric}-${rule.group}`}
              group={rule.group}
              label={
                rule.metric === 'topup'
                  ? t('Lifetime top-ups')
                  : t('Referral earnings')
              }
              threshold={rule.threshold}
              current={rule.current}
              reached={rule.reached}
              isNext={progress.next?.group === rule.group}
            />
          ))}
        </div>

        <div className='border-destructive/30 bg-destructive/5 flex items-start gap-2 rounded-lg border p-3'>
          <AlertTriangle className='text-destructive mt-0.5 size-3.5 shrink-0' />
          <p className='text-destructive/90 text-xs leading-relaxed'>
            {t(
              'Referral abuse is strictly prohibited: creating multiple accounts, referring yourself, or any form of fake traffic. Violations lead to a permanent ban of every involved account with no refund.'
            )}
          </p>
        </div>
      </CardContent>
    </Card>
  )
}
