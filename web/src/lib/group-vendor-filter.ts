/**
 * Vendor filter for billing groups.
 *
 * Groups are billing units, not providers: one group can serve models from
 * several vendors, and a vendor is usually sold through several groups. The
 * filter therefore matches a group by the vendor set it serves, encoded in the
 * filter value:
 *
 * - `''` — every group.
 * - `vendor:<name>` — groups serving that vendor.
 * - `collection:<name>` — groups that serve only vendors of that bundle. A
 *   bundle must not list a group that also sells a vendor outside it, otherwise
 *   the bundle entry would quietly include an unrelated provider.
 */

export const GROUP_VENDOR_ALL = ''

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
