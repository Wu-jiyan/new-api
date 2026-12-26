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
import type { PricingModel } from '../types'

/**
 * 评分维度。DeepSWE 是独立榜单的编码维度，AA Intelligence 是 0–100 的综合指数，
 * 六个 AA Elo 则是图片/视频 Arena 的独立小分榜。Elo 只适合在同一榜内比较，
 * 不能与 Intelligence 或别的 Elo 榜混排，所以维度按模型类型分组使用。
 */
export const SCORE_DIMENSIONS = [
  'deepswe',
  'aa_intelligence',
  'aa_image_text_to_image',
  'aa_image_editing',
  'aa_video_text_to_video',
  'aa_video_text_to_video_audio',
  'aa_video_image_to_video',
  'aa_video_image_to_video_audio',
] as const

export type ScoreDimension = (typeof SCORE_DIMENSIONS)[number]

export const DEFAULT_SCORE_DIMENSION: ScoreDimension = 'deepswe'

/** AA Elo 的六个榜；图片两个、视频四个，互不合成一个分数。 */
export const AA_IMAGE_ELO_DIMENSIONS = [
  'aa_image_text_to_image',
  'aa_image_editing',
] as const satisfies readonly ScoreDimension[]
export const AA_VIDEO_ELO_DIMENSIONS = [
  'aa_video_text_to_video',
  'aa_video_text_to_video_audio',
  'aa_video_image_to_video',
  'aa_video_image_to_video_audio',
] as const satisfies readonly ScoreDimension[]
export const AA_ELO_DIMENSIONS: readonly ScoreDimension[] = [
  ...AA_IMAGE_ELO_DIMENSIONS,
  ...AA_VIDEO_ELO_DIMENSIONS,
]
export const AA_DIMENSIONS: readonly ScoreDimension[] = [
  'aa_intelligence',
  ...AA_ELO_DIMENSIONS,
]

const TEXT_SCORE_DIMENSIONS: readonly ScoreDimension[] = [
  'deepswe',
  'aa_intelligence',
]

/** 当前类型页签允许出现的评分维度。其他/全部不展示 Elo，避免和文本分混排。 */
export function getScoreDimensionsForKind(
  kind: string | undefined
): readonly ScoreDimension[] {
  if (kind === 'image') return AA_IMAGE_ELO_DIMENSIONS
  if (kind === 'video') return AA_VIDEO_ELO_DIMENSIONS
  if (kind === 'other') return []
  return TEXT_SCORE_DIMENSIONS
}

export function isEloDimension(dimension: ScoreDimension): boolean {
  return (AA_ELO_DIMENSIONS as readonly string[]).includes(dimension)
}

/** 一个维度所属的展示组：Elo 必须在同一榜组内显示与比较。 */
export function scoreDimensionsForDisplay(
  dimension: ScoreDimension
): readonly ScoreDimension[] {
  if ((AA_IMAGE_ELO_DIMENSIONS as readonly string[]).includes(dimension)) {
    return AA_IMAGE_ELO_DIMENSIONS
  }
  if ((AA_VIDEO_ELO_DIMENSIONS as readonly string[]).includes(dimension)) {
    return AA_VIDEO_ELO_DIMENSIONS
  }
  return TEXT_SCORE_DIMENSIONS
}

/** 只有 0–100 的文本维度才有百分比档位；Elo 不伪造字母分档。 */
export function hasScoreTier(dimension: ScoreDimension): boolean {
  return !isEloDimension(dimension)
}

/** 只有文本两个维度目前允许在缺分时接续另一维度。Elo 不跨榜回退。 */
export function supportsScoreFallback(dimension: ScoreDimension): boolean {
  return !isEloDimension(dimension)
}

/** 给定类型页签下实际生效的评分维度：URL 选择 → 服务端默认 → 该页签首选。 */
export function resolveScoreDimension(
  dimensions: readonly ScoreDimension[],
  requested: unknown,
  configured: ScoreDimension
): ScoreDimension {
  if (dimensions.length === 0) return configured
  if (isScoreDimension(requested) && dimensions.includes(requested)) {
    return requested
  }
  return dimensions.includes(configured) ? configured : dimensions[0]
}

export function isScoreDimension(value: unknown): value is ScoreDimension {
  return (
    typeof value === 'string' &&
    (SCORE_DIMENSIONS as readonly string[]).includes(value)
  )
}

/** 该维度的分数；未评分返回 0。 */
export function scoreForDimension(
  model: PricingModel,
  dimension: ScoreDimension
): number {
  if (dimension === 'deepswe') return model.rating_score ?? 0
  if (dimension === 'aa_intelligence') return model.aa_intelligence_score ?? 0
  return model.aa_elo_scores?.[dimension]?.elo ?? 0
}

/** 该维度的稀有度档位；未评分返回空字符串。 */
export function tierForDimension(
  model: PricingModel,
  dimension: ScoreDimension
): string {
  if (dimension === 'deepswe') return model.rating ?? ''
  if (dimension === 'aa_intelligence') return model.aa_intelligence_rating ?? ''
  return ''
}

/**
 * 文本的另一评分维度：两个榜单覆盖的模型不同，排序时用它接续缺分模型。
 * Elo 的每个榜都是独立题池，不跨榜接续，因此返回自身。
 */
export function fallbackScoreDimension(
  dimension: ScoreDimension
): ScoreDimension {
  if (dimension === 'deepswe') return 'aa_intelligence'
  return dimension === 'aa_intelligence' ? 'deepswe' : dimension
}
