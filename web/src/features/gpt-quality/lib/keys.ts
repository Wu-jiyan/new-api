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

/**
 * Stable React keys for server-provided rows whose values may repeat: each
 * key is derived from the cell value plus how often that value occurred.
 */
export function uniqueRowKeys(
  values: Array<string | number>,
  prefix: string
): Array<{ key: string; value: string | number }> {
  const seen = new Map<string, number>()
  return values.map((value) => {
    const base = `${prefix}-${String(value)}`
    const count = (seen.get(base) ?? 0) + 1
    seen.set(base, count)
    return { key: `${base}-${count}`, value }
  })
}
