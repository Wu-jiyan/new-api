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
//
// Mirrors the sanitized compact intelligence payload: every target keeps its
// upstream three-check sync, every pelican result stays available for the
// gallery and the frame viewer.

export type CheckTone = 'good' | 'warn' | 'bad' | 'neutral'

/** Tabs of the round report dialog. */
export type ReportTab = 'jev' | 'candy' | 'dubias'

export type JevCheck = {
  label?: string
  passed?: boolean | null
  score?: number | null
  threshold?: number
  judge_model?: string
  latency_ms?: number
  checked_at?: string
  summary?: string
}

/** One candy-logic question, as returned by the round detail endpoint. */
export type CandyQuestion = {
  intro?: string
  note?: string
  table?: Array<Array<string | number>>
}

export type CandyCheck = {
  label?: string
  passed?: boolean | null
  answer?: string
  expected?: string
  confidence?: number | null
  clarity?: string
  judge_model?: string
  latency_ms?: number
  checked_at?: string
  summary?: string
  question?: CandyQuestion | null
  reasoning?: string
}

export type DubiasCandidate = {
  model?: string
  display_name?: string
  family_name?: string
  score?: number | null
  probability?: number | null
}

export type DubiasDiagnostic = {
  index: number
  accepted?: boolean
  parsed_numbers?: number
  minimum_numbers?: number
  raw_out_of_range_count?: number
}

export type DubiasSample = {
  index: number
  header?: string
  preview?: string
  truncated?: boolean
}

export type DubiasSequence = {
  model_like?: boolean | null
  autocorrelation?: number | null
  small_step_share?: number | null
}

export type DubiasCheck = {
  label?: string
  passed?: boolean | null
  detected_model?: string
  prediction_id?: string
  expected_model?: string
  probability?: number | null
  min_prob?: number
  decision?: string
  family_name?: string
  used_outputs?: number
  built_at?: string
  evidence_reason?: string
  latency_ms?: number
  checked_at?: string
  summary?: string
  sequence?: DubiasSequence | null
  top_candidates?: DubiasCandidate[] | null
  diagnostics?: DubiasDiagnostic[] | null
  samples?: DubiasSample[] | null
}

/** One synchronized three-check round; `rounds` is ordered oldest first. */
export type QualityRound = {
  round_token?: string
  checked_at?: string
  tile_status?: string
  fail_count?: number
  jev?: JevCheck | null
  candy?: CandyCheck | null
  dubias?: DubiasCheck | null
}

export type GroupSync = {
  group_id?: number
  group_name?: string
  platform?: string
  synced?: boolean
  auto_schedule_active?: boolean
  status?: string
  last_checked_at?: string
  latest_round_token?: string
  jev?: JevCheck | null
  candy?: CandyCheck | null
  dubias?: DubiasCheck | null
  rounds?: QualityRound[]
}

export type TargetStats = {
  pelican_passed?: number
  pelican_total?: number
  pelican_avg_score?: number
  candy_passed?: number
  candy_total?: number
  candy_pending?: number
  iq_index?: number | null
  tier?: string
  grade?: string
  grade_label?: string
  running?: boolean
}

export type IntelligenceTarget = {
  id: string
  display_name?: string
  subtitle?: string
  family?: string
  platform?: string
  group_id?: number
  model?: string
  reasoning_effort?: string
  enabled?: boolean
  sort_order?: number
  stats?: TargetStats
  upstream_sync?: GroupSync | null
}

/** One generated pelican SVG (benchmark `pelican`). */
export type PelicanResult = {
  id: string
  target_id: string
  slot_key?: string
  slot_at?: string
  benchmark?: string
  model?: string
  status?: string
  ttft_ms?: number
  duration_ms?: number
  output_tokens?: number
  attempts?: number
  svg_hash?: string
  has_svg?: boolean
  has_thumb?: boolean
  judge_status?: string
  judge_score?: number | null
  judge_confidence?: number | null
  judge_scores?: Record<string, number> | null
  judge_defects?: string[]
  judge_reason?: string
  judge_model?: string
  judge_version?: string
  reviewed_at?: string
  thumb_url?: string
  artwork_url?: string
}

export type QualityConfig = {
  enabled?: boolean
  interval_minutes?: number
  retention_rounds?: number
  immediate_retries?: number
  retry_interval_seconds?: number
  hide_unpassed_pelican?: boolean
  judge_model?: string
  judge_display_name?: string
  judge_version?: string
}

export type UpstreamMeta = {
  target_model?: string
  reasoning_effort?: string
  jev_label?: string
  jev_enabled?: boolean
  jev_threshold?: number
  jev_interval_min?: number
  candy_enabled?: boolean
  candy_expected_answer?: string
  candy_interval_min?: number
  dubias_enabled?: boolean
  dubias_expected_model?: string
  dubias_min_prob?: number
  dubias_interval_min?: number
  synced_at?: string
}

export type CandyPreview = {
  id?: string
  category?: string
  title?: string
}

export type QualitySnapshot = {
  server_time?: string
  timezone?: string
  current_slot?: string
  next_run_at?: string | null
  running?: boolean
  is_admin?: boolean
  config?: QualityConfig | null
  pelican_prompt?: string
  candy_prompts?: Record<string, unknown> | null
  candy_proofs?: Record<string, unknown> | null
  next_candy_preview?: CandyPreview | null
  candy_question_count?: number
  upstream_meta?: UpstreamMeta | null
  targets?: IntelligenceTarget[]
  results?: PelicanResult[]
}

export type QualityResponse = {
  success: boolean
  message?: string
  data: QualitySnapshot
}

/** Full per-round detail (`/api/quality/gpt/round-detail`). */
export type RoundDetail = {
  round_token?: string
  group_id?: number
  group_name?: string
  platform?: string
  auto_schedule_active?: boolean
  target_model?: string
  reasoning_effort?: string
  checked_at?: string
  tile_status?: string
  fail_count?: number
  jev?: JevCheck | null
  candy?: CandyCheck | null
  dubias?: DubiasCheck | null
}

export type CandyBankQuestion = {
  id?: string
  category?: string
  title?: string
  answer?: string | number
  prompt?: string
  proof?: string
}

/** Reference question bank (`/api/quality/gpt/bank`). */
export type CandyBank = {
  pelican_prompt?: string
  candy_bank?: CandyBankQuestion[]
}
