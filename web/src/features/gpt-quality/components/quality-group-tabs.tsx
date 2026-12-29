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

import type { GptQualityGroup } from '../types'

type QualityGroupTabsProps = {
  groups: GptQualityGroup[]
  activeGroupId: string | null
  onSelect: (groupId: string) => void
}

/**
 * Our detection groups as a single pill row. Built from buttons like the
 * rankings period strip, so the labels stay readable when every group name is
 * shown at once on a phone.
 */
export function QualityGroupTabs(props: QualityGroupTabsProps) {
  const { t } = useTranslation()

  return (
    <div
      role='tablist'
      aria-label={t('Detection groups')}
      className='flex min-w-0 items-center gap-1.5 overflow-x-auto py-1'
    >
      {props.groups.map((group) => {
        const active = group.id === props.activeGroupId
        return (
          <button
            key={group.id}
            type='button'
            role='tab'
            aria-selected={active}
            onClick={() => props.onSelect(group.id)}
            className={cn(
              'focus-visible:ring-ring/40 inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none',
              active
                ? 'border-primary/40 bg-primary/10 text-foreground'
                : 'border-border/60 text-muted-foreground hover:text-foreground hover:bg-muted/60'
            )}
          >
            <span className='whitespace-nowrap'>{group.name}</span>
            {group.subtitle !== '' && (
              <span
                className={cn(
                  'text-[10px] font-normal whitespace-nowrap',
                  active ? 'text-muted-foreground' : 'text-muted-foreground/70'
                )}
              >
                {group.subtitle}
              </span>
            )}
          </button>
        )
      })}
    </div>
  )
}
