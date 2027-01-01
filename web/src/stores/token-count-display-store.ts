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
import { create } from 'zustand'

/**
 * 全站 token 数量的显示口径。各页面历史默认不同（定价/排行榜默认紧凑，
 * 使用日志默认精确），所以默认状态（expanded 与 collapsed 都为 false）
 * 时每个展示点保留自己的 defaultMode；任意一处点击后，全站统一跟随用户
 * 在这次会话里的选择：expanded 表示强制精确，collapsed 表示强制紧凑。
 *
 * 纯展示偏好，不落 localStorage —— 刷新后回到各页面原来的默认口径。
 */
export type TokenCountDisplayMode = 'compact' | 'exact'

type TokenCountDisplayState = {
  /** 用户明确要求精确值（兼容旧 API：expanded === false 时旧页面为紧凑）。 */
  expanded: boolean
  /** 用户明确要求紧凑值（历史默认精确的页面点击后进入此状态）。 */
  collapsed: boolean
  /** 旧接口：在「紧凑 ↔ 精确」之间切换，默认视作紧凑。 */
  toggleExpanded: () => void
  /** 从当前展示的形态切换到另一种，用于保留各站点不同的默认口径。 */
  toggleFrom: (current: TokenCountDisplayMode) => void
  /** 回到各展示点自己的默认口径。 */
  reset: () => void
}

export const useTokenCountDisplayStore = create<TokenCountDisplayState>(
  (set) => ({
    expanded: false,
    collapsed: false,
    toggleExpanded: () =>
      set((state) => {
        if (state.expanded) return { expanded: false, collapsed: false }
        return { expanded: true, collapsed: false }
      }),
    toggleFrom: (current) =>
      set(
        current === 'compact'
          ? { expanded: true, collapsed: false }
          : { expanded: false, collapsed: true }
      ),
    reset: () => set({ expanded: false, collapsed: false }),
  })
)
