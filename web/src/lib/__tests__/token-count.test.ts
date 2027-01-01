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
import { expect, test } from 'vitest'

import { toIntlLocale } from '@/i18n/languages'

import { formatFixedTokenCount } from '../token-count'

test.each([
  ['zhCN', '1.5M'],
  ['en', '1.5M'],
  ['zhTW', '1.5M'],
  ['fr', '1,5M'],
  ['ja', '1.5M'],
  ['ru', '1,5M'],
  ['vi', '1,5M'],
  ['not a language', '1.5M'],
])(
  'formatFixedTokenCount in %s uses the ASCII M suffix',
  (language, expected) => {
    expect(formatFixedTokenCount(1_500_000, toIntlLocale(language))).toBe(
      expected
    )
  }
)

test('formatFixedTokenCount keeps ASCII suffixes and promotes on rounding carry', () => {
  expect(formatFixedTokenCount(512, 'en')).toBe('512')
  expect(formatFixedTokenCount(1_000, 'en')).toBe('1K')
  expect(formatFixedTokenCount(128_000, 'en-US')).toBe('128K')
  expect(formatFixedTokenCount(999_999, 'en')).toBe('1M')
  expect(formatFixedTokenCount(999_999_999, 'en')).toBe('1B')
  expect(formatFixedTokenCount(12_345_678, 'en')).toBe('12.35M')
  expect(formatFixedTokenCount(1_234_000_000, 'en')).toBe('1.23B')
  expect(formatFixedTokenCount(1_234_000_000_000, 'en')).toBe('1.23T')
  expect(formatFixedTokenCount(12_345_000_000_000, 'en')).toBe('12.35T')
})

test('formatFixedTokenCount keeps zero/negative numbers as numbers', () => {
  expect(formatFixedTokenCount(0, 'en')).toBe('0')
  expect(formatFixedTokenCount(-1_500, 'en')).toBe('-1.5K')
})

test('formatFixedTokenCount returns an empty string for missing or non-finite data', () => {
  expect(formatFixedTokenCount(undefined, 'en')).toBe('')
  expect(formatFixedTokenCount(null, 'en')).toBe('')
  expect(formatFixedTokenCount(Number.NaN, 'en')).toBe('')
  expect(formatFixedTokenCount(Number.POSITIVE_INFINITY, 'en')).toBe('')
})
