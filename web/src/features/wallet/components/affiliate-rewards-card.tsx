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
import { Info, Share2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { CopyButton } from '@/components/copy-button'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { IconBadge } from '@/components/ui/icon-badge'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { formatQuota } from '@/lib/format'

import type { UserWalletData } from '../types'
import { ReferralInviteeList } from './referral-invitee-list'

interface AffiliateRewardsCardProps {
  user: UserWalletData | null
  affiliateLink: string
  onTransfer: () => void
  complianceConfirmed?: boolean
  loading?: boolean
}

export function AffiliateRewardsCard({
  user,
  affiliateLink,
  onTransfer,
  complianceConfirmed = true,
  loading,
}: AffiliateRewardsCardProps) {
  const { t } = useTranslation()
  if (loading) {
    return (
      <Card data-card-hover='false' className='bg-muted/20 py-0'>
        <CardContent className='grid gap-4 p-3 sm:p-4'>
          <div className='flex items-center gap-2.5'>
            <Skeleton className='size-10 rounded-lg' />
            <Skeleton className='h-5 w-32' />
          </div>
          <div className='grid gap-2 lg:grid-cols-3'>
            <Skeleton className='h-14 rounded-lg' />
            <Skeleton className='h-10 rounded-lg' />
            <Skeleton className='h-10 rounded-lg' />
          </div>
        </CardContent>
      </Card>
    )
  }

  const hasRewards = (user?.aff_quota ?? 0) > 0
  const profitShare = user?.referral_profit_share
  const topupBase = profitShare?.base === 'topup'
  let description = t(
    'Earn rewards when users join through your referral link. Transfer accumulated rewards to your balance anytime.'
  )
  if (profitShare?.mode === 'percent' && (profitShare.ratio ?? 0) > 0) {
    description = topupBase
      ? t(
          'Users who sign up through your referral link earn you {{ratio}}% of the amount they top up.',
          { ratio: profitShare.ratio }
        )
      : t(
          'Users who sign up through your referral link earn you {{ratio}}% of our profit from their spending.',
          { ratio: profitShare.ratio }
        )
  } else if (profitShare) {
    description = topupBase
      ? t(
          'Users who sign up through your referral link earn you a share of the amount they top up at a set rate.'
        )
      : t(
          'Users who sign up through your referral link earn you a share of our profit from their spending at a set rate.'
        )
  }

  return (
    <Card data-card-hover='false' className='bg-muted/20 py-0'>
      <CardContent className='grid gap-3 p-3 sm:gap-4 sm:p-4'>
        <div className='grid gap-3 lg:grid-cols-[minmax(200px,1fr)_minmax(180px,0.65fr)_minmax(280px,1fr)] lg:items-center'>
          <div className='flex min-w-0 items-center gap-2.5'>
            <IconBadge tone='chart-3'>
              <Share2 />
            </IconBadge>
            <h3 className='text-sm font-semibold'>{t('Referral Program')}</h3>
          </div>

          <div className='grid grid-cols-3 gap-1.5 text-center'>
            {[
              [t('Pending'), formatQuota(user?.aff_quota ?? 0)],
              [t('Total Earned'), formatQuota(user?.aff_history_quota ?? 0)],
              [t('Invites'), String(user?.aff_count ?? 0)],
            ].map(([label, value]) => (
              <div key={label}>
                <div className='text-muted-foreground truncate text-[10px] font-medium tracking-wider uppercase'>
                  {label}
                </div>
                <div className='mt-0.5 truncate text-sm font-semibold tabular-nums'>
                  {value}
                </div>
              </div>
            ))}
          </div>

          <div className='flex items-center gap-2'>
            <Input
              value={affiliateLink}
              readOnly
              className='border-muted bg-background/70 h-9 min-w-0 flex-1 font-mono text-xs'
            />
            <CopyButton
              value={affiliateLink}
              variant='outline'
              className='bg-background size-9 shrink-0'
              iconClassName='size-4'
              tooltip={t('Copy referral link')}
              aria-label={t('Copy referral link')}
            />
            {hasRewards && (
              <Button
                onClick={onTransfer}
                disabled={!complianceConfirmed}
                className='h-9 shrink-0 px-3'
                size='sm'
              >
                {t('Transfer to Balance')}
              </Button>
            )}
          </div>
        </div>

        {/* 说明独立成整行容器：手机端窄屏也能完整读完全文，不再单行截断 */}
        <div className='border-border/60 bg-background/70 flex items-start gap-2 rounded-lg border p-3'>
          <Info className='text-muted-foreground mt-0.5 size-3.5 shrink-0' />
          <p className='text-muted-foreground text-xs leading-relaxed'>
            {description}
          </p>
        </div>
        <ReferralInviteeList />
        {!complianceConfirmed ? (
          <p className='text-muted-foreground text-xs'>
            {t(
              'Referral reward transfer is disabled until the administrator confirms compliance terms.'
            )}
          </p>
        ) : null}
      </CardContent>
    </Card>
  )
}
