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
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { api } from '@/lib/api'
import { useTokenCountDisplayStore } from '@/stores/token-count-display-store'

import CharacterGalleryPage from '../gallery'
import CharacterDetailPage from '../index'
import type { CharacterView } from '../types'

const { navigate } = vi.hoisted(() => ({ navigate: vi.fn() }))

vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  useNavigate: () => navigate,
  useParams: () => ({ modelName: 'demo-character' }),
}))

// 1,234,567 与 999,950 在本地的 toFixed(1) 口径下分别是 1.2M / 1000.0K，
// 与共享的两位小数格式（1.23M / 1M）不同，用来锁定两处保留的旧展示。
const character: CharacterView = {
  id: 7,
  model_name: 'demo-character',
  display_name: 'Aria the Cartographer',
  max_stage: 0,
  affinity: 40,
  affinity_required: 60,
  total_tokens: 1_234_567,
  total_calls: 3,
  stages: [
    {
      index: 0,
      name: 'First Meeting',
      unlock_tokens: 0,
      unlock_text: 'Say hello to unlock',
      claimed: true,
      eligible: false,
    },
    {
      index: 1,
      name: 'Second Meeting',
      unlock_tokens: 999_950,
      unlock_text: 'Keep talking',
      claimed: false,
      eligible: false,
    },
  ],
}

function renderPage(page: React.ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return render(
    <QueryClientProvider client={client}>{page}</QueryClientProvider>
  )
}

function mockDetailApi() {
  return vi.spyOn(api, 'get').mockImplementation(async (url) => {
    if (url === '/api/character/demo-character') {
      return { data: { success: true, data: character } }
    }
    if (url === '/api/character/demo-character/chat/meta') {
      return {
        data: {
          success: true,
          data: { has_history: false, stage_index: 0, message_count: 0 },
        },
      }
    }
    throw new Error(`Unexpected GET ${url}`)
  })
}

function mockGalleryApi() {
  return vi.spyOn(api, 'get').mockImplementation(async (url) => {
    if (url === '/api/character/characters') {
      return { data: { success: true, data: [character] } }
    }
    if (url === '/api/character/pet') {
      return { data: { success: true, data: { active: false } } }
    }
    throw new Error(`Unexpected GET ${url}`)
  })
}

function resetTokenCountDisplay() {
  useTokenCountDisplayStore.setState({ expanded: false, collapsed: false })
}

beforeEach(() => {
  navigate.mockReset()
  resetTokenCountDisplay()
})

afterEach(() => {
  resetTokenCountDisplay()
})

describe('character detail token counts', () => {
  it('keeps the historical compact notation, then expands every count on click', async () => {
    mockDetailApi()
    const user = userEvent.setup()
    renderPage(<CharacterDetailPage />)

    const usedLabel = await screen.findByText('character.usedTokens')
    expect(usedLabel).toHaveTextContent('character.usedTokens')
    const used = screen.getByRole('button', { name: '1.2M' })
    const threshold = screen.getByRole('button', { name: '1000.0K' })
    expect(usedLabel).toContainElement(used)
    expect(used).toHaveAttribute('aria-pressed', 'false')
    expect(threshold).toHaveAttribute('aria-pressed', 'false')
    expect(threshold.parentElement).toHaveTextContent('1000.0K tokens')

    await user.click(used)

    expect(useTokenCountDisplayStore.getState()).toMatchObject({
      expanded: true,
      collapsed: false,
    })
    expect(
      screen.getByRole('button', { name: '1,234,567', pressed: true })
    ).toBeVisible()
    const expandedThreshold = screen.getByRole('button', {
      name: '999,950',
      pressed: true,
    })
    expect(expandedThreshold.parentElement).toHaveTextContent('999,950 tokens')

    await user.click(expandedThreshold)

    expect(useTokenCountDisplayStore.getState()).toMatchObject({
      expanded: false,
      collapsed: true,
    })
    expect(
      screen.getByRole('button', { name: '1.2M', pressed: false })
    ).toBeVisible()
    expect(
      screen.getByRole('button', { name: '1000.0K', pressed: false })
    ).toBeVisible()
  })
})

describe('character gallery token counts', () => {
  it('toggles the card token counts without opening the character detail', async () => {
    mockGalleryApi()
    const user = userEvent.setup()
    renderPage(<CharacterGalleryPage />)

    const used = await screen.findByRole('button', {
      name: '1.2M',
      pressed: false,
    })
    const threshold = screen.getByRole('button', {
      name: '1000.0K',
      pressed: false,
    })

    await user.click(used)

    expect(navigate).not.toHaveBeenCalled()
    expect(useTokenCountDisplayStore.getState()).toMatchObject({
      expanded: true,
      collapsed: false,
    })
    expect(
      screen.getByRole('button', { name: '1,234,567', pressed: true })
    ).toBeVisible()
    expect(
      screen.getByRole('button', { name: '999,950', pressed: true })
    ).toBeVisible()

    await user.click(threshold)

    expect(navigate).not.toHaveBeenCalled()
    expect(useTokenCountDisplayStore.getState()).toMatchObject({
      expanded: false,
      collapsed: true,
    })
    expect(
      screen.getByRole('button', { name: '1.2M', pressed: false })
    ).toBeVisible()
    expect(
      screen.getByRole('button', { name: '1000.0K', pressed: false })
    ).toBeVisible()

    used.focus()
    await user.keyboard('{Enter}')
    expect(navigate).not.toHaveBeenCalled()
    expect(useTokenCountDisplayStore.getState()).toMatchObject({
      expanded: true,
      collapsed: false,
    })

    await user.click(
      screen.getByRole('heading', { name: 'Aria the Cartographer' })
    )
    expect(navigate).toHaveBeenCalledWith({
      to: '/character/$modelName',
      params: { modelName: 'demo-character' },
    })
  })
})
