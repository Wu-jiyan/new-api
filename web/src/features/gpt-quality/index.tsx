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
import { ImageOff } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { PublicLayout } from '@/components/layout'
import { PageTransition } from '@/components/page-transition'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'

import { QualityArtworkCard } from './components/quality-artwork-card'
import { QualityGroupTabs } from './components/quality-group-tabs'
import { QualityRecordsSheet } from './components/quality-records-sheet'
import { QualityRunList } from './components/quality-run-list'
import { useGptQuality } from './hooks/use-gpt-quality'
import {
  resolveActiveGroup,
  resolveRunNeighbors,
  resolveSelectedRun,
} from './lib/runs'

export function QualityPage() {
  const { t } = useTranslation()
  const qualityQuery = useGptQuality()
  const snapshot = qualityQuery.data?.data
  const groups = snapshot?.groups ?? []
  const [activeGroupId, setActiveGroupId] = useState<string | null>(null)
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null)

  const activeGroup = resolveActiveGroup(groups, activeGroupId)
  const runs = activeGroup?.runs ?? []
  const selectedRun = resolveSelectedRun(runs, selectedRunId)
  const neighbors = resolveRunNeighbors(runs, selectedRun?.id ?? null)

  const selectGroup = (groupId: string) => {
    setActiveGroupId(groupId)
    setSelectedRunId(null)
  }
  const selectRun = (runId: string) => setSelectedRunId(runId)

  let statusLabel = t('Checks every {{minutes}} minutes', {
    minutes: snapshot?.interval_minutes ?? 60,
  })
  let statusDot = 'bg-emerald-500'
  if (qualityQuery.isLoading) {
    statusLabel = t('Reading detection configuration…')
    statusDot = 'bg-muted-foreground animate-pulse'
  } else if (snapshot?.config_enabled === false) {
    statusLabel = t('Automatic detection is paused')
    statusDot = 'bg-amber-500'
  }

  let workspace: ReactNode
  if (qualityQuery.isLoading) {
    workspace = <QualityWorkspaceSkeleton />
  } else if (!snapshot) {
    workspace = (
      <Card className='py-0'>
        <ErrorState
          title={t('Unable to load detection records')}
          description={
            qualityQuery.error instanceof Error
              ? qualityQuery.error.message
              : t('Please try again in a moment.')
          }
          onRetry={() => void qualityQuery.refetch()}
        />
      </Card>
    )
  } else if (!activeGroup) {
    workspace = (
      <Card className='py-0'>
        <EmptyState
          icon={ImageOff}
          title={t('No detection records in the last 24 hours.')}
          description={t('Records appear here once the next check finishes.')}
        />
      </Card>
    )
  } else {
    workspace = (
      <div className='space-y-4'>
        <div className='flex items-center justify-between gap-2'>
          <QualityGroupTabs
            groups={groups}
            activeGroupId={activeGroup.id}
            onSelect={selectGroup}
          />
          <QualityRecordsSheet
            className='lg:hidden'
            runs={runs}
            selectedRunId={selectedRun?.id ?? null}
            onSelectRun={selectRun}
          />
        </div>

        <div className='grid gap-4 lg:grid-cols-[300px_minmax(0,1fr)] lg:items-start'>
          <aside className='hidden lg:block'>
            <Card size='sm' className='gap-0 py-0'>
              <CardHeader className='flex flex-row items-center justify-between gap-2 border-b py-2.5'>
                <CardTitle className='text-xs font-medium'>
                  {t('Detection records')}
                </CardTitle>
                <span className='text-muted-foreground text-[11px] tabular-nums'>
                  {t('{{count}} records', { count: runs.length })}
                </span>
              </CardHeader>
              <CardContent className='py-2'>
                <div className='max-h-[min(68vh,640px)] overflow-y-auto overscroll-contain pr-2'>
                  <QualityRunList
                    runs={runs}
                    selectedRunId={selectedRun?.id ?? null}
                    onSelect={selectRun}
                  />
                </div>
              </CardContent>
            </Card>
          </aside>

          <div className='min-w-0'>
            {selectedRun ? (
              <QualityArtworkCard
                group={activeGroup}
                run={selectedRun}
                neighbors={neighbors}
                onSelectRun={selectRun}
              />
            ) : (
              <Card className='py-0'>
                <EmptyState
                  icon={ImageOff}
                  title={t('No detection records in the last 24 hours.')}
                  description={t(
                    'Records appear here once the next check finishes.'
                  )}
                />
              </Card>
            )}
          </div>
        </div>
      </div>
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

        <PageTransition className='relative mx-auto w-full max-w-[1280px] space-y-6 px-3 pt-16 pb-10 sm:px-6 sm:pt-20 sm:pb-12 xl:px-8'>
          <header className='flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between'>
            <div className='space-y-2'>
              <h1 className='text-[clamp(1.75rem,4vw,2.5rem)] leading-[1.15] font-bold tracking-tight'>
                {t('Degradation check')}
              </h1>
              <p className='text-muted-foreground/80 max-w-2xl text-sm'>
                {t('Same prompt, same pelican, observed over time.')}
              </p>
            </div>
            <div className='flex flex-col gap-1 sm:items-end sm:text-right'>
              <span className='text-muted-foreground inline-flex items-center gap-1.5 text-xs'>
                <span
                  aria-hidden
                  className={cn('size-1.5 rounded-full', statusDot)}
                />
                {statusLabel}
              </span>
              {snapshot && (
                <span className='text-muted-foreground/80 text-xs tabular-nums'>
                  {t('{{model}} · Last 24 hours', { model: snapshot.model })}
                </span>
              )}
            </div>
          </header>

          {workspace}

          <footer className='text-muted-foreground flex flex-col gap-1 border-t pt-4 text-xs sm:flex-row sm:items-center sm:justify-between'>
            <p>
              {t(
                "One artwork is only an observation and does not determine a model's identity or capability."
              )}
            </p>
            <p className='shrink-0'>{t('二五云SI · 输出质量观察')}</p>
          </footer>
        </PageTransition>
      </main>
    </PublicLayout>
  )
}

function QualityWorkspaceSkeleton() {
  return (
    <div className='space-y-4'>
      <Skeleton className='h-9 w-72 max-w-full rounded-full' />
      <div className='grid gap-4 lg:grid-cols-[300px_minmax(0,1fr)] lg:items-start'>
        <Skeleton className='hidden h-[420px] rounded-xl lg:block' />
        <Skeleton className='h-[min(48vh,420px)] rounded-xl' />
      </div>
    </div>
  )
}
