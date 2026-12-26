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
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { GroupBadge, GroupMultiplierBadge } from '@/components/group-badge'
import { formatBillingCurrencyFromUSD } from '@/lib/currency'
import type { GroupAccent } from '@/lib/group-accent'
import { cn } from '@/lib/utils'
import { useSystemConfigStore } from '@/stores/system-config-store'

export type GroupRatio = number | string | null | undefined

export const AUTO_GROUP_FRAME_CLASS_NAME =
  'border-primary/40 relative overflow-visible border shadow-sm shadow-primary/10'

type AutoGroupFlowBorderProps = {
  shouldReduceMotion: boolean
  appearance?: 'default' | 'subtle'
}

export function AutoGroupFlowBorder(props: AutoGroupFlowBorderProps) {
  if (props.shouldReduceMotion) return null

  return (
    <span
      aria-hidden='true'
      data-auto-group-flow-border='true'
      className={cn(
        'auto-group-flow-border pointer-events-none absolute -inset-px',
        props.appearance === 'subtle' && 'auto-group-flow-border-subtle'
      )}
    />
  )
}

type AutoGroupFrameProps = {
  children: ReactNode
  className?: string
  effect: 'badge' | 'ratio'
  shouldReduceMotion: boolean
}

export function AutoGroupFrame(props: AutoGroupFrameProps) {
  return (
    <span
      data-auto-group-frame='true'
      data-auto-group-effect={props.effect}
      className={cn(
        AUTO_GROUP_FRAME_CLASS_NAME,
        'inline-flex max-w-full shrink-0 rounded-4xl p-px',
        props.className
      )}
    >
      <AutoGroupFlowBorder shouldReduceMotion={props.shouldReduceMotion} />
      {props.children}
    </span>
  )
}

type GroupRatioBadgeProps = {
  isAuto?: boolean
  ratio: GroupRatio
  /** Flat per-request price the group charges instead of the ratio */
  forcedPrice?: number
  shouldReduceMotion?: boolean
}

export function GroupRatioBadge(props: GroupRatioBadgeProps) {
  const { t } = useTranslation()
  useSystemConfigStore((state) => state.config.currency)

  const hasRatio =
    props.ratio !== undefined && props.ratio !== null && props.ratio !== ''
  if (props.forcedPrice === undefined && !hasRatio) {
    return null
  }

  // A forced price is the amount actually charged, so it replaces the ratio
  // rather than being shown next to it.
  let forcedLabel: string | undefined
  if (props.forcedPrice !== undefined) {
    forcedLabel = formatBillingCurrencyFromUSD(props.forcedPrice, {
      digitsLarge: 4,
      digitsSmall: 4,
      abbreviate: false,
    })
  }

  return (
    <GroupMultiplierBadge
      ratio={
        forcedLabel === undefined && typeof props.ratio === 'number'
          ? props.ratio
          : undefined
      }
      label={
        forcedLabel ?? (typeof props.ratio === 'number' ? undefined : t('Auto'))
      }
      className={cn(
        props.isAuto &&
          'overflow-visible rounded-md border-primary/30 bg-primary/10 text-primary'
      )}
    >
      {props.isAuto && (
        <AutoGroupFlowBorder
          appearance='subtle'
          shouldReduceMotion={props.shouldReduceMotion ?? false}
        />
      )}
    </GroupMultiplierBadge>
  )
}

export function AutoGroupBadge(props: { shouldReduceMotion: boolean }) {
  return (
    <AutoGroupFrame
      effect='badge'
      shouldReduceMotion={props.shouldReduceMotion}
    >
      <GroupBadge group='auto' />
    </AutoGroupFrame>
  )
}

/** Short administrator-configured group badge, tinted with the group accent. */
export function GroupAccentBadge(props: {
  accent: GroupAccent
  children: ReactNode
  className?: string
}) {
  return (
    <span
      data-slot='api-key-group-badge'
      className={cn(
        'shrink-0 rounded-full border px-1.5 text-[10px] leading-4 font-medium',
        props.accent.badge,
        props.className
      )}
    >
      {props.children}
    </span>
  )
}
