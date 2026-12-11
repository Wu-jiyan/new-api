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
import { describe, expect, it } from 'vitest'

import {
  formatCacheRate,
  getCacheRateHue,
  getCacheRateTextColor,
} from '../cache-rate'

describe('cache rate colour scale', () => {
  // The old stepped scale put 84.9% on amber and 85.1% on lime, so a 0.2-point
  // move repainted the number. Neighbouring rates must now stay close.
  it('moves the hue gradually across the old 85% boundary', () => {
    const below = getCacheRateHue(0.849)
    const above = getCacheRateHue(0.851)
    expect(Math.abs(above - below)).toBeLessThan(1)
  })

  it('keeps the documented meaning of the anchors', () => {
    expect(getCacheRateHue(0)).toBe(0)
    expect(getCacheRateHue(0.7)).toBe(30)
    expect(getCacheRateHue(0.85)).toBe(80)
    expect(getCacheRateHue(0.95)).toBe(145)
    expect(getCacheRateHue(1)).toBe(150)
  })

  it('never decreases as the rate rises', () => {
    let previous = -1
    for (let pct = 0; pct <= 100; pct++) {
      const hue = getCacheRateHue(pct / 100)
      expect(hue).toBeGreaterThanOrEqual(previous)
      previous = hue
    }
  })

  it('clamps out-of-range values instead of producing a wild hue', () => {
    expect(getCacheRateHue(-0.5)).toBe(0)
    expect(getCacheRateHue(1.5)).toBe(150)
  })

  it('renders no colour at all without data', () => {
    for (const missing of [
      undefined,
      null,
      Number.NaN,
      Number.POSITIVE_INFINITY,
    ]) {
      expect(getCacheRateTextColor(missing)).toEqual({
        className: 'text-muted-foreground',
      })
      expect(formatCacheRate(missing)).toBe('—')
    }
  })

  it('pairs the class with the hue that makes it meaningful', () => {
    const color = getCacheRateTextColor(0.9)
    expect(color.className).toBe('cache-rate-text')
    expect(color.style).toEqual({
      '--cache-hue': String(Math.round(getCacheRateHue(0.9))),
    })
  })

  it('formats the rate with one decimal', () => {
    expect(formatCacheRate(0.9234)).toBe('92.3%')
    expect(formatCacheRate(1)).toBe('100.0%')
  })
})
