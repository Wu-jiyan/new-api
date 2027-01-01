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
// Pricing Types
// ----------------------------------------------------------------------------

import type { GroupMeta } from '@/lib/group-accent'

import type { ScoreDimension } from './lib/scores'

export type { GroupMeta }

export type PricingVendor = {
  id: number
  name: string
  icon?: string
  description?: string
}

/** Currency the operator configured for a model's official price. */
export type OriginalPriceCurrency = 'USD' | 'CNY'

/**
 * The model's official (list) price as configured by the operator.
 *
 * Token amounts are per 1M tokens, `request` is per request, and every field is
 * in `currency`. Fields the operator did not configure are omitted, so the UI
 * can skip those price types instead of inventing a number.
 */
/** Official price of the off-peak bracket of a time-of-use model. */
export type OriginalPriceOffPeak = {
  input?: number
  output?: number
  cache_read?: number
}

export type OriginalPrice = {
  currency: OriginalPriceCurrency
  input?: number
  output?: number
  cache_read?: number
  cache_write?: number
  request?: number
  /**
   * Billing-expression official price in `currency`. Present when the
   * operator configured one; it takes precedence over the fixed fields.
   */
  expr?: string
  /**
   * Time-of-use models (DeepSeek peak/off-peak) publish a second official price
   * for the off-peak bracket. Present only when the operator configured it.
   */
  off_peak?: OriginalPriceOffPeak
}

/**
 * Site-wide original-price settings.
 *
 * `usd_cny_rate` is the real market rate from the hourly sync (CNY per USD) and
 * is 0 while the sync has produced no usable value.
 */
export type OriginalPriceSettings = {
  enabled: boolean
  show_by_default: boolean
  usd_cny_rate: number
  rate_updated_at?: number
  rate_source?: string
}

export type BillingUsageUnit = 'second' | 'count' | 'token' | 'credit'

export type BillingUsageFieldSchema = {
  type?: 'number' | 'boolean'
  unit?: BillingUsageUnit
  maxSeconds?: number
  unitLabel?: string | Record<string, string>
  enum?: string[]
  enumLabels?: Record<string, string | Record<string, string>>
  description?: string | Record<string, string>
}

export type BillingUsageSchema = Record<string, BillingUsageFieldSchema>

export type BillingUsageExample = {
  label: string
  facts: Record<string, string | number>
}

export type BillingPluginVariant = {
  enable_groups?: string[]
  plugin_key: string
  plugin_name: string
  icon?: string
  billing_expr: string
  billing_mode?: 'ratio' | 'tiered_expr'
  billing_usage_schema: BillingUsageSchema
  billing_usage_examples?: BillingUsageExample[]
}

export type PricingModel = {
  billing_plugin_variants?: BillingPluginVariant[]
  billing_plugin_usage_schemas?: Record<string, BillingUsageSchema>
  // Requests outside the plugin variants still pay the model-level price.
  ordinary_pricing?: boolean
  ordinary_pricing_groups?: string[]
  price_unavailable?: boolean
  id: number
  model_name: string
  description?: string
  icon?: string
  vendor_id?: number
  vendor_name?: string
  vendor_icon?: string
  vendor_description?: string
  quota_type: number
  model_ratio: number
  completion_ratio: number
  model_price?: number
  cache_ratio?: number | null
  create_cache_ratio?: number | null
  image_ratio?: number | null
  audio_ratio?: number | null
  audio_completion_ratio?: number | null
  enable_groups: string[]
  tags?: string
  supported_endpoint_types?: string[]
  key?: string
  group_ratio?: Record<string, number>
  /**
   * Cheapest group ratio among the model's Auto Group Chain groups, computed from
   * the pricing payload. Undefined when the chain is unconfigured or the model is
   * only offered outside it, in which case the display falls back to every group.
   */
  auto_chain_ratio?: number
  /** Cheapest flat per-request price among the model's Auto Group Chain groups. */
  auto_chain_forced_price?: number
  /** Operator-configured official price; omitted when the model has none. */
  original_price?: OriginalPrice
  /** Billing mode (e.g. "tiered_expr") used to flag dynamic pricing */
  billing_mode?: string
  /** Raw expression describing dynamic / tiered billing */
  billing_expr?: string
  /** Task-plugin usage facts and their billing units. */
  billing_usage_schema?: BillingUsageSchema
  /** Display-only labeled usage vectors for pricing examples. */
  billing_usage_examples?: BillingUsageExample[]
  /** Pricing version returned by backend, useful for cache busting */
  pricing_version?: string
  /** Model grade D / C / B / A / S / SS / SSS / EX (from the DeepSWE ranking) */
  rating?: string
  /** DeepSWE pass@1 score */
  rating_score?: number
  /** Artificial Analysis Intelligence Index */
  aa_intelligence_score?: number
  /** Grade for the AA dimension, derived server-side from that dimension's cutoffs */
  aa_intelligence_rating?: string
  /** Score origin: artificialanalysis / manual */
  aa_source?: string
  /** Name of the main model this record is a variant of (empty = independent). */
  variant_of?: string
  /**
   * AA 图片/视频 Arena 的 Elo，按榜分开存。它不是 0–100 的 Intelligence，
   * 不能和 aa_intelligence_score 或别的榜混算。
   */
  aa_elo_scores?: Record<
    string,
    { elo: number; ci_95?: number; rating?: string }
  >
  /**
   * Optional model metadata fields reserved for backend-provided catalog data.
   * Keep them data-driven; do not synthesize display values on the client.
   */
  context_length?: number
  max_input_tokens?: number
  max_output_tokens?: number
  knowledge_cutoff?: string
  release_date?: string
  parameter_count?: string
  input_modalities?: Modality[]
  output_modalities?: Modality[]
  capabilities?: ModelCapability[]
}

/** Input/output modalities supported by a model. */
export type Modality = 'text' | 'image' | 'audio' | 'video' | 'file'

/** Functional capabilities a model exposes. */
export type ModelCapability =
  | 'function_calling'
  | 'streaming'
  | 'vision'
  | 'json_mode'
  | 'structured_output'
  | 'reasoning'
  | 'tools'
  | 'system_prompt'
  | 'web_search'
  | 'code_interpreter'
  | 'caching'
  | 'embeddings'

/** Model names in each server-ordered sort; unlisted models follow by name. */
export type ModelOrder = Record<'recommended' | 'requests' | 'tokens', string[]>

export type PricingData = {
  success: boolean
  message?: string
  data: PricingModel[]
  vendors: PricingVendor[]
  group_ratio: Record<string, number>
  /** Groups whose every request costs one flat USD price, ignoring model pricing */
  group_forced_price?: Record<string, number>
  /** Group name → administrator-written description, as the pricing API returns it */
  usable_group: Record<string, string>
  /** Presentation metadata of each billing group, keyed by group name */
  group_meta?: Record<string, GroupMeta>
  /** Named vendor bundles the console may offer as one expandable entry */
  vendor_collections?: Record<string, string[]>
  /** Vendor name → Lobe icon name */
  vendor_icons?: Record<string, string>
  /** Vendors each billing group serves, used to classify groups by provider */
  group_vendors?: Record<string, string[]>
  supported_endpoint: Record<string, string>
  auto_groups: string[]
  /**
   * Operator-configured Auto Group Chain, unfiltered by the viewer's permissions.
   * The model square scopes its default price and model-level success rate to it.
   */
  auto_group_chain?: string[]
  /** Operator-configured initial sort and score dimension for the model square */
  defaults?: {
    sort?: string
    dimension?: ScoreDimension
  }
  /** Operator-configured collapsing of long filter lists in the model square */
  filter_defaults?: {
    collapsible?: boolean
    /** 每个筛选组默认显示的选项个数；0 或缺失表示不折叠。 */
    visible_options?: number
  }
  /** Site-wide original price / discount display settings */
  original_price_settings?: OriginalPriceSettings
  /** Server-side recommended order and the usage-ranking order */
  model_order?: ModelOrder
}

export type TokenUnit = 'M' | 'K'
export type PriceType =
  | 'input'
  | 'output'
  | 'cache'
  | 'create_cache'
  | 'image'
  | 'audio_input'
  | 'audio_output'
export type QuotaType = 0 | 1 // 0: token-based, 1: per-request
