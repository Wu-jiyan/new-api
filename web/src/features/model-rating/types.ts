export type RatingDimension = 'deepswe' | 'aa_intelligence'

/**
 * 单个维度的档位分档比例，数值是「从上往下累计」的百分比：EX 前 3% 表示
 * 名次百分比小于 3 的模型是 EX，SSS 10 表示随后的 3%–10% 是 SSS，依此类推。
 * 必须严格递增且最后一个小于 100，与后端 RatingPercentiles.Valid 一致。
 */
export interface RatingThresholds {
  ex: number
  sss: number
  ss: number
  s: number
  a: number
  b: number
  c: number
}

export interface ModelRatingItem {
  id: number
  model_name: string
  /** DeepSWE 维度：档位与分数（档位由分数在全榜的名次百分比推导后入库） */
  rating?: string
  rating_score?: number
  rating_source?: string
  /** Artificial Analysis 综合指数分数 */
  aa_intelligence_score?: number
  /** AA 维度的档位。后端只在读取时推导，列表接口当前不返回该字段。 */
  aa_intelligence_rating?: string
  aa_source?: string
}

export interface DeepSweSyncResult {
  updated: number
  unchanged: number
  skipped_manual: number
  unmatched: number
  updated_models: { model_name: string; rating: string; rating_score: number }[]
}

export interface AASyncResult {
  updated: number
  unchanged: number
  skipped_manual: number
  unmatched: number
  matched_count: Record<string, number>
  fetched_count: Record<string, number>
  updated_models: {
    model_name: string
    aa_intelligence_score: number
  }[]
  /** 同一轮里图片/视频 Elo 榜单的抓取结果；旧后端可能不返回。 */
  aa_elo?: {
    fetched_count: Record<string, number>
    failed?: Record<string, string>
    saved: boolean
    error?: string
  }
}

export interface AASyncStatus {
  last_sync_at: number
  last_sync_num: number
  api_key_set: boolean
  last_error: string
}

export interface ModelRatingListResult {
  data: ModelRatingItem[]
  total: number
  thresholds: Record<RatingDimension, RatingThresholds>
  deepswe: { last_sync_at: number; last_sync_num: number }
  aa: AASyncStatus
}

/** 同步结果在 DeepSWE 与 AA 两种响应之间归一化后的展示形状。 */
export interface SyncSummary {
  updated: number
  unchanged: number
  unmatched: number
  skippedManual: number
  models: { modelName: string; score: number }[]
}

/** 模型广场的默认排序与默认评分维度（运营侧站点配置）。 */
export interface ModelSquareDefaults {
  sort: string
  dimension: RatingDimension
}

/** 模型广场筛选侧栏的折叠显示配置（运营侧站点配置，字段名与后端 JSON 一致）。 */
export interface ModelSquareFilter {
  collapsible: boolean
  /** 每个筛选组默认显示的选项个数（不是视觉行数）。 */
  visible_options: number
}
