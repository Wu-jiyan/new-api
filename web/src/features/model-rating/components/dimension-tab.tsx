import { RefreshCw, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { RatingBadge } from '@/features/pricing/components/rating-badge'
import { toIntlLocale } from '@/i18n/languages'
import { formatNumber } from '@/lib/format'

import {
  batchResetModelRatings,
  setAAScores,
  setDeepSweScore,
  syncAARatings,
  syncDeepSweRatings,
  updateRatingThresholds,
} from '../api'
import { DIMENSION_META, RATINGS_PAGE_SIZE } from '../constants'
import type {
  ModelRatingItem,
  RatingDimension,
  RatingThresholds,
  SyncSummary,
} from '../types'

/** 分档比例输入顺序，与阶梯顺序一致：从上往下累计的百分比。 */
const CUTOFF_FIELDS = ['ex', 'sss', 'ss', 's', 'a', 'b', 'c'] as const

/**
 * 与后端 RatingPercentiles.Valid 同一条规则：七个数严格递增，首个大于 0、
 * 末个小于 100。客户端只做提交前的自查，服务端校验仍是权威。
 */
function cutoffsValid(thresholds: RatingThresholds): boolean {
  let previous = 0
  for (const field of CUTOFF_FIELDS) {
    const value = thresholds[field]
    if (!Number.isFinite(value) || value <= previous || value >= 100) {
      return false
    }
    previous = value
  }
  return true
}

function ThresholdsCard(props: {
  dimension: RatingDimension
  thresholds: RatingThresholds
  onSaved: () => void
}) {
  const { t } = useTranslation()
  const [draft, setDraft] = useState(props.thresholds)
  const [saving, setSaving] = useState(false)
  const valid = cutoffsValid(draft)

  // 服务端阈值变化时同步草稿，避免保存后界面仍显示旧值。
  useEffect(() => {
    setDraft(props.thresholds)
  }, [props.thresholds])

  async function save() {
    setSaving(true)
    try {
      const retiered = await updateRatingThresholds(props.dimension, draft)
      props.onSaved()
      toast.success(
        retiered > 0
          ? t('Thresholds updated, retiered {{count}} models', {
              count: retiered,
            })
          : t('Thresholds updated')
      )
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t('Update failed'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card className='p-4'>
      <div className='flex flex-wrap items-center gap-x-3 gap-y-2 text-xs'>
        <span className='font-semibold'>{t('Tier thresholds')}</span>
        {CUTOFF_FIELDS.map((field) => (
          <label key={field} className='flex items-center gap-1'>
            <span className='uppercase'>{field} ≤</span>
            <Input
              className='h-7 w-16'
              type='number'
              min='0'
              max='100'
              step='0.1'
              // 空输入保持空白（NaN），不折成 0——0 本身是非法分档起点。
              value={Number.isFinite(draft[field]) ? draft[field] : ''}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  [field]: Number.parseFloat(e.target.value),
                })
              }
            />
            <span className='text-muted-foreground'>%</span>
          </label>
        ))}
        <Button
          size='sm'
          variant='outline'
          disabled={saving || !valid}
          onClick={() => void save()}
        >
          {t('Save thresholds')}
        </Button>
        {!valid && (
          <span className='text-destructive'>
            {t(
              'Tier cutoffs must strictly increase and stay between 0 and 100'
            )}
          </span>
        )}
        <span className='text-muted-foreground'>
          {props.dimension === 'deepswe'
            ? t('Saving retiers every DeepSWE model by the new thresholds')
            : t(
                'Tier is derived on read, so new thresholds take effect immediately'
              )}
        </span>
      </div>
    </Card>
  )
}

function ScoreRow(props: {
  item: ModelRatingItem
  dimension: RatingDimension
  locale: string | undefined
  onSave: (id: number, value: number) => Promise<void>
}) {
  const { t } = useTranslation()
  const meta = DIMENSION_META[props.dimension]
  const stored = props.item[meta.scoreField] ?? 0
  const [edited, setEdited] = useState<number | null>(null)
  const [saving, setSaving] = useState(false)

  const score = edited ?? stored
  const dirty = score !== stored
  // 档位走后端：按分数在全体已评分模型中的名次百分比分档。客户端看不到全榜，
  // 用阈值自己算会给出错误的档位，所以只展示后端返回的档位。
  const grade = props.item[meta.gradeField] ?? ''
  const isManual =
    meta.source === 'deepswe'
      ? props.item.rating_source === 'manual'
      : props.item.aa_source === 'manual'

  async function saveScore(next: number) {
    setSaving(true)
    try {
      await props.onSave(props.item.id, next)
      setEdited(null)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t('Save failed'))
    } finally {
      setSaving(false)
    }
  }

  return (
    // 手机上控件堆叠到名称下方：输入框 + 两个按钮固定宽度，横排会撑破视口。
    <div className='flex flex-col gap-2 rounded-lg border px-3 py-2 text-sm sm:flex-row sm:items-center sm:justify-between'>
      <div className='flex min-w-0 flex-wrap items-center gap-2'>
        <span className='truncate font-mono'>{props.item.model_name}</span>
        <RatingBadge rating={grade} />
        {isManual && <Badge variant='secondary'>{t('Manual')}</Badge>}
      </div>
      <div className='flex flex-wrap items-center gap-2 sm:shrink-0'>
        <div className='relative'>
          <Input
            aria-label={`${props.item.model_name} ${meta.label}`}
            className='h-7 w-20 pr-7 text-right'
            type='number'
            step='0.1'
            min='0'
            max='100'
            value={score || ''}
            placeholder={t('Score')}
            onChange={(e) => setEdited(Number(e.target.value))}
          />
          <span className='text-muted-foreground absolute top-1/2 right-2 -translate-y-1/2 text-[10px]'>
            %
          </span>
        </div>
        <Button
          size='sm'
          variant='outline'
          className='h-7'
          disabled={saving || !dirty}
          onClick={() => void saveScore(score)}
        >
          {t('Save')}
        </Button>
        {score > 0 && (
          <Button
            size='sm'
            variant='ghost'
            className='text-muted-foreground hover:text-destructive h-7 px-2'
            disabled={saving}
            onClick={() => {
              setEdited(0)
              void saveScore(0)
            }}
          >
            <Trash2 className='size-3.5' /> {t('Clear')}
          </Button>
        )}
      </div>
    </div>
  )
}

export function DimensionTab(props: {
  dimension: RatingDimension
  items: ModelRatingItem[]
  total: number
  page: number
  keyword: string
  thresholds: RatingThresholds
  deepsweSync: { last_sync_at: number; last_sync_num: number }
  aaKeySet: boolean
  onKeywordChange: (value: string) => void
  onPageChange: (page: number) => void
  onReload: () => void
}) {
  const { t, i18n } = useTranslation()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const meta = DIMENSION_META[props.dimension]
  const isDeepSwe = meta.source === 'deepswe'
  const [syncing, setSyncing] = useState(false)
  const [resetting, setResetting] = useState(false)
  const [syncResult, setSyncResult] = useState<SyncSummary | null>(null)

  const totalPages = Math.max(1, Math.ceil(props.total / RATINGS_PAGE_SIZE))

  // 同步状态提示：DeepSWE 显示上次同步时间，AA 未配置密钥时引导去设置页。
  let syncStatusCard = null
  if (isDeepSwe) {
    const lastSyncAt = props.deepsweSync.last_sync_at
    syncStatusCard = (
      <Card className='text-muted-foreground p-4 text-xs'>
        {lastSyncAt > 0
          ? t('Last sync: {{time}} · updated {{count}}', {
              time: new Date(lastSyncAt * 1000).toLocaleString(locale),
              count: props.deepsweSync.last_sync_num,
            })
          : t('Never synced')}
      </Card>
    )
  } else if (!props.aaKeySet) {
    syncStatusCard = (
      <Card className='border-primary/30 bg-primary/5 p-4 text-sm'>
        {t(
          'Artificial Analysis API key is not configured yet. Add it in Settings to enable sync.'
        )}
      </Card>
    )
  }

  async function doSync() {
    setSyncing(true)
    try {
      const res = isDeepSwe ? await syncDeepSweRatings() : await syncAARatings()
      setSyncResult({
        updated: res.updated,
        unchanged: res.unchanged,
        unmatched: res.unmatched,
        skippedManual: res.skipped_manual,
        // AA 同步只写入综合指数，列表展示该指数写入的分数。
        models: res.updated_models.map((m) => ({
          modelName: m.model_name,
          score: 'rating_score' in m ? m.rating_score : m.aa_intelligence_score,
        })),
      })
      toast.success(
        t('Sync completed, updated {{count}} models', { count: res.updated })
      )
      props.onReload()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t('Sync failed'))
    } finally {
      setSyncing(false)
    }
  }

  async function resetCurrentPage() {
    if (props.items.length === 0) return
    setResetting(true)
    try {
      const n = props.items.length
      await batchResetModelRatings(props.items.map((m) => m.id))
      toast.success(t('Cleared ratings for {{count}} models', { count: n }))
      props.onReload()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t('Clear failed'))
    } finally {
      setResetting(false)
    }
  }

  async function saveScore(id: number, value: number) {
    if (isDeepSwe) {
      await setDeepSweScore(id, value)
    } else {
      await setAAScores(id, { aa_intelligence_score: value })
    }
    toast.success(value > 0 ? t('Score saved') : t('Rating cleared'))
    props.onReload()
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
        <div className='flex items-center gap-2'>
          <Button
            size='sm'
            variant='outline'
            disabled={props.items.length === 0 || resetting}
            onClick={() => void resetCurrentPage()}
          >
            <Trash2 className='mr-1.5 size-4' />{' '}
            {t('Clear ratings on this page')}
          </Button>
          <Button
            size='sm'
            variant='outline'
            disabled={syncing}
            onClick={() => void doSync()}
          >
            <RefreshCw
              className={`mr-1.5 size-4 ${syncing ? 'animate-spin' : ''}`}
            />
            {t('Sync {{source}}', { source: meta.label })}
          </Button>
        </div>
      </div>

      <ThresholdsCard
        dimension={props.dimension}
        thresholds={props.thresholds}
        onSaved={() => void props.onReload()}
      />

      {syncStatusCard}

      {syncResult && (
        <Card className='border-primary/30 bg-primary/5 p-4'>
          <div className='flex items-center justify-between gap-2 text-sm'>
            <span className='font-semibold'>{t('Sync result')}</span>
            <Button
              size='sm'
              variant='ghost'
              className='h-6 px-2'
              onClick={() => setSyncResult(null)}
            >
              {t('Close')}
            </Button>
          </div>
          <div className='text-muted-foreground mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs'>
            <span className='text-green-600'>
              {t('Updated {{count}}', { count: syncResult.updated })}
            </span>
            <span>
              {t('Unchanged {{count}}', { count: syncResult.unchanged })}
            </span>
            <span>
              {t('Unmatched {{count}}', { count: syncResult.unmatched })}
            </span>
            <span>
              {t('Manual skipped {{count}}', {
                count: syncResult.skippedManual,
              })}
            </span>
          </div>
          {syncResult.models.length > 0 && (
            <div className='mt-2 max-h-32 space-y-1 overflow-y-auto'>
              {syncResult.models.map((m) => (
                <div
                  key={m.modelName}
                  className='flex items-center gap-2 text-xs'
                >
                  <span className='min-w-0 flex-1 truncate font-mono'>
                    {m.modelName}
                  </span>
                  <span className='text-muted-foreground shrink-0'>
                    {formatNumber(m.score, locale)}%
                  </span>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      <div className='space-y-1.5'>
        <div className='text-muted-foreground flex flex-wrap items-center justify-between gap-2 px-1 text-xs'>
          <span>
            {t('{{count}} models total', { count: props.total })} ·{' '}
            {t('rated on this page {{count}}', {
              count: props.items.filter((m) => (m[meta.scoreField] ?? 0) > 0)
                .length,
            })}
          </span>
          <span>
            {t(
              'Tier cannot be edited directly; it is derived from the score ranking'
            )}
          </span>
        </div>
        {props.items.map((item) => (
          <ScoreRow
            key={item.id}
            item={item}
            dimension={props.dimension}
            locale={locale}
            onSave={saveScore}
          />
        ))}
        {props.items.length === 0 && (
          <p className='text-muted-foreground py-10 text-center text-sm'>
            {t('No models')}
          </p>
        )}
        {totalPages > 1 && (
          <div className='text-muted-foreground flex items-center justify-between pt-3 text-xs'>
            <span>
              {t('Page {{page}} / {{total}}', {
                page: props.page,
                total: totalPages,
              })}
            </span>
            <div className='flex items-center gap-1.5'>
              <Button
                size='sm'
                variant='outline'
                disabled={props.page <= 1}
                onClick={() => props.onPageChange(props.page - 1)}
              >
                {t('Previous')}
              </Button>
              <Button
                size='sm'
                variant='outline'
                disabled={props.page >= totalPages}
                onClick={() => props.onPageChange(props.page + 1)}
              >
                {t('Next')}
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
