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
import { useRouterState } from '@tanstack/react-router'
import { useEffect, useRef } from 'react'
import LoadingBar, { type LoadingBarRef } from 'react-top-loading-bar'

export function NavigationProgress() {
  const ref = useRef<LoadingBarRef>(null)
  // 筛选条件、分页这类只改 query 的导航仍是同一次页面渲染，路由也会短暂
  // pending；只有真正换了 pathname 才算「跳页」。按这个口径订阅，既不会为
  // 一次筛选在顶部闪一条进度条，也不会因为状态对象每次都换新而整块重渲染。
  const navigatingToOtherPage = useRouterState({
    select: (state) =>
      state.status === 'pending' &&
      (state.resolvedLocation?.pathname ?? null) !== state.location.pathname,
  })

  useEffect(() => {
    if (navigatingToOtherPage) {
      ref.current?.continuousStart()
    } else {
      ref.current?.complete()
    }
  }, [navigatingToOtherPage])

  return (
    <LoadingBar color='var(--muted-foreground)' ref={ref} shadow height={2} />
  )
}
