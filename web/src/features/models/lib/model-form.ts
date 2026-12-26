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
import { z } from 'zod'

import {
  CATALOG_MODALITIES,
  type CatalogModality,
} from '@/lib/catalog-modalities'

import type { Model, OriginalPriceCurrency } from '../types'
import { parseModelTags as parseTagsFromUtils } from './model-utils'

// ============================================================================
// Model Form Schema
// ============================================================================

/**
 * Model form validation schema
 */
export const modelFormSchema = z.object({
  id: z.number().optional(),
  model_name: z.string().min(1, 'Model name is required'),
  variant_of: z.string().default(''),
  description: z.string().default(''),
  icon: z.string().default(''),
  tags: z.array(z.string()).default([]),
  vendor_id: z.number(),
  endpoints: z.string().default(''),
  context_length: z.number().int().min(0).default(0),
  max_input_tokens: z.number().int().min(0).default(0),
  max_output_tokens: z.number().int().min(0).default(0),
  input_modalities: z.array(z.enum(CATALOG_MODALITIES)).default([]),
  output_modalities: z.array(z.enum(CATALOG_MODALITIES)).default([]),
  original_price_currency: z.enum(['', 'USD', 'CNY']).default(''),
  original_price_input: z.number().finite().min(0).default(0),
  original_price_output: z.number().finite().min(0).default(0),
  original_price_cache: z.number().finite().min(0).default(0),
  original_price_cache_write: z.number().finite().min(0).default(0),
  original_price_request: z.number().finite().min(0).default(0),
  original_price_expr: z.string().default(''),
  original_price_input_off_peak: z.number().finite().min(0).default(0),
  original_price_output_off_peak: z.number().finite().min(0).default(0),
  original_price_cache_off_peak: z.number().finite().min(0).default(0),
  name_rule: z.number().min(0).max(3).default(0),
  status: z.boolean().default(true),
  sync_official: z.boolean().default(true),
  enable_groups: z.array(z.string()).default([]),
  quota_types: z.array(z.number()).default([]),
})

export type ModelFormValues = z.infer<typeof modelFormSchema>

export const MODEL_FORM_DEFAULT_VALUES: ModelFormValues = {
  model_name: '',
  variant_of: '',
  description: '',
  icon: '',
  tags: [],
  vendor_id: 0,
  endpoints: '',
  context_length: 0,
  max_input_tokens: 0,
  max_output_tokens: 0,
  input_modalities: [],
  output_modalities: [],
  original_price_currency: '',
  original_price_input: 0,
  original_price_output: 0,
  original_price_cache: 0,
  original_price_cache_write: 0,
  original_price_request: 0,
  original_price_expr: '',
  original_price_input_off_peak: 0,
  original_price_output_off_peak: 0,
  original_price_cache_off_peak: 0,
  name_rule: 0,
  status: true,
  sync_official: true,
  enable_groups: [],
  quota_types: [],
}

// ============================================================================
// Vendor Form Schema
// ============================================================================

/**
 * Vendor form validation schema
 */
export const vendorFormSchema = z.object({
  id: z.number().optional(),
  name: z.string().min(1, 'Vendor name is required'),
  description: z.string().default(''),
  icon: z.string().default(''),
  status: z.number().default(1),
})

export type VendorFormValues = z.infer<typeof vendorFormSchema>

// ============================================================================
// Form Data Transformation
// ============================================================================

/**
 * Transform model to form default values
 */
export function transformModelToFormDefaults(model: Model): ModelFormValues {
  return {
    id: model.id,
    model_name: model.model_name,
    variant_of: model.variant_of || '',
    description: model.description || '',
    icon: model.icon || '',
    tags: parseTagsFromUtils(model.tags),
    vendor_id: model.vendor_id ?? 0,
    endpoints: model.endpoints || '',
    context_length: model.context_length || 0,
    max_input_tokens: model.max_input_tokens || 0,
    max_output_tokens: model.max_output_tokens || 0,
    input_modalities: parseModelModalities(model.input_modalities),
    output_modalities: parseModelModalities(model.output_modalities),
    original_price_currency: parseOriginalPriceCurrency(
      model.original_price_currency
    ),
    original_price_input: parseOriginalPriceAmount(model.original_price_input),
    original_price_output: parseOriginalPriceAmount(
      model.original_price_output
    ),
    original_price_cache: parseOriginalPriceAmount(model.original_price_cache),
    original_price_cache_write: parseOriginalPriceAmount(
      model.original_price_cache_write
    ),
    original_price_request: parseOriginalPriceAmount(
      model.original_price_request
    ),
    original_price_expr: model.original_price_expr || '',
    original_price_input_off_peak: parseOriginalPriceAmount(
      model.original_price_input_off_peak
    ),
    original_price_output_off_peak: parseOriginalPriceAmount(
      model.original_price_output_off_peak
    ),
    original_price_cache_off_peak: parseOriginalPriceAmount(
      model.original_price_cache_off_peak
    ),
    name_rule: model.name_rule || 0,
    status: model.status === 1,
    sync_official: model.sync_official === 1,
    enable_groups: model.enable_groups || [],
    quota_types: model.quota_types || [],
  }
}

/**
 * Transform form data to model create/update payload
 */
export function transformFormDataToModelPayload(
  formData: ModelFormValues
): Partial<Model> {
  return {
    id: formData.id,
    model_name: formData.model_name,
    variant_of: formData.variant_of || '',
    description: formData.description || '',
    icon: formData.icon || '',
    tags: formatTagsArray(formData.tags),
    vendor_id: formData.vendor_id,
    endpoints: formData.endpoints || '',
    context_length: formData.context_length,
    max_input_tokens: formData.max_input_tokens,
    max_output_tokens: formData.max_output_tokens,
    input_modalities: formatModelModalities(formData.input_modalities),
    output_modalities: formatModelModalities(formData.output_modalities),
    original_price_currency: formData.original_price_currency,
    original_price_input: formData.original_price_input,
    original_price_output: formData.original_price_output,
    original_price_cache: formData.original_price_cache,
    original_price_cache_write: formData.original_price_cache_write,
    original_price_request: formData.original_price_request,
    original_price_expr: formData.original_price_expr.trim(),
    original_price_input_off_peak: formData.original_price_input_off_peak,
    original_price_output_off_peak: formData.original_price_output_off_peak,
    original_price_cache_off_peak: formData.original_price_cache_off_peak,
    name_rule: formData.name_rule,
    status: formData.status ? 1 : 0,
    sync_official: formData.sync_official ? 1 : 0,
    enable_groups: formData.enable_groups,
    quota_types: formData.quota_types,
  }
}

// ============================================================================
// Parsing and Formatting Helpers
// ============================================================================

/**
 * Modalities travel as a JSON array string over the API, the same way `tags`
 * travels as a comma-separated string. The form works on arrays; conversion
 * lives here so the drawer never sees the wire shape. Unknown entries are
 * dropped rather than rendered, because the backend only accepts this closed
 * set and the pricing UI would otherwise print the raw value.
 */
export function parseModelModalities(raw?: string): CatalogModality[] {
  if (!raw) return []
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter((value): value is CatalogModality =>
      CATALOG_MODALITIES.includes(value as CatalogModality)
    )
  } catch {
    return []
  }
}

export function formatModelModalities(values: CatalogModality[]): string {
  return values.length > 0 ? JSON.stringify(values) : ''
}

/**
 * `0` is the documented "not configured" amount for the original price
 * baseline, so a missing value must not be read through `||`: that would turn a
 * configured `0` into a fallback as well.
 */
function parseOriginalPriceAmount(value?: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

/**
 * The backend also stores the original price currency as free-form text, so an
 * unknown value is dropped instead of being rendered into the currency control.
 */
function parseOriginalPriceCurrency(value?: string): OriginalPriceCurrency {
  return value === 'USD' || value === 'CNY' ? value : ''
}

/**
 * Format tags array to string
 */
export function formatTagsArray(tags: string[]): string {
  return tags.filter(Boolean).join(',')
}

/**
 * Validate JSON string
 */
export function validateJSON(value: string): boolean {
  if (!value || value.trim() === '') return true

  try {
    JSON.parse(value)
    return true
  } catch {
    return false
  }
}

/**
 * Validate endpoints JSON
 */
export function validateEndpoints(endpoints: string): boolean {
  return validateJSON(endpoints)
}
