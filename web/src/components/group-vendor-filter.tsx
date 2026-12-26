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
import { ChevronDown } from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { GroupVendorMobileFilter } from '@/components/group-vendor-filter-mobile'
import { Button } from '@/components/ui/button'
import {
  buildVendorSections,
  encodeCollectionFilter,
  encodeVendorFilter,
  GROUP_VENDOR_ALL,
} from '@/lib/group-vendor-filter'
import { getLobeIcon } from '@/lib/lobe-icon'
import { cn } from '@/lib/utils'

type GroupVendorFilterProps = {
  /** Vendors that at least one visible group serves */
  vendors: string[]
  /** Named vendor bundles, e.g. { 国模: ['DeepSeek', 'GLM'] } */
  collections: Record<string, string[]>
  value: string
  onChange: (value: string) => void
  /** Vendor name → Lobe icon name, rendered beside the vendor label */
  vendorIcons?: Record<string, string>
  className?: string
  /**
   * Expanded collections. Provide it with `onExpandedChange` to keep the
   * state outside a popover that unmounts its content; omitted keeps the
   * original internal state.
   */
  expanded?: Record<string, boolean>
  onExpandedChange?: (expanded: Record<string, boolean>) => void
  /**
   * Phones get a single compact picker trigger opening a bottom sheet instead
   * of the wrapping chip row; from sm up the original chips stay unchanged.
   */
  mobileSheet?: boolean
}

/**
 * Vendor chips for the group lists. A bundle stays collapsed until its chevron
 * is pressed, so the row starts with the bundles an operator recognises while
 * every single vendor stays one click away.
 */
export function GroupVendorFilter(props: GroupVendorFilterProps) {
  const { t } = useTranslation()
  const [uncontrolledExpanded, setUncontrolledExpanded] = useState<
    Record<string, boolean>
  >({})
  const expanded = props.expanded ?? uncontrolledExpanded
  const sections = useMemo(
    () =>
      buildVendorSections({
        vendors: props.vendors,
        collections: props.collections,
      }),
    [props.vendors, props.collections]
  )

  const toggleCollection = (collectionName: string, isOpen: boolean) => {
    const next = { ...expanded, [collectionName]: !isOpen }
    if (props.expanded === undefined) setUncontrolledExpanded(next)
    props.onExpandedChange?.(next)
  }

  const chipClass = (active: boolean) =>
    cn(
      'h-auto rounded-full px-2.5 py-1 text-xs',
      active && 'ring-primary/40 border-primary/50 ring-2'
    )

  // A bundle of several vendors has no single brand mark, so only a plain
  // vendor chip shows an icon.
  const vendorLabel = (vendor: string): ReactNode => (
    <>
      {props.vendorIcons?.[vendor] && (
        <span aria-hidden='true' className='shrink-0'>
          {getLobeIcon(props.vendorIcons[vendor], 14)}
        </span>
      )}
      {vendor}
    </>
  )

  return (
    <>
      {props.mobileSheet && (
        <div className='min-w-0 flex-1 sm:hidden'>
          <GroupVendorMobileFilter
            vendors={props.vendors}
            collections={props.collections}
            value={props.value}
            onChange={props.onChange}
            vendorIcons={props.vendorIcons}
          />
        </div>
      )}
      <div
        className={cn(
          // Chips wrap: a horizontally scrolling strip hides options behind a
          // gesture nobody expects on a filter row. On phones the host can opt
          // into the compact picker above, so this row is desktop-only there.
          props.mobileSheet ? 'hidden sm:flex' : 'flex',
          'flex-wrap items-center gap-1.5',
          props.className
        )}
      >
        <Button
          type='button'
          variant='outline'
          size='sm'
          onClick={() => props.onChange(GROUP_VENDOR_ALL)}
          aria-pressed={props.value === GROUP_VENDOR_ALL}
          className={chipClass(props.value === GROUP_VENDOR_ALL)}
        >
          {t('All group vendors')}
        </Button>

        {sections.collections.map((collection) => {
          const collectionValue = encodeCollectionFilter(collection.name)
          const isOpen = expanded[collection.name] === true
          return (
            <span key={collection.name} className='flex items-center'>
              <Button
                type='button'
                variant='outline'
                size='sm'
                onClick={() => props.onChange(collectionValue)}
                aria-pressed={props.value === collectionValue}
                className={cn(
                  chipClass(props.value === collectionValue),
                  'rounded-r-none'
                )}
              >
                {collection.name}
              </Button>
              <Button
                type='button'
                variant='outline'
                size='sm'
                onClick={() => toggleCollection(collection.name, isOpen)}
                aria-expanded={isOpen}
                aria-label={
                  isOpen
                    ? t('Collapse {{name}} vendors', { name: collection.name })
                    : t('Expand {{name}} vendors', { name: collection.name })
                }
                className={cn(
                  chipClass(false),
                  'rounded-l-none border-l-0 px-1.5'
                )}
              >
                <ChevronDown
                  aria-hidden='true'
                  className={cn(
                    'size-3.5 transition-transform',
                    isOpen && 'rotate-180'
                  )}
                />
              </Button>
            </span>
          )
        })}

        {sections.standalone.map((vendor) => {
          const value = encodeVendorFilter(vendor)
          return (
            <Button
              key={vendor}
              type='button'
              variant='outline'
              size='sm'
              onClick={() => props.onChange(value)}
              aria-pressed={props.value === value}
              className={cn(chipClass(props.value === value), 'gap-1.5')}
            >
              {vendorLabel(vendor)}
            </Button>
          )
        })}

        {sections.collections
          .filter((collection) => expanded[collection.name] === true)
          .map((collection) =>
            collection.vendors.map((vendor) => {
              const value = encodeVendorFilter(vendor)
              return (
                <Button
                  key={`${collection.name}-${vendor}`}
                  type='button'
                  variant='ghost'
                  size='sm'
                  onClick={() => props.onChange(value)}
                  aria-pressed={props.value === value}
                  className={cn(chipClass(props.value === value), 'gap-1.5')}
                >
                  {vendorLabel(vendor)}
                </Button>
              )
            })
          )}
      </div>
    </>
  )
}
