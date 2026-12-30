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
import type { QualitySnapshot } from '../types'
import { resolveIntervals } from './quality'

/** Polling never runs faster than once a minute, even around a due round. */
export const QUALITY_POLL_MIN_MS = 60_000

/** Normal cadence while a scheduled change is still a few minutes away. */
export const QUALITY_POLL_IDLE_MS = 180_000

/** Slow cadence when the next server-scheduled change is far away. */
export const QUALITY_POLL_MAX_MS = 300_000

const NEAR_RUN_WINDOW_MS = 2 * 60_000
const FAR_RUN_WINDOW_MS = 15 * 60_000

function timestampOf(value: string | null | undefined): number | null {
  if (!value) return null
  const time = new Date(value).getTime()
  return Number.isFinite(time) ? time : null
}

/**
 * Poll cadence for the compact feed. Disabled automatic checks stop polling
 * entirely; otherwise the next server-provided run or per-group check anchors
 * the cadence, accelerating near a due round and backing off to 2-5 minutes.
 */
export function qualityPollIntervalMs(
  snapshot: QualitySnapshot | null | undefined,
  nowMs: number = Date.now(),
  options: { failed?: boolean } = {}
): number | false {
  if (snapshot?.config?.enabled === false) return false
  if (!snapshot || options.failed) return QUALITY_POLL_IDLE_MS
  if (snapshot.running) return QUALITY_POLL_MIN_MS

  const targets: number[] = []
  const nextRunAt = timestampOf(snapshot.next_run_at)
  if (nextRunAt != null) targets.push(nextRunAt)

  const intervalMs =
    resolveIntervals(snapshot.upstream_meta ?? null).unified * 60_000
  for (const target of snapshot.targets ?? []) {
    if (target.enabled === false) continue
    const sync = target.upstream_sync
    if (!sync || sync.auto_schedule_active === false) continue
    const lastCheckedAt = timestampOf(sync.last_checked_at)
    if (lastCheckedAt != null) {
      targets.push(lastCheckedAt + Math.max(1, intervalMs))
    }
  }

  if (targets.length === 0) return QUALITY_POLL_IDLE_MS
  const untilNext = Math.min(...targets) - nowMs
  if (untilNext <= NEAR_RUN_WINDOW_MS) return QUALITY_POLL_MIN_MS
  if (untilNext > FAR_RUN_WINDOW_MS) return QUALITY_POLL_MAX_MS
  return QUALITY_POLL_IDLE_MS
}
