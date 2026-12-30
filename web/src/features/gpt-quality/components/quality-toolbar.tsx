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
import { Search } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

import { formatClock } from '../lib/format'
import type { GroupFilter } from '../lib/quality'

type QualityToolbarProps = {
  filter: GroupFilter
  onFilterChange: (filter: GroupFilter) => void
  query: string
  onQueryChange: (query: string) => void
  counts: { all: number; normal: number; bad: number }
  lastSyncAt: string | null
}

export function QualityToolbar(props: QualityToolbarProps) {
  const { t } = useTranslation()
  const filters: Array<{ id: GroupFilter; label: string; count: number }> = [
    { id: 'all', label: t('All groups'), count: props.counts.all },
    { id: 'normal', label: t('Healthy'), count: props.counts.normal },
    { id: 'bad', label: t('Degraded'), count: props.counts.bad },
  ]

  return (
    <div className='flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between'>
      <div
        role='group'
        aria-label={t('Filter by check status')}
        className='flex flex-wrap items-center gap-1'
      >
        {filters.map((filter) => {
          const active = props.filter === filter.id
          return (
            <Button
              key={filter.id}
              type='button'
              size='sm'
              variant={active ? 'secondary' : 'ghost'}
              aria-pressed={active}
              onClick={() => props.onFilterChange(filter.id)}
              className='gap-1.5'
            >
              {filter.label}
              <span className='text-muted-foreground text-[11px] tabular-nums'>
                {filter.count}
              </span>
            </Button>
          )
        })}
      </div>

      <div className='flex min-w-0 items-center gap-3'>
        <span className='text-muted-foreground hidden text-[11px] whitespace-nowrap sm:inline'>
          {t('Last refresh {{time}}', {
            time: formatClock(props.lastSyncAt),
          })}
        </span>
        <div className='relative w-full min-w-0 sm:w-56'>
          <Search
            aria-hidden
            className='text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2'
          />
          <Input
            type='search'
            value={props.query}
            onChange={(event) => props.onQueryChange(event.target.value)}
            placeholder={t('Search group or model')}
            aria-label={t('Search group or model')}
            className='h-8 pl-8 text-xs'
          />
        </div>
      </div>
    </div>
  )
}
