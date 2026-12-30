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
import { act, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { Rankings } from '../index'

const state = vi.hoisted(() => ({
  modelsLoaded: 0,
  shareLoaded: 0,
}))

vi.mock('../components/models-section', () => {
  state.modelsLoaded += 1
  return {
    ModelsSection: () => (
      <div data-testid='models-section'>Models chart section</div>
    ),
  }
})

vi.mock('../components/market-share-section', () => {
  state.shareLoaded += 1
  return {
    MarketShareSection: () => (
      <div data-testid='market-share-section'>Market share section</div>
    ),
  }
})

const snapshot = vi.hoisted(() => ({
  period: 'week',
  generated_at: '2026-12-01T00:00:00Z',
  models: [],
  vendors: [],
  top_movers: [],
  top_droppers: [],
  models_history: { models: [], points: [] },
  vendor_share_history: { vendors: [], points: [] },
}))

vi.mock('../hooks/use-rankings', () => ({
  useRankings: () => ({
    isLoading: false,
    error: null,
    data: { success: true, data: snapshot },
  }),
}))

vi.mock('@tanstack/react-router', () => ({
  useSearch: () => ({ period: 'week' }),
  useNavigate: () => vi.fn(),
}))

vi.mock('@/components/layout', () => ({
  PublicLayout: (props: { children: React.ReactNode }) => (
    <div>{props.children}</div>
  ),
}))

class MockIntersectionObserver implements IntersectionObserver {
  static instances: MockIntersectionObserver[] = []
  readonly root = null
  readonly rootMargin: string
  readonly scrollMargin = '0px'
  readonly thresholds = [0]
  readonly callback: IntersectionObserverCallback
  disconnect = vi.fn()
  observe = vi.fn()
  takeRecords = () => []
  unobserve = vi.fn()

  constructor(
    callback: IntersectionObserverCallback,
    options?: IntersectionObserverInit
  ) {
    this.callback = callback
    this.rootMargin = options?.rootMargin ?? ''
    MockIntersectionObserver.instances.push(this)
  }

  trigger(isIntersecting: boolean) {
    this.callback([{ isIntersecting } as IntersectionObserverEntry], this)
  }
}

beforeEach(() => {
  MockIntersectionObserver.instances = []
  vi.stubGlobal('IntersectionObserver', MockIntersectionObserver)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('rankings lazy chart sections', () => {
  it('renders the shell and defers chart sections until they approach the viewport', async () => {
    render(<Rankings />)

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Rankings' })
    ).toBeVisible()
    await waitFor(() => {
      expect(MockIntersectionObserver.instances.length).toBeGreaterThan(0)
    })
    expect(state.modelsLoaded).toBe(0)
    expect(state.shareLoaded).toBe(0)
    expect(screen.queryByTestId('models-section')).not.toBeInTheDocument()
    expect(screen.queryByTestId('market-share-section')).not.toBeInTheDocument()

    const observer = MockIntersectionObserver.instances[0]
    act(() => {
      observer.trigger(true)
    })

    expect(await screen.findByTestId('models-section')).toBeVisible()
    expect(await screen.findByTestId('market-share-section')).toBeVisible()
    expect(state.modelsLoaded).toBe(1)
    expect(state.shareLoaded).toBe(1)
    expect(observer.disconnect).toHaveBeenCalled()
  })

  it('renders chart sections immediately when IntersectionObserver is unavailable', async () => {
    vi.stubGlobal('IntersectionObserver', undefined)

    render(<Rankings />)

    expect(await screen.findByTestId('models-section')).toBeVisible()
    expect(await screen.findByTestId('market-share-section')).toBeVisible()
  })
})
