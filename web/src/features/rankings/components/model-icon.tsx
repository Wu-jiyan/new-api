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
import { getLobeIcon } from '@/lib/lobe-icon'

type RankingModelIconProps = {
  /** The model's own configured icon, published by the rankings payload. */
  icon?: string
  /** The icon of the model's vendor. */
  vendorIcon?: string
  modelName: string
  size?: number
}

/**
 * Model icon for the rankings page.
 *
 * Resolves the icon exactly like the model square: the model's own icon first,
 * then its vendor's, and the model name's initial letter when the catalog has
 * neither. A model the operator gave a specific icon (a `ClaudeCode` icon on a
 * Claude model, for example) therefore keeps that icon here instead of showing
 * its vendor's.
 */
export function RankingModelIcon(props: RankingModelIconProps) {
  const iconKey = props.icon || props.vendorIcon
  if (iconKey) {
    return <>{getLobeIcon(iconKey, props.size ?? 20)}</>
  }
  return (
    <span
      aria-hidden
      className='bg-muted text-muted-foreground flex items-center justify-center rounded-full font-medium'
      style={{
        width: props.size ?? 20,
        height: props.size ?? 20,
        fontSize: Math.round((props.size ?? 20) * 0.55),
      }}
    >
      {props.modelName.charAt(0).toUpperCase() || '?'}
    </span>
  )
}
