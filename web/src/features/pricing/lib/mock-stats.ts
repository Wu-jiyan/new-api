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

export type LatencyTimePoint = {
  timestamp: string
  group: string
  ttft_ms: number
}

export type UptimeDayPoint = {
  date: string
  uptime_pct: number
  incidents: number
  outage_minutes: number
}

export type SupportedParameter = {
  name: string
  type:
    | 'number'
    | 'integer'
    | 'boolean'
    | 'string'
    | 'object'
    | 'array'
    | 'enum'
  defaultValue?: string | number | boolean
  range?: string
  enumValues?: string[]
  descriptionKey: string
  required?: boolean
}

function modelParameter(): SupportedParameter {
  return {
    name: 'model',
    type: 'string',
    required: true,
    descriptionKey: 'Model ID to call',
  }
}

const COMMON_CHAT_PARAMS: SupportedParameter[] = [
  {
    name: 'temperature',
    type: 'number',
    defaultValue: 1,
    range: '0 ~ 2',
    descriptionKey: 'Sampling temperature; lower is more deterministic',
  },
  {
    name: 'top_p',
    type: 'number',
    defaultValue: 1,
    range: '0 ~ 1',
    descriptionKey: 'Nucleus sampling probability mass',
  },
  {
    name: 'max_tokens',
    type: 'integer',
    range: '>= 1',
    descriptionKey: 'Maximum number of tokens in the response',
  },
  {
    name: 'frequency_penalty',
    type: 'number',
    defaultValue: 0,
    range: '-2 ~ 2',
    descriptionKey: 'Penalises repetition of frequent tokens',
  },
  {
    name: 'presence_penalty',
    type: 'number',
    defaultValue: 0,
    range: '-2 ~ 2',
    descriptionKey: 'Encourages introducing new topics',
  },
  {
    name: 'stop',
    type: 'array',
    descriptionKey: 'Up to 4 strings that stop generation',
  },
  {
    name: 'seed',
    type: 'integer',
    descriptionKey: 'Deterministic sampling seed (best-effort)',
  },
  {
    name: 'n',
    type: 'integer',
    defaultValue: 1,
    range: '>= 1',
    descriptionKey: 'Number of completions to generate',
  },
  {
    name: 'stream',
    type: 'boolean',
    defaultValue: false,
    descriptionKey: 'Stream tokens via Server-Sent Events',
  },
  {
    name: 'response_format',
    type: 'object',
    descriptionKey: 'Force JSON object or schema-conforming output',
  },
  {
    name: 'tools',
    type: 'array',
    descriptionKey: 'Tool / function declarations the model may call',
  },
  {
    name: 'tool_choice',
    type: 'string',
    enumValues: ['auto', 'none', 'required'],
    descriptionKey: 'Tool-choice policy or specific tool name',
  },
  {
    name: 'logprobs',
    type: 'boolean',
    defaultValue: false,
    descriptionKey: 'Return per-token log probabilities',
  },
  {
    name: 'top_logprobs',
    type: 'integer',
    range: '0 ~ 20',
    descriptionKey: 'Number of top log probabilities returned per token',
  },
  {
    name: 'logit_bias',
    type: 'object',
    descriptionKey: 'Per-token logit bias map',
  },
  {
    name: 'user',
    type: 'string',
    descriptionKey: 'End-user identifier for abuse monitoring',
  },
]

const REASONING_PARAMS: SupportedParameter[] = [
  {
    name: 'reasoning_effort',
    type: 'enum',
    enumValues: ['low', 'medium', 'high'],
    defaultValue: 'medium',
    descriptionKey: 'Controls how much the model thinks before answering',
  },
  {
    name: 'max_completion_tokens',
    type: 'integer',
    range: '>= 1',
    descriptionKey: 'Maximum tokens including hidden reasoning tokens',
  },
  {
    name: 'stop',
    type: 'array',
    descriptionKey: 'Up to 4 strings that stop generation',
  },
  {
    name: 'seed',
    type: 'integer',
    descriptionKey: 'Deterministic sampling seed (best-effort)',
  },
  {
    name: 'stream',
    type: 'boolean',
    defaultValue: false,
    descriptionKey: 'Stream tokens via Server-Sent Events',
  },
  {
    name: 'response_format',
    type: 'object',
    descriptionKey: 'Force JSON object or schema-conforming output',
  },
  {
    name: 'tools',
    type: 'array',
    descriptionKey: 'Tool / function declarations the model may call',
  },
  {
    name: 'tool_choice',
    type: 'string',
    enumValues: ['auto', 'none', 'required'],
    descriptionKey: 'Tool-choice policy or specific tool name',
  },
  {
    name: 'user',
    type: 'string',
    descriptionKey: 'End-user identifier for abuse monitoring',
  },
]

const ANTHROPIC_PARAMS: SupportedParameter[] = [
  modelParameter(),
  {
    name: 'max_tokens',
    type: 'integer',
    required: true,
    range: '>= 1',
    descriptionKey: 'Maximum number of tokens in the response',
  },
  {
    name: 'messages',
    type: 'array',
    required: true,
    descriptionKey: 'Conversation messages',
  },
  {
    name: 'system',
    type: 'string',
    descriptionKey: 'System prompt placed at the top level',
  },
  {
    name: 'temperature',
    type: 'number',
    range: '0 ~ 1',
    descriptionKey: 'Sampling temperature; lower is more deterministic',
  },
  {
    name: 'top_p',
    type: 'number',
    range: '0 ~ 1',
    descriptionKey: 'Nucleus sampling probability mass',
  },
  {
    name: 'top_k',
    type: 'integer',
    range: '>= 0',
    descriptionKey: 'Sample only from the K most likely tokens',
  },
  {
    name: 'stop_sequences',
    type: 'array',
    descriptionKey: 'Custom sequences that stop generation',
  },
  {
    name: 'stream',
    type: 'boolean',
    defaultValue: false,
    descriptionKey: 'Stream tokens via Server-Sent Events',
  },
  {
    name: 'tools',
    type: 'array',
    descriptionKey: 'Tool / function declarations the model may call',
  },
  {
    name: 'tool_choice',
    type: 'object',
    descriptionKey: 'Tool-choice policy or specific tool name',
  },
]

const GEMINI_PARAMS: SupportedParameter[] = [
  {
    name: 'contents',
    type: 'array',
    required: true,
    descriptionKey: 'Conversation contents with role and parts',
  },
  {
    name: 'systemInstruction',
    type: 'object',
    descriptionKey: 'System instructions for the model',
  },
  {
    name: 'generationConfig',
    type: 'object',
    descriptionKey:
      'Generation configuration such as temperature and maxOutputTokens',
  },
  {
    name: 'tools',
    type: 'array',
    descriptionKey: 'Tool / function declarations the model may call',
  },
  {
    name: 'toolConfig',
    type: 'object',
    descriptionKey: 'Tool configuration for function calling',
  },
  {
    name: 'safetySettings',
    type: 'array',
    descriptionKey: 'Safety settings applied to the request',
  },
]

const OPENAI_RESPONSES_PARAMS: SupportedParameter[] = [
  modelParameter(),
  {
    name: 'input',
    type: 'string',
    required: true,
    descriptionKey: 'Input text or items to respond to',
  },
  {
    name: 'instructions',
    type: 'string',
    descriptionKey: 'System instructions for the response',
  },
  {
    name: 'max_output_tokens',
    type: 'integer',
    range: '>= 1',
    descriptionKey: 'Maximum tokens including hidden reasoning tokens',
  },
  {
    name: 'stream',
    type: 'boolean',
    defaultValue: false,
    descriptionKey: 'Stream tokens via Server-Sent Events',
  },
  {
    name: 'tools',
    type: 'array',
    descriptionKey: 'Tool / function declarations the model may call',
  },
  {
    name: 'tool_choice',
    type: 'string',
    enumValues: ['auto', 'none', 'required'],
    descriptionKey: 'Tool-choice policy or specific tool name',
  },
  {
    name: 'reasoning',
    type: 'object',
    descriptionKey: 'Reasoning configuration',
  },
]

const EMBEDDING_PARAMS: SupportedParameter[] = [
  modelParameter(),
  {
    name: 'input',
    type: 'string',
    required: true,
    descriptionKey: 'Text or array of texts to embed',
  },
  {
    name: 'dimensions',
    type: 'integer',
    range: '>= 1',
    descriptionKey: 'Truncate embeddings to this many dimensions',
  },
  {
    name: 'encoding_format',
    type: 'enum',
    enumValues: ['float', 'base64'],
    defaultValue: 'float',
    descriptionKey: 'Wire encoding for the embedding vectors',
  },
  {
    name: 'user',
    type: 'string',
    descriptionKey: 'End-user identifier for abuse monitoring',
  },
]

const RERANK_PARAMS: SupportedParameter[] = [
  modelParameter(),
  {
    name: 'query',
    type: 'string',
    required: true,
    descriptionKey: 'Query text used for reranking',
  },
  {
    name: 'documents',
    type: 'array',
    required: true,
    descriptionKey: 'Candidate documents to rank',
  },
  {
    name: 'top_n',
    type: 'integer',
    range: '>= 1',
    descriptionKey: 'Number of top-ranked results to return',
  },
  {
    name: 'return_documents',
    type: 'boolean',
    descriptionKey: 'Whether to include the original documents in the results',
  },
]

const TOOL_SEARCH_PARAMS: SupportedParameter[] = [
  {
    name: 'query',
    type: 'string',
    descriptionKey: 'Search query text',
  },
  {
    name: 'count',
    type: 'integer',
    defaultValue: 10,
    range: '1 ~ 50',
    descriptionKey: 'Number of search results to return',
  },
  {
    name: 'type',
    type: 'enum',
    enumValues: ['text', 'text_to_image', 'image_to_image'],
    defaultValue: 'text',
    descriptionKey: 'Search type',
  },
]

const TOOL_FETCH_PARAMS: SupportedParameter[] = [
  {
    name: 'url',
    type: 'string',
    required: true,
    descriptionKey: 'HTTP or HTTPS URL of the page to fetch',
  },
]

function usesReasoningParameters(model: PricingModel): boolean {
  return /o1|o3|o4|reasoning|thinking|deepseek-r/i.test(model.model_name)
}

/**
 * Build the request-parameter table for the selected endpoint. Endpoints that
 * have no documented request shape return an empty table rather than a
 * misleading chat parameter list.
 */
export function buildSupportedParameters(
  model: PricingModel,
  endpointType?: string
): SupportedParameter[] {
  const type = endpointType ?? model.supported_endpoint_types?.[0] ?? 'openai'
  switch (type) {
    case 'anthropic':
      return ANTHROPIC_PARAMS
    case 'gemini':
      return GEMINI_PARAMS
    case 'openai-response':
      return OPENAI_RESPONSES_PARAMS
    case 'embeddings':
      return EMBEDDING_PARAMS
    case 'jina-rerank':
      return RERANK_PARAMS
    case 'deepseek-tools-search':
      return TOOL_SEARCH_PARAMS
    case 'deepseek-tools-fetch':
      return TOOL_FETCH_PARAMS
    case 'openai':
      return usesReasoningParameters(model)
        ? REASONING_PARAMS
        : COMMON_CHAT_PARAMS
    default:
      return []
  }
}

/** Aggregate uptime over the most recent 30 days. */
export function aggregateUptime(points: UptimeDayPoint[]): {
  uptime_pct: number
  incidents: number
  outage_minutes: number
} {
  if (points.length === 0) {
    return { uptime_pct: 0, incidents: 0, outage_minutes: 0 }
  }
  const incidents = points.reduce((s, p) => s + p.incidents, 0)
  const outageMinutes = points.reduce((s, p) => s + p.outage_minutes, 0)
  const totalMinutes = points.length * 1_440
  const uptimePct = ((totalMinutes - outageMinutes) / totalMinutes) * 100
  return {
    incidents,
    outage_minutes: outageMinutes,
    uptime_pct: Math.round(uptimePct * 1000) / 1000,
  }
}
