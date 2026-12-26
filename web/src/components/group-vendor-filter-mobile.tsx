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
import { ChevronDown, Filter, Search } from 'lucide-react'
import { useId, useMemo, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet'
import {
  buildVendorSections,
  decodeCollectionFilter,
  decodeVendorFilter,
  encodeCollectionFilter,
  encodeVendorFilter,
  GROUP_VENDOR_ALL,
} from '@/lib/group-vendor-filter'
import { getLobeIcon } from '@/lib/lobe-icon'
import { cn } from '@/lib/utils'

type GroupVendorMobileFilterProps = {
  vendors: string[]
  collections: Record<string, string[]>
  value: string
  onChange: (value: string) => void
  vendorIcons?: Record<string, string>
}

/**
 * Phone-sized vendor picker: the wrapping chip row costs several lines of the
 * first screen and keeps the bundled vendors behind a small chevron, so phones
 * get one trigger that names the current selection and a scrollable bottom
 * sheet listing every vendor, grouped into its bundles.
 */
export function GroupVendorMobileFilter(props: GroupVendorMobileFilterProps) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({})
  const listId = useId()

  const sections = useMemo(
    () =>
      buildVendorSections({
        vendors: props.vendors,
        collections: props.collections,
      }),
    [props.vendors, props.collections]
  )
  const allVendors = useMemo(() => {
    const seen = new Set(sections.standalone)
    for (const collection of sections.collections) {
      for (const vendor of collection.vendors) seen.add(vendor)
    }
    return [...seen].sort((left, right) => left.localeCompare(right))
  }, [sections])

  const currentLabel =
    decodeVendorFilter(props.value) ??
    decodeCollectionFilter(props.value) ??
    t('All group vendors')
  const normalizedQuery = query.trim().toLowerCase()
  const searchActive = normalizedQuery !== ''
  const matchingCollections = normalizedQuery
    ? sections.collections.filter((collection) =>
        collection.name.toLowerCase().includes(normalizedQuery)
      )
    : []
  const matchingVendors = normalizedQuery
    ? allVendors.filter((vendor) =>
        vendor.toLowerCase().includes(normalizedQuery)
      )
    : []

  const resetSheetState = () => {
    setQuery('')
    setCollapsed({})
  }
  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen)
    if (!nextOpen) resetSheetState()
  }
  const selectValue = (value: string) => {
    props.onChange(value)
    setOpen(false)
    resetSheetState()
  }

  // A bundle of several vendors has no single brand mark, so only a plain
  // vendor shows an icon.
  const vendorLabel = (vendor: string): ReactNode => (
    <>
      {props.vendorIcons?.[vendor] && (
        <span aria-hidden='true' className='shrink-0'>
          {getLobeIcon(props.vendorIcons[vendor], 14)}
        </span>
      )}
      <span className='truncate'>{vendor}</span>
    </>
  )

  const optionClass = (active: boolean) =>
    cn(
      'h-9 min-w-0 justify-start gap-1.5 rounded-lg px-2.5 text-xs font-normal',
      active
        ? 'border-primary/50 bg-primary/10 ring-primary/30 ring-2'
        : 'border-border/70'
    )

  const vendorOption = (vendor: string) => {
    const value = encodeVendorFilter(vendor)
    const active = props.value === value
    return (
      <Button
        key={vendor}
        type='button'
        variant='outline'
        size='sm'
        onClick={() => selectValue(value)}
        aria-pressed={active}
        className={optionClass(active)}
      >
        {vendorLabel(vendor)}
      </Button>
    )
  }

  const collectionOption = (collection: {
    name: string
    vendors: string[]
  }) => {
    const value = encodeCollectionFilter(collection.name)
    const active = props.value === value
    // While browsing, bundles start expanded so the sheet visibly lists every
    // bundled vendor instead of hiding nine of them behind one chevron.
    const expanded = collapsed[collection.name] !== true
    const panelId = `${listId}-${collection.name}`
    return (
      <div key={collection.name} className='space-y-1.5'>
        <div className='flex items-stretch gap-1.5'>
          <Button
            type='button'
            variant='outline'
            size='sm'
            onClick={() => selectValue(value)}
            aria-pressed={active}
            className={cn(optionClass(active), 'flex-1')}
          >
            <span className='truncate'>{collection.name}</span>
            <span className='text-muted-foreground ml-auto shrink-0 text-[11px] font-normal tabular-nums'>
              {t('{{count}} vendors', {
                count: collection.vendors.length,
              })}
            </span>
          </Button>
          {!searchActive && (
            <Button
              type='button'
              variant='outline'
              size='icon-sm'
              onClick={() =>
                setCollapsed((current) => ({
                  ...current,
                  [collection.name]: expanded,
                }))
              }
              aria-expanded={expanded}
              aria-controls={panelId}
              aria-label={
                expanded
                  ? t('Collapse {{name}} vendors', {
                      name: collection.name,
                    })
                  : t('Expand {{name}} vendors', {
                      name: collection.name,
                    })
              }
              className='size-9 shrink-0 rounded-lg'
            >
              <ChevronDown
                aria-hidden='true'
                className={cn(
                  'size-3.5 transition-transform',
                  expanded && 'rotate-180'
                )}
              />
            </Button>
          )}
        </div>
        {!searchActive && expanded && (
          <div
            id={panelId}
            className='grid grid-cols-2 gap-1.5 pl-2 sm:grid-cols-3'
          >
            {collection.vendors.map(vendorOption)}
          </div>
        )}
      </div>
    )
  }

  const hasSearchResults =
    matchingCollections.length > 0 || matchingVendors.length > 0
  let listContent: ReactNode
  if (searchActive && !hasSearchResults) {
    listContent = (
      <p className='text-muted-foreground py-6 text-center text-xs'>
        {t('No vendors found')}
      </p>
    )
  } else if (searchActive) {
    listContent = (
      <>
        {matchingCollections.length > 0 && (
          <div className='space-y-1.5'>
            {matchingCollections.map(collectionOption)}
          </div>
        )}
        {matchingVendors.length > 0 && (
          <div className='grid grid-cols-2 gap-1.5 sm:grid-cols-3'>
            {matchingVendors.map(vendorOption)}
          </div>
        )}
      </>
    )
  } else {
    listContent = (
      <>
        {sections.collections.map(collectionOption)}
        {sections.standalone.length > 0 && (
          <div className='grid grid-cols-2 gap-1.5 sm:grid-cols-3'>
            {sections.standalone.map(vendorOption)}
          </div>
        )}
      </>
    )
  }

  return (
    <Sheet open={open} onOpenChange={handleOpenChange}>
      <SheetTrigger
        render={
          <Button
            type='button'
            variant='outline'
            size='sm'
            aria-label={`${t('Vendor filter')}: ${currentLabel}`}
            className='h-8 w-full min-w-0 justify-between gap-1.5 px-2.5 text-xs'
          />
        }
      >
        <span className='flex min-w-0 items-center gap-1.5'>
          <Filter
            aria-hidden='true'
            className='text-muted-foreground size-3.5 shrink-0'
          />
          <span className='text-muted-foreground hidden shrink-0 min-[350px]:inline'>
            {t('Vendor filter')}
          </span>
          <span className='truncate font-medium'>{currentLabel}</span>
        </span>
        <ChevronDown
          aria-hidden='true'
          className='size-3.5 shrink-0 opacity-60'
        />
      </SheetTrigger>
      <SheetContent
        side='bottom'
        className='max-h-[85dvh] gap-0 rounded-t-xl p-0'
      >
        <SheetHeader className='gap-1 border-b px-4 py-3 pr-10'>
          <SheetTitle>{t('Vendor filter')}</SheetTitle>
          <SheetDescription>
            {t('Filter groups and models by vendor.')}
          </SheetDescription>
        </SheetHeader>
        <div className='relative shrink-0 px-4 py-3'>
          <Search
            aria-hidden='true'
            className='text-muted-foreground pointer-events-none absolute top-1/2 left-[26px] size-3.5 -translate-y-1/2'
          />
          <Input
            type='search'
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t('Search vendors...')}
            aria-label={t('Search vendors...')}
            className='h-9 pl-8 text-sm'
          />
        </div>
        <div className='min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-0.5 pb-6'>
          <div className='space-y-3'>
            <Button
              type='button'
              variant='outline'
              size='sm'
              onClick={() => selectValue(GROUP_VENDOR_ALL)}
              aria-pressed={props.value === GROUP_VENDOR_ALL}
              className={cn(
                optionClass(props.value === GROUP_VENDOR_ALL),
                'w-full'
              )}
            >
              {t('All group vendors')}
            </Button>

            {listContent}
          </div>
        </div>
      </SheetContent>
    </Sheet>
  )
}
