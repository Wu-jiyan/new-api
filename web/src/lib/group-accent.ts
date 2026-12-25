/**
 * Group accent colours.
 *
 * The administrator picks a palette name per billing group, never a raw colour
 * value: the console owns the actual classes so light and dark themes keep
 * readable contrast and the palette stays consistent across the model square,
 * the API-key group picker and the admin editors.
 *
 * Class strings are written out literally because Tailwind only emits classes
 * it can see in source; building them from the palette key would drop them.
 */

export type GroupAccent = {
  /** Left accent bar / card edge */
  bar: string
  /** Tinted surface for the card body */
  surface: string
  /** Text colour for a bare group name outside a tinted surface */
  text: string
  /** Badge text on a tinted background */
  badge: string
  /** Small solid dot used in compact lists */
  dot: string
  /** Border used when the accent must read as a border, not a fill */
  border: string
}

/** Administrator-configured presentation of a billing group. */
export type GroupMeta = {
  /** Palette name resolved by `getGroupAccent` */
  color?: string
  /** Short label rendered next to the group name */
  badge?: string
  /** Lobe icon name */
  icon?: string
}

const NEUTRAL_ACCENT: GroupAccent = {
  bar: 'bg-muted-foreground/35',
  surface: 'bg-transparent',
  text: 'text-muted-foreground',
  badge: 'border-muted-foreground/30 bg-muted text-muted-foreground',
  dot: 'bg-muted-foreground/50',
  border: 'border-border',
}

export const GROUP_ACCENTS: Record<string, GroupAccent> = {
  slate: {
    bar: 'bg-slate-400',
    surface: 'bg-slate-500/[0.04]',
    text: 'text-slate-700 dark:text-slate-300',
    badge:
      'border-slate-500/30 bg-slate-500/10 text-slate-700 dark:text-slate-300',
    dot: 'bg-slate-400',
    border: 'border-slate-400/40',
  },
  blue: {
    bar: 'bg-blue-500',
    surface: 'bg-blue-500/[0.04]',
    text: 'text-blue-700 dark:text-blue-300',
    badge: 'border-blue-500/30 bg-blue-500/10 text-blue-700 dark:text-blue-300',
    dot: 'bg-blue-500',
    border: 'border-blue-400/40',
  },
  cyan: {
    bar: 'bg-cyan-500',
    surface: 'bg-cyan-500/[0.04]',
    text: 'text-cyan-700 dark:text-cyan-300',
    badge: 'border-cyan-500/30 bg-cyan-500/10 text-cyan-700 dark:text-cyan-300',
    dot: 'bg-cyan-500',
    border: 'border-cyan-400/40',
  },
  teal: {
    bar: 'bg-teal-500',
    surface: 'bg-teal-500/[0.04]',
    text: 'text-teal-700 dark:text-teal-300',
    badge: 'border-teal-500/30 bg-teal-500/10 text-teal-700 dark:text-teal-300',
    dot: 'bg-teal-500',
    border: 'border-teal-400/40',
  },
  emerald: {
    bar: 'bg-emerald-500',
    surface: 'bg-emerald-500/[0.04]',
    text: 'text-emerald-700 dark:text-emerald-300',
    badge:
      'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
    dot: 'bg-emerald-500',
    border: 'border-emerald-400/40',
  },
  lime: {
    bar: 'bg-lime-500',
    surface: 'bg-lime-500/[0.04]',
    text: 'text-lime-700 dark:text-lime-300',
    badge: 'border-lime-600/30 bg-lime-500/10 text-lime-700 dark:text-lime-300',
    dot: 'bg-lime-500',
    border: 'border-lime-500/40',
  },
  amber: {
    bar: 'bg-amber-500',
    surface: 'bg-amber-500/[0.04]',
    text: 'text-amber-700 dark:text-amber-300',
    badge:
      'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300',
    dot: 'bg-amber-500',
    border: 'border-amber-400/40',
  },
  orange: {
    bar: 'bg-orange-500',
    surface: 'bg-orange-500/[0.04]',
    text: 'text-orange-700 dark:text-orange-300',
    badge:
      'border-orange-500/30 bg-orange-500/10 text-orange-700 dark:text-orange-300',
    dot: 'bg-orange-500',
    border: 'border-orange-400/40',
  },
  red: {
    bar: 'bg-red-500',
    surface: 'bg-red-500/[0.04]',
    text: 'text-red-700 dark:text-red-300',
    badge: 'border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300',
    dot: 'bg-red-500',
    border: 'border-red-400/40',
  },
  pink: {
    bar: 'bg-pink-500',
    surface: 'bg-pink-500/[0.04]',
    text: 'text-pink-700 dark:text-pink-300',
    badge: 'border-pink-500/30 bg-pink-500/10 text-pink-700 dark:text-pink-300',
    dot: 'bg-pink-500',
    border: 'border-pink-400/40',
  },
  violet: {
    bar: 'bg-violet-500',
    surface: 'bg-violet-500/[0.04]',
    text: 'text-violet-700 dark:text-violet-300',
    badge:
      'border-violet-500/30 bg-violet-500/10 text-violet-700 dark:text-violet-300',
    dot: 'bg-violet-500',
    border: 'border-violet-400/40',
  },
  indigo: {
    bar: 'bg-indigo-500',
    surface: 'bg-indigo-500/[0.04]',
    text: 'text-indigo-700 dark:text-indigo-300',
    badge:
      'border-indigo-500/30 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300',
    dot: 'bg-indigo-500',
    border: 'border-indigo-400/40',
  },
}

/** Palette names offered by the administrator editor, in display order. */
export const GROUP_ACCENT_NAMES = Object.keys(GROUP_ACCENTS)

/**
 * Accent classes for a configured colour name. An unknown or missing name falls
 * back to the neutral treatment instead of throwing, so a removed palette entry
 * never breaks a page.
 */
export function getGroupAccent(color?: string | null): GroupAccent {
  if (!color) return NEUTRAL_ACCENT
  return GROUP_ACCENTS[color.trim().toLowerCase()] ?? NEUTRAL_ACCENT
}
