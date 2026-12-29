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
  GptQualityGroup,
  GptQualityRun,
  GptQualityRunStatus,
} from '../types'

/** Translation key of each run status label. */
export const RUN_STATUS_LABEL_KEYS: Record<GptQualityRunStatus, string> = {
  success: 'Generation succeeded',
  failed: 'Request failed',
  running: 'Generating',
}

/** Text tone of each run status, applied to the dot and its label. */
export const RUN_STATUS_TONES: Record<GptQualityRunStatus, string> = {
  success: 'text-emerald-600 dark:text-emerald-400',
  failed: 'text-destructive',
  running: 'text-amber-600 dark:text-amber-400',
}

export const RUN_STATUS_DOT_TONES: Record<GptQualityRunStatus, string> = {
  success: 'bg-emerald-500',
  failed: 'bg-destructive',
  running: 'bg-amber-500',
}

/** The group tab to show, falling back to the first group of the payload. */
export function resolveActiveGroup(
  groups: GptQualityGroup[],
  activeGroupId: string | null
): GptQualityGroup | null {
  if (activeGroupId) {
    const match = groups.find((group) => group.id === activeGroupId)
    if (match) return match
  }
  return groups[0] ?? null
}

/**
 * The run to show: the user's pick while it still exists, the newest run
 * otherwise. Runs arrive newest first, so the fallback is index 0.
 */
export function resolveSelectedRun(
  runs: GptQualityRun[],
  selectedRunId: string | null
): GptQualityRun | null {
  if (selectedRunId) {
    const match = runs.find((run) => run.id === selectedRunId)
    if (match) return match
  }
  return runs[0] ?? null
}

export type RunNeighbors = {
  newer: GptQualityRun | null
  older: GptQualityRun | null
}

/** Adjacent runs of a newest-first list. */
export function resolveRunNeighbors(
  runs: GptQualityRun[],
  runId: string | null
): RunNeighbors {
  const index = runs.findIndex((run) => run.id === runId)
  if (index < 0) return { newer: null, older: null }
  return {
    newer: index > 0 ? runs[index - 1] : null,
    older: index + 1 < runs.length ? runs[index + 1] : null,
  }
}
