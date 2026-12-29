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
// ----------------------------------------------------------------------------
// GPT quality (same-prompt pelican observation) types
// ----------------------------------------------------------------------------

export type GptQualityRunStatus = 'success' | 'running' | 'failed'

/** Judge observation attached to a generated artwork. */
export type GptQualityJudge = {
  /** Score out of 20. */
  score: number
  /** Confidence percentage (0-100). */
  confidence: number
  status: string
  reason: string
  model: string
}

/** One detection run: one request, one artwork, kept for at most 24 hours. */
export type GptQualityRun = {
  id: string
  status: GptQualityRunStatus
  has_result: boolean
  created_at: string
  expires_at: string
  model: string
  ttft_ms: number
  duration_ms: number
  output_tokens: number
  format: string
  artwork_url: string
  thumb_url: string
  judge?: GptQualityJudge
}

export type GptQualityGroupStats = {
  passed: number
  total: number
  avg_score: number
  grade_label: string
}

/** One detection group (our group names), newest run first. */
export type GptQualityGroup = {
  id: string
  name: string
  subtitle: string
  model: string
  stats: GptQualityGroupStats
  runs: GptQualityRun[]
}

export type GptQualitySnapshot = {
  updated_at: string
  model: string
  interval_minutes: number
  config_enabled: boolean
  groups: GptQualityGroup[]
}

export type GptQualityResponse = {
  success: boolean
  message?: string
  data: GptQualitySnapshot
}
