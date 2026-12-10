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
import { render, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

type RouterStateSlice = {
  status: 'pending' | 'idle'
  location: { pathname: string }
  resolvedLocation?: { pathname: string }
}

const loadingBar = vi.hoisted(() => ({
  continuousStart: vi.fn(),
  complete: vi.fn(),
}))

let routerState: RouterStateSlice = {
  status: 'idle',
  location: { pathname: '/pricing' },
  resolvedLocation: { pathname: '/pricing' },
}

vi.mock('react-top-loading-bar', () => ({
  // 组件通过 ref 调用 continuousStart / complete，桩件把同一个句柄交给断言。
  default: function MockLoadingBar(props: {
    ref?: { current: typeof loadingBar | null }
  }) {
    if (props.ref) props.ref.current = loadingBar
    return null
  },
}))

vi.mock('@tanstack/react-router', () => ({
  useRouterState: (options?: {
    select: (state: RouterStateSlice) => unknown
  }) => (options ? options.select(routerState) : routerState),
}))

import { NavigationProgress } from '../navigation-progress'

describe('navigation progress bar', () => {
  beforeEach(() => {
    loadingBar.continuousStart.mockClear()
    loadingBar.complete.mockClear()
    routerState = {
      status: 'idle',
      location: { pathname: '/pricing' },
      resolvedLocation: { pathname: '/pricing' },
    }
  })

  // 筛选/翻页只改写 query，页面并没有换，加载条不该为此在顶部闪一下。
  it('does not start the bar when a filter rewrites the search on the same page', async () => {
    const { rerender } = render(<NavigationProgress />)

    routerState = {
      status: 'pending',
      location: { pathname: '/pricing' },
      resolvedLocation: { pathname: '/pricing' },
    }
    rerender(<NavigationProgress />)

    await waitFor(() => {
      expect(loadingBar.complete).toHaveBeenCalled()
    })
    expect(loadingBar.continuousStart).not.toHaveBeenCalled()
  })

  it('starts the bar when the navigation changes the pathname', async () => {
    const { rerender } = render(<NavigationProgress />)

    routerState = {
      status: 'pending',
      location: { pathname: '/pricing/deepseek-v4.1-flash' },
      resolvedLocation: { pathname: '/pricing' },
    }
    rerender(<NavigationProgress />)

    await waitFor(() => {
      expect(loadingBar.continuousStart).toHaveBeenCalled()
    })
  })
})
