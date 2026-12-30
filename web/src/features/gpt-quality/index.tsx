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
import { ChevronRight, CircleAlert, ImageOff } from 'lucide-react'
import { useCallback, useMemo, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { PublicLayout } from '@/components/layout'
import { Footer } from '@/components/layout/components/footer'
import { PageTransition } from '@/components/page-transition'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'

import { QualityFrameDialog } from './components/quality-frame-dialog'
import { QualityGalleryDialog } from './components/quality-gallery-dialog'
import { QualityGroupCard } from './components/quality-group-card'
import { QualityHeader } from './components/quality-header'
import { QualityReportDialog } from './components/quality-report-dialog'
import { QualityRulesDialog } from './components/quality-rules-dialog'
import { QualitySummary } from './components/quality-summary'
import { QualityToolbar } from './components/quality-toolbar'
import { useGptQuality } from './hooks/use-gpt-quality'
import { formatClock, formatInterval } from './lib/format'
import {
  buildDisplayGroups,
  computeSummary,
  filterGroups,
  resolveIntervals,
  type DisplayGroup,
  type GroupFilter,
} from './lib/quality'
import type { ReportTab } from './types'

type ModalState =
  | { kind: 'report'; groupId: string; index: number; tab: ReportTab }
  | { kind: 'gallery'; groupId: string }
  | { kind: 'frame'; groupId: string; index: number }
  | { kind: 'rules' }
  | null

export function QualityPage() {
  const { t } = useTranslation()
  const qualityQuery = useGptQuality()
  const snapshot = qualityQuery.data?.data ?? null
  const stale = qualityQuery.isError && snapshot != null
  const lastSyncAt =
    snapshot?.upstream_meta?.synced_at ?? snapshot?.server_time ?? null
  const nextRunAt = snapshot?.next_run_at ?? null
  const groups = useMemo(() => buildDisplayGroups(snapshot), [snapshot])
  const summary = useMemo(() => computeSummary(groups), [groups])
  const intervals = useMemo(
    () => resolveIntervals(snapshot?.upstream_meta ?? null),
    [snapshot]
  )
  const threshold = Number(snapshot?.upstream_meta?.jev_threshold ?? 0.6)
  const pelicanInterval = Number(snapshot?.config?.interval_minutes || 60)
  const configEnabled = snapshot?.config?.enabled !== false

  const [filter, setFilter] = useState<GroupFilter>('all')
  const [query, setQuery] = useState('')
  const [modal, setModal] = useState<ModalState>(null)
  const [refreshing, setRefreshing] = useState(false)

  const visibleGroups = useMemo(
    () => filterGroups(groups, filter, query),
    [groups, filter, query]
  )
  const automatorRunning = Boolean(snapshot?.running)

  const groupById = useCallback(
    (id: string): DisplayGroup | null =>
      groups.find((group) => group.id === id) ?? null,
    [groups]
  )

  const openReport = useCallback(
    (group: DisplayGroup, roundIndex: number | null, tab: ReportTab) => {
      const rounds = group.sync?.rounds ?? []
      const index =
        roundIndex == null
          ? Math.max(0, rounds.length - 1)
          : Math.max(0, Math.min(roundIndex, Math.max(0, rounds.length - 1)))
      setModal({ kind: 'report', groupId: group.id, index, tab })
    },
    []
  )

  const openGallery = useCallback((target: DisplayGroup) => {
    setModal({ kind: 'gallery', groupId: target.id })
  }, [])

  const openFrame = useCallback((target: DisplayGroup, index: number) => {
    setModal({ kind: 'frame', groupId: target.id, index })
  }, [])

  const refresh = () => {
    setRefreshing(true)
    void qualityQuery
      .refetch()
      .then((result) => {
        if (result.isError) {
          toast.error(t('Refresh failed, please try again later'))
        }
      })
      .catch(() => toast.error(t('Refresh failed, please try again later')))
      .finally(() => setRefreshing(false))
  }

  const reportGroup = modal?.kind === 'report' ? groupById(modal.groupId) : null
  const galleryGroup =
    modal?.kind === 'gallery' ? groupById(modal.groupId) : null
  const frameGroup = modal?.kind === 'frame' ? groupById(modal.groupId) : null

  let content: ReactNode
  if (qualityQuery.isLoading && !snapshot) {
    content = <QualityPageSkeleton />
  } else if (!snapshot) {
    content = (
      <Card className='py-0'>
        <ErrorState
          title={t('Unable to load the observation data')}
          description={
            qualityQuery.error instanceof Error
              ? qualityQuery.error.message
              : t('Please try again in a moment.')
          }
          onRetry={refresh}
        />
      </Card>
    )
  } else {
    content = (
      <>
        {stale && (
          <Alert variant='destructive'>
            <CircleAlert aria-hidden />
            <AlertTitle>{t('Connection interrupted')}</AlertTitle>
            <AlertDescription>
              {t('Showing data last synced at {{time}} (Beijing time).', {
                time: formatClock(lastSyncAt),
              })}
            </AlertDescription>
          </Alert>
        )}
        <QualitySummary
          stats={summary}
          intervals={intervals}
          threshold={threshold}
          nextRunAt={nextRunAt}
          running={automatorRunning}
          configEnabled={configEnabled}
        />
        <QualityToolbar
          filter={filter}
          onFilterChange={setFilter}
          query={query}
          onQueryChange={setQuery}
          counts={{
            all: summary.count,
            normal: summary.good,
            bad: summary.bad,
          }}
          lastSyncAt={lastSyncAt}
        />

        {visibleGroups.length > 0 ? (
          <div className='space-y-4'>
            {visibleGroups.map((group, index) => (
              <QualityGroupCard
                key={group.id}
                group={group}
                intervals={intervals}
                threshold={threshold}
                pelicanInterval={pelicanInterval}
                nextRunAt={nextRunAt}
                running={automatorRunning}
                configEnabled={configEnabled}
                priority={index === 0}
                onOpenReport={openReport}
                onOpenGallery={openGallery}
                onOpenFrame={openFrame}
              />
            ))}
          </div>
        ) : (
          <Card className='py-0'>
            <EmptyState
              icon={ImageOff}
              title={
                summary.count > 0
                  ? t('No matching group')
                  : t('No monitored group enabled')
              }
              action={
                summary.count > 0 ? (
                  <Button
                    type='button'
                    variant='outline'
                    size='sm'
                    onClick={() => {
                      setFilter('all')
                      setQuery('')
                    }}
                  >
                    {t('Clear filters')}
                  </Button>
                ) : null
              }
            />
          </Card>
        )}
      </>
    )
  }

  return (
    <PublicLayout showMainContainer={false}>
      <main className='relative'>
        <div
          aria-hidden
          className='pointer-events-none absolute inset-x-0 top-0 h-[420px] opacity-20 dark:opacity-[0.10]'
          style={{
            background: [
              'radial-gradient(ellipse 55% 45% at 25% 15%, oklch(0.72 0.16 250 / 70%) 0%, transparent 70%)',
              'radial-gradient(ellipse 45% 38% at 78% 20%, oklch(0.70 0.13 200 / 55%) 0%, transparent 70%)',
            ].join(', '),
            maskImage:
              'linear-gradient(to bottom, black 30%, transparent 100%)',
            WebkitMaskImage:
              'linear-gradient(to bottom, black 30%, transparent 100%)',
          }}
        />

        <PageTransition className='relative mx-auto w-full max-w-[1440px] space-y-4 px-3 pt-16 pb-8 sm:px-6 sm:pt-20 xl:px-8'>
          <QualityHeader
            unifiedInterval={intervals.unified}
            pelicanInterval={pelicanInterval}
            refreshing={refreshing}
            stale={stale}
            lastSyncAt={lastSyncAt}
            configEnabled={configEnabled}
            onOpenRules={() => setModal({ kind: 'rules' })}
            onRefresh={refresh}
          />

          {content}

          <div className='text-muted-foreground flex flex-col gap-2 border-t pt-3 text-[11px] sm:flex-row sm:items-center sm:justify-between'>
            <div className='min-w-0 space-y-1'>
              <p>
                {t(
                  'Live observation · jev / candy / fingerprint every {{interval}} · pelican SVG every {{pelicanInterval}} on the hour',
                  {
                    interval: formatInterval(intervals.unified, t),
                    pelicanInterval: formatInterval(pelicanInterval, t),
                  }
                )}
              </p>
              <p>{t('All times are shown in Beijing time (UTC+8)')}</p>
            </div>
            <Button
              type='button'
              variant='ghost'
              size='xs'
              className='shrink-0 gap-0.5 self-start sm:self-auto'
              onClick={() => setModal({ kind: 'rules' })}
            >
              {t('Check rules & question bank')}
              <ChevronRight aria-hidden />
            </Button>
          </div>
        </PageTransition>
      </main>

      <Footer />

      <QualityRulesDialog
        open={modal?.kind === 'rules'}
        onClose={() => setModal(null)}
        intervals={intervals}
        pelicanInterval={pelicanInterval}
        threshold={threshold}
      />
      <QualityReportDialog
        open={modal?.kind === 'report'}
        group={reportGroup}
        index={modal?.kind === 'report' ? modal.index : 0}
        tab={modal?.kind === 'report' ? modal.tab : 'jev'}
        intervals={intervals}
        threshold={threshold}
        onTabChange={(tab) =>
          setModal((current) =>
            current?.kind === 'report' ? { ...current, tab } : current
          )
        }
        onIndexChange={(index) =>
          setModal((current) =>
            current?.kind === 'report' ? { ...current, index } : current
          )
        }
        onClose={() => setModal(null)}
      />
      <QualityGalleryDialog
        open={modal?.kind === 'gallery'}
        group={galleryGroup}
        configEnabled={configEnabled}
        pelicanInterval={pelicanInterval}
        onClose={() => setModal(null)}
        onOpenFrame={(index) =>
          setModal((current) =>
            current?.kind === 'gallery'
              ? { kind: 'frame', groupId: current.groupId, index }
              : current
          )
        }
      />
      <QualityFrameDialog
        open={modal?.kind === 'frame'}
        group={frameGroup}
        index={modal?.kind === 'frame' ? modal.index : 0}
        pelicanPrompt={snapshot?.pelican_prompt ?? ''}
        onClose={() => setModal(null)}
        onIndexChange={(index) =>
          setModal((current) =>
            current?.kind === 'frame' ? { ...current, index } : current
          )
        }
        onOpenGallery={() =>
          setModal((current) =>
            current?.kind === 'frame'
              ? { kind: 'gallery', groupId: current.groupId }
              : current
          )
        }
      />
    </PublicLayout>
  )
}

function QualityPageSkeleton() {
  return (
    <div className='space-y-4'>
      <div className='grid grid-cols-2 gap-0 overflow-hidden rounded-xl border sm:grid-cols-4'>
        {[0, 1, 2, 3].map((cell) => (
          <div key={cell} className='space-y-2 px-4 py-4'>
            <Skeleton className='h-3 w-16' />
            <Skeleton className='h-6 w-12' />
            <Skeleton className='h-3 w-24' />
          </div>
        ))}
      </div>
      <div className='flex items-center justify-between gap-3'>
        <Skeleton className='h-8 w-56 rounded-full' />
        <Skeleton className='h-8 w-48' />
      </div>
      <Skeleton className='h-[320px] rounded-xl' />
    </div>
  )
}
