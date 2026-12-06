/**
 * Ordering rules for vendor filter lists.
 *
 * Two rules, both about not putting a bucket of leftovers in front of real
 * providers:
 *
 * - A vendor literally named 其它 / Other is a catch-all bucket, never a brand.
 *   It is moved to the end of the list whatever its count, so it cannot take
 *   the first slot a user sees.
 * - A named vendor bundle (国模 and any operator-configured collection) is
 *   offered as one entry, so the providers sold as a bundle are reachable
 *   without hunting for each of them.
 */

/** Vendor names that mean "everything else"; matched case-insensitively. */
const CATCH_ALL_VENDOR_NAMES = new Set([
  '其它',
  '其他',
  'other',
  'others',
  'misc',
  'unclassified',
])

export function isCatchAllVendor(name: string): boolean {
  return CATCH_ALL_VENDOR_NAMES.has(name.trim().toLowerCase())
}

/**
 * Sort vendor names for display: real providers first, the catch-all bucket
 * last. Otherwise alphabetical, which keeps the row stable between renders.
 */
export function sortVendorNames(names: string[]): string[] {
  return [...names].sort((left, right) => {
    const leftCatchAll = isCatchAllVendor(left)
    const rightCatchAll = isCatchAllVendor(right)
    if (leftCatchAll !== rightCatchAll) return leftCatchAll ? 1 : -1
    return left.localeCompare(right)
  })
}
