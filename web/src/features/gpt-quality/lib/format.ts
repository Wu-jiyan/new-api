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
import type { TFunction } from 'i18next'

// Observation timestamps are always shown in Beijing time regardless of the
// interface language, so this is a fixed protocol locale, not the UI locale.
const BEIJING_TIME_ZONE = 'Asia/Shanghai'
const BEIJING_TIME_LOCALE = 'en-GB'

const beijingFormatter = new Intl.DateTimeFormat(BEIJING_TIME_LOCALE, {
  timeZone: BEIJING_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
})

type BeijingParts = {
  date: string
  clock: string
  monthDayTime: string
}

function toBeijingParts(value: string | null | undefined): BeijingParts | null {
  if (!value) return null
  const time = new Date(value).getTime()
  if (!Number.isFinite(time)) return null

  const fields: Record<string, string> = {}
  for (const part of beijingFormatter.formatToParts(new Date(time))) {
    if (part.type !== 'literal') fields[part.type] = part.value
  }
  if (!fields.year || !fields.month || !fields.day) return null

  const date = `${fields.year}-${fields.month}-${fields.day}`
  const clock = `${fields.hour ?? '00'}:${fields.minute ?? '00'}:${fields.second ?? '00'}`
  return {
    date,
    clock,
    monthDayTime: `${fields.month}-${fields.day} ${fields.hour ?? '00'}:${fields.minute ?? '00'}`,
  }
}

/** `YYYY-MM-DD HH:mm:ss` in Beijing time. */
export function formatDateTime(value: string | null | undefined): string {
  const parts = toBeijingParts(value)
  return parts ? `${parts.date} ${parts.clock}` : '--'
}

/** `HH:mm:ss` in Beijing time. */
export function formatClock(value: string | null | undefined): string {
  return toBeijingParts(value)?.clock ?? '--:--:--'
}

/** `MM-DD HH:mm` in Beijing time. */
export function formatMonthDayTime(value: string | null | undefined): string {
  return toBeijingParts(value)?.monthDayTime ?? '--'
}

/**
 * Short label of a pelican slot. The backend's `slot_key` already carries the
 * observation wall-clock time; fall back to the ISO timestamp otherwise.
 */
export function formatSlotShort(result: {
  slot_key?: string
  slot_at?: string
}): string {
  const key = String(result.slot_key || '')
  if (key.length >= 16) return key.slice(11, 16)
  const parts = toBeijingParts(result.slot_at)
  if (!parts) return '--:--'
  return parts.clock.slice(0, 5)
}

/** Latency in `18.8s` / `320ms` form. */
export function formatLatency(ms: number | null | undefined): string {
  const value = Number(ms ?? 0)
  if (!Number.isFinite(value) || value <= 0) return '--'
  if (value >= 1000) return `${(value / 1000).toFixed(1)}s`
  return `${Math.round(value)}ms`
}

/** Ratio (0..1) as `99.6%`. */
export function formatPercent(
  value: number | null | undefined,
  digits = 1
): string {
  const numeric = Number(value)
  if (value == null || Number.isNaN(numeric)) return '--'
  return `${(numeric * 100).toFixed(digits)}%`
}

/** Minutes as a translated interval label such as `10 min` or `1 h`. */
export function formatInterval(
  minutes: number | null | undefined,
  t: TFunction
): string {
  const value = Math.max(1, Math.round(Number(minutes) || 10))
  if (value >= 60 && value % 60 === 0) {
    return t('{{hours}} h', { hours: value / 60 })
  }
  return t('{{minutes}} min', { minutes: value })
}

/** Seconds left until the next scheduled run. */
export function remainingSeconds(
  nextIso: string | null | undefined,
  nowMs: number
): number | null {
  if (!nextIso) return null
  const target = new Date(nextIso).getTime()
  if (!Number.isFinite(target)) return null
  return Math.max(0, Math.floor((target - nowMs) / 1000))
}

/** `mm:ss` of a remaining duration. */
export function formatRemaining(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds))
  return `${String(Math.floor(safe / 60)).padStart(2, '0')}:${String(safe % 60).padStart(2, '0')}`
}

/** Seconds left until the next round of one group, from its last check. */
export function nextRoundSeconds(
  lastCheckedAt: string | null | undefined,
  intervalMinutes: number,
  nowMs: number
): number | null {
  if (!lastCheckedAt) return null
  const last = new Date(lastCheckedAt).getTime()
  if (!Number.isFinite(last)) return null
  const target = last + Math.max(1, intervalMinutes) * 60_000
  return Math.max(0, Math.floor((target - nowMs) / 1000))
}
