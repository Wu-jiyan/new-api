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
import { formatNumber } from './format'

const TOKEN_UNITS = [
  { divisor: 1_000_000_000_000, suffix: 'T' },
  { divisor: 1_000_000_000, suffix: 'B' },
  { divisor: 1_000_000, suffix: 'M' },
  { divisor: 1_000, suffix: 'K' },
] as const

/**
 * Format a token count with fixed, language-independent unit suffixes
 * (`K` / `M` / `B` / `T`) while keeping the decimal separator localized.
 *
 * `formatCompactNumber` follows the interface locale, which renders 万/亿 in
 * Chinese and тыс./млн in Russian; token dashboards conventionally use the
 * same ASCII suffixes as model documentation. Values that round up to the
 * next unit are promoted (`999,999 → 1M`, not `1,000K`). Non-positive values
 * keep their numeric form (`0`, `-1`) so callers can decide visibility.
 */
export function formatFixedTokenCount(
  value: number | null | undefined,
  locale: Intl.LocalesArgument
): string {
  if (value == null || !Number.isFinite(value)) return ''
  if (value === 0) return '0'
  const sign = value < 0 ? '-' : ''
  const magnitude = Math.abs(value)
  let formatted = formatNumber(magnitude, locale)
  for (const [index, unit] of TOKEN_UNITS.entries()) {
    if (magnitude < unit.divisor) continue
    const scaled = Math.round((magnitude / unit.divisor) * 100) / 100
    if (scaled >= 1000 && index > 0) {
      const larger = TOKEN_UNITS[index - 1]
      formatted = formatNumber(magnitude / larger.divisor, locale)
      return `${sign}${formatted}${larger.suffix}`
    }
    formatted = formatNumber(scaled, locale)
    return `${sign}${formatted}${unit.suffix}`
  }
  return `${sign}${formatted}`
}
