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
import { RefreshCw } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { LoadingState } from '@/components/loading-state'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { RatingBadge } from '@/features/pricing/components/rating-badge'
import { getScoreDimensionLabels } from '@/features/pricing/constants'
import { isScoreDimension } from '@/features/pricing/lib/scores'
import { toIntlLocale } from '@/i18n/languages'
import { formatNumber } from '@/lib/format'

import { listAAEloRatings, syncAARatings } from '../api'
import type { AAEloBoard, AASyncStatus } from '../types'

/**
 * AA 图片/视频 Arena 的六个 Elo 榜。分数来自 AA 快照，只读展示；
 * 档位沿用 AA Intelligence 阈值，由后端按整榜名次算好后返回。
 */
export function AAEloTab(props: {
  keyword: string
  onKeywordChange: (value: string) => void
  reloadToken: number
  onReload: () => void
}) {
  const { t, i18n } = useTranslation()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const labels = getScoreDimensionLabels(t)
  const [boards, setBoards] = useState<AAEloBoard[]>([])
  const [aa, setAa] = useState<AASyncStatus | null>(null)
  const [loading, setLoading] = useState(true)
  const [syncing, setSyncing] = useState(false)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    async function load() {
      try {
        const res = await listAAEloRatings({ keyword: props.keyword })
        if (cancelled) return
        setBoards(res.data)
        setAa(res.aa ?? null)
      } catch (error) {
        if (cancelled) return
        toast.error(error instanceof Error ? error.message : t('Load failed'))
        setBoards([])
        setAa(null)
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [props.keyword, props.reloadToken, t])

  async function doSync() {
    setSyncing(true)
    try {
      const res = await syncAARatings()
      const failedBoards = Object.keys(res.aa_elo?.failed ?? {})
      if (failedBoards.length > 0) {
        const names = failedBoards.map((dimension) =>
          isScoreDimension(dimension) ? labels[dimension] : dimension
        )
        toast.warning(
          t('Some AA Elo boards failed to sync: {{boards}}', {
            boards: names.join(', '),
          })
        )
      } else {
        toast.success(t('AA Elo sync completed'))
      }
      props.onReload()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t('Sync failed'))
      // AA sync may have saved the Elo boards before the Intelligence part
      // reported an error; refresh so any persisted Elo update is visible.
      props.onReload()
    } finally {
      setSyncing(false)
    }
  }

  const populatedBoards = boards.filter((board) => board.rows.length > 0)
  let content = <LoadingState />
  if (!loading && populatedBoards.length === 0) {
    content = (
      <p className='text-muted-foreground py-10 text-center text-sm'>
        {t('No models')}
      </p>
    )
  } else if (!loading) {
    content = (
      <div className='space-y-4'>
        {populatedBoards.map((board) => (
          <Card key={board.dimension} className='min-w-0 p-4'>
            <div className='space-y-3'>
              <div className='flex flex-wrap items-center justify-between gap-x-3 gap-y-1'>
                <h3 className='text-sm font-semibold'>
                  {labels[board.dimension]}
                </h3>
                <span className='text-muted-foreground text-xs'>
                  {t('{{count}} models', { count: board.rows.length })}
                </span>
              </div>
              <div className='space-y-1.5'>
                {board.rows.map((row) => (
                  <div
                    key={row.model_name}
                    className='flex flex-col gap-1 rounded-lg border px-3 py-2 text-sm sm:flex-row sm:items-center sm:justify-between sm:gap-3'
                  >
                    <span className='min-w-0 font-mono break-words'>
                      {row.model_name}
                    </span>
                    <div className='flex shrink-0 flex-wrap items-center gap-2'>
                      <span className='font-mono tabular-nums'>
                        {formatNumber(row.elo, locale)}
                      </span>
                      <RatingBadge rating={row.rating} />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </Card>
        ))}
      </div>
    )
  }

  return (
    <div className='space-y-4'>
      <div className='flex flex-wrap items-center justify-between gap-3'>
        <Input
          className='max-w-xs'
          placeholder={t('Search model name')}
          value={props.keyword}
          onChange={(e) => props.onKeywordChange(e.target.value)}
        />
        <Button
          size='sm'
          variant='outline'
          disabled={syncing}
          onClick={() => void doSync()}
        >
          <RefreshCw
            className={`mr-1.5 size-4 ${syncing ? 'animate-spin' : ''}`}
          />
          {t('Sync {{source}}', { source: t('AA Elo') })}
        </Button>
      </div>

      <p className='text-muted-foreground text-xs'>
        {t(
          'AA Elo scores are synced from the Artificial Analysis image and video Arena boards and are read-only here. Tiers follow the AA Intelligence thresholds.'
        )}
      </p>

      {aa && !aa.api_key_set && (
        <Card className='border-primary/30 bg-primary/5 p-4 text-sm'>
          {t(
            'Artificial Analysis API key is not configured yet. Add it in Settings to enable sync.'
          )}
        </Card>
      )}

      {content}
    </div>
  )
}
