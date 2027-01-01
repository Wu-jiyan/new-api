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
import type { MouseEvent } from 'react'
import { useTranslation } from 'react-i18next'

import { toIntlLocale } from '@/i18n/languages'
import { formatNumber } from '@/lib/format'
import { formatFixedTokenCount } from '@/lib/token-count'
import { cn } from '@/lib/utils'
import {
  useTokenCountDisplayStore,
  type TokenCountDisplayMode,
} from '@/stores/token-count-display-store'

export type TokenCountValueProps = {
  /** Token count. Non-finite or missing values render nothing. */
  tokens?: number | null
  className?: string
  /**
   * What the number looks like before the visitor clicks any token count:
   * pricing/rankings were compact, usage logs were exact. After a click the
   * shared store makes every token count follow that choice for the session.
   */
  defaultMode?: TokenCountDisplayMode
  /**
   * Compact notation override. Pass the surface's historical formatter to
   * keep its first render byte-identical (catalog K/M, rankings T/B/M, ...).
   */
  compactFormatter?: (tokens: number, locale: Intl.LocalesArgument) => string
  /** Exact-number formatter override (defaults to localized grouping). */
  exactFormatter?: (tokens: number, locale: Intl.LocalesArgument) => string
}

/**
 * An inline token count that switches between its compact notation (T/B/M/K)
 * and the exact number with localized grouping. Clicking any instance updates
 * every token count on the page through the shared display store. The click
 * does not bubble, so a number inside a clickable card does not also open it.
 */
export function TokenCountValue(props: TokenCountValueProps) {
  const { t, i18n } = useTranslation()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const expanded = useTokenCountDisplayStore((state) => state.expanded)
  const collapsed = useTokenCountDisplayStore((state) => state.collapsed)
  const toggleFrom = useTokenCountDisplayStore((state) => state.toggleFrom)

  if (props.tokens == null || !Number.isFinite(props.tokens)) return null
  const tokens = props.tokens
  const compactFormatter = props.compactFormatter ?? formatFixedTokenCount
  const compact = compactFormatter(tokens, locale)
  // `formatCatalogTokenCount` signals "do not show this value" with an empty
  // string (zero / negative context limits); keep that pricing contract.
  if (compact === '') return null

  const exactFormatter = props.exactFormatter ?? formatNumber
  let mode: TokenCountDisplayMode = props.defaultMode ?? 'compact'
  if (expanded) mode = 'exact'
  else if (collapsed) mode = 'compact'
  const label = mode === 'exact' ? exactFormatter(tokens, locale) : compact

  const handleClick = (event: MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation()
    toggleFrom(mode)
  }

  return (
    <button
      type='button'
      onClick={handleClick}
      onKeyDown={(event) => event.stopPropagation()}
      aria-pressed={mode === 'exact'}
      title={
        mode === 'exact'
          ? t('Show the compact token count')
          : t('Show the exact token count')
      }
      className={cn(
        'cursor-pointer underline-offset-2 tabular-nums hover:underline focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none',
        props.className
      )}
    >
      {label}
    </button>
  )
}
