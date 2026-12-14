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
import dayjs from 'dayjs'
import { ChevronDown, ChevronUp, Users } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import i18n from '@/i18n/config'
import { toIntlLocale } from '@/i18n/languages'
import { formatQuota } from '@/lib/format'
import { cn } from '@/lib/utils'

import { getReferralInvitees } from '../api'
import type { ReferralInvitee } from '../types'

const PAGE_SIZE = 10

function registeredAt(seconds: number): string {
  return dayjs(seconds * 1000)
    .locale(toIntlLocale(i18n.resolvedLanguage || i18n.language) ?? 'en')
    .format('YYYY-MM-DD HH:mm')
}

type ReferralInviteeListProps = {
  className?: string
}

function InviteeListBody(props: {
  items: ReferralInvitee[]
  total: number
  isLoading: boolean
  onLoadMore: () => void
  hasMore: boolean
}) {
  const { t } = useTranslation()
  if (props.isLoading) {
    return (
      <div className='space-y-2 py-2'>
        <Skeleton className='h-8 w-full' />
        <Skeleton className='h-8 w-full' />
      </div>
    )
  }
  if (props.items.length === 0) {
    return (
      <p className='text-muted-foreground/80 py-2 text-center text-xs'>
        {t('No downstream users yet')}
      </p>
    )
  }
  return (
    <>
      <ul className='divide-border/60 divide-y'>
        {props.items.map((invitee) => (
          <li key={invitee.id} className='flex min-w-0 items-center gap-2 py-2'>
            <span className='text-foreground min-w-0 flex-1 truncate font-mono text-xs'>
              {invitee.username}
            </span>
            <span className='text-muted-foreground shrink-0 text-[11px] tabular-nums'>
              {registeredAt(invitee.created_at)}
            </span>
            <span className='text-foreground w-20 shrink-0 text-right font-mono text-xs font-semibold tabular-nums'>
              {formatQuota(invitee.contributed)}
            </span>
          </li>
        ))}
      </ul>
      {props.hasMore ? (
        <Button
          variant='outline'
          size='sm'
          className='w-full'
          disabled={props.isLoading}
          onClick={props.onLoadMore}
        >
          {t('Load more')}
        </Button>
      ) : null}
    </>
  )
}

/**
 * The inviter's downstream list: who registered through their link, when, and
 * how much commission each has earned them. Rows stack on narrow screens so
 * nothing is truncated on a phone.
 */
export function ReferralInviteeList({ className }: ReferralInviteeListProps) {
  const { t } = useTranslation()
  const [expanded, setExpanded] = useState(false)
  const [page, setPage] = useState(1)

  const query = useQuery({
    queryKey: ['referral-invitees', page],
    queryFn: () => getReferralInvitees(page, PAGE_SIZE),
    staleTime: 60 * 1000,
    enabled: expanded,
  })

  const items = query.data?.data?.items ?? []
  const total = query.data?.data?.total ?? 0
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))

  return (
    <div
      className={cn(
        'border-border/60 bg-background/70 rounded-lg border',
        className
      )}
    >
      <button
        type='button'
        onClick={() => setExpanded((value) => !value)}
        aria-expanded={expanded}
        className='hover:bg-muted/30 flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-left'
      >
        <Users className='text-muted-foreground size-3.5 shrink-0' />
        <span className='text-foreground min-w-0 flex-1 text-xs font-medium'>
          {t('My downstream users')}{' '}
          <span className='text-muted-foreground font-mono'>({total})</span>
        </span>
        {expanded ? (
          <ChevronUp className='text-muted-foreground size-3.5 shrink-0' />
        ) : (
          <ChevronDown className='text-muted-foreground size-3.5 shrink-0' />
        )}
      </button>

      {expanded ? (
        <div className='border-t px-3 pt-1 pb-3'>
          <InviteeListBody
            items={items}
            total={total}
            isLoading={query.isLoading}
            hasMore={page < totalPages}
            onLoadMore={() => setPage((value) => value + 1)}
          />
        </div>
      ) : null}
    </div>
  )
}
