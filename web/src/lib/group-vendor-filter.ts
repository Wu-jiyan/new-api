/**
 * Vendor filter for billing groups.
 *
 * A group is a billing unit, not a provider: one group can serve models from
 * several vendors, and a vendor is usually sold through several groups.
 *
 * Two representations exist on purpose:
 *
 * - The **URL** stores a plain vendor name (`vendor=Gemini`) or a bundle
 *   marker (`vendor=国模`). A user reading or editing the address bar should
 *   never see an internal encoding.
 * - The **component** works with an encoded value, because a vendor and a
 *   bundle share one state slot and the two must not collide when a vendor
 *   happens to be named like a bundle.
 *
 * `toUrlVendor` / `fromUrlVendor` translate between them.
 */

export const GROUP_VENDOR_ALL = ''

/**
 * The value the sidebar and the URL use for "no vendor filter".
 *
 * `FILTER_ALL` in the pricing constants is the same string. It is declared here
 * so this module stays free of feature imports, and both spellings are accepted
 * by `fromUrlVendor`.
 */
export const GROUP_VENDOR_ALL_SENTINEL = 'all'

const VENDOR_PREFIX = 'vendor:'
const COLLECTION_PREFIX = 'collection:'

export type GroupVendorFilterValue = string

export function encodeVendorFilter(vendor: string): GroupVendorFilterValue {
  return `${VENDOR_PREFIX}${vendor}`
}

export function encodeCollectionFilter(
  collection: string
): GroupVendorFilterValue {
  return `${COLLECTION_PREFIX}${collection}`
}

/**
 * The value to store in the URL for an internal filter value: a bare vendor or
 * bundle name, with no scheme prefix.
 */
export function toUrlVendor(value: GroupVendorFilterValue): string | undefined {
  if (!value) return undefined
  if (value.startsWith(VENDOR_PREFIX)) {
    return value.slice(VENDOR_PREFIX.length) || undefined
  }
  if (value.startsWith(COLLECTION_PREFIX)) {
    return value.slice(COLLECTION_PREFIX.length) || undefined
  }
  return value
}

/**
 * Rebuild the internal value from a URL parameter. A name that is also a
 * configured bundle is read as the bundle; otherwise it is a single vendor.
 * This is why the URL needs no prefix: the bundle list disambiguates.
 */
export function fromUrlVendor(
  value: string | undefined,
  collections: Record<string, string[]>
): GroupVendorFilterValue {
  const name = value?.trim()
  // `all` is the filter sentinel, not a vendor name. The sidebar and the URL
  // both spell "no filter" that way, so it must map back to the empty value;
  // otherwise it becomes `vendor:all`, matches no vendor, and every group
  // disappears from the strip.
  if (!name || name === GROUP_VENDOR_ALL_SENTINEL) return GROUP_VENDOR_ALL
  // Already an internal value: keep it as-is so callers may pass either form.
  if (isVendorFilter(name) || isCollectionFilter(name)) return name
  if (Object.hasOwn(collections, name)) return encodeCollectionFilter(name)
  return encodeVendorFilter(name)
}

/** True when the filter value selects a single vendor. */
export function isVendorFilter(value: GroupVendorFilterValue): boolean {
  return value.startsWith(VENDOR_PREFIX)
}

/**
 * The vendor name behind a single-vendor filter, or null for a bundle and for
 * the unfiltered value. A bundle covers several vendors, so it has no single
 * provider to narrow a model list to.
 */
export function decodeVendorFilter(
  value: GroupVendorFilterValue
): string | null {
  return isVendorFilter(value) ? value.slice(VENDOR_PREFIX.length) : null
}

/** True when the filter value selects a vendor bundle. */
export function isCollectionFilter(value: GroupVendorFilterValue): boolean {
  return value.startsWith(COLLECTION_PREFIX)
}

/**
 * The bundle name behind a bundle filter, or null for a single vendor and for
 * the unfiltered value. Used to show the current selection on a compact trigger.
 */
export function decodeCollectionFilter(
  value: GroupVendorFilterValue
): string | null {
  return isCollectionFilter(value)
    ? value.slice(COLLECTION_PREFIX.length)
    : null
}

/**
 * Whether a group belongs to the current vendor filter. A group with no known
 * vendors stays visible only under the unfiltered value: hiding it would make
 * the group unreachable as soon as a vendor is picked.
 */
export function groupMatchesVendorFilter(
  groupVendors: string[] | undefined,
  value: GroupVendorFilterValue,
  collections: Record<string, string[]>
): boolean {
  if (!value) return true
  const vendors = groupVendors ?? []
  if (vendors.length === 0) return false

  if (isVendorFilter(value)) {
    return vendors.includes(value.slice(VENDOR_PREFIX.length))
  }
  if (isCollectionFilter(value)) {
    const members = collections[value.slice(COLLECTION_PREFIX.length)]
    if (!members || members.length === 0) return false
    return vendors.every((vendor) => members.includes(vendor))
  }
  return true
}

/**
 * Vendors grouped for display: every bundle first, then the vendors that belong
 * to no bundle, so an operator sees the same order the console offers.
 */
export function buildVendorSections(params: {
  vendors: string[]
  collections: Record<string, string[]>
}): {
  collections: { name: string; vendors: string[] }[]
  standalone: string[]
} {
  const collectionNames = Object.keys(params.collections)
  const bundled = new Set(
    collectionNames.flatMap((name) => params.collections[name] ?? [])
  )

  const collections = collectionNames
    .map((name) => ({
      name,
      // Keep only vendors that actually have groups on this site; a bundle entry
      // for a vendor nobody sells would be an empty chip.
      vendors: (params.collections[name] ?? []).filter((vendor) =>
        params.vendors.includes(vendor)
      ),
    }))
    .filter((collection) => collection.vendors.length > 0)

  return {
    collections,
    standalone: params.vendors.filter((vendor) => !bundled.has(vendor)),
  }
}
