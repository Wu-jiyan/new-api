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
import {
  TokenCountValue as SharedTokenCountValue,
  type TokenCountValueProps,
} from '@/components/token-count-value'

import { formatCatalogTokenCount } from '../lib/catalog-metadata'

export type { TokenCountValueProps }

/**
 * Pricing keeps its historical K/M catalog notation (and the "hide a zero
 * context window" rule) while sharing the click-to-toggle behaviour.
 */
export function TokenCountValue(props: TokenCountValueProps) {
  return (
    <SharedTokenCountValue
      {...props}
      compactFormatter={props.compactFormatter ?? formatCatalogTokenCount}
    />
  )
}
