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
import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  QualityGroupScheduleNote,
  QualityPelicanCountdown,
} from '../components/quality-next-run'
import { resolveNextRunState } from '../lib/quality'

const now = Date.parse('2026-12-29T06:00:27Z')
const nextRunAt = '2026-12-29T07:00:00Z'

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date(now))
})

afterEach(() => {
  vi.useRealTimers()
})

describe('resolveNextRunState', () => {
  it('reports paused, running, due, countdown and unscheduled server states', () => {
    expect(
      resolveNextRunState({
        nextRunAt,
        running: true,
        active: false,
        nowMs: now,
      })
    ).toEqual({ kind: 'paused' })
    expect(
      resolveNextRunState({
        nextRunAt,
        running: true,
        active: true,
        nowMs: now,
      })
    ).toEqual({ kind: 'running' })
    expect(
      resolveNextRunState({
        nextRunAt,
        running: false,
        active: true,
        nowMs: now,
      })
    ).toEqual({ kind: 'countdown', seconds: 3573 })
    expect(
      resolveNextRunState({
        nextRunAt: '2026-12-29T06:00:27Z',
        running: false,
        active: true,
        nowMs: now,
      })
    ).toEqual({ kind: 'due' })
    expect(
      resolveNextRunState({
        nextRunAt: null,
        running: false,
        active: true,
        nowMs: now,
      })
    ).toEqual({ kind: 'unscheduled' })
  })
})

describe('schedule countdown leaves', () => {
  it('updates the pelican countdown every second', () => {
    render(
      <QualityPelicanCountdown
        nextRunAt={nextRunAt}
        running={false}
        configEnabled
      />
    )
    expect(screen.getByText('Next check in 59:33')).toBeInTheDocument()

    act(() => {
      vi.advanceTimersByTime(1000)
    })
    expect(screen.getByText('Next check in 59:32')).toBeInTheDocument()
  })

  it('uses the server next run for a group and pauses its own auto-scheduling', () => {
    const { rerender } = render(
      <QualityGroupScheduleNote
        lastCheckedAt='2026-12-29T05:50:39Z'
        nextRunAt={nextRunAt}
        running={false}
        configEnabled
        autoScheduleActive
      />
    )
    expect(
      screen.getByText('Synced 13:50:39 · Next round 59:33')
    ).toBeInTheDocument()

    rerender(
      <QualityGroupScheduleNote
        lastCheckedAt='2026-12-29T05:50:39Z'
        nextRunAt={nextRunAt}
        running={false}
        configEnabled
        autoScheduleActive={false}
      />
    )
    expect(
      screen.getByText('Synced 13:50:39 · Automatic checks paused')
    ).toBeInTheDocument()
    expect(screen.queryByText(/Next round/)).not.toBeInTheDocument()
  })
})
