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
import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { GroupVendorFilter } from '@/components/group-vendor-filter'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { formatBillingCurrencyFromUSD } from '@/lib/currency'
import { getGroupAccent } from '@/lib/group-accent'
import { formatGroupRatioLabel } from '@/lib/group-ratio'
import {
  GROUP_VENDOR_ALL,
  groupMatchesVendorFilter,
} from '@/lib/group-vendor-filter'
import { cn } from '@/lib/utils'

import type { GroupSortMode } from '../lib/group-sort'
import type { GroupMeta } from '../types'
import { GroupSortControl } from './group-sort-control'

type GroupCardStripProps = {
  /** Group names in display order */
  groups: string[]
  selectedGroup: string
  onSelect: (group: string) => void
  groupRatios?: Record<string, number>
  /** Groups that charge one flat price per request instead of a model price */
  groupForcedPrice?: Record<string, number>
  groupMeta?: Record<string, GroupMeta>
  /** Administrator-written description per group */
  groupDescriptions?: Record<string, string>
  /** Vendors each group serves, used by the vendor filter */
  groupVendors?: Record<string, string[]>
  /** Named vendor bundles the operator sells together */
  vendorCollections?: Record<string, string[]>
  /** Vendor name → Lobe icon name, shown on the vendor chips */
  vendorIcons?: Record<string, string>
  /**
   * Notified when the vendor scope changes, so the model list can apply the
   * same provider scope instead of only narrowing the group cards.
   */
  onVendorScopeChange?: (value: string) => void
  /** Selected vendor scope, owned by the page so the URL stays the source of truth */
  vendorScope?: string
  /** Selected group; used to auto-expand the list when it is past the fold */
  selectedGroupName?: string
  /** Cards shown before the expand control; 0 shows every card */
  visibleCount?: number
  /** Order in which the groups are presented; omitted hides the selector */
  groupSort?: GroupSortMode
  onGroupSortChange?: (value: GroupSortMode) => void
}

/** Price chip of one group: a flat per-request price wins over the ratio. */
function GroupPrice(props: {
  group: string
  ratios?: Record<string, number>
  forcedPrice?: Record<string, number>
}) {
  const { t } = useTranslation()
  const forcedPrice = props.forcedPrice?.[props.group]
  if (typeof forcedPrice === 'number' && forcedPrice > 0) {
    return (
      <span className='text-muted-foreground shrink-0 text-xs tabular-nums'>
        {formatBillingCurrencyFromUSD(forcedPrice, {
          digitsLarge: 4,
          digitsSmall: 4,
          abbreviate: false,
        })}
      </span>
    )
  }
  const ratio = props.ratios?.[props.group]
  if (ratio == null) return null
  return (
    <span className='text-muted-foreground shrink-0 text-xs tabular-nums'>
      {formatGroupRatioLabel(ratio, t('Free of charge'))}
    </span>
  )
}

function GroupCard(props: {
  group: string
  active: boolean
  onSelect: () => void
  meta?: GroupMeta
  description?: string
  ratios?: Record<string, number>
  forcedPrice?: Record<string, number>
}) {
  const { t } = useTranslation()
  const accent = getGroupAccent(props.meta?.color)
  return (
    <Button
      type='button'
      variant='outline'
      onClick={props.onSelect}
      aria-pressed={props.active}
      className={cn(
        // Phones get a fixed two-column grid: a full-width fixed card would
        // wrap one per row and waste half the screen, while auto-fit columns
        // make the count jump with the group name. From sm up the cards size to
        // their content and flow as many per row as fit.
        'relative h-auto min-w-0 flex-col items-stretch gap-0 overflow-hidden rounded-lg px-3 py-2 text-left shadow-none',
        'w-full sm:w-[15.5rem] sm:shrink-0',
        accent.border,
        accent.surface,
        props.active && 'ring-primary/40 border-primary/50 ring-2'
      )}
    >
      <span
        aria-hidden='true'
        className={cn(
          'absolute inset-y-1.5 left-0 w-[3px] rounded-full',
          accent.bar
        )}
      />
      <span className='flex min-w-0 flex-wrap items-start gap-x-1.5 gap-y-1 pl-1.5'>
        {/* Phones use two narrow columns. Give the title its own row there so
            a long admin badge cannot squeeze or cover the group name. */}
        <span className='line-clamp-2 min-w-0 basis-full text-sm leading-tight font-medium sm:line-clamp-1 sm:basis-auto'>
          {props.group}
        </span>
        {props.meta?.badge && (
          <Badge
            variant='outline'
            className={cn(
              'h-4 max-w-full shrink-0 truncate px-1 text-[10px] leading-none font-normal sm:max-w-[8rem]',
              accent.badge
            )}
          >
            {props.meta.badge}
          </Badge>
        )}
        <span className='ml-auto'>
          <GroupPrice
            group={props.group}
            ratios={props.ratios}
            forcedPrice={props.forcedPrice}
          />
        </span>
      </span>
      {props.description && (
        // One line when idle; the full text appears once the card is selected.
        // A permanently two-line card left the second line blank for every
        // short description and doubled the height of the whole strip for the
        // few long ones.
        <span
          title={props.active ? undefined : t(props.description)}
          className={cn(
            'text-muted-foreground pl-1.5 text-xs leading-4',
            props.active
              ? 'whitespace-normal break-words'
              : 'truncate sm:truncate'
          )}
        >
          {t(props.description)}
        </span>
      )}
    </Button>
  )
}

/**
 * Billing groups as cards instead of a plain list: the description and the
 * administrator's badge need the extra room, and the accent colour makes a
 * group recognisable between the model square and the key picker.
 */
export function GroupCardStrip(props: GroupCardStripProps) {
  const { t } = useTranslation()
  const [expanded, setExpanded] = useState(false)
  // The selected vendor scope comes from the page (and thus the URL) rather
  // than local state: a shared or reloaded link must light up the same chip
  // the user is looking at.
  const vendorFilter = props.vendorScope ?? GROUP_VENDOR_ALL

  const collections = useMemo(
    () => props.vendorCollections ?? {},
    [props.vendorCollections]
  )
  const vendors = useMemo(() => {
    const seen = new Set<string>()
    // Only the groups currently on the strip may contribute vendor chips:
    // filtering the groups by model type must also hide vendors that have no
    // models or groups left under that type.
    for (const group of props.groups) {
      for (const name of props.groupVendors?.[group] ?? []) seen.add(name)
    }
    return [...seen].sort((left, right) => left.localeCompare(right))
  }, [props.groups, props.groupVendors])

  const filteredGroups = useMemo(
    () =>
      props.groups.filter((group) =>
        groupMatchesVendorFilter(
          props.groupVendors?.[group],
          vendorFilter,
          collections
        )
      ),
    [collections, props.groupVendors, props.groups, vendorFilter]
  )

  const handleVendorChange = (value: string) => {
    props.onVendorScopeChange?.(value)
  }

  const visibleCount = props.visibleCount ?? 0
  const collapsible = visibleCount > 0 && filteredGroups.length > visibleCount
  const shownGroups = useMemo(() => {
    if (!collapsible || expanded) return filteredGroups
    return filteredGroups.slice(0, visibleCount)
  }, [collapsible, expanded, filteredGroups, visibleCount])
  const hiddenCount = filteredGroups.length - shownGroups.length

  // A group restored from the URL may sit past the fold. Opening the list for
  // it is what makes the incoming link show the selected card instead of
  // leaving the selection invisible behind "more groups".
  useEffect(() => {
    if (!props.selectedGroupName) return
    if (!filteredGroups.includes(props.selectedGroupName)) return
    if (
      props.visibleCount &&
      filteredGroups.indexOf(props.selectedGroupName) >= props.visibleCount
    ) {
      setExpanded(true)
    }
  }, [filteredGroups, props.selectedGroupName, props.visibleCount])

  return (
    <div className='space-y-2'>
      {(vendors.length > 0 || props.onGroupSortChange) && (
        <div className='flex flex-wrap items-center gap-2'>
          {vendors.length > 0 && (
            <GroupVendorFilter
              vendors={vendors}
              collections={collections}
              value={vendorFilter}
              onChange={handleVendorChange}
              vendorIcons={props.vendorIcons}
              className='min-w-0 flex-1'
              mobileSheet
            />
          )}
          {props.groupSort && props.onGroupSortChange && (
            <div className='ml-auto shrink-0'>
              <GroupSortControl
                value={props.groupSort}
                onChange={props.onGroupSortChange}
              />
            </div>
          )}
        </div>
      )}
      {/* Two columns on phones, content-sized flow from sm up. The actions sit
          in the same grid as the cards on phones so no row is half empty. */}
      <div className='grid grid-cols-2 items-stretch gap-2 sm:flex sm:flex-wrap'>
        <Button
          type='button'
          variant='outline'
          onClick={() => props.onSelect('')}
          aria-pressed={props.selectedGroup === ''}
          className={cn(
            'h-auto items-center justify-center rounded-lg px-3 py-2 text-xs shadow-none sm:shrink-0',
            props.selectedGroup === '' &&
              'ring-primary/40 border-primary/50 ring-2'
          )}
        >
          {t('All Groups')}
        </Button>
        {shownGroups.map((group) => (
          <GroupCard
            key={group}
            group={group}
            active={props.selectedGroup === group}
            onSelect={() =>
              props.onSelect(props.selectedGroup === group ? '' : group)
            }
            meta={props.groupMeta?.[group]}
            description={props.groupDescriptions?.[group]}
            ratios={props.groupRatios}
            forcedPrice={props.groupForcedPrice}
          />
        ))}
        {collapsible && (
          <Button
            type='button'
            variant='ghost'
            onClick={() => setExpanded((value) => !value)}
            aria-expanded={expanded}
            className='text-muted-foreground hover:bg-muted/50 h-auto justify-center rounded-lg border-0 bg-transparent px-3 py-2 text-xs shadow-none sm:shrink-0'
          >
            {expanded
              ? t('Show fewer groups')
              : t('{{count}} more groups', { count: hiddenCount })}
          </Button>
        )}
      </div>
    </div>
  )
}
