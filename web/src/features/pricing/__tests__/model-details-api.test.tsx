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
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, test, vi } from 'vitest'

import { ModelDetailsApi } from '../components/model-details-api'
import {
  buildApiEndpoints,
  buildApiParameters,
  buildImageSample,
  buildVideoSample,
  defaultApiEndpointType,
  detectModelApiModality,
} from '../lib/model-api-samples'
import type { PricingModel } from '../types'

vi.mock('@/components/ai-elements/code-block', () => ({
  CodeBlock: (props: { code: string }) => (
    <pre data-testid='code-sample'>{props.code}</pre>
  ),
  CodeBlockCopyButton: () => null,
}))

vi.mock('@/hooks/use-status', () => ({
  useStatus: () => ({
    status: { server_address: 'https://api.example.com' },
    loading: false,
    error: null,
  }),
}))

// Production `/api/pricing` carries image-generation and chat routes but no
// openai-video entry, so video models must resolve their own canonical route.
const ENDPOINT_MAP = {
  'image-generation': { path: '/v1/images/generations', method: 'POST' },
  'deepseek-tools-search': { path: '/v1/tools/search', method: 'POST' },
  'deepseek-tools-fetch': { path: '/v1/tools/fetch', method: 'POST' },
  openai: { path: '/v1/chat/completions', method: 'POST' },
  anthropic: { path: '/v1/messages', method: 'POST' },
}

const IMAGE_PROMPT = 'A serene koi pond at sunset, ukiyo-e style.'
const VIDEO_PROMPT = 'A serene koi pond at sunset, camera slowly pushing in.'
const EXTEND_PROMPT =
  'Continue the shot: the mist clears as sunlight reaches the lake.'

function pricingModel(overrides: Partial<PricingModel> = {}): PricingModel {
  return {
    id: 1,
    model_name: 'fixture-model',
    quota_type: 0,
    model_ratio: 1,
    completion_ratio: 1,
    enable_groups: ['default'],
    ...overrides,
  }
}

const gptImage = pricingModel({
  model_name: 'gpt-image-2',
  description: 'OpenAI image generation and editing model.',
  tags: '图片',
  supported_endpoint_types: ['image-generation', 'openai'],
  output_modalities: ['image'],
})

const nanoBanana = pricingModel({
  model_name: 'gemini-nano-banana-2',
  description: '支持 1K/2K/4K 输出（默认 1K）',
  tags: '图片',
  supported_endpoint_types: ['image-generation', 'openai'],
  output_modalities: ['image'],
  billing_expr:
    '(lower(string(param("quality") ?? "1K")) == "4k" ? tier("4K", fixed(0.180000)) : tier("1K", fixed(0.080000))) * image_count',
})

const omni = pricingModel({
  model_name: 'gemini-omni-flash-1.2',
  description:
    'Gemini Omni Flash 1.2 视频生成，通过 seconds 选择 4/6/8/10/12/15 秒，通过 aspect_ratio 选择 16:9 或 9:16，通过 resolution 选择 720p（原生）或 up720p（360p 生成后放大至 720p）；按次计费。',
  tags: '视频',
  supported_endpoint_types: ['openai-video'],
  output_modalities: ['video'],
  billing_usage_schema: {
    resolution: { enum: ['720p', 'up720p'] },
    seconds: { type: 'number', unit: 'second' },
  },
})

const omniExtend = pricingModel({
  model_name: 'gemini-omni-flash-1.2-extend',
  description:
    'Gemini Omni Flash 1.2 视频续写，通过 seconds 选择续写 4/6/8/10 秒，通过 aspect_ratio 选择 16:9 或 9:16，通过 source_task_id 指定一条已完成的本站视频任务；返回原片加续写的整条视频，按次计费。',
  tags: '视频',
  supported_endpoint_types: ['openai-video'],
  output_modalities: ['video'],
  billing_usage_schema: {
    resolution: { enum: ['720p'] },
    seconds: { type: 'number', unit: 'second' },
  },
})

const vids = pricingModel({
  model_name: 'vids-omni-1.2-flash',
  description:
    '带水印的 Gemini Omni 1.2 Flash 视频生成，720p，3–15 秒，按秒计费；按秒计费。',
  tags: '视频',
  supported_endpoint_types: ['openai-video'],
  output_modalities: ['video'],
  billing_usage_schema: {
    seconds: { type: 'number', unit: 'second' },
  },
})

const claudeChat = pricingModel({
  model_name: 'claude-opus-5',
  tags: '文本',
  supported_endpoint_types: ['anthropic', 'openai'],
  output_modalities: ['text'],
})

const deepseekSearch = pricingModel({
  model_name: 'deepseek-search',
  tags: '工具',
  supported_endpoint_types: ['deepseek-tools-search'],
  output_modalities: ['text'],
})

const deepseekFetch = pricingModel({
  model_name: 'deepseek-fetch',
  tags: '工具',
  supported_endpoint_types: ['deepseek-tools-fetch'],
  output_modalities: ['text'],
})

const LANGUAGES = ['curl', 'python', 'typescript', 'javascript'] as const

function sampleContext(model: PricingModel, endpointPath: string) {
  return {
    baseUrl: 'https://api.example.com',
    apiKeyEnv: 'NEW_API_KEY',
    modelName: model.model_name,
    endpointPath,
  }
}

function curlBody(code: string): Record<string, unknown> {
  const match = code.match(/-d '\{([\s\S]*?)\}'/)
  if (!match) throw new Error('curl sample has no JSON body')
  return JSON.parse(`{${match[1]}}`)
}

function parametersSection(): HTMLElement {
  const heading = screen.getByRole('heading', { name: 'Supported parameters' })
  const section = heading.closest('section')
  if (!section) throw new Error('supported parameters section is missing')
  return section
}

describe('model API modality and endpoints', () => {
  test('explicit text outputs keep video-named or shared-route models on the chat path', () => {
    expect(
      detectModelApiModality(
        pricingModel({
          model_name: 'sora-notes',
          tags: '视频',
          output_modalities: ['text'],
          supported_endpoint_types: ['openai'],
        })
      )
    ).toBe('text')
    expect(
      detectModelApiModality(
        pricingModel({
          model_name: 'video-analyzer',
          output_modalities: ['text'],
          supported_endpoint_types: ['openai-video', 'image-generation'],
        })
      )
    ).toBe('text')
  })

  test('image or video outputs outrank conflicting tags', () => {
    expect(
      detectModelApiModality(
        pricingModel({ output_modalities: ['image'], tags: '文本' })
      )
    ).toBe('image')
    expect(
      detectModelApiModality(
        pricingModel({ output_modalities: ['video'], tags: '文本' })
      )
    ).toBe('video')
  })

  test('older payloads without outputs fall back to endpoints, tags, and media names', () => {
    expect(
      detectModelApiModality(
        pricingModel({ supported_endpoint_types: ['openai-video'] })
      )
    ).toBe('video')
    expect(
      detectModelApiModality(
        pricingModel({
          supported_endpoint_types: ['image-generation', 'openai'],
        })
      )
    ).toBe('image')
    expect(
      detectModelApiModality(
        pricingModel({ model_name: 'custom-media', tags: '视频' })
      )
    ).toBe('video')
    expect(
      detectModelApiModality(pricingModel({ model_name: 'midjourney' }))
    ).toBe('image')
    expect(
      detectModelApiModality(
        pricingModel({
          model_name: 'gpt-6.3-astra',
          tags: '文本',
          supported_endpoint_types: ['openai'],
        })
      )
    ).toBe('text')
  })

  test('image models drop the shared chat route and default to image-generation', () => {
    const endpoints = buildApiEndpoints(gptImage, ENDPOINT_MAP)
    expect(endpoints).toEqual([
      {
        type: 'image-generation',
        path: '/v1/images/generations',
        method: 'POST',
      },
    ])
    expect(defaultApiEndpointType(endpoints, 'image')).toBe('image-generation')
  })

  test('video models resolve the canonical /v1/videos route when the map omits openai-video', () => {
    const endpoints = buildApiEndpoints(vids, ENDPOINT_MAP)
    expect(endpoints).toEqual([
      { type: 'openai-video', path: '/v1/videos', method: 'POST' },
    ])
    expect(defaultApiEndpointType(endpoints, 'video')).toBe('openai-video')
  })

  test('video models keep video routes and prefer openai-video as the default tab', () => {
    const customVideo = pricingModel({
      model_name: 'custom-video',
      tags: '视频',
      supported_endpoint_types: ['google-video', 'openai-video', 'openai'],
    })
    const endpoints = buildApiEndpoints(customVideo, {
      ...ENDPOINT_MAP,
      'google-video': { path: '/v1beta/video', method: 'POST' },
      'openai-video': { path: '/v1/videos', method: 'POST' },
    })
    expect(endpoints.map((endpoint) => endpoint.type)).toEqual([
      'openai-video',
      'google-video',
    ])
    expect(defaultApiEndpointType(endpoints, 'video')).toBe('openai-video')
  })

  test('text models keep every declared endpoint in order', () => {
    const endpoints = buildApiEndpoints(claudeChat, ENDPOINT_MAP)
    expect(endpoints.map((endpoint) => endpoint.type)).toEqual([
      'anthropic',
      'openai',
    ])
    expect(defaultApiEndpointType(endpoints, 'text')).toBe('anthropic')
  })

  test('DeepSeek tool models resolve their canonical tool routes when the map omits them', () => {
    expect(buildApiEndpoints(deepseekSearch, {})).toEqual([
      {
        type: 'deepseek-tools-search',
        path: '/v1/tools/search',
        method: 'POST',
      },
    ])
    expect(buildApiEndpoints(deepseekFetch, {})).toEqual([
      {
        type: 'deepseek-tools-fetch',
        path: '/v1/tools/fetch',
        method: 'POST',
      },
    ])
  })
})

describe('image API samples', () => {
  test('gpt-image sample posts model, prompt, and size to /v1/images/generations', () => {
    const code = buildImageSample(
      'curl',
      sampleContext(gptImage, '/v1/images/generations'),
      gptImage
    )
    expect(code).toContain('https://api.example.com/v1/images/generations')
    expect(code).not.toContain('/v1/chat/completions')
    expect(curlBody(code)).toEqual({
      model: 'gpt-image-2',
      prompt: IMAGE_PROMPT,
      size: '1024x1024',
      n: 1,
    })
  })

  test('Gemini image sample sends the billed quality tier instead of a fixed size', () => {
    const code = buildImageSample(
      'curl',
      sampleContext(nanoBanana, '/v1/images/generations'),
      nanoBanana
    )
    expect(curlBody(code)).toEqual({
      model: 'gemini-nano-banana-2',
      prompt: IMAGE_PROMPT,
      quality: '2K',
      n: 1,
    })
  })

  test('xAI and Midjourney samples omit size and quality fields they reject', () => {
    const grok = pricingModel({
      model_name: 'grok-imagine-image',
      tags: '图片',
      supported_endpoint_types: ['image-generation', 'openai'],
      output_modalities: ['image'],
    })
    expect(
      curlBody(
        buildImageSample(
          'curl',
          sampleContext(grok, '/v1/images/generations'),
          grok
        )
      )
    ).toEqual({ model: 'grok-imagine-image', prompt: IMAGE_PROMPT, n: 1 })

    const midjourney = pricingModel({
      model_name: 'midjourney',
      tags: '图片',
      supported_endpoint_types: ['image-generation', 'openai'],
      output_modalities: ['image'],
    })
    expect(
      curlBody(
        buildImageSample(
          'curl',
          sampleContext(midjourney, '/v1/images/generations'),
          midjourney
        )
      )
    ).toEqual({
      model: 'midjourney',
      prompt: `${IMAGE_PROMPT} --ar 16:9`,
      n: 1,
    })
  })

  test('python, typescript, and javascript image samples use the images API with the same parameters', () => {
    const ctx = sampleContext(gptImage, '/v1/images/generations')
    const python = buildImageSample('python', ctx, gptImage)
    expect(python).toContain('client.images.generate(')
    expect(python).toContain('size="1024x1024"')
    const typescript = buildImageSample('typescript', ctx, gptImage)
    expect(typescript).toContain('client.images.generate({')
    expect(typescript).toContain('size: "1024x1024"')
    const javascript = buildImageSample('javascript', ctx, gptImage)
    expect(javascript).toContain(
      "fetch('https://api.example.com/v1/images/generations'"
    )
    expect(javascript).toContain('"size":"1024x1024"')
  })
})

describe('video API samples', () => {
  test('Omni generate sample sends seconds, aspect_ratio, resolution, and n: 1', () => {
    const code = buildVideoSample(
      'curl',
      sampleContext(omni, '/v1/videos'),
      omni
    )
    expect(curlBody(code)).toEqual({
      model: 'gemini-omni-flash-1.2',
      prompt: VIDEO_PROMPT,
      seconds: 6,
      aspect_ratio: '9:16',
      resolution: 'up720p',
      n: 1,
    })
  })

  test('Omni extend sample sends the source task id and native 720p continuation parameters', () => {
    const code = buildVideoSample(
      'curl',
      sampleContext(omniExtend, '/v1/videos'),
      omniExtend
    )
    expect(curlBody(code)).toEqual({
      model: 'gemini-omni-flash-1.2-extend',
      prompt: EXTEND_PROMPT,
      source_task_id: 'task_xxx',
      seconds: 6,
      aspect_ratio: '16:9',
      resolution: '720p',
    })
  })

  test('Vids text-mode sample sends mode, size, and seconds without asset fields', () => {
    const code = buildVideoSample(
      'curl',
      sampleContext(vids, '/v1/videos'),
      vids
    )
    expect(curlBody(code)).toEqual({
      model: 'vids-omni-1.2-flash',
      prompt: VIDEO_PROMPT,
      mode: 'text',
      size: '1280x720',
      seconds: 5,
    })
  })

  test('Vids samples document the Base64 asset field for each non-text mode', () => {
    for (const lang of LANGUAGES) {
      const code = buildVideoSample(
        lang,
        sampleContext(vids, '/v1/videos'),
        vids
      )
      expect(code).toContain('image_base64')
      expect(code).toContain('images_base64')
      expect(code).toContain('video_base64')
      expect(code).not.toContain('/v1/chat/completions')
    }
  })

  test('generic video samples pick an allowed duration and a schema resolution', () => {
    const wan = pricingModel({
      model_name: 'wan3.0-video-hx',
      description: 'Wan 3.0 视频生成，720p，5、10、15 秒，按秒计费。',
      tags: '视频',
      supported_endpoint_types: ['openai-video'],
      output_modalities: ['video'],
    })
    expect(
      curlBody(buildVideoSample('curl', sampleContext(wan, '/v1/videos'), wan))
    ).toEqual({
      model: 'wan3.0-video-hx',
      prompt: VIDEO_PROMPT,
      seconds: 5,
      resolution: '720p',
    })

    const uppercased = pricingModel({
      model_name: 'custom-video',
      description: '自定义视频，5 秒。',
      tags: '视频',
      supported_endpoint_types: ['openai-video'],
      output_modalities: ['video'],
      billing_usage_schema: {
        resolution: { enum: ['480P', '720P'] },
        seconds: { type: 'number', unit: 'second' },
      },
    })
    expect(
      curlBody(
        buildVideoSample(
          'curl',
          sampleContext(uppercased, '/v1/videos'),
          uppercased
        )
      ).resolution
    ).toBe('720P')
  })

  test('every language polls the task status and downloads through /content instead of chat', () => {
    const ctx = sampleContext(omni, '/v1/videos')
    for (const lang of LANGUAGES) {
      const code = buildVideoSample(lang, ctx, omni)
      expect(code).toContain('https://api.example.com/v1/videos')
      expect(code).toContain('completed')
      expect(code).toContain('/content')
      expect(code).not.toContain('/v1/chat/completions')
      expect(code).not.toContain('chat.completions')
    }
    expect(buildVideoSample('python', ctx, omni)).toContain('requests.post(')
    expect(buildVideoSample('typescript', ctx, omni)).toContain(
      'type VideoTask'
    )
  })
})

describe('media supported parameters', () => {
  function parameterNames(model: PricingModel): string[] {
    return buildApiParameters(model).map((parameter) => parameter.name)
  }

  test('image models list image fields instead of chat sampling fields', () => {
    const parameters = buildApiParameters(gptImage)
    expect(parameters.map((parameter) => parameter.name)).toEqual([
      'model',
      'prompt',
      'size',
      'quality',
      'n',
      'output_format',
      'response_format',
    ])
    expect(
      parameters.find((parameter) => parameter.name === 'prompt')?.required
    ).toBe(true)
    for (const chatField of [
      'temperature',
      'top_p',
      'max_tokens',
      'messages',
    ]) {
      expect(parameters.map((parameter) => parameter.name)).not.toContain(
        chatField
      )
    }
  })

  test('Gemini image models expose the quality tiers advertised by their pricing', () => {
    const quality = buildApiParameters(nanoBanana).find(
      (parameter) => parameter.name === 'quality'
    )
    expect(quality?.enumValues).toEqual(['1K', '2K', '4K'])
  })

  test('video models list video fields instead of chat sampling fields', () => {
    const names = parameterNames(omni)
    expect(names).toEqual([
      'model',
      'prompt',
      'seconds',
      'aspect_ratio',
      'resolution',
      'n',
    ])
    for (const chatField of [
      'temperature',
      'top_p',
      'max_tokens',
      'messages',
    ]) {
      expect(names).not.toContain(chatField)
    }
  })

  test('Omni generate and extend expose their mode-specific contracts', () => {
    const generate = buildApiParameters(omni)
    expect(
      generate.find((parameter) => parameter.name === 'seconds')
    ).toMatchObject({
      required: true,
      enumValues: ['4', '6', '8', '10', '12', '15'],
    })
    expect(
      generate.find((parameter) => parameter.name === 'aspect_ratio')
        ?.enumValues
    ).toEqual(['16:9', '9:16', 'landscape', 'portrait'])

    const extend = buildApiParameters(omniExtend)
    expect(extend.map((parameter) => parameter.name)).toEqual([
      'model',
      'prompt',
      'seconds',
      'source_task_id',
      'aspect_ratio',
      'resolution',
    ])
    expect(
      extend.find((parameter) => parameter.name === 'seconds')
    ).toMatchObject({
      required: true,
      enumValues: ['4', '6', '8', '10'],
    })
    expect(
      extend.find((parameter) => parameter.name === 'source_task_id')
    ).toMatchObject({ required: true })
    expect(
      extend.find((parameter) => parameter.name === 'resolution')
    ).toMatchObject({ enumValues: ['720p'] })
  })

  test('Vids exposes mode, size, and the Base64 asset fields for each mode', () => {
    const parameters = buildApiParameters(vids)
    expect(parameters.map((parameter) => parameter.name)).toEqual([
      'model',
      'prompt',
      'mode',
      'seconds',
      'size',
      'image_base64',
      'images_base64',
      'video_base64',
    ])
    expect(
      parameters.find((parameter) => parameter.name === 'mode')?.enumValues
    ).toEqual(['text', 'animate', 'ingredients', 'edit', 'extend'])
    expect(
      parameters.find((parameter) => parameter.name === 'size')?.enumValues
    ).toEqual(['1280x720', '720x1280'])
    expect(
      parameters.find((parameter) => parameter.name === 'seconds')?.range
    ).toBe('3 ~ 15')
  })

  test('models requiring an explicit resolution mark resolution as required', () => {
    const explicit = pricingModel({
      model_name: 'minimax-h3-wb',
      description:
        'MiniMax Hailuo 3 视频生成，480p/768p/1080p，5–15 秒逐秒可选；按秒计费。',
      tags: '视频',
      supported_endpoint_types: ['openai-video'],
      output_modalities: ['video'],
    })
    expect(
      buildApiParameters(explicit).find(
        (parameter) => parameter.name === 'resolution'
      )?.required
    ).toBe(true)

    const optional = pricingModel({
      model_name: 'muse-video-2.0-jr',
      description: 'Muse 2.0 视频生成，720p，5–30 秒逐秒可选；按秒计费。',
      tags: '视频',
      supported_endpoint_types: ['openai-video'],
      output_modalities: ['video'],
    })
    expect(
      buildApiParameters(optional).find(
        (parameter) => parameter.name === 'resolution'
      )?.required
    ).toBeUndefined()
  })

  test('text models keep the generic chat parameter table', () => {
    const names = parameterNames(claudeChat)
    expect(names).toContain('temperature')
    expect(names).toContain('max_tokens')
    expect(names).not.toContain('prompt')
  })
})

describe('endpoint specific supported parameters', () => {
  test('Anthropic Messages excludes OpenAI-only sampling and logprob fields', () => {
    const names = buildApiParameters(claudeChat, 'anthropic').map(
      (parameter) => parameter.name
    )
    expect(names).toEqual(
      expect.arrayContaining([
        'model',
        'max_tokens',
        'messages',
        'system',
        'temperature',
        'top_p',
        'stop_sequences',
        'tools',
        'stream',
      ])
    )
    for (const openAiOnly of [
      'frequency_penalty',
      'presence_penalty',
      'logprobs',
      'top_logprobs',
      'logit_bias',
      'n',
      'seed',
      'stop',
      'response_format',
      'reasoning_effort',
      'max_completion_tokens',
      'user',
    ]) {
      expect(names).not.toContain(openAiOnly)
    }

    const openAiNames = buildApiParameters(claudeChat, 'openai').map(
      (parameter) => parameter.name
    )
    expect(openAiNames).toEqual(
      expect.arrayContaining([
        'frequency_penalty',
        'presence_penalty',
        'logprobs',
        'top_logprobs',
        'logit_bias',
      ])
    )
  })

  test('Gemini and Embeddings endpoints expose their own request fields', () => {
    const gemini = pricingModel({
      model_name: 'gemini-4-neon',
      output_modalities: ['text'],
      supported_endpoint_types: ['gemini', 'openai'],
    })
    const geminiNames = buildApiParameters(gemini, 'gemini').map(
      (parameter) => parameter.name
    )
    expect(geminiNames).toEqual(
      expect.arrayContaining([
        'contents',
        'systemInstruction',
        'generationConfig',
        'tools',
        'safetySettings',
      ])
    )
    expect(geminiNames).not.toContain('messages')
    expect(geminiNames).not.toContain('frequency_penalty')

    const embedding = pricingModel({
      model_name: 'text-embedding-3-large',
      supported_endpoint_types: ['embeddings'],
      output_modalities: ['text'],
    })
    expect(
      buildApiParameters(embedding, 'embeddings').map(
        (parameter) => parameter.name
      )
    ).toEqual(['model', 'input', 'dimensions', 'encoding_format', 'user'])
  })

  test('DeepSeek search and fetch expose only their tool fields', () => {
    expect(
      buildApiParameters(deepseekSearch, 'deepseek-tools-search').map(
        (parameter) => parameter.name
      )
    ).toEqual(['query', 'count', 'type'])
    expect(
      buildApiParameters(deepseekFetch, 'deepseek-tools-fetch').map(
        (parameter) => parameter.name
      )
    ).toEqual(['url'])
  })

  test('dedicated DeepSeek OCR, ASR, and TTS models hide request parameters', () => {
    for (const modelName of ['deepseek-ocr', 'deepseek-asr', 'deepseek-tts']) {
      const model = pricingModel({
        model_name: modelName,
        supported_endpoint_types: ['openai'],
      })
      expect(buildApiParameters(model)).toEqual([])
    }
  })
})

describe('ModelDetailsApi', () => {
  test('image model renders the image-generation sample and image parameters by default', () => {
    render(<ModelDetailsApi model={gptImage} endpointMap={ENDPOINT_MAP} />)
    const code = screen.getByTestId('code-sample').textContent ?? ''
    expect(code).toContain('https://api.example.com/v1/images/generations')
    expect(code).toContain('"model": "gpt-image-2"')
    expect(code).toContain('"size": "1024x1024"')
    expect(code).not.toContain('/v1/chat/completions')
    expect(screen.queryByRole('tab', { name: 'Chat' })).toBeNull()

    const table = within(parametersSection())
    expect(table.getByText('prompt')).toBeInTheDocument()
    expect(table.getByText('size')).toBeInTheDocument()
    expect(table.queryByText('temperature')).toBeNull()
  })

  test('video model renders the /v1/videos sample and keeps video parameters when switching language', async () => {
    const user = userEvent.setup()
    render(<ModelDetailsApi model={vids} endpointMap={ENDPOINT_MAP} />)
    let code = screen.getByTestId('code-sample').textContent ?? ''
    expect(code).toContain('https://api.example.com/v1/videos')
    expect(code).toContain('"mode": "text"')
    expect(code).toContain('"size": "1280x720"')
    expect(code).toContain('image_base64')
    expect(code).not.toContain('/v1/chat/completions')

    await user.click(screen.getByRole('tab', { name: 'Python' }))
    code = screen.getByTestId('code-sample').textContent ?? ''
    expect(code).toContain('VIDEO_URL = "https://api.example.com/v1/videos"')
    expect(code).toContain('requests.post(')
    expect(code).toContain('/content')

    const table = within(parametersSection())
    for (const name of [
      'mode',
      'size',
      'image_base64',
      'images_base64',
      'video_base64',
    ]) {
      expect(table.getByText(name)).toBeInTheDocument()
    }
    expect(table.queryByText('temperature')).toBeNull()
  })

  test('Omni extend model renders source_task_id in the sample and the parameters table', () => {
    render(<ModelDetailsApi model={omniExtend} endpointMap={ENDPOINT_MAP} />)
    const code = screen.getByTestId('code-sample').textContent ?? ''
    expect(code).toContain('https://api.example.com/v1/videos')
    expect(code).toContain('"source_task_id": "task_xxx"')
    expect(code).toContain('/content')
    expect(code).not.toContain('/v1/chat/completions')
    expect(
      within(parametersSection()).getByText('source_task_id')
    ).toBeInTheDocument()
  })

  test('text model keeps the chat sample and chat parameters', () => {
    render(<ModelDetailsApi model={claudeChat} endpointMap={ENDPOINT_MAP} />)
    expect(screen.getByTestId('code-sample').textContent).toContain(
      'https://api.example.com/v1/messages'
    )
    expect(screen.getByRole('tab', { name: 'Anthropic' })).toBeInTheDocument()
    const table = within(parametersSection())
    expect(table.getByText('temperature')).toBeInTheDocument()
    expect(table.getByText('stop_sequences')).toBeInTheDocument()
    expect(table.queryByText('frequency_penalty')).toBeNull()
  })

  test('API tab does not render fabricated rate limits or seeded RPM values', () => {
    render(<ModelDetailsApi model={claudeChat} endpointMap={ENDPOINT_MAP} />)
    expect(
      screen.queryByRole('heading', { name: 'Rate limits' })
    ).not.toBeInTheDocument()
    expect(screen.queryByText('RPM')).not.toBeInTheDocument()
    expect(screen.queryByText('TPM')).not.toBeInTheDocument()
    expect(screen.queryByText('RPD')).not.toBeInTheDocument()
    expect(
      screen.queryByText(/requests per minute, TPM = tokens per minute/i)
    ).not.toBeInTheDocument()
  })

  test('switching the endpoint tab updates both the sample and parameter table', async () => {
    const user = userEvent.setup()
    render(<ModelDetailsApi model={claudeChat} endpointMap={ENDPOINT_MAP} />)
    expect(
      within(parametersSection()).queryByText('frequency_penalty')
    ).toBeNull()

    await user.click(screen.getByRole('tab', { name: 'Chat' }))

    expect(screen.getByTestId('code-sample').textContent).toContain(
      'https://api.example.com/v1/chat/completions'
    )
    const table = within(parametersSection())
    expect(table.getByText('frequency_penalty')).toBeInTheDocument()
    expect(table.getByText('logprobs')).toBeInTheDocument()
    expect(table.queryByText('stop_sequences')).toBeNull()
  })

  test('DeepSeek search model renders its tool route, body, auth, and fields', async () => {
    const user = userEvent.setup()
    render(
      <ModelDetailsApi model={deepseekSearch} endpointMap={ENDPOINT_MAP} />
    )
    let code = screen.getByTestId('code-sample').textContent ?? ''
    expect(code).toContain('https://api.example.com/v1/tools/search')
    expect(code).toContain('Authorization: Bearer $NEW_API_KEY')
    expect(code).not.toContain('/v1/chat/completions')
    expect(curlBody(code)).toEqual({
      query: 'DeepSeek V4 release notes site:deepseek.com',
      count: 5,
    })
    expect(curlBody(code)).not.toHaveProperty('model')
    expect(curlBody(code)).not.toHaveProperty('messages')

    const table = within(parametersSection())
    for (const name of ['query', 'count', 'type']) {
      expect(table.getByText(name)).toBeInTheDocument()
    }
    for (const field of ['model', 'messages', 'temperature']) {
      expect(table.queryByText(field)).toBeNull()
    }

    await user.click(screen.getByRole('tab', { name: 'JavaScript' }))
    code = screen.getByTestId('code-sample').textContent ?? ''
    expect(code).toContain("fetch('https://api.example.com/v1/tools/search'")
    expect(code).toContain("method: 'POST'")
    expect(code).toContain('process.env.NEW_API_KEY')
    expect(code).not.toContain('/v1/chat/completions')
  })

  test('DeepSeek fetch model renders its tool route, url body, auth, and field', () => {
    render(<ModelDetailsApi model={deepseekFetch} endpointMap={ENDPOINT_MAP} />)
    const code = screen.getByTestId('code-sample').textContent ?? ''
    expect(code).toContain('https://api.example.com/v1/tools/fetch')
    expect(code).toContain('Authorization: Bearer $NEW_API_KEY')
    expect(code).not.toContain('/v1/chat/completions')
    expect(curlBody(code)).toEqual({ url: 'https://example.com/' })

    const table = within(parametersSection())
    expect(table.getByText('url')).toBeInTheDocument()
    for (const field of ['model', 'messages', 'temperature']) {
      expect(table.queryByText(field)).toBeNull()
    }
  })

  test('dedicated DeepSeek OCR, ASR, and TTS models render a docs notice instead of a chat sample', () => {
    for (const [modelName, outputModalities] of [
      ['deepseek-ocr', ['text']],
      ['deepseek-asr', ['text']],
      ['deepseek-tts', ['audio']],
    ] as const) {
      const model = pricingModel({
        model_name: modelName,
        supported_endpoint_types: ['openai'],
        output_modalities: [...outputModalities],
      })
      const { unmount } = render(
        <ModelDetailsApi model={model} endpointMap={ENDPOINT_MAP} />
      )
      expect(screen.queryByTestId('code-sample')).toBeNull()
      expect(
        screen.queryByRole('heading', { name: 'Supported parameters' })
      ).not.toBeInTheDocument()
      expect(screen.getByRole('alert')).toHaveTextContent(
        'dedicated DeepSeek API'
      )
      expect(document.body.textContent ?? '').not.toContain(
        '/v1/chat/completions'
      )
      unmount()
    }
  })
})
