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
import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { api } from '@/lib/api'

import { useGptQuality } from '../hooks/use-gpt-quality'
import {
  QUALITY_POLL_IDLE_MS,
  QUALITY_POLL_MAX_MS,
  QUALITY_POLL_MIN_MS,
  qualityPollIntervalMs,
} from '../lib/polling'
import type { QualitySnapshot } from '../types'

const start = Date.parse('2026-12-29T06:00:00Z')

function makeSnapshot(
  overrides: Partial<QualitySnapshot> = {}
): QualitySnapshot {
  return {
    server_time: '2026-12-29T06:00:00Z',
    next_run_at: '2026-12-29T06:00:30Z',
    running: false,
    config: { enabled: true, interval_minutes: 60 },
    upstream_meta: {
      jev_interval_min: 10,
      candy_interval_min: 10,
      dubias_interval_min: 10,
      synced_at: '2026-12-29T06:00:00Z',
    },
    targets: [
      {
        id: 'gpt-pro',
        enabled: true,
        upstream_sync: {
          auto_schedule_active: true,
          last_checked_at: '2026-12-29T05:55:00Z',
        },
      },
    ],
    ...overrides,
  }
}

let visibility: DocumentVisibilityState = 'visible'
let originalVisibility: PropertyDescriptor | undefined

function setVisibility(next: DocumentVisibilityState, notify = false) {
  visibility = next
  if (notify) window.dispatchEvent(new Event('visibilitychange'))
}

async function flush(ms = 0) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

function Probe() {
  const query = useGptQuality()
  return <span>{query.data?.data.server_time ?? query.status}</span>
}

function renderProbe() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return render(
    <QueryClientProvider client={client}>
      <Probe />
    </QueryClientProvider>
  )
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date(start))
  visibility = 'visible'
  originalVisibility = Object.getOwnPropertyDescriptor(
    document,
    'visibilityState'
  )
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => visibility,
  })
})

afterEach(() => {
  vi.useRealTimers()
  if (originalVisibility) {
    Object.defineProperty(document, 'visibilityState', originalVisibility)
  } else {
    Reflect.deleteProperty(document, 'visibilityState')
  }
})

describe('qualityPollIntervalMs', () => {
  it('stops polling when automatic checks are disabled', () => {
    const snapshot = makeSnapshot({ config: { enabled: false } })
    expect(qualityPollIntervalMs(snapshot, start)).toBe(false)
  })

  it('speeds up near the next scheduled change without going below 60s', () => {
    const snapshot = makeSnapshot()
    expect(qualityPollIntervalMs(snapshot, start)).toBe(QUALITY_POLL_MIN_MS)
    expect(QUALITY_POLL_MIN_MS).toBeGreaterThanOrEqual(60_000)
  })

  it('backs off to two to five minutes away from the next scheduled change', () => {
    const idle = makeSnapshot({ next_run_at: '2026-12-29T06:08:00Z' })
    expect(qualityPollIntervalMs(idle, start)).toBe(QUALITY_POLL_IDLE_MS)
    const far = makeSnapshot({
      next_run_at: '2026-12-29T08:00:00Z',
      targets: [],
    })
    expect(qualityPollIntervalMs(far, start)).toBe(QUALITY_POLL_MAX_MS)
    expect(QUALITY_POLL_IDLE_MS).toBeGreaterThanOrEqual(120_000)
    expect(QUALITY_POLL_MAX_MS).toBeLessThanOrEqual(300_000)
  })

  it('uses the fastest cadence while a run is active and backs off after failures', () => {
    const running = makeSnapshot({ running: true })
    expect(qualityPollIntervalMs(running, start)).toBe(QUALITY_POLL_MIN_MS)
    expect(qualityPollIntervalMs(running, start, { failed: true })).toBe(
      QUALITY_POLL_IDLE_MS
    )
  })

  it('ignores a paused group when looking for the next eligible check', () => {
    const snapshot = makeSnapshot({
      next_run_at: null,
      targets: [
        {
          id: 'gpt-enterprise',
          enabled: true,
          upstream_sync: {
            auto_schedule_active: false,
            last_checked_at: '2026-12-29T05:59:00Z',
          },
        },
      ],
    })
    expect(qualityPollIntervalMs(snapshot, start)).toBe(QUALITY_POLL_IDLE_MS)
  })
})

describe('useGptQuality polling', () => {
  it('waits at least 60 seconds before the next automatic poll', async () => {
    const getSpy = vi.spyOn(api, 'get').mockImplementation(async () => ({
      data: { success: true, data: makeSnapshot() },
    }))
    renderProbe()
    await flush()
    expect(getSpy).toHaveBeenCalledTimes(1)
    expect(screen.getByText('2026-12-29T06:00:00Z')).toBeInTheDocument()

    await flush(59_000)
    expect(getSpy).toHaveBeenCalledTimes(1)
    await flush(1_500)
    expect(getSpy).toHaveBeenCalledTimes(2)
  })

  it('does not poll while automatic checks are disabled', async () => {
    const getSpy = vi.spyOn(api, 'get').mockImplementation(async () => ({
      data: {
        success: true,
        data: makeSnapshot({ config: { enabled: false } }),
      },
    }))
    renderProbe()
    await flush()
    expect(getSpy).toHaveBeenCalledTimes(1)

    await flush(20 * 60_000)
    expect(getSpy).toHaveBeenCalledTimes(1)
  })

  it('retries at most once per cycle after a failed poll', async () => {
    const getSpy = vi
      .spyOn(api, 'get')
      .mockRejectedValue(new Error('Network down'))
    renderProbe()
    await flush()
    expect(getSpy).toHaveBeenCalledTimes(1)

    await flush(10_000)
    expect(getSpy).toHaveBeenCalledTimes(1)
    await flush(170_500)
    expect(getSpy).toHaveBeenCalledTimes(2)
  })

  it('skips polling while the page is hidden and refreshes when visible again', async () => {
    const getSpy = vi.spyOn(api, 'get').mockImplementation(async () => ({
      data: { success: true, data: makeSnapshot() },
    }))
    setVisibility('hidden')
    renderProbe()
    await flush()
    expect(getSpy).toHaveBeenCalledTimes(1)

    await flush(5 * 60_000)
    expect(getSpy).toHaveBeenCalledTimes(1)

    setVisibility('visible', true)
    await flush()
    expect(getSpy).toHaveBeenCalledTimes(2)
  })
})
