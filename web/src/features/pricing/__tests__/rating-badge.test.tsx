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
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { MODEL_GRADES } from '@/features/model-rating/grades'

import { RatingBadge } from '../components/rating-badge'

describe('model grade badge', () => {
  it('renders every grade with its own ascending badge colour', () => {
    render(
      <>
        {MODEL_GRADES.map((grade) => (
          <RatingBadge key={grade} rating={grade} />
        ))}
      </>
    )

    // 顺序即强弱：D → EX，每个档位都渲染出自己的字母
    for (const grade of MODEL_GRADES) {
      expect(screen.getByText(grade)).toBeVisible()
    }
    // 配色取自共享阶梯：最低档是灰、最高档是玫红描金
    expect(screen.getByText('D').className).toContain('bg-slate-500')
    expect(screen.getByText('EX').className).toContain('from-rose-600')
  })

  it('keeps an unknown grade visible with the neutral fallback', () => {
    render(<RatingBadge rating='ZZ9' />)

    // 渲染成空白会让读者以为「没有档位」，实际只是前端不认识这个值
    const badge = screen.getByText('ZZ9')
    expect(badge).toBeVisible()
    expect(badge.className).toContain('bg-muted')
    expect(badge.className).not.toContain('bg-rose-600')
  })

  it('renders nothing when the model has no grade at all', () => {
    const { container } = render(<RatingBadge rating='' />)

    expect(container.querySelector('span')).toBeNull()
  })
})
