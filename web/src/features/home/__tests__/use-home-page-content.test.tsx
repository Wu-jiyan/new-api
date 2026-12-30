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
import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { handleServerError } from '@/lib/handle-server-error'

import { getHomePageContent } from '../api'
import { useHomePageContent } from '../hooks/use-home-page-content'
import type { HomePageContentResponse } from '../types'

vi.mock('../api', () => ({ getHomePageContent: vi.fn() }))
vi.mock('@/lib/handle-server-error', () => ({ handleServerError: vi.fn() }))

const mockGetHomePageContent = vi.mocked(getHomePageContent)
const STORAGE_KEY = 'home_page_content'

beforeEach(() => {
  localStorage.clear()
  mockGetHomePageContent.mockReset()
  vi.mocked(handleServerError).mockClear()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('useHomePageContent', () => {
  it('renders the cached custom page on the first render and swaps in the refreshed content', async () => {
    localStorage.setItem(STORAGE_KEY, '<h1>cached home</h1>')
    let resolveRequest!: (value: HomePageContentResponse) => void
    mockGetHomePageContent.mockReturnValue(
      new Promise<HomePageContentResponse>((resolve) => {
        resolveRequest = resolve
      })
    )

    const { result } = renderHook(() => useHomePageContent())

    expect(result.current.isLoaded).toBe(true)
    expect(result.current.content).toBe('<h1>cached home</h1>')

    await act(async () => {
      resolveRequest({ success: true, data: 'https://example.com/custom-home' })
    })

    await waitFor(() =>
      expect(result.current.content).toBe('https://example.com/custom-home')
    )
    expect(result.current.isUrl).toBe(true)
    expect(localStorage.getItem(STORAGE_KEY)).toBe(
      'https://example.com/custom-home'
    )
  })

  it('renders the default home immediately while the content request is still pending', () => {
    mockGetHomePageContent.mockReturnValue(
      new Promise<HomePageContentResponse>(() => {})
    )

    const { result } = renderHook(() => useHomePageContent())

    expect(result.current.isLoaded).toBe(true)
    expect(result.current.content).toBe('')
    expect(result.current.isUrl).toBe(false)
    expect(mockGetHomePageContent).toHaveBeenCalledTimes(1)
  })

  it('keeps the cached custom page when the refresh fails', async () => {
    localStorage.setItem(STORAGE_KEY, 'cached markdown')
    mockGetHomePageContent.mockRejectedValue(new Error('network down'))

    const { result } = renderHook(() => useHomePageContent())

    await waitFor(() => expect(handleServerError).toHaveBeenCalledTimes(1))
    expect(result.current.isLoaded).toBe(true)
    expect(result.current.content).toBe('cached markdown')
    expect(localStorage.getItem(STORAGE_KEY)).toBe('cached markdown')
  })

  it('clears stale cached content when the server reports no custom home', async () => {
    localStorage.setItem(STORAGE_KEY, 'old custom home')
    mockGetHomePageContent.mockResolvedValue({ success: true, data: '' })

    const { result } = renderHook(() => useHomePageContent())

    await waitFor(() => expect(result.current.content).toBe(''))
    expect(result.current.isLoaded).toBe(true)
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull()
  })

  it('aborts a hanging request after the timeout and keeps the default page without an error toast', async () => {
    vi.useFakeTimers()
    mockGetHomePageContent.mockImplementation(
      (signal?: AbortSignal) =>
        new Promise<HomePageContentResponse>((_resolve, reject) => {
          signal?.addEventListener('abort', () => {
            reject(new DOMException('Aborted', 'AbortError'))
          })
        })
    )

    const { result } = renderHook(() => useHomePageContent())

    const signal = mockGetHomePageContent.mock.calls[0]?.[0]
    expect(signal).toBeInstanceOf(AbortSignal)
    expect(signal?.aborted).toBe(false)

    await act(async () => {
      vi.advanceTimersByTime(10_000)
    })

    expect(signal?.aborted).toBe(true)
    expect(result.current.isLoaded).toBe(true)
    expect(result.current.content).toBe('')
    expect(handleServerError).not.toHaveBeenCalled()
  })

  it('aborts the in-flight refresh when the page unmounts', () => {
    mockGetHomePageContent.mockImplementation(
      (signal?: AbortSignal) =>
        new Promise<HomePageContentResponse>((_resolve, reject) => {
          signal?.addEventListener('abort', () => {
            reject(new DOMException('Aborted', 'AbortError'))
          })
        })
    )

    const { unmount } = renderHook(() => useHomePageContent())
    const signal = mockGetHomePageContent.mock.calls[0]?.[0]
    expect(signal?.aborted).toBe(false)

    unmount()

    expect(signal?.aborted).toBe(true)
    expect(handleServerError).not.toHaveBeenCalled()
  })
})
