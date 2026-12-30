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
// ---------------------------------------------------------------------------
// Model API-tab metadata and code samples
// ---------------------------------------------------------------------------
//
// The API tab of the model-detail drawer documents how to call the selected
// model. Image and video models follow dedicated gateway routes (see
// docs.25y.si: api/image/generations and api/video/*), so they need their own
// endpoint defaults, request samples and supported-parameter tables instead of
// the generic chat-completions example.
//
// Everything here is derived from the model metadata returned by
// `/api/pricing` (`description`, `billing_usage_schema`, `billing_expr`,
// `supported_endpoint_types`) plus the operator endpoint map. Only model-name
// switches for the normalized gateway models (Gemini Omni, Vids Omni, the
// families called out in the docs) are explicit.

import type { PricingModel } from '../types'
import { buildSupportedParameters, type SupportedParameter } from './mock-stats'
import { replaceModelInPath } from './model-helpers'

export type ApiSampleLanguage = 'curl' | 'python' | 'typescript' | 'javascript'

export type ApiModality = 'image' | 'video' | 'text'

export type ApiEndpoint = {
  type: string
  path: string
  method: string
}

export type ApiSampleContext = {
  baseUrl: string
  apiKeyEnv: string
  modelName: string
  endpointPath: string
}

type EndpointMap = Record<string, { path?: string; method?: string }>

// Canonical routes for dedicated endpoints. The pricing endpoint map is
// authoritative when it has an entry; these defaults keep the API tab usable
// when an older payload omits one of these routes.
const CANONICAL_ENDPOINTS: Record<string, { path: string; method: string }> = {
  'image-generation': { path: '/v1/images/generations', method: 'POST' },
  'openai-video': { path: '/v1/videos', method: 'POST' },
  'deepseek-tools-search': { path: '/v1/tools/search', method: 'POST' },
  'deepseek-tools-fetch': { path: '/v1/tools/fetch', method: 'POST' },
}

// Models whose resolution (or `size` alias) must be sent explicitly.
// Source: docs.25y.si/guide/video-tasks, the "17 models requiring an explicit
// resolution" list (3 original Seedance -mc models + 14 partner models).
// Checked against /api/pricing on 2026-12-28.
const EXPLICIT_RESOLUTION_MODELS = new Set([
  'doubao-seedance-2-6-flash-mc',
  'doubao-seedance-2-6-mc',
  'doubao-seedance-2-0-mc',
  'grok-imagine-video-1.5-pro-fb',
  'minimax-h3-wb',
  'happywan-mc',
  'kling-4.5-ts',
  'doubao-seedance-2-0-fast-mc',
  'doubao-seedance-2-0-fast-ts',
  'doubao-seedance-2-0-mini-sx',
  'doubao-seedance-2-0-sx',
  'doubao-seedance-2-5-flash-sx',
  'doubao-seedance-2-5-flash-ts',
  'doubao-seedance-2-5-mc',
  'doubao-seedance-2-5-mt',
  'doubao-seedance-2-5-sx',
  'wan3.0-video-ts',
])

const IMAGE_PROMPT = 'A serene koi pond at sunset, ukiyo-e style.'
const EXTEND_VIDEO_PROMPT =
  'Continue the shot: the mist clears as sunlight reaches the lake.'
const VIDEO_PROMPT = 'A serene koi pond at sunset, camera slowly pushing in.'

const GEMINI_IMAGE_TIERS = ['1K', '2K', '4K', '8K'] as const

const DEEPSEEK_DEDICATED_MODEL = /^deepseek-(?:ocr|asr|tts)(?:$|[-_.])/i

/**
 * DeepSeek OCR / ASR / TTS are standalone DeepSeek application APIs. The
 * gateway does not expose their dedicated routes, so the API tab must not
 * present a chat sample or chat parameter table for them.
 */
export function isDeepSeekDedicatedModel(model: PricingModel): boolean {
  return DEEPSEEK_DEDICATED_MODEL.test(model.model_name ?? '')
}

function isVideoEndpoint(endpoint: { type: string; path: string }): boolean {
  return (
    endpoint.type === 'openai-video' ||
    endpoint.type.includes('video') ||
    /\/videos(?:\/|$)/.test(endpoint.path)
  )
}

function isImageEndpoint(endpoint: { type: string; path: string }): boolean {
  return (
    endpoint.type === 'image-generation' ||
    endpoint.type.includes('image') ||
    /\/images\/generations(?:\/|$)/.test(endpoint.path)
  )
}

function uniqueStrings(values: string[]): string[] {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))]
}

/**
 * Classify a model by the output it produces. `output_modalities` is the
 * primary source of truth (a text model may accept video input while still
 * answering with text); endpoint types, tags and model names back it up for
 * older payloads that do not carry modality metadata.
 */
export function detectModelApiModality(model: PricingModel): ApiModality {
  const outputs = model.output_modalities ?? []
  if (outputs.includes('video')) return 'video'
  if (outputs.includes('image')) return 'image'
  // Explicit text outputs win over endpoint/tag hints: a model may accept
  // video input or be listed on the shared chat route while still answering
  // with text.
  if (outputs.length > 0) return 'text'

  const endpoints = model.supported_endpoint_types ?? []
  if (endpoints.includes('openai-video')) return 'video'
  if (endpoints.includes('image-generation')) return 'image'

  const name = (model.model_name ?? '').toLowerCase()
  const tags = (model.tags ?? '').toLowerCase()
  if (/视频|video/.test(tags)) return 'video'
  if (/图片|image/.test(tags)) return 'image'

  if (
    /(^|[-_.])(sora|veo\d?|kling|pika|runway|seedance|happywan|muse-video|vidu|minimax-h\d|wan\d+(?:\.\d+)?-video|grok-imagine-video|vids-omni|omni-flash)/i.test(
      name
    )
  ) {
    return 'video'
  }
  if (
    /(gpt-image|dall-e|midjourney|nano-banana|seedream|grok-imagine-image|imagen|flux|stable-diffusion)/i.test(
      name
    )
  ) {
    return 'image'
  }
  return 'text'
}

/**
 * Resolve the model's endpoints for the API tab. Text/audio models keep the
 * existing behaviour: every endpoint present in the endpoint map is rendered
 * in its declared order. Image and video models only keep endpoints of their
 * own modality (their `openai` listing is a shared gateway route, not a
 * chat-completions sample the API tab should show).
 */
export function buildApiEndpoints(
  model: PricingModel,
  endpointMap: EndpointMap
): ApiEndpoint[] {
  const modality = detectModelApiModality(model)
  const types = model.supported_endpoint_types ?? []
  const seen = new Set<string>()
  const endpoints: ApiEndpoint[] = []

  for (const type of types) {
    if (seen.has(type)) continue
    seen.add(type)

    const info = endpointMap[type]
    let path = info?.path ?? ''
    let method = info?.method || 'POST'
    if (!path) {
      const fallback = CANONICAL_ENDPOINTS[type]
      if (
        fallback &&
        (modality !== 'text' || type.startsWith('deepseek-tools-'))
      ) {
        path = fallback.path
        method = fallback.method
      }
    }
    if (!path) continue
    if (path.includes('{model}')) {
      path = replaceModelInPath(path, model.model_name || '')
    }

    const endpoint = { type, path, method }
    if (modality === 'video' && !isVideoEndpoint(endpoint)) continue
    if (modality === 'image' && !isImageEndpoint(endpoint)) continue
    endpoints.push(endpoint)
  }

  if (modality === 'video' || modality === 'image') {
    const preferred = modality === 'video' ? 'openai-video' : 'image-generation'
    endpoints.sort(
      (a, b) => Number(b.type === preferred) - Number(a.type === preferred)
    )
  }
  return endpoints
}

/** Default endpoint for the active sample. Text models keep their first entry. */
export function defaultApiEndpointType(
  endpoints: ApiEndpoint[],
  modality: ApiModality
): string {
  if (modality === 'video') {
    return (
      endpoints.find((endpoint) => isVideoEndpoint(endpoint))?.type ??
      endpoints[0]?.type ??
      ''
    )
  }
  if (modality === 'image') {
    return (
      endpoints.find((endpoint) => isImageEndpoint(endpoint))?.type ??
      endpoints[0]?.type ??
      ''
    )
  }
  return endpoints[0]?.type ?? ''
}

// ---------------------------------------------------------------------------
// Image models
// ---------------------------------------------------------------------------

type ImageFamily =
  | 'gemini'
  | 'midjourney'
  | 'midjourney-niji8'
  | 'gpt-image'
  | 'seedream'
  | 'grok-image'
  | 'generic'

function imageFamilyOf(model: PricingModel): ImageFamily {
  const name = (model.model_name ?? '').toLowerCase()
  if (name.includes('midjourney') && name.includes('niji')) {
    return 'midjourney-niji8'
  }
  if (name.includes('midjourney')) return 'midjourney'
  if (name.includes('nano-banana')) return 'gemini'
  if (name.startsWith('gpt-image')) return 'gpt-image'
  if (name.includes('seedream')) return 'seedream'
  if (name.includes('grok-imagine-image')) return 'grok-image'
  return 'generic'
}

/** Quality tiers advertised by the model description / pricing expression. */
function geminiImageQualityTiers(model: PricingModel): string[] {
  const source = `${model.description ?? ''} ${model.billing_expr ?? ''}`
  const tiers = GEMINI_IMAGE_TIERS.filter((tier) =>
    new RegExp(`\\b${tier}\\b`, 'i').test(source)
  )
  return tiers.length > 0 ? [...tiers] : ['1K', '2K', '4K']
}

function buildImageRequestBody(
  model: PricingModel,
  prompt: string
): Record<string, unknown> {
  const name = model.model_name || ''
  const family = imageFamilyOf(model)

  if (family === 'midjourney') {
    return { model: name, prompt: `${prompt} --ar 16:9`, n: 1 }
  }
  if (family === 'midjourney-niji8') {
    return { model: name, prompt: `${prompt} --ar 3:4`, quality: 'hd', n: 1 }
  }
  if (family === 'gemini') {
    const tiers = geminiImageQualityTiers(model)
    const quality = tiers.includes('2K') ? '2K' : (tiers[0] ?? '1K')
    return { model: name, prompt, quality, n: 1 }
  }
  if (family === 'gpt-image' || family === 'seedream') {
    return { model: name, prompt, size: '1024x1024', n: 1 }
  }
  // xAI rejects `size`, `quality` and `style`, so its sample stays minimal.
  if (family === 'grok-image') {
    return { model: name, prompt, n: 1 }
  }
  return { model: name, prompt, n: 1 }
}

function pythonLiteral(value: unknown): string {
  return JSON.stringify(value)
}

function buildImageCurlSample(
  url: string,
  ctx: ApiSampleContext,
  body: Record<string, unknown>
): string {
  const bodyJson = JSON.stringify(body, null, 2)
  return [
    `curl ${url} \\`,
    `  -H "Authorization: Bearer $${ctx.apiKeyEnv}" \\`,
    `  -H "Content-Type: application/json" \\`,
    `  -d '${bodyJson.replaceAll('\n', '\n     ')}'`,
  ].join('\n')
}

function buildImagePythonSample(
  ctx: ApiSampleContext,
  body: Record<string, unknown>
): string {
  const argLines = Object.entries(body)
    .filter(([key]) => key !== 'model' && key !== 'prompt')
    .map(([key, value]) => `    ${key}=${pythonLiteral(value)},`)

  return [
    'import base64',
    'import os',
    '',
    'from openai import OpenAI',
    '',
    'client = OpenAI(',
    `    base_url="${ctx.baseUrl}/v1",`,
    `    api_key=os.environ["${ctx.apiKeyEnv}"],`,
    ')',
    '',
    'response = client.images.generate(',
    `    model=${pythonLiteral(ctx.modelName)},`,
    `    prompt=${pythonLiteral(String(body.prompt))},`,
    ...argLines,
    ')',
    '',
    'for index, item in enumerate(response.data or []):',
    '    if item.url:',
    '        print(f"Image {index}: {item.url}")',
    '    elif item.b64_json:',
    '        with open(f"image-{index}.png", "wb") as f:',
    '            f.write(base64.b64decode(item.b64_json))',
    '        print(f"Saved image-{index}.png")',
  ].join('\n')
}

function buildImageTypeScriptSample(
  ctx: ApiSampleContext,
  body: Record<string, unknown>
): string {
  const args = Object.entries(body).map(
    ([key, value]) => `  ${key}: ${JSON.stringify(value)},`
  )
  return [
    `import { writeFile } from 'node:fs/promises'`,
    `import OpenAI from 'openai'`,
    '',
    'const client = new OpenAI({',
    `  baseURL: '${ctx.baseUrl}/v1',`,
    `  apiKey: process.env.${ctx.apiKeyEnv},`,
    '})',
    '',
    'const response = await client.images.generate({',
    ...args,
    '})',
    '',
    'for (const [index, item] of (response.data ?? []).entries()) {',
    '  if (item.url) {',
    `    console.log('Image ' + index + ': ' + item.url)`,
    '  } else if (item.b64_json) {',
    `    await writeFile('image-' + index + '.png', Buffer.from(item.b64_json, 'base64'))`,
    `    console.log('Saved image-' + index + '.png')`,
    '  }',
    '}',
  ].join('\n')
}

function buildImageJavaScriptSample(
  url: string,
  ctx: ApiSampleContext,
  body: Record<string, unknown>
): string {
  return [
    `const response = await fetch('${url}', {`,
    `  method: 'POST',`,
    '  headers: {',
    `    Authorization: \`Bearer \${process.env.${ctx.apiKeyEnv}}\`,`,
    `    'Content-Type': 'application/json',`,
    '  },',
    `  body: JSON.stringify(${JSON.stringify(body)}),`,
    '})',
    '',
    'const data = await response.json()',
    'if (!response.ok) throw new Error(JSON.stringify(data))',
    '',
    'for (const [index, item] of (data.data ?? []).entries()) {',
    '  if (item.url) {',
    `    console.log('Image ' + index + ': ' + item.url)`,
    '  } else if (item.b64_json) {',
    `    console.log('Image ' + index + ': ' + item.b64_json.length + ' base64 chars')`,
    '  }',
    '}',
  ].join('\n')
}

export function buildImageSample(
  lang: ApiSampleLanguage,
  ctx: ApiSampleContext,
  model: PricingModel
): string {
  const url = `${ctx.baseUrl}${ctx.endpointPath}`
  const body = buildImageRequestBody(model, IMAGE_PROMPT)

  if (lang === 'curl') return buildImageCurlSample(url, ctx, body)
  if (lang === 'python') return buildImagePythonSample(ctx, body)
  if (lang === 'typescript') return buildImageTypeScriptSample(ctx, body)
  return buildImageJavaScriptSample(url, ctx, body)
}

// ---------------------------------------------------------------------------
// Video models
// ---------------------------------------------------------------------------

type VideoModelKind = 'omni-generate' | 'omni-extend' | 'vids-omni' | 'generic'

type VideoTiming =
  | { kind: 'range'; min: number; max: number }
  | { kind: 'list'; values: number[] }
  | { kind: 'fixed'; value: number }

function videoModelKindOf(name: string): VideoModelKind {
  if (name === 'gemini-omni-flash-1.2') return 'omni-generate'
  if (name === 'gemini-omni-flash-1.2-extend') return 'omni-extend'
  if (name.startsWith('vids-omni-1.2')) return 'vids-omni'
  return 'generic'
}

/**
 * Parse the duration constraint documented in the model description. The
 * pricing payload currently exposes no numeric bounds in
 * `billing_usage_schema.seconds`, but the Chinese descriptions consistently
 * spell out "4–30 秒", "3、5、6、8… 秒" or a fixed "5 秒".
 */
function parseVideoTiming(description: string | undefined): VideoTiming | null {
  const text = description ?? ''
  const listMatch = text.match(/(\d+(?:、\d+)+)\s*秒/)
  if (listMatch) {
    const values = listMatch[1]
      .split('、')
      .map(Number)
      .filter((value) => Number.isFinite(value))
    if (values.length > 1) return { kind: 'list', values }
  }

  const rangeMatch = text.match(/(\d+)\s*[–—~-]\s*(\d+)\s*秒/)
  if (rangeMatch) {
    const min = Number(rangeMatch[1])
    const max = Number(rangeMatch[2])
    if (Number.isFinite(min) && Number.isFinite(max) && min <= max) {
      return { kind: 'range', min, max }
    }
  }

  const fixedMatch = text.match(/(\d+)\s*秒/)
  if (fixedMatch) {
    const value = Number(fixedMatch[1])
    if (Number.isFinite(value)) return { kind: 'fixed', value }
  }
  return null
}

function pickSampleSeconds(timing: VideoTiming | null): number {
  if (!timing) return 5
  if (timing.kind === 'fixed') return timing.value
  if (timing.kind === 'list') {
    return timing.values.includes(5) ? 5 : (timing.values[0] ?? 5)
  }
  return timing.min <= 5 && 5 <= timing.max ? 5 : timing.min
}

function videoResolutions(model: PricingModel): string[] {
  const fromSchema = model.billing_usage_schema?.resolution?.enum
  if (fromSchema && fromSchema.length > 0) {
    return uniqueStrings(fromSchema.map(String))
  }
  const matches =
    (model.description ?? '').match(/\b\d{3,4}p\b|\b[248]k\b/gi) ?? []
  return uniqueStrings(matches.map((value) => value.toLowerCase()))
}

function pickSampleResolution(resolutions: string[]): string | undefined {
  for (const preferred of ['720p', '768p', '1080p', '480p']) {
    const match = resolutions.find(
      (resolution) => resolution.toLowerCase() === preferred
    )
    if (match) return match
  }
  return resolutions[0]
}

// Fields accepted by each Vids mode. The sample body is a text-to-video
// request; the other modes add the Base64 asset for that mode (the gateway
// rejects fields that do not belong to the selected mode).
const VIDS_MODE_HINT =
  'Vids modes: animate adds image_base64; ingredients adds images_base64 (1-7); edit adds video_base64 (optional 1-3 images_base64); extend adds video_base64 (seconds is the added duration).'

function buildVideoRequestBody(model: PricingModel): Record<string, unknown> {
  const name = model.model_name || ''
  const kind = videoModelKindOf(name)

  if (kind === 'omni-generate') {
    return {
      model: name,
      prompt: VIDEO_PROMPT,
      seconds: 6,
      aspect_ratio: '9:16',
      resolution: 'up720p',
      n: 1,
    }
  }
  if (kind === 'omni-extend') {
    return {
      model: name,
      prompt: EXTEND_VIDEO_PROMPT,
      source_task_id: 'task_xxx',
      seconds: 6,
      aspect_ratio: '16:9',
      resolution: '720p',
    }
  }
  if (kind === 'vids-omni') {
    return {
      model: name,
      prompt: VIDEO_PROMPT,
      mode: 'text',
      size: '1280x720',
      seconds: 5,
    }
  }

  const body: Record<string, unknown> = {
    model: name,
    prompt: VIDEO_PROMPT,
    seconds: pickSampleSeconds(parseVideoTiming(model.description)),
  }
  const resolution = pickSampleResolution(videoResolutions(model))
  if (resolution) body.resolution = resolution
  return body
}

function buildVideoCurlSample(
  createUrl: string,
  ctx: ApiSampleContext,
  body: Record<string, unknown>
): string {
  const bodyJson = JSON.stringify(body, null, 2)
  return [
    `export ${ctx.apiKeyEnv}="<YOUR_API_KEY>"`,
    `export VIDEO_URL="${createUrl}"`,
    '',
    '# 1) Create the video generation task. The response contains the task id and an initial status.',
    'curl -sS "$VIDEO_URL" \\',
    `  -H "Authorization: Bearer $${ctx.apiKeyEnv}" \\`,
    '  -H "Content-Type: application/json" \\',
    `  -d '${bodyJson.replaceAll('\n', '\n     ')}'`,
    '',
    '# 2) Poll with the returned id until status is "completed" or "failed" (back off from ~3s, cap ~15s).',
    'export TASK_ID="task_xxx"',
    'curl -sS "$VIDEO_URL/$TASK_ID" \\',
    `  -H "Authorization: Bearer $${ctx.apiKeyEnv}"`,
    '',
    '# 3) Download the finished video through the authenticated /content proxy.',
    'curl -L --fail -o output.mp4 \\',
    '  "$VIDEO_URL/$TASK_ID/content" \\',
    `  -H "Authorization: Bearer $${ctx.apiKeyEnv}"`,
    '',
    '# Some models may also return an optional url / video_url official link. Download that link',
    '# directly without the Authorization header; /content above is the universal fallback.',
  ].join('\n')
}

function buildVideoPythonSample(
  createUrl: string,
  ctx: ApiSampleContext,
  body: Record<string, unknown>
): string {
  return [
    'import os',
    'import time',
    '',
    'import requests',
    '',
    `VIDEO_URL = "${createUrl}"`,
    `API_KEY = os.environ["${ctx.apiKeyEnv}"]`,
    'HEADERS = {"Authorization": f"Bearer {API_KEY}"}',
    '',
    `payload = ${JSON.stringify(body, null, 2)}`,
    '',
    '# 1) Create the video generation task.',
    'resp = requests.post(',
    '    VIDEO_URL,',
    '    headers={**HEADERS, "Content-Type": "application/json"},',
    '    json=payload,',
    '    timeout=(10, 60),',
    ')',
    'resp.raise_for_status()',
    'task = resp.json()',
    'task_id = task["id"]',
    'print("Created task:", task_id, task.get("status"))',
    '',
    '# 2) Poll until the task reaches a terminal status (3s initial delay, 1.5x backoff, 15s cap).',
    'deadline = time.time() + 30 * 60',
    'delay = 3',
    'video = None',
    'while time.time() < deadline:',
    '    info = requests.get(f"{VIDEO_URL}/{task_id}", headers=HEADERS, timeout=(10, 60))',
    '    if info.status_code == 429:',
    '        time.sleep(min(float(info.headers.get("Retry-After", 15)), 60))',
    '        continue',
    '    if info.status_code >= 500:',
    '        time.sleep(min(delay, 15))',
    '        continue',
    '    info.raise_for_status()',
    '    status_info = info.json()',
    '    status = status_info.get("status")',
    '    print("Status:", status, "Progress:", status_info.get("progress"))',
    '    if status == "completed":',
    '        video = status_info',
    '        break',
    '    if status == "failed":',
    '        raise RuntimeError(f"Video generation failed: {status_info.get(\'error\')}")',
    '    time.sleep(delay)',
    '    delay = min(delay * 1.5, 15)',
    '',
    'if video is None:',
    '    raise TimeoutError(f"Timed out; check task {task_id} later in the console")',
    '',
    '# 3) Download: try the optional official link first (no Authorization), then fall back to /content.',
    'output = "output.mp4"',
    'saved = False',
    'official = video.get("url") or video.get("video_url")',
    'if official:',
    '    with requests.get(official, stream=True, timeout=(10, 120)) as r:',
    '        content_type = r.headers.get("Content-Type", "").lower()',
    '        if r.ok and not content_type.startswith(("application/json", "text/")):',
    '            with open(output, "wb") as f:',
    '                for chunk in r.iter_content(chunk_size=65536):',
    '                    if chunk:',
    '                        f.write(chunk)',
    '            saved = True',
    'if not saved:',
    '    with requests.get(f"{VIDEO_URL}/{task_id}/content", headers=HEADERS, stream=True, timeout=(10, 120)) as r:',
    '        r.raise_for_status()',
    '        with open(output, "wb") as f:',
    '            for chunk in r.iter_content(chunk_size=65536):',
    '                if chunk:',
    '                    f.write(chunk)',
    'print("Saved:", output)',
  ].join('\n')
}

function buildVideoFetchSample(
  typed: boolean,
  createUrl: string,
  ctx: ApiSampleContext,
  body: Record<string, unknown>
): string {
  const lines: string[] = [
    `import { writeFile } from 'node:fs/promises'`,
    '',
    `const VIDEO_URL = '${createUrl}'`,
    `const API_KEY = process.env.${ctx.apiKeyEnv}${typed ? '!' : ''}`,
    `const HEADERS = { Authorization: 'Bearer ' + API_KEY }`,
    '',
  ]

  if (typed) {
    lines.push(
      'type VideoTask = {',
      '  id: string',
      '  status: string',
      '  progress?: number',
      '  error?: { code?: string; message?: string }',
      '  url?: string',
      '  video_url?: string',
      '}',
      ''
    )
  }

  lines.push(
    `const payload = ${JSON.stringify(body, null, 2)}`,
    '',
    '// 1) Create the video generation task.',
    'const createRes = await fetch(VIDEO_URL, {',
    "  method: 'POST',",
    "  headers: { ...HEADERS, 'Content-Type': 'application/json' },",
    '  body: JSON.stringify(payload),',
    '})',
    'if (!createRes.ok) throw new Error(await createRes.text())',
    `const created = ${typed ? '(await createRes.json()) as VideoTask' : 'await createRes.json()'}`,
    'const taskId = created.id',
    `console.log('Created task:', taskId, created.status)`,
    '',
    '// 2) Poll until the task reaches a terminal status (3s initial delay, 1.5x backoff, 15s cap).',
    'const deadline = Date.now() + 30 * 60 * 1000',
    'let delay = 3',
    `let video${typed ? ': VideoTask | undefined' : ' = undefined'}`,
    'while (Date.now() < deadline) {',
    "  const res = await fetch(VIDEO_URL + '/' + taskId, { headers: HEADERS })",
    '  if (res.status === 429) {',
    "    const retryAfter = Number(res.headers.get('Retry-After') ?? 15)",
    '    await new Promise((resolve) => setTimeout(resolve, Math.min(retryAfter, 60) * 1000))',
    '    continue',
    '  }',
    '  if (res.status >= 500) {',
    '    await new Promise((resolve) => setTimeout(resolve, Math.min(delay, 15) * 1000))',
    '    continue',
    '  }',
    '  if (!res.ok) throw new Error(await res.text())',
    `  const task = ${typed ? '(await res.json()) as VideoTask' : 'await res.json()'}`,
    `  console.log('Status:', task.status, 'Progress:', task.progress ?? 0)`,
    "  if (task.status === 'completed') {",
    '    video = task',
    '    break',
    '  }',
    "  if (task.status === 'failed') {",
    "    throw new Error('Video generation failed: ' + JSON.stringify(task.error ?? {}))",
    '  }',
    '  await new Promise((resolve) => setTimeout(resolve, delay * 1000))',
    '  delay = Math.min(delay * 1.5, 15)',
    '}',
    `if (!video) throw new Error('Timed out; check task ' + taskId + ' later in the console')`,
    '',
    '// 3) Download: try the optional official link first (no Authorization), then fall back to /content.',
    "const output = 'output.mp4'",
    'let saved = false',
    'const official = video.url || video.video_url',
    'if (official) {',
    '  const res = await fetch(official)',
    "  const type = (res.headers.get('Content-Type') ?? '').toLowerCase()",
    "  if (res.ok && !type.startsWith('application/json') && !type.startsWith('text/')) {",
    '    await writeFile(output, Buffer.from(await res.arrayBuffer()))',
    '    saved = true',
    '  }',
    '}',
    'if (!saved) {',
    "  const res = await fetch(VIDEO_URL + '/' + taskId + '/content', { headers: HEADERS })",
    '  if (!res.ok) throw new Error(await res.text())',
    '  await writeFile(output, Buffer.from(await res.arrayBuffer()))',
    '}',
    `console.log('Saved:', output)`
  )

  return lines.join('\n')
}

export function buildVideoSample(
  lang: ApiSampleLanguage,
  ctx: ApiSampleContext,
  model: PricingModel
): string {
  const createUrl = `${ctx.baseUrl}${ctx.endpointPath}`
  const body = buildVideoRequestBody(model)

  let code: string
  if (lang === 'curl') {
    code = buildVideoCurlSample(createUrl, ctx, body)
  } else if (lang === 'python') {
    code = buildVideoPythonSample(createUrl, ctx, body)
  } else {
    code = buildVideoFetchSample(lang === 'typescript', createUrl, ctx, body)
  }

  if (videoModelKindOf(model.model_name || '') !== 'vids-omni') return code
  const comment = lang === 'curl' || lang === 'python' ? '#' : '//'
  return `${code}\n\n${comment} ${VIDS_MODE_HINT}`
}

// ---------------------------------------------------------------------------
// Supported parameters
// ---------------------------------------------------------------------------

function modelParameter(): SupportedParameter {
  return {
    name: 'model',
    type: 'string',
    required: true,
    descriptionKey: 'Model ID to call',
  }
}

function imagePromptParameter(): SupportedParameter {
  return {
    name: 'prompt',
    type: 'string',
    required: true,
    descriptionKey: 'Text description of the desired image',
  }
}

function imageResponseFormatParameter(): SupportedParameter {
  return {
    name: 'response_format',
    type: 'enum',
    enumValues: ['url', 'b64_json'],
    descriptionKey:
      'Image response format when supported; the default depends on the model and channel',
  }
}

function imageSizeParameter(): SupportedParameter {
  return {
    name: 'size',
    type: 'string',
    descriptionKey:
      'Output size such as 1024x1024, using x as the separator; supported values depend on the model',
  }
}

function genericImageCountParameter(): SupportedParameter {
  return {
    name: 'n',
    type: 'integer',
    defaultValue: 1,
    range: '1 ~ 128',
    descriptionKey:
      'Number of images to generate; the gateway accepts 1–128, but some models only generate one image per request',
  }
}

function buildImageParameters(model: PricingModel): SupportedParameter[] {
  const family = imageFamilyOf(model)
  const params: SupportedParameter[] = [
    modelParameter(),
    imagePromptParameter(),
  ]

  if (family === 'midjourney' || family === 'midjourney-niji8') {
    params.push({
      name: 'n',
      type: 'integer',
      defaultValue: 1,
      descriptionKey:
        'Fixed at 1; one successful request returns a group of 4 images',
    })
    if (family === 'midjourney') {
      params.push({
        name: 'speed',
        type: 'enum',
        enumValues: ['relax', 'fast'],
        descriptionKey:
          'Midjourney speed tier: relax (default) or fast; turbo is not supported',
      })
    } else {
      params.push({
        name: 'quality',
        type: 'enum',
        enumValues: ['auto', 'hd'],
        descriptionKey:
          'Quality preset; auto is the default. hd does not support 7:1, 1:7, 14:1, or 1:14 aspect ratios',
      })
    }
    params.push({
      name: 'images',
      type: 'array',
      descriptionKey:
        'Up to 4 public HTTPS image URLs used as references; Base64, Data URLs, and file uploads are not accepted',
    })
    params.push(imageResponseFormatParameter())
    return params
  }

  if (family === 'gemini') {
    params.push(
      {
        name: 'quality',
        type: 'enum',
        enumValues: geminiImageQualityTiers(model),
        descriptionKey: 'Output quality tier; 1K is the default',
      },
      imageSizeParameter(),
      genericImageCountParameter(),
      imageResponseFormatParameter()
    )
    return params
  }

  if (family === 'gpt-image') {
    params.push(
      {
        name: 'size',
        type: 'string',
        descriptionKey:
          'Output size such as 1024x1024, using x as the separator; supported values depend on the model',
      },
      {
        name: 'quality',
        type: 'string',
        descriptionKey:
          'Quality preset; common values include auto, low, medium, high, standard, and hd',
      },
      genericImageCountParameter(),
      {
        name: 'output_format',
        type: 'string',
        descriptionKey:
          'Output image format where supported, for example png, jpeg, or webp; supported values depend on the model',
      },
      imageResponseFormatParameter()
    )
    return params
  }

  if (family === 'seedream') {
    params.push(imageSizeParameter())
    if ((model.model_name ?? '') === 'doubao-seedream-5-0-pro') {
      params.push({
        name: 'n',
        type: 'integer',
        defaultValue: 1,
        descriptionKey: 'Generates one image per request',
      })
    } else {
      params.push(genericImageCountParameter())
    }
    params.push(imageResponseFormatParameter())
    return params
  }

  if (family === 'grok-image') {
    // The xAI adaptor does not support size, quality or style.
    params.push(
      {
        name: 'n',
        type: 'integer',
        defaultValue: 1,
        range: '1 ~ 10',
        descriptionKey: 'Number of images to generate',
      },
      imageResponseFormatParameter()
    )
    return params
  }

  params.push(imageSizeParameter(), genericImageCountParameter())
  params.push(imageResponseFormatParameter())
  return params
}

function videoResolutionParameter(
  model: PricingModel,
  resolutions: string[],
  descriptionKey: string
): SupportedParameter {
  const param: SupportedParameter = {
    name: 'resolution',
    type: 'enum',
    enumValues: resolutions,
    descriptionKey,
  }
  if (EXPLICIT_RESOLUTION_MODELS.has(model.model_name || '')) {
    param.required = true
  }
  return param
}

function buildVideoParameters(model: PricingModel): SupportedParameter[] {
  const name = model.model_name || ''
  const kind = videoModelKindOf(name)
  const params: SupportedParameter[] = [
    modelParameter(),
    {
      name: 'prompt',
      type: 'string',
      required: true,
      descriptionKey: 'Text description of the desired video',
    },
  ]

  if (kind === 'omni-generate') {
    params.push(
      {
        name: 'seconds',
        type: 'number',
        enumValues: ['4', '6', '8', '10', '12', '15'],
        required: true,
        descriptionKey: 'Video length in seconds',
      },
      {
        name: 'aspect_ratio',
        type: 'enum',
        enumValues: ['16:9', '9:16', 'landscape', 'portrait'],
        descriptionKey:
          'Output aspect ratio; 16:9 (alias landscape) is the default, 9:16 (alias portrait) is vertical',
      },
      {
        name: 'resolution',
        type: 'enum',
        enumValues: ['720p', 'up720p'],
        descriptionKey:
          'Output resolution tier; 720p is the native default and up720p upscales from 360p',
      },
      {
        name: 'n',
        type: 'integer',
        defaultValue: 1,
        descriptionKey: 'Must be 1 for this model',
      }
    )
    return params
  }

  if (kind === 'omni-extend') {
    params.push(
      {
        name: 'seconds',
        type: 'number',
        enumValues: ['4', '6', '8', '10'],
        required: true,
        descriptionKey: 'Video length in seconds',
      },
      {
        name: 'source_task_id',
        type: 'string',
        required: true,
        descriptionKey:
          'ID of a completed gemini-omni-flash-1.2 task from the same channel; continuation_of_task_id is accepted as an alias',
      },
      {
        name: 'aspect_ratio',
        type: 'enum',
        enumValues: ['16:9', '9:16', 'landscape', 'portrait'],
        descriptionKey:
          'Output aspect ratio; 16:9 (alias landscape) is the default, 9:16 (alias portrait) is vertical',
      },
      videoResolutionParameter(
        model,
        ['720p'],
        'Output resolution tier. Some models require resolution, or its size alias, to be set explicitly'
      )
    )
    return params
  }

  if (kind === 'vids-omni') {
    params.push(
      {
        name: 'mode',
        type: 'enum',
        enumValues: ['text', 'animate', 'ingredients', 'edit', 'extend'],
        descriptionKey:
          'Generation mode; text is the default. animate requires image_base64, ingredients requires images_base64, and edit or extend requires video_base64',
      },
      {
        name: 'seconds',
        type: 'number',
        range: '3 ~ 15',
        descriptionKey:
          'Video length in seconds. text and ingredients allow 3–15; animate, edit, and extend allow 3–10',
      },
      {
        name: 'size',
        type: 'enum',
        enumValues: ['1280x720', '720x1280'],
        descriptionKey:
          'Output frame size: 1280x720 (landscape) or 720x1280 (portrait); 1280x720 is the default',
      },
      {
        name: 'image_base64',
        type: 'string',
        descriptionKey: 'Base64-encoded source image used by animate mode',
      },
      {
        name: 'images_base64',
        type: 'array',
        descriptionKey:
          'Base64-encoded reference images: 1–7 for ingredients mode, or up to 3 optionally for edit mode',
      },
      {
        name: 'video_base64',
        type: 'string',
        descriptionKey:
          'Base64-encoded source video used by edit or extend mode',
      }
    )
    return params
  }

  const description = model.description
  const timing = parseVideoTiming(description)
  const seconds: SupportedParameter = {
    name: 'seconds',
    type: 'number',
    descriptionKey: 'Video length in seconds',
  }
  if (/按(?:秒|时长)计费/.test(description ?? '')) {
    seconds.required = true
  }
  if (timing?.kind === 'range') {
    seconds.range = `${timing.min} ~ ${timing.max}`
  } else if (timing?.kind === 'list') {
    seconds.enumValues = timing.values.map(String)
  } else if (timing?.kind === 'fixed') {
    seconds.defaultValue = timing.value
  }
  params.push(seconds)

  const resolutions = videoResolutions(model)
  if (resolutions.length > 0) {
    params.push(
      videoResolutionParameter(
        model,
        resolutions,
        'Output resolution tier. Some models require resolution, or its size alias, to be set explicitly'
      )
    )
  }
  return params
}

/**
 * Build the "Supported parameters" table for the API tab. Image and video
 * models get modality-specific fields; text models get the parameter set of
 * the selected endpoint, and dedicated DeepSeek application models hide it.
 */
export function buildApiParameters(
  model: PricingModel,
  endpointType?: string
): SupportedParameter[] {
  if (isDeepSeekDedicatedModel(model)) return []
  const modality = detectModelApiModality(model)
  if (modality === 'image') return buildImageParameters(model)
  if (modality === 'video') return buildVideoParameters(model)
  return buildSupportedParameters(model, endpointType)
}
