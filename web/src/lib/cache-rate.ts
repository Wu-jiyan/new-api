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
import type { CSSProperties } from 'react'

// One scale for every cache rate in the app: the usage log line, the model
// square stat cards, the per-group table and the model cards.
//
// The hue is interpolated between these anchors instead of snapping to a band,
// because a stepped scale makes neighbouring values look like different
// verdicts: right below 85% landed on amber while 85.1% was already lime, so a
// 0.2-point move repainted the number. Anchors keep the meaning the old bands
// had (orange around 70%, yellow near 85%, green from 95%).
const CACHE_RATE_HUE_ANCHORS: ReadonlyArray<
  readonly [rate: number, hue: number]
> = [
  [0, 0], // red
  [0.7, 30], // orange
  [0.85, 80], // yellow
  [0.95, 145], // green
  [1, 150],
]

const FIRST_ANCHOR = [0, 0] as const
const LAST_ANCHOR = [1, 150] as const

/** Hue in degrees (0 = red … 150 = green) for a 0-1 cache hit rate. */
export function getCacheRateHue(rate: number): number {
  const clamped = Math.min(Math.max(rate, 0), 1)
  if (clamped >= LAST_ANCHOR[0]) return LAST_ANCHOR[1]

  for (let index = 1; index < CACHE_RATE_HUE_ANCHORS.length; index++) {
    const to = CACHE_RATE_HUE_ANCHORS[index] ?? LAST_ANCHOR
    if (clamped > to[0]) continue
    const from = CACHE_RATE_HUE_ANCHORS[index - 1] ?? FIRST_ANCHOR
    const span = to[0] - from[0]
    if (span <= 0) return to[1]
    const progress = (clamped - from[0]) / span
    return from[1] + (to[1] - from[1]) * progress
  }
  return LAST_ANCHOR[1]
}

/**
 * Class + inline style for a cache rate. The style only carries `--cache-hue`;
 * `cache-rate-text` in `styles/index.css` turns it into a colour per theme, so
 * a continuous scale still renders correctly in light and dark mode.
 */
export function getCacheRateTextColor(rate: number | null | undefined): {
  className: string
  style?: CSSProperties
} {
  if (typeof rate !== 'number' || !Number.isFinite(rate)) {
    return { className: 'text-muted-foreground' }
  }
  return {
    className: 'cache-rate-text',
    style: {
      '--cache-hue': String(Math.round(getCacheRateHue(rate))),
    } as CSSProperties,
  }
}

/** `92.3%`, or an em dash when there is no data. */
export function formatCacheRate(rate: number | null | undefined): string {
  if (typeof rate !== 'number' || !Number.isFinite(rate)) return '—'
  return `${(rate * 100).toFixed(1)}%`
}
