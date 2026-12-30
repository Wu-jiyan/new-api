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
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { handleServerError } from '@/lib/handle-server-error'

import { getHomePageContent } from '../api'
import { Home } from '../index'
import type { HomePageContentResponse } from '../types'

vi.mock('@/components/layout', () => ({
  PublicLayout: (props: { children?: ReactNode }) => (
    <div data-testid='public-layout'>{props.children}</div>
  ),
}))
vi.mock('@/components/layout/components/footer', () => ({
  Footer: () => null,
}))
vi.mock('@/components/rich-content', () => ({
  RichContent: (props: { content: string }) => (
    <div data-testid='rich-content'>{props.content}</div>
  ),
}))
vi.mock('@/context/theme-provider', () => ({
  useTheme: () => ({ resolvedTheme: 'light' }),
}))
vi.mock('@/stores/auth-store', () => ({
  useAuthStore: () => ({ auth: { user: null } }),
}))
vi.mock('@/hooks/use-status', () => ({
  useStatus: () => ({
    status: { system_name: '二五云SI', docs_link: 'https://docs.example.com' },
  }),
}))
vi.mock('@lobehub/icons', () => ({
  CherryStudio: { Color: () => <span /> },
}))
vi.mock('@tanstack/react-router', async () => {
  const React = await import('react')
  return {
    Link: React.forwardRef(function LinkMock(
      props: { to?: string; className?: string; children?: ReactNode },
      ref: React.ForwardedRef<HTMLAnchorElement>
    ) {
      return (
        <a
          ref={ref}
          href={typeof props.to === 'string' ? props.to : undefined}
          className={props.className}
        >
          {props.children}
        </a>
      )
    }),
  }
})
vi.mock('../api', () => ({ getHomePageContent: vi.fn() }))
vi.mock('@/lib/handle-server-error', () => ({ handleServerError: vi.fn() }))

const mockGetHomePageContent = vi.mocked(getHomePageContent)
const STORAGE_KEY = 'home_page_content'
const DEFAULT_HERO_NAME = 'One API key for mainstream AI models'

beforeEach(() => {
  localStorage.clear()
  mockGetHomePageContent.mockReset()
  vi.mocked(handleServerError).mockClear()
})

describe('Home default template loading', () => {
  it('renders the default hero immediately while the custom content request hangs', () => {
    mockGetHomePageContent.mockReturnValue(
      new Promise<HomePageContentResponse>(() => {})
    )

    render(<Home />)

    expect(
      screen.getByRole('heading', { level: 1, name: DEFAULT_HERO_NAME })
    ).toBeInTheDocument()
    expect(screen.queryByText('Loading...')).not.toBeInTheDocument()
    expect(screen.queryByTestId('rich-content')).not.toBeInTheDocument()
    expect(screen.getByText(/二五云SI/)).toBeInTheDocument()
  })

  it('replaces the default template once custom content arrives', async () => {
    let resolveRequest!: (value: HomePageContentResponse) => void
    mockGetHomePageContent.mockReturnValue(
      new Promise<HomePageContentResponse>((resolve) => {
        resolveRequest = resolve
      })
    )

    render(<Home />)
    expect(
      screen.getByRole('heading', { level: 1, name: DEFAULT_HERO_NAME })
    ).toBeInTheDocument()

    await act(async () => {
      resolveRequest({ success: true, data: 'custom home body' })
    })

    expect(await screen.findByTestId('rich-content')).toHaveTextContent(
      'custom home body'
    )
    expect(
      screen.queryByRole('heading', { level: 1, name: DEFAULT_HERO_NAME })
    ).not.toBeInTheDocument()
  })

  it('keeps the default template when the custom content request fails', async () => {
    mockGetHomePageContent.mockRejectedValue(new Error('home unavailable'))

    render(<Home />)

    await waitFor(() => expect(handleServerError).toHaveBeenCalledTimes(1))
    expect(
      screen.getByRole('heading', { level: 1, name: DEFAULT_HERO_NAME })
    ).toBeInTheDocument()
    expect(screen.queryByTestId('rich-content')).not.toBeInTheDocument()
  })

  it('renders a cached custom page immediately while revalidating it in the background', () => {
    localStorage.setItem(STORAGE_KEY, '<h1>cached custom home</h1>')
    mockGetHomePageContent.mockReturnValue(
      new Promise<HomePageContentResponse>(() => {})
    )

    render(<Home />)

    expect(screen.getByTestId('rich-content')).toHaveTextContent(
      '<h1>cached custom home</h1>'
    )
    expect(
      screen.queryByRole('heading', { level: 1, name: DEFAULT_HERO_NAME })
    ).not.toBeInTheDocument()
  })
})
