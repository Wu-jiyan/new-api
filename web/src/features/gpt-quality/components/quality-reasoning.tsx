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

import { uniqueRowKeys } from '../lib/keys'

/** Strip the LaTeX wrappers the judge model emits, keeping the maths readable. */
function cleanFormula(expression: string): string {
  return expression
    .replaceAll(/\\boxed\{([^{}]*(?:\{[^{}]*\}[^{}]*)*)\}/g, '$1')
    .replaceAll(/\\text\{([^{}]*)\}/g, '$1')
    .replaceAll('\\times', '×')
    .replaceAll('\\div', '÷')
    .replaceAll(/\\leq?\b/g, '≤')
    .replaceAll(/\\geq?\b/g, '≥')
    .replaceAll('\\neq', '≠')
    .replaceAll('\\cdot', '·')
    .replaceAll(/\\Rightarrow|\\implies/g, '⇒')
    .replaceAll(/\\to|\\rightarrow/g, '→')
    .replaceAll(/\\quad|\\qquad|\\,/g, ' ')
    .replaceAll(/\s+/g, ' ')
    .trim()
}

/** Inline bold and inline maths inside one line of reasoning text. */
function renderInline(text: string, keyPrefix: string): ReactNode[] {
  const tokenPattern = /\*\*[^*]+\*\*|\\\(.*?\\\)|\$[^$\n]+\$/g
  const nodes: ReactNode[] = []
  let last = 0
  let index = 0
  let match = tokenPattern.exec(text)
  while (match) {
    if (match.index > last) nodes.push(text.slice(last, match.index))
    const token = match[0]
    const key = `${keyPrefix}-${index}`
    if (token.startsWith('**')) {
      nodes.push(
        <strong key={key} className='text-foreground font-semibold'>
          {token.slice(2, -2)}
        </strong>
      )
    } else if (token.startsWith('\\(')) {
      nodes.push(
        <span key={key} className='bg-muted rounded px-1 font-mono text-[11px]'>
          {cleanFormula(token.slice(2, -2))}
        </span>
      )
    } else {
      nodes.push(
        <span key={key} className='bg-muted rounded px-1 font-mono text-[11px]'>
          {cleanFormula(token.slice(1, -1))}
        </span>
      )
    }
    last = tokenPattern.lastIndex
    index += 1
    match = tokenPattern.exec(text)
  }
  if (last < text.length) nodes.push(text.slice(last))
  return nodes
}

type Block = { key: string; node: ReactNode }

function renderTable(rows: string[][], keySeed: number): ReactNode {
  const header = uniqueRowKeys(rows[0] ?? [], 'th')
  return (
    <div className='overflow-x-auto'>
      <table className='w-full text-left text-[11px]'>
        <thead>
          <tr className='border-b'>
            {header.map((cell) => (
              <th key={cell.key} className='py-1 pr-3 font-medium'>
                {renderInline(String(cell.value), `th-${keySeed}-${cell.key}`)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.slice(1).map((row) => {
            const cells = uniqueRowKeys(row, 'td')
            const rowKey = cells.map((cell) => cell.key).join('|')
            return (
              <tr key={`tr-${rowKey}`} className='border-b last:border-0'>
                {cells.map((cell) => (
                  <td key={cell.key} className='py-1 pr-3'>
                    {renderInline(
                      String(cell.value),
                      `td-${keySeed}-${rowKey}-${cell.key}`
                    )}
                  </td>
                ))}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

function parseBlocks(raw: string): Block[] {
  const text = raw.replaceAll('\r\n', '\n').trim()
  if (!text) return []

  const lines = text.split('\n')
  const blocks: Block[] = []
  let index = 0

  while (index < lines.length) {
    const line = lines[index].trim()
    if (!line) {
      index += 1
      continue
    }

    const heading = line.match(/^#{1,4}\s+(.+)$/)
    if (heading) {
      blocks.push({
        key: `h-${index}`,
        node: (
          <h4 className='text-foreground mt-2 text-[12px] font-semibold'>
            {renderInline(heading[1], `h-${index}`)}
          </h4>
        ),
      })
      index += 1
      continue
    }

    if (line.startsWith('\\[') || line.startsWith('$$')) {
      const endToken = line.startsWith('\\[') ? '\\]' : '$$'
      const buffer: string[] = []
      if (line.length > 2 && line.endsWith(endToken) && line !== endToken) {
        buffer.push(line.slice(2, -2))
        index += 1
      } else {
        buffer.push(line.slice(2))
        index += 1
        while (index < lines.length) {
          const current = lines[index].trim()
          if (current.endsWith(endToken)) {
            buffer.push(current.slice(0, -endToken.length))
            index += 1
            break
          }
          buffer.push(current)
          index += 1
        }
      }
      const formula = cleanFormula(buffer.join(' '))
      if (formula) {
        blocks.push({
          key: `f-${index}`,
          node: (
            <div className='bg-muted/60 rounded px-2 py-1.5 font-mono text-[11px]'>
              {formula}
            </div>
          ),
        })
      }
      continue
    }

    if (line.startsWith('|') && line.endsWith('|')) {
      const rows: string[][] = []
      while (
        index < lines.length &&
        lines[index].trim().startsWith('|') &&
        lines[index].trim().endsWith('|')
      ) {
        const cells = lines[index]
          .trim()
          .slice(1, -1)
          .split('|')
          .map((cell) => cell.trim())
        if (!cells.every((cell) => /^:?-{2,}:?$/.test(cell))) rows.push(cells)
        index += 1
      }
      if (rows.length > 0) {
        const tableSeed = index
        blocks.push({
          key: `t-${index}`,
          node: renderTable(rows, tableSeed),
        })
      }
      continue
    }

    const bullet = line.match(/^[-*•]\s+/)
    const numbered = line.match(/^\d+[.)、]\s+/)
    if (bullet || numbered) {
      const pattern = bullet ? /^[-*•]\s+/ : /^\d+[.)、]\s+/
      const items: string[] = []
      while (index < lines.length && pattern.test(lines[index].trim())) {
        items.push(lines[index].trim().replace(pattern, ''))
        index += 1
      }
      const listSeed = index
      const listItems = uniqueRowKeys(items, 'li').map((item) => (
        <li key={item.key}>
          {renderInline(String(item.value), `li-${listSeed}-${item.key}`)}
        </li>
      ))
      blocks.push({
        key: `l-${index}`,
        node: bullet ? (
          <ul className='list-disc space-y-1 pl-4'>{listItems}</ul>
        ) : (
          <ol className='list-decimal space-y-1 pl-4'>{listItems}</ol>
        ),
      })
      continue
    }

    blocks.push({
      key: `p-${index}`,
      node: (
        <p className='leading-relaxed break-words'>
          {renderInline(line, `p-${index}`)}
        </p>
      ),
    })
    index += 1
  }

  return blocks
}

type QualityReasoningProps = {
  text: string
}

/** Lightweight renderer for the judge/model reasoning markdown. */
export function QualityReasoning(props: QualityReasoningProps) {
  const { t } = useTranslation()
  const blocks = parseBlocks(props.text)

  if (blocks.length === 0) {
    return (
      <p className='text-muted-foreground text-xs'>
        {t('No raw reasoning recorded for this round.')}
      </p>
    )
  }

  return (
    <div className='space-y-2 text-xs break-words'>
      {blocks.map((block) => (
        <div key={block.key}>{block.node}</div>
      ))}
    </div>
  )
}
