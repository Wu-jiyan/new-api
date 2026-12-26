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
import { Check, ChevronsUpDown } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { GroupVendorFilter } from '@/components/group-vendor-filter'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover'
import { GroupSortControl } from '@/features/pricing/components/group-sort-control'
import { ModelKindTabs } from '@/features/pricing/components/model-kind-tabs'
import { MODEL_KINDS } from '@/features/pricing/constants'
import {
  filterGroupsByKind,
  getGroupVendorsByKind,
  parseModelKind,
} from '@/features/pricing/lib/filters'
import {
  sortGroups,
  type GroupSortMode,
} from '@/features/pricing/lib/group-sort'
import type { PricingModel } from '@/features/pricing/types'
import { useMediaQuery } from '@/hooks'
import { getGroupAccent } from '@/lib/group-accent'
import {
  GROUP_VENDOR_ALL,
  groupMatchesVendorFilter,
} from '@/lib/group-vendor-filter'
import { getLobeIcon } from '@/lib/lobe-icon'
import { cn } from '@/lib/utils'
import { sortVendorNames } from '@/lib/vendor-order'

import {
  AUTO_GROUP_FRAME_CLASS_NAME,
  AutoGroupFlowBorder,
  GroupAccentBadge,
  GroupRatioBadge,
} from './auto-group-visuals'

/** Vendors shown before the remaining ones collapse into a `+N` counter. */
const MAX_VISIBLE_VENDORS = 3

export type ApiKeyGroupOption = {
  value: string
  label: string
  desc?: string
  ratio?: number | string
  /** Flat per-request price the group charges instead of the ratio */
  forcedPrice?: number
  /** Short administrator-configured label shown next to the group name */
  badge?: string
  /** Accent palette name from `GROUP_ACCENT_NAMES` */
  color?: string
  /** Lobe icon name configured by the administrator */
  icon?: string
  /** Vendors whose models this group serves */
  vendors?: string[]
}

type ApiKeyGroupComboboxProps = {
  options: ApiKeyGroupOption[]
  value?: string
  onValueChange: (value: string) => void
  placeholder?: string
  disabled?: boolean
  /** Named vendor bundles the operator sells together, e.g. { 国模: [...] } */
  vendorCollections?: Record<string, string[]>
  /** Vendor name → Lobe icon name, shown on the vendor chips */
  vendorIcons?: Record<string, string>
  /**
   * Pricing catalog models. When provided, the model-square type tabs scope
   * both the groups and their vendor chips to the chosen model kind.
   */
  models?: PricingModel[]
  /**
   * Ordering shared with the other group picker in the API key form. The
   * parent owns it so the main group list and the Auto candidates stay in step.
   */
  groupSort: GroupSortMode
  onGroupSortChange: (value: GroupSortMode) => void
  /** Global Auto group chain, used to resolve the `auto` ordering */
  autoGroups?: readonly string[]
  /** Group ratios, used to resolve the ratio orderings */
  groupRatios?: Record<string, number>
}

export function ApiKeyGroupCombobox({
  options,
  value,
  onValueChange,
  placeholder,
  disabled,
  vendorCollections,
  vendorIcons,
  models,
  groupSort,
  onGroupSortChange,
  autoGroups,
  groupRatios,
}: ApiKeyGroupComboboxProps) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const [searchValue, setSearchValue] = useState('')
  const [vendorFilter, setVendorFilter] = useState(GROUP_VENDOR_ALL)
  const [modelKind, setModelKind] = useState<string>(MODEL_KINDS.ALL)
  // The popover unmounts its content when closed, so collection expansion
  // lives here to survive closing and reopening the picker.
  const [expandedCollections, setExpandedCollections] = useState<
    Record<string, boolean>
  >({})
  const shouldReduceMotion = useMediaQuery('(prefers-reduced-motion: reduce)')
  const selectedOption = options.find((option) => option.value === value)
  const isAutoSelected = selectedOption?.value === 'auto'
  const selectedAccent = getGroupAccent(selectedOption?.color)

  const collections = useMemo(
    () => vendorCollections ?? {},
    [vendorCollections]
  )
  const scopedOptions = useMemo(() => {
    if (!models || models.length === 0) return options
    const groupValues = options
      .filter((option) => option.value !== 'auto')
      .map((option) => option.value)
    const visibleGroups = new Set(
      filterGroupsByKind(models, groupValues, modelKind)
    )
    const vendorsByGroup = getGroupVendorsByKind(models, groupValues, modelKind)
    return options
      .filter(
        (option) => option.value === 'auto' || visibleGroups.has(option.value)
      )
      .map((option) => {
        // Auto is a routing mode, not a model group: keep it reachable so the
        // type filter never removes the global Auto choice itself.
        if (option.value === 'auto') return option
        return { ...option, vendors: vendorsByGroup[option.value] ?? [] }
      })
  }, [modelKind, models, options])
  const vendors = useMemo(() => {
    const seen = new Set<string>()
    for (const option of scopedOptions) {
      for (const vendor of option.vendors ?? []) seen.add(vendor)
    }
    // Same ordering rule as the model square: real providers first, the
    // catch-all bucket last, so the two pickers never disagree.
    return sortVendorNames([...seen])
  }, [scopedOptions])

  const filteredOptions = useMemo(() => {
    const search = searchValue.trim().toLowerCase()
    const byVendor = scopedOptions.filter((option) =>
      groupMatchesVendorFilter(option.vendors, vendorFilter, collections)
    )
    if (!search) return byVendor

    return byVendor.filter((option) => {
      const ratioText = String(option.ratio ?? '').toLowerCase()
      const matchesVendor = option.vendors?.some((vendor) =>
        vendor.toLowerCase().includes(search)
      )
      return (
        option.value.toLowerCase().includes(search) ||
        option.label.toLowerCase().includes(search) ||
        option.desc?.toLowerCase().includes(search) ||
        option.badge?.toLowerCase().includes(search) ||
        ratioText.includes(search) ||
        matchesVendor
      )
    })
  }, [collections, scopedOptions, searchValue, vendorFilter])

  const orderedOptions = useMemo(() => {
    const autoOption = filteredOptions.find((option) => option.value === 'auto')
    const optionsByValue = new Map(
      filteredOptions.map((option) => [option.value, option])
    )
    const orderedGroups = sortGroups(
      filteredOptions
        .filter((option) => option.value !== 'auto')
        .map((option) => option.value),
      groupSort,
      { autoGroups, groupRatios }
    )
    const ordered = orderedGroups.flatMap((group) => {
      const option = optionsByValue.get(group)
      return option ? [option] : []
    })
    // Auto is a routing mode, not a group: keep it at the top of every ordering.
    return autoOption ? [autoOption, ...ordered] : ordered
  }, [autoGroups, filteredOptions, groupRatios, groupSort])

  const handleSelect = (selectedValue: string) => {
    onValueChange(selectedValue)
    setOpen(false)
    setSearchValue('')
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            type='button'
            variant='outline'
            role='combobox'
            aria-expanded={open}
            data-auto-group-effect={isAutoSelected ? 'trigger' : undefined}
            data-group-accent={
              !isAutoSelected && selectedOption
                ? selectedOption?.color
                : undefined
            }
            disabled={disabled}
            className={cn(
              'border-input bg-muted/40 hover:bg-muted/55 hover:text-foreground active:bg-background data-popup-open:border-ring data-popup-open:bg-background data-popup-open:ring-ring/20 relative h-auto min-h-14 w-full justify-between gap-2 rounded-lg px-3 py-2 text-start shadow-none transition-[background-color,border-color,box-shadow] duration-150 data-popup-open:ring-[3px] sm:min-h-20 sm:gap-3 sm:px-4 sm:py-3',
              !isAutoSelected &&
                selectedOption &&
                cn(selectedAccent.border, selectedAccent.surface),
              isAutoSelected &&
                cn(
                  AUTO_GROUP_FRAME_CLASS_NAME,
                  'hover:border-primary/55 data-popup-open:border-primary/55 data-popup-open:ring-primary/20'
                )
            )}
          />
        }
      >
        {isAutoSelected && (
          <AutoGroupFlowBorder shouldReduceMotion={shouldReduceMotion} />
        )}
        {!isAutoSelected && selectedOption && (
          <span
            aria-hidden='true'
            data-slot='api-key-group-accent-bar'
            className={cn(
              'absolute inset-y-2 left-0 w-[3px] rounded-full',
              selectedAccent.bar
            )}
          />
        )}
        <span className='flex min-w-0 flex-1 items-center justify-between gap-2 sm:gap-3'>
          <span className='min-w-0'>
            <span className='flex min-w-0 items-center gap-1.5'>
              {selectedOption?.icon && (
                <span
                  aria-hidden='true'
                  data-slot='api-key-group-icon'
                  className='shrink-0'
                >
                  {getLobeIcon(selectedOption.icon, 14)}
                </span>
              )}
              <span className='truncate font-medium'>
                {selectedOption?.label || placeholder || t('Select a group')}
              </span>
              {selectedOption?.badge && (
                <GroupAccentBadge accent={selectedAccent}>
                  {selectedOption.badge}
                </GroupAccentBadge>
              )}
            </span>
            {selectedOption?.desc && (
              <span className='text-muted-foreground block truncate text-[11px] sm:text-xs'>
                {selectedOption.desc}
              </span>
            )}
          </span>
          <span className='hidden sm:block'>
            <GroupRatioBadge
              ratio={selectedOption?.ratio}
              forcedPrice={selectedOption?.forcedPrice}
              isAuto={isAutoSelected}
              shouldReduceMotion={shouldReduceMotion}
            />
          </span>
        </span>
        <ChevronsUpDown
          aria-hidden='true'
          className='size-4 shrink-0 opacity-50'
        />
      </PopoverTrigger>
      <PopoverContent
        className='data-closed:zoom-out-100 data-open:zoom-in-100 data-[side=bottom]:slide-in-from-top-0 data-[side=left]:slide-in-from-right-0 data-[side=right]:slide-in-from-left-0 data-[side=top]:slide-in-from-bottom-0 w-[var(--anchor-width)] overflow-hidden rounded-xl p-0 shadow-lg data-closed:duration-75 data-open:duration-100'
        onWheel={(event) => event.stopPropagation()}
        onTouchMove={(event) => event.stopPropagation()}
        onPointerDown={(event) => event.stopPropagation()}
      >
        <Command shouldFilter={false}>
          <CommandInput
            placeholder={t('Search...')}
            value={searchValue}
            onValueChange={setSearchValue}
          />
          <div className='flex items-center justify-end border-b px-2 py-2'>
            <GroupSortControl value={groupSort} onChange={onGroupSortChange} />
          </div>
          <CommandList className='max-h-[360px]'>
            {models && models.length > 0 && (
              <div className='border-b px-2 py-2'>
                <ModelKindTabs
                  value={modelKind}
                  onChange={(value) => {
                    setModelKind(parseModelKind(value))
                    // The previous vendor belongs to the old type and could
                    // hide every group in the new one without a visible chip.
                    setVendorFilter(GROUP_VENDOR_ALL)
                  }}
                  className='w-full'
                />
              </div>
            )}
            {vendors.length > 1 && (
              <div className='border-b px-2 py-2'>
                <GroupVendorFilter
                  vendors={vendors}
                  collections={collections}
                  value={vendorFilter}
                  onChange={setVendorFilter}
                  vendorIcons={vendorIcons}
                  expanded={expandedCollections}
                  onExpandedChange={setExpandedCollections}
                />
              </div>
            )}
            <CommandEmpty>{t('No group found.')}</CommandEmpty>
            <CommandGroup>
              {orderedOptions.map((option) => {
                const isAutoOption = option.value === 'auto'
                const accent = getGroupAccent(option.color)
                const optionVendors = option.vendors ?? []
                const hiddenVendorCount =
                  optionVendors.length - MAX_VISIBLE_VENDORS

                return (
                  <CommandItem
                    key={option.value}
                    value={option.value}
                    data-auto-group-effect={isAutoOption ? 'option' : undefined}
                    onSelect={() => handleSelect(option.value)}
                    className={cn(
                      'data-[selected=true]:bg-muted relative items-start gap-2.5 rounded-lg py-2.5 pr-3 pl-3.5 transition-colors',
                      accent.surface,
                      isAutoOption &&
                        cn(
                          AUTO_GROUP_FRAME_CLASS_NAME,
                          'border-primary/35 data-[selected=true]:border-primary/55'
                        )
                    )}
                  >
                    {isAutoOption && (
                      <AutoGroupFlowBorder
                        shouldReduceMotion={shouldReduceMotion}
                      />
                    )}
                    <span
                      aria-hidden='true'
                      data-slot='api-key-group-accent-bar'
                      className={cn(
                        'absolute inset-y-2 left-0 w-[3px] rounded-full',
                        accent.bar
                      )}
                    />
                    <Check
                      aria-hidden='true'
                      className={cn(
                        'mt-0.5 size-4 shrink-0',
                        value === option.value ? 'opacity-100' : 'opacity-0'
                      )}
                    />
                    <span className='flex min-w-0 flex-1 flex-col gap-0.5'>
                      <span className='flex min-w-0 items-center gap-1.5'>
                        {option.icon && (
                          <span
                            aria-hidden='true'
                            data-slot='api-key-group-icon'
                            className='shrink-0'
                          >
                            {getLobeIcon(option.icon, 14)}
                          </span>
                        )}
                        <span className='min-w-0 truncate text-sm font-semibold'>
                          {option.label}
                        </span>
                        {option.badge && (
                          <GroupAccentBadge accent={accent}>
                            {option.badge}
                          </GroupAccentBadge>
                        )}
                      </span>
                      {option.desc && (
                        <span className='text-muted-foreground line-clamp-2 text-xs break-words'>
                          {option.desc}
                        </span>
                      )}
                      {optionVendors.length > 0 && (
                        <span className='mt-0.5 flex min-w-0 flex-wrap items-center gap-1'>
                          {optionVendors
                            .slice(0, MAX_VISIBLE_VENDORS)
                            .map((vendor) => (
                              <Badge
                                key={vendor}
                                variant='outline'
                                className='h-4 max-w-full gap-1 rounded-full px-1.5 text-[10px] font-normal'
                              >
                                {vendorIcons?.[vendor] && (
                                  <span aria-hidden='true' className='shrink-0'>
                                    {getLobeIcon(vendorIcons[vendor], 10)}
                                  </span>
                                )}
                                <span className='truncate'>{vendor}</span>
                              </Badge>
                            ))}
                          {hiddenVendorCount > 0 && (
                            <span className='text-muted-foreground text-[10px] tabular-nums'>
                              +{hiddenVendorCount}
                            </span>
                          )}
                        </span>
                      )}
                    </span>
                    <GroupRatioBadge
                      ratio={option.ratio}
                      forcedPrice={option.forcedPrice}
                      isAuto={isAutoOption}
                      shouldReduceMotion={shouldReduceMotion}
                    />
                  </CommandItem>
                )
              })}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}
