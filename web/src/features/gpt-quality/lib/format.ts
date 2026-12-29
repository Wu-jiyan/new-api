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
// Detection timestamps are always shown in Beijing time regardless of the
// interface language, so the locale below is a fixed protocol locale rather
// than the current interface locale.
const BEIJING_TIME_ZONE = 'Asia/Shanghai'
const BEIJING_CLOCK_LOCALE = 'en-GB'

const beijingPartsFormatter = new Intl.DateTimeFormat(BEIJING_CLOCK_LOCALE, {
  timeZone: BEIJING_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

type BeijingParts = {
  date: string
  time: string
  monthDay: string
}

function toBeijingParts(value: string): BeijingParts | null {
  const time = new Date(value).getTime()
  if (!Number.isFinite(time)) return null

  const fields: Record<string, string> = {}
  for (const part of beijingPartsFormatter.formatToParts(new Date(time))) {
    if (part.type !== 'literal') fields[part.type] = part.value
  }
  if (!fields.year || !fields.month || !fields.day) return null

  return {
    date: `${fields.year}-${fields.month}-${fields.day}`,
    time: `${fields.hour ?? '00'}:${fields.minute ?? '00'}`,
    monthDay: `${fields.month}-${fields.day}`,
  }
}

/**
 * `HH:mm` for runs on the same Beijing day as the reference run, otherwise
 * `MM-DD HH:mm` so a record never looks like it belongs to today.
 */
export function formatRunClock(createdAt: string, referenceAt: string): string {
  const run = toBeijingParts(createdAt)
  if (!run) return '—'
  const reference = toBeijingParts(referenceAt)
  if (!reference || reference.date === run.date) return run.time
  return `${run.monthDay} ${run.time}`
}

/** Full Beijing date and time of a run, such as `2026-12-29 13:00`. */
export function formatRunDateTime(createdAt: string): string {
  const run = toBeijingParts(createdAt)
  if (!run) return '—'
  return `${run.date} ${run.time}`
}

/** Milliseconds as seconds with one decimal, such as `96.9s`. */
export function formatDurationMs(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value) || value < 0) return '—'
  return `${(value / 1000).toFixed(1)}s`
}
