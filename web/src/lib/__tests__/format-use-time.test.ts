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
import { describe, expect, test } from 'vitest'

import { formatUseTime } from '../format'

describe('formatUseTime', () => {
  test.each([
    [0, '0.0s'],
    [1.234, '1.2s'],
    [59.9, '59.9s'],
  ])('formats %ss below a minute as %s', (seconds, expected) => {
    expect(formatUseTime(seconds)).toBe(expected)
  })

  test.each([
    [60, '1m 0s'],
    [67.632, '1m 8s'],
    [120.4, '2m 0s'],
    // 239.86s used to render as the impossible "3m 60s".
    [239.863, '4m 0s'],
    [201.54, '3m 22s'],
  ])(
    'carries a rounded-up remainder into the minutes: %ss → %s',
    (seconds, expected) => {
      expect(formatUseTime(seconds)).toBe(expected)
    }
  )

  test('never renders 60 seconds in the seconds part', () => {
    for (let seconds = 59.5; seconds < 60.5; seconds += 0.01) {
      expect(formatUseTime(seconds)).not.toMatch(/\b60s$/)
    }
  })
})
