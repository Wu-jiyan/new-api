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
import { api } from '@/lib/api'

import type { CandyBank, QualityResponse, RoundDetail } from './types'

export async function getGptQuality(): Promise<QualityResponse> {
  const res = await api.get('/api/quality/gpt', { optionalAuth: true })
  return res.data
}

export async function getRoundDetail(
  token: string
): Promise<{ success: boolean; message?: string; data: RoundDetail }> {
  const res = await api.get('/api/quality/gpt/round-detail', {
    params: { token },
    optionalAuth: true,
  })
  return res.data
}

export async function getCandyBank(): Promise<{
  success: boolean
  message?: string
  data: CandyBank
}> {
  const res = await api.get('/api/quality/gpt/bank', { optionalAuth: true })
  return res.data
}

/** Read the generated SVG markup of one result for the code view and download. */
export async function fetchSvgMarkup(url: string): Promise<string> {
  const res = await fetch(url, {
    credentials: 'same-origin',
    headers: { Accept: 'image/svg+xml' },
  })
  if (!res.ok) {
    throw new Error(`Artwork request failed with status ${res.status}`)
  }
  return res.text()
}
