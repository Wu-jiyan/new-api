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
import type { TOptions } from 'i18next'

import { toIntlLocale } from '@/i18n/languages'

import { flattenBinary } from './display'
import { compileBillingExpression } from './parser'
import { TIME_FUNCTIONS, type ExpressionNode, type TimeFunction } from './types'

type Translate = (key: string, options?: TOptions) => string
type Description = {
  text: string
  kind: 'calendar' | 'clock' | 'combined' | 'holiday-exclusion'
  timezone: string
  /** True when the description came from time conditions (clock/calendar). */
  hasTime?: boolean
  /** Binding strength, used to decide where parentheses are required. */
  precedence: 'atom' | 'not' | 'and' | 'or'
}

/** Wrap a child description when joining it would otherwise change the meaning. */
function grouped(description: Description, parent: 'and' | 'or'): string {
  if (parent === 'and' && description.precedence === 'or') {
    return `(${description.text})`
  }
  if (parent === 'or' && description.precedence === 'and') {
    return `(${description.text})`
  }
  return description.text
}

const COMPARISON_SYMBOLS: Record<string, string> = {
  '<=': '≤',
  '>=': '≥',
  '==': '=',
  '!=': '≠',
}
type TimeComparison = {
  name: TimeFunction
  timezone: string
  operator: string
  value: number
}
const DOMAINS: Record<TimeFunction, [number, number]> = {
  hour: [0, 24],
  minute: [0, 60],
  weekday: [0, 7],
  month: [1, 13],
  day: [1, 32],
}

function timeComparison(node: ExpressionNode): TimeComparison | null {
  if (
    node.kind !== 'binary' ||
    !['==', '>=', '>', '<=', '<'].includes(node.operator) ||
    node.left.kind !== 'call' ||
    !(TIME_FUNCTIONS as readonly string[]).includes(node.left.name) ||
    node.left.args[0].kind !== 'literal' ||
    typeof node.left.args[0].value !== 'string' ||
    node.right.kind !== 'literal' ||
    typeof node.right.value !== 'number' ||
    !Number.isInteger(node.right.value)
  ) {
    return null
  }
  return {
    name: node.left.name as TimeFunction,
    timezone: node.left.args[0].value.trim() || 'UTC',
    operator: node.operator,
    value: node.right.value,
  }
}

type ProbeComparison = {
  source: 'header' | 'param'
  name: string
  mode: 'equals' | 'contains' | 'present'
  value: string
  negated?: boolean
  /** The probe is wrapped in lower()/upper(), so the case never decides the match. */
  caseInsensitive?: boolean
}

/** `header("k")` / `param("a.b")` with a non-empty literal key. */
function probeCall(node: ExpressionNode): ProbeComparison | null {
  // Admins normalise a probe before comparing it (`lower(string(param("k") ?? ""))`).
  // The wrappers do not change which request field is read, only how it compares.
  let inner = node
  let caseInsensitive = false
  for (;;) {
    // A defaulted probe (`param("k") ?? "1K"`) compares the same field; the
    // default only decides what a request without the field is treated as.
    if (inner.kind === 'binary' && inner.operator === '??') {
      inner = inner.left
      continue
    }
    if (inner.kind !== 'call') break
    if (inner.name === 'lower' || inner.name === 'upper') {
      caseInsensitive = true
    } else if (inner.name !== 'string') {
      break
    }
    const argument = inner.args[0]
    if (!argument) return null
    inner = argument
  }
  if (
    inner.kind !== 'call' ||
    (inner.name !== 'header' && inner.name !== 'param')
  ) {
    return null
  }
  const key = inner.args[0]
  if (key?.kind !== 'literal' || typeof key.value !== 'string') return null
  const name = key.value.trim()
  if (!name) return null
  return {
    source: inner.name,
    name,
    mode: 'present',
    value: '',
    ...(caseInsensitive ? { caseInsensitive: true } : {}),
  }
}

/**
 * Header/body probe conditions in the forms the engine accepts:
 * `header(k) == "v"`, `header(k) != "v"`, `header(k) != ""`, `has(header(k), "v")`
 * and the `param(...)` equivalents.
 */
function probeComparison(node: ExpressionNode): ProbeComparison | null {
  if (node.kind === 'call' && node.name === 'has' && node.args.length === 2) {
    const [inner, needle] = node.args
    const call = inner ? probeCall(inner) : null
    if (
      !call ||
      needle.kind !== 'literal' ||
      typeof needle.value !== 'string' ||
      !needle.value
    ) {
      return null
    }
    return { ...call, mode: 'contains', value: needle.value }
  }
  if (
    node.kind !== 'binary' ||
    (node.operator !== '==' && node.operator !== '!=')
  ) {
    return null
  }
  const call = probeCall(node.left)
  if (!call) return null
  const right = node.right
  if (right.kind !== 'literal' || typeof right.value !== 'string') return null
  if (right.value === '') {
    return node.operator === '!=' ? call : null
  }
  return {
    ...call,
    mode: 'equals',
    value: right.value,
    ...(node.operator === '!=' ? { negated: true } : {}),
  }
}

/**
 * Comparisons whose negation reads better as the flipped operator.
 *
 * `!(len <= 272000)` is `输入长度 > 272,000`, not `非(输入长度 ≤ 272,000)`;
 * `has(...)` and presence probes have no flipped form and keep the wrapper.
 */
function isInvertibleComparison(node: ExpressionNode): boolean {
  if (
    node.kind !== 'binary' ||
    !Object.hasOwn(FLIPPED_OPERATORS, node.operator)
  ) {
    return false
  }
  if (
    node.left.kind === 'variable' &&
    ['p', 'c', 'len'].includes(node.left.name) &&
    node.right.kind === 'literal' &&
    typeof node.right.value === 'number'
  ) {
    return true
  }
  return probeComparison(node)?.mode === 'equals'
}

function describeTimeRange(
  comparisons: TimeComparison[],
  t: Translate,
  locale: string
): Description | null {
  const first = comparisons[0]
  let [start, end] = DOMAINS[first.name]
  for (const comparison of comparisons) {
    switch (comparison.operator) {
      case '>=':
        start = Math.max(start, comparison.value)
        break
      case '>':
        start = Math.max(start, comparison.value + 1)
        break
      case '<':
        end = Math.min(end, comparison.value)
        break
      case '<=':
        end = Math.min(end, comparison.value + 1)
        break
      case '==':
        start = Math.max(start, comparison.value)
        end = Math.min(end, comparison.value + 1)
        break
    }
  }
  if (start >= end) return null
  let text: string
  let kind: Description['kind'] = 'calendar'
  if (first.name === 'hour') {
    kind = 'clock'
    text = t('{{start}}–{{end}}', {
      start: `${String(start).padStart(2, '0')}:00`,
      end: `${String(end).padStart(2, '0')}:00`,
    })
  } else if (first.name === 'weekday') {
    const formatter = new Intl.DateTimeFormat(toIntlLocale(locale), {
      weekday: 'short',
      timeZone: 'UTC',
    })
    // 2026-01-04 is Sunday, matching Go's weekday numbering.
    const from = formatter.format(new Date(Date.UTC(2026, 0, 4 + start)))
    const to = formatter.format(new Date(Date.UTC(2026, 0, 4 + end - 1)))
    text =
      start === end - 1
        ? from
        : t('{{start}}–{{end}}', { start: from, end: to })
  } else {
    const labels: Record<string, string> = {
      minute: 'Minute',
      month: 'Month',
      day: 'Day',
    }
    const values =
      start === end - 1
        ? String(start)
        : t('{{start}}–{{end}}', { start, end: end - 1 })
    text = `${t(labels[first.name])}: ${values}`
  }
  return {
    text,
    kind,
    timezone: first.timezone,
    hasTime: true,
    precedence: 'atom',
  }
}

/** Operators that read better flipped than wrapped in a negation. */
const FLIPPED_OPERATORS: Record<string, string> = {
  '<=': '>',
  '<': '>=',
  '>=': '<',
  '>': '<=',
  '==': '!=',
  '!=': '==',
}

function describeBillingCondition(
  node: ExpressionNode,
  t: Translate,
  locale: string,
  invert = false
): Description | null {
  const negated = node.kind === 'unary' && node.operator === '!'
  const predicate = negated ? node.operand : node
  if (predicate.kind === 'call' && predicate.name === 'holiday') {
    return {
      text: negated ? t('Non-holiday in China') : t('Chinese public holiday'),
      kind: negated ? 'holiday-exclusion' : 'calendar',
      timezone: 'Asia/Shanghai',
      hasTime: true,
      precedence: 'atom',
    }
  }
  if (negated) {
    // A negated comparison flips its operator (x ≠ v, 输入长度 > 272000) instead
    // of printing "非(...)", which is unreadable when the chain is long.
    const invertible = isInvertibleComparison(node.operand)
    const description = describeBillingCondition(
      node.operand,
      t,
      locale,
      invertible ? !invert : invert
    )
    if (!description) return null
    if (invertible) return description
    // Time descriptions read naturally as "outside these times"; every other
    // condition is a plain negation of a grouped expression.
    if (description.hasTime) {
      return {
        ...description,
        text: t('Outside these times: {{condition}}', {
          condition: description.text,
        }),
        kind: 'combined',
        hasTime: true,
        precedence: 'not',
      }
    }
    return {
      ...description,
      text: t('Not {{condition}}', { condition: description.text }),
      kind: 'combined',
      precedence: 'not',
    }
  }
  if (
    node.kind === 'binary' &&
    ['<', '<=', '>', '>=', '==', '!='].includes(node.operator) &&
    node.left.kind === 'variable' &&
    node.right.kind === 'literal' &&
    typeof node.right.value === 'number'
  ) {
    const labels: Record<string, string> = {
      p: 'Input',
      c: 'Output',
      len: 'Input length',
    }
    const label = labels[node.left.name]
    if (!label) return null
    const effectiveOperator = invert
      ? (FLIPPED_OPERATORS[node.operator] ?? node.operator)
      : node.operator
    const operator = COMPARISON_SYMBOLS[effectiveOperator] ?? effectiveOperator
    return {
      text: `${t(label)} ${operator} ${node.right.value.toLocaleString(toIntlLocale(locale))}`,
      kind: 'combined',
      timezone: '',
      precedence: 'atom',
    }
  }
  const probe = probeComparison(node)
  if (probe) {
    const source = t(
      probe.source === 'header' ? 'Request header' : 'Request body field'
    )
    let key = '{{source}} {{name}} is {{value}}'
    if (probe.mode === 'present') {
      key = '{{source}} {{name}} is present'
    } else if (probe.mode === 'contains') {
      key = '{{source}} {{name}} contains {{value}}'
    } else if (Boolean(probe.negated) !== invert) {
      key = '{{source}} {{name}} is not {{value}}'
    }
    const rendered = t(key, { source, name: probe.name, value: probe.value })
    return {
      text: probe.caseInsensitive
        ? t('{{condition}} (case-insensitive)', { condition: rendered })
        : rendered,
      kind: 'combined',
      timezone: '',
      precedence: 'atom',
    }
  }
  const single = timeComparison(node)
  if (single) return describeTimeRange([single], t, locale)
  if (node.kind !== 'binary' || !['&&', '||'].includes(node.operator)) {
    return null
  }
  const nodes = flattenBinary(node, node.operator)
  const parts: Description[] = []
  if (node.operator === '&&') {
    const ranges = new Map<string, TimeComparison[]>()
    for (const part of nodes) {
      const comparison = timeComparison(part)
      if (comparison) {
        const key = `${comparison.name}:${comparison.timezone}`
        const range = ranges.get(key) ?? []
        range.push(comparison)
        ranges.set(key, range)
      } else {
        const description = describeBillingCondition(part, t, locale)
        if (!description) return null
        parts.push(description)
      }
    }
    for (const range of ranges.values()) {
      const description = describeTimeRange(range, t, locale)
      if (!description) return null
      parts.push(description)
    }
  } else {
    for (const part of nodes) {
      const description = describeBillingCondition(part, t, locale)
      if (!description) return null
      parts.push(description)
    }
  }
  const zones = [...new Set(parts.map((part) => part.timezone).filter(Boolean))]
  if (parts.length === 0 || zones.length > 1) return null
  const timezone = zones[0] ?? ''
  if (parts.length === 1) return parts[0]
  const calendars = parts.filter((part) => part.kind === 'calendar')
  const clocks = parts.filter((part) => part.kind === 'clock')
  if (
    node.operator === '&&' &&
    parts.every((part) => part.kind !== 'combined') &&
    calendars.length === 1 &&
    clocks.length === 1
  ) {
    const condition = `${calendars[0].text} ${clocks[0].text}`
    return {
      text: parts.some((part) => part.kind === 'holiday-exclusion')
        ? t('{{condition}}, excluding Chinese public holidays', { condition })
        : condition,
      kind: 'combined',
      timezone: parts[0].timezone,
      hasTime: true,
      precedence: 'atom',
    }
  }
  const joiner =
    node.operator === '&&'
      ? '{{first}} and {{second}}'
      : '{{first}} or {{second}}'
  const parent = node.operator === '&&' ? 'and' : 'or'
  let text = grouped(parts[0], parent)
  for (const part of parts.slice(1)) {
    text = t(joiner, { first: text, second: grouped(part, parent) })
  }
  return {
    text,
    kind: clocks.length === parts.length ? 'clock' : 'combined',
    timezone,
    hasTime: parts.some((part) => part.hasTime),
    precedence: parent,
  }
}

/** Presentation only. Unknown conditions retain their source; this never changes tier selection. */
export function formatBillingCondition(
  source: string,
  t: Translate,
  locale = 'en'
): string | null {
  const compiled = compileBillingExpression(source)
  if (compiled.status !== 'ready') return null
  try {
    // The returned value is rendered as React text, never as HTML.
    const translate: Translate = (key, options) =>
      t(key, { ...options, interpolation: { escapeValue: false } })
    const description = describeBillingCondition(
      compiled.ast,
      translate,
      locale
    )
    if (!description) return null
    if (!description.timezone) return description.text
    return translate('{{condition}} ({{timezone}})', {
      condition: description.text,
      timezone: description.timezone,
    })
  } catch {
    return null
  }
}
