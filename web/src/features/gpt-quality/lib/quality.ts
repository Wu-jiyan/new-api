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
import type {
  CheckTone,
  GroupSync,
  PelicanResult,
  QualityRound,
  QualitySnapshot,
  TargetStats,
  UpstreamMeta,
} from '../types'
import { remainingSeconds } from './format'

/** Slots in the desktop history track. */
export const TRACK_SLOTS = 30

/** Newest slots kept on compact screens so each bar stays a usable target. */
export const COMPACT_TRACK_SLOTS = 10

export type DisplayGroup = {
  id: string
  name: string
  subtitle: string
  platform: string
  family: string
  model: string
  effort: string
  status: 'healthy' | 'degraded'
  stats: TargetStats
  sync: GroupSync | null
  pelicans: PelicanResult[]
}

export type SummaryStats = {
  count: number
  good: number
  bad: number
  jevAvg: number | null
  jevSeries: number[]
  cdTotal: number
  cdPass: number
  cdRate: number | null
  cdBars: boolean[]
  pelAvg: number | null
  pelSeries: number[]
}

export type Intervals = {
  jev: number
  candy: number
  dubias: number
  unified: number
}

export type GroupFilter = 'all' | 'normal' | 'bad'

export type TrackSlot =
  | { kind: 'pad'; key: string }
  | { kind: 'round'; key: string; index: number; round: QualityRound }

export type NextRunState =
  | { kind: 'paused' }
  | { kind: 'running' }
  | { kind: 'due' }
  | { kind: 'countdown'; seconds: number }
  | { kind: 'unscheduled' }

/** Good / warning / bad text tone classes shared by the whole page. */
export const TONE_TEXT: Record<CheckTone, string> = {
  good: 'text-emerald-600 dark:text-emerald-400',
  warn: 'text-amber-600 dark:text-amber-400',
  bad: 'text-destructive',
  neutral: 'text-muted-foreground',
}

/** Solid tone classes for dots and bars. */
export const TONE_FILL: Record<CheckTone, string> = {
  good: 'bg-emerald-500',
  warn: 'bg-amber-500',
  bad: 'bg-destructive',
  neutral: 'bg-muted-foreground/40',
}

/** Intervals of the three synchronized checks plus their common minimum. */
export function resolveIntervals(meta: UpstreamMeta | null): Intervals {
  const jev = Number(meta?.jev_interval_min || 10)
  const candy = Number(meta?.candy_interval_min || 10)
  const dubias = Number(meta?.dubias_interval_min || 10)
  return { jev, candy, dubias, unified: Math.min(jev, candy, dubias) }
}

/** Pelican results per target, newest first. */
function pelicansByTarget(
  results: PelicanResult[]
): Map<string, PelicanResult[]> {
  const grouped = new Map<string, PelicanResult[]>()
  for (const result of results) {
    if (result.benchmark !== 'pelican') continue
    if (
      result.status !== 'passed' &&
      !result.thumb_url &&
      !result.artwork_url
    ) {
      continue
    }
    const list = grouped.get(result.target_id) ?? []
    list.push(result)
    grouped.set(result.target_id, list)
  }
  for (const list of grouped.values()) {
    list.sort((left, right) =>
      String(right.slot_at || '').localeCompare(String(left.slot_at || ''))
    )
  }
  return grouped
}

/**
 * Visible groups in payload order. The upstream marks a group degraded from
 * its three-check sync status; a group without sync data stays healthy.
 */
export function buildDisplayGroups(
  snapshot: QualitySnapshot | null
): DisplayGroup[] {
  if (!snapshot) return []
  const meta = snapshot.upstream_meta ?? null
  const pelicans = pelicansByTarget(snapshot.results ?? [])

  return (snapshot.targets ?? [])
    .filter((target) => target.enabled !== false)
    .map((target) => {
      const sync = target.upstream_sync ?? null
      return {
        id: target.id,
        name: target.display_name || sync?.group_name || target.id,
        subtitle: target.subtitle ?? '',
        platform: target.platform || sync?.platform || 'openai',
        family: target.family || 'OpenAI',
        model: (sync && meta?.target_model) || target.model || 'gpt-6.3-astra',
        effort:
          (sync && meta?.reasoning_effort) ||
          target.reasoning_effort ||
          'medium',
        status: sync?.status === 'degraded' ? 'degraded' : 'healthy',
        stats: target.stats ?? {},
        sync,
        pelicans: pelicans.get(target.id) ?? [],
      }
    })
}

/**
 * The four summary tiles, computed exactly like the upstream view: pass rate
 * over candy + fingerprint checks, averaged jev series and averaged pelican
 * series across the enabled groups.
 */
export function computeSummary(groups: DisplayGroup[]): SummaryStats {
  const count = groups.length
  const good = groups.filter((group) => group.status === 'healthy').length
  const bad = count - good

  const jevValues = groups
    .map((group) => group.sync?.jev?.score)
    .filter(
      (value): value is number => value != null && !Number.isNaN(Number(value))
    )
    .map(Number)
  const jevAvg = jevValues.length
    ? jevValues.reduce((sum, value) => sum + value, 0) / jevValues.length
    : null

  const jevSeries: number[] = []
  const maxRounds = Math.max(
    0,
    ...groups.map((group) => (group.sync?.rounds ?? []).length)
  )
  const jevWindow = Math.min(14, maxRounds)
  for (let offset = jevWindow; offset >= 1; offset -= 1) {
    let sum = 0
    let seen = 0
    for (const group of groups) {
      const rounds = group.sync?.rounds ?? []
      const round = rounds[rounds.length - offset]
      if (round?.jev?.score != null) {
        sum += Number(round.jev.score)
        seen += 1
      }
    }
    if (seen > 0) jevSeries.push(Number((sum / seen).toFixed(3)))
  }

  let cdTotal = 0
  let cdPass = 0
  const cdBars: boolean[] = []
  for (const group of groups) {
    if (group.sync?.candy?.passed != null) {
      cdTotal += 1
      if (group.sync.candy.passed) cdPass += 1
      cdBars.push(Boolean(group.sync.candy.passed))
    }
    if (group.sync?.dubias?.passed != null) {
      cdTotal += 1
      if (group.sync.dubias.passed) cdPass += 1
      cdBars.push(Boolean(group.sync.dubias.passed))
    }
  }
  cdBars.sort((left, right) => Number(right) - Number(left))
  const cdRate = cdTotal ? Math.round((cdPass / cdTotal) * 100) : null

  const pelicanAverages = groups
    .map((group) => Number(group.stats.pelican_avg_score || 0))
    .filter((value) => value > 0)
  const pelAvg = pelicanAverages.length
    ? pelicanAverages.reduce((sum, value) => sum + value, 0) /
      pelicanAverages.length
    : null

  const pelSeries: number[] = []
  const maxPelicans = Math.max(
    0,
    ...groups.map((group) => group.pelicans.length)
  )
  const pelWindow = Math.min(10, maxPelicans)
  for (let index = pelWindow - 1; index >= 0; index -= 1) {
    let sum = 0
    let seen = 0
    for (const group of groups) {
      const result = group.pelicans[index]
      const score = result?.judge_score ?? null
      if (score != null) {
        sum += Number(score)
        seen += 1
      }
    }
    if (seen > 0) pelSeries.push(Number((sum / seen).toFixed(2)))
  }

  return {
    count,
    good,
    bad,
    jevAvg,
    jevSeries,
    cdTotal,
    cdPass,
    cdRate,
    cdBars,
    pelAvg,
    pelSeries,
  }
}

/** Client-side status filter plus group/model search. */
export function filterGroups(
  groups: DisplayGroup[],
  filter: GroupFilter,
  query: string
): DisplayGroup[] {
  const needle = query.trim().toLowerCase()
  return groups.filter((group) => {
    if (filter === 'normal' && group.status !== 'healthy') return false
    if (filter === 'bad' && group.status !== 'degraded') return false
    if (
      needle &&
      !`${group.name} ${group.model}`.toLowerCase().includes(needle)
    ) {
      return false
    }
    return true
  })
}

/**
 * 30-slot round track: only the newest rounds fit, and empty slots pad the
 * left edge so bars keep a uniform rhythm. Each round keeps its index in the
 * original list so opening a report still resolves the right round.
 */
export function buildTrack(
  rounds: QualityRound[],
  size = TRACK_SLOTS
): TrackSlot[] {
  const start = Math.max(0, rounds.length - size)
  const retained = rounds.slice(start)
  const padCount = Math.max(0, size - retained.length)
  const slots: TrackSlot[] = []
  for (let index = 0; index < padCount; index += 1) {
    slots.push({ kind: 'pad', key: `pad-${index}` })
  }
  retained.forEach((round, index) => {
    slots.push({
      kind: 'round',
      key: round.round_token || `round-${start + index}`,
      index: start + index,
      round,
    })
  })
  return slots
}

/** Server-scheduled next run: never invent a countdown when none is known. */
export function resolveNextRunState(params: {
  nextRunAt: string | null | undefined
  running: boolean
  active: boolean
  nowMs: number
}): NextRunState {
  if (!params.active) return { kind: 'paused' }
  if (params.running) return { kind: 'running' }
  const seconds = remainingSeconds(params.nextRunAt, params.nowMs)
  if (seconds == null) return { kind: 'unscheduled' }
  if (seconds <= 0) return { kind: 'due' }
  return { kind: 'countdown', seconds }
}

/** Tile status of one round as a display tone. */
export function tileTone(tile: string | null | undefined): CheckTone {
  if (tile === 'red') return 'bad'
  if (tile === 'yellow') return 'warn'
  return 'good'
}

/** Translated label key of one round tile status. */
export function tileLabelKey(tile: string | null | undefined): string {
  if (tile === 'red') return 'Degraded'
  if (tile === 'yellow') return 'Fluctuating'
  return 'Healthy'
}

/** Result tone of the jev check: a single dip is a warning, not degradation. */
export function jevTone(
  passed: boolean | null | undefined,
  groupStatus: DisplayGroup['status']
): CheckTone {
  if (passed === true) return 'good'
  if (passed === false) return groupStatus === 'degraded' ? 'bad' : 'warn'
  return 'neutral'
}

export function jevLabelKey(
  passed: boolean | null | undefined,
  groupStatus: DisplayGroup['status']
): string {
  if (passed === true) return 'Pass'
  if (passed === false) {
    return groupStatus === 'degraded' ? 'Below threshold' : 'Single-round dip'
  }
  return 'Pending'
}

export function passTone(passed: boolean | null | undefined): CheckTone {
  if (passed === true) return 'good'
  if (passed === false) return 'bad'
  return 'neutral'
}
