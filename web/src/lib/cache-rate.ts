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

export type CacheRateLevel =
  | 'deep-good'
  | 'good'
  | 'fair'
  | 'warning'
  | 'orange'
  | 'critical'
  | 'unknown'

// One scale for every cache rate in the app: the usage log line, the model
// square stat cards, the per-group table and the model cards.
const DEEP_GOOD_MIN = 95
const GOOD_MIN = 90
const FAIR_MIN = 85
const WARNING_MIN = 80
const ORANGE_MIN = 70

/**
 * Grades a cache hit rate (0-1 fraction, as the API returns it):
 * - deep-good: > 95%
 * - good: >= 90%
 * - fair: >= 85%
 * - warning: >= 80%
 * - orange: >= 70%
 * - critical: below 70%
 * - unknown: non-finite values (no data, shown as an em dash)
 */
export function getCacheRateLevel(
  rate: number | null | undefined
): CacheRateLevel {
  if (typeof rate !== 'number' || !Number.isFinite(rate)) return 'unknown'
  const pct = rate * 100
  if (pct > DEEP_GOOD_MIN) return 'deep-good'
  if (pct >= GOOD_MIN) return 'good'
  if (pct >= FAIR_MIN) return 'fair'
  if (pct >= WARNING_MIN) return 'warning'
  if (pct >= ORANGE_MIN) return 'orange'
  return 'critical'
}

const CACHE_RATE_TEXT_CLASS: Record<CacheRateLevel, string> = {
  'deep-good': 'text-emerald-700 dark:text-emerald-300',
  good: 'text-emerald-600 dark:text-emerald-400',
  fair: 'text-lime-600 dark:text-lime-400',
  warning: 'text-amber-600 dark:text-amber-400',
  orange: 'text-orange-600 dark:text-orange-400',
  critical: 'text-red-600 dark:text-red-400',
  unknown: 'text-muted-foreground',
}

const CACHE_RATE_DOT_CLASS: Record<CacheRateLevel, string> = {
  'deep-good': 'bg-emerald-600',
  good: 'bg-emerald-500',
  fair: 'bg-lime-500',
  warning: 'bg-amber-500',
  orange: 'bg-orange-500',
  critical: 'bg-red-500',
  unknown: 'bg-muted-foreground',
}

export function getCacheRateTextClass(rate: number | null | undefined): string {
  return CACHE_RATE_TEXT_CLASS[getCacheRateLevel(rate)]
}

export function getCacheRateDotClass(rate: number | null | undefined): string {
  return CACHE_RATE_DOT_CLASS[getCacheRateLevel(rate)]
}

/** `92.3%`, or an em dash when there is no data. */
export function formatCacheRate(rate: number | null | undefined): string {
  if (typeof rate !== 'number' || !Number.isFinite(rate)) return '—'
  return `${(rate * 100).toFixed(1)}%`
}
