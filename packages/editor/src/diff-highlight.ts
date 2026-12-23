import { t } from '@kona/shared/i18n'
import type { LanguageSupport } from '@codemirror/language'
import { classHighlighter, highlightTree } from '@lezer/highlight'
import { codeLanguage, getLoadedCodeLanguage, loadCodeLanguage, loadCodeLanguageByKey, type CodeLanguageKey } from './code-language'

export interface DiffRow {
  index: number
  text: string
  kind: 'meta' | 'range' | 'context' | 'add' | 'remove'
  hunk: number
  oldLine: number | null
  newLine: number | null
}

export interface DiffSegment {
  text: string
  className?: string
  changed?: boolean
}

export interface HunkGap {
  oldStart: number
  newStart: number
  count: number
  isStart: boolean
}

export interface HunkLabel {
  label: string
  context: string
  gap: HunkGap | null
}

interface TextRange {
  from: number
  to: number
}

interface SyntaxSpan extends TextRange {
  className: string
}

const TOKEN_RE = /[A-Za-z0-9_$]+|[一-鿿㐀-䶿]|[^\S\r\n]+|./gu
const HUNK_RE = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(.*)$/
const MAX_HUNK_HIGHLIGHT_CHARS = 60000
const MAX_LCS_CELLS = 24000

export function diffLineCode(row: DiffRow): string {
  if (row.kind === 'add' || row.kind === 'remove' || row.kind === 'context') {
    return row.text.slice(1)
  }
  return row.text
}

export function splitSourceLines(text: string): string[] {
  if (!text) return []
  const normalized = text.replace(/\r\n/g, '\n')
  return (normalized.endsWith('\n') ? normalized.slice(0, -1) : normalized).split('\n')
}

export function buildHunkLabels(rows: readonly DiffRow[], filePath?: string): Map<number, HunkLabel> {
  const labels = new Map<number, HunkLabel>()
  const isProse = !!filePath && /\.(?:md|mdx|markdown|txt)$/i.test(filePath)
  let prevOldEnd = 0
  let prevNewEnd = 0
  let seenHunk = false

  for (const row of rows) {
    if (row.kind !== 'range') continue
    const match = HUNK_RE.exec(row.text)
    if (!match) {
      labels.set(row.index, { label: row.text, context: '', gap: null })
      continue
    }
    const oldStart = Number(match[1])
    const oldCount = match[2] === undefined ? 1 : Number(match[2])
    const newStart = Number(match[3])
    const newCount = match[4] === undefined ? 1 : Number(match[4])
    const rawContext = (match[5] ?? '').trim()
    const context = isProse && rawContext && !/^#{1,6}\s/.test(rawContext) ? '' : rawContext

    let skipped = 0
    let gap: HunkGap | null = null
    if (!seenHunk) {
      skipped = newCount > 0 ? Math.max(0, newStart - 1) : Math.max(0, oldStart - 1)
      if (skipped > 0 && oldCount > 0 && newCount > 0 && oldStart === newStart) {
        gap = { oldStart: 1, newStart: 1, count: skipped, isStart: true }
      }
    } else {
      const oldGap = oldCount > 0 && prevOldEnd > 0 ? Math.max(0, oldStart - prevOldEnd - 1) : 0
      const newGap = newCount > 0 && prevNewEnd > 0 ? Math.max(0, newStart - prevNewEnd - 1) : 0
      skipped = newCount > 0 && prevNewEnd > 0 ? newGap : oldGap
      if (oldGap > 0 && oldGap === newGap) {
        gap = { oldStart: prevOldEnd + 1, newStart: prevNewEnd + 1, count: newGap, isStart: false }
      }
    }

    const label = skipped > 0
      ? t('{0} 行未改动', { 0: skipped })
      : context
        ? context
        : t('文件开头')

    labels.set(row.index, {
      label,
      context: skipped > 0 ? context : '',
      gap,
    })

    seenHunk = true
    if (oldCount > 0) prevOldEnd = oldStart + oldCount - 1
    if (newCount > 0) prevNewEnd = newStart + newCount - 1
  }

  return labels
}

interface Token {
  text: string
  from: number
  to: number
}

function tokenize(text: string, offset: number): Token[] {
  const tokens: Token[] = []
  TOKEN_RE.lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = TOKEN_RE.exec(text)) !== null) {
    tokens.push({
      text: match[0],
      from: offset + match.index,
      to: offset + match.index + match[0].length,
    })
  }
  return tokens
}

function tokenSimilarity(a: string, b: string): number {
  if (!a || !b) return 0
  const ta = tokenize(a, 0).filter(t => t.text.trim().length > 0).map(t => t.text)
  const tb = tokenize(b, 0).filter(t => t.text.trim().length > 0).map(t => t.text)
  if (!ta.length || !tb.length) return 0
  const counts = new Map<string, number>()
  for (const token of ta) counts.set(token, (counts.get(token) ?? 0) + 1)
  let shared = 0
  for (const token of tb) {
    const left = counts.get(token) ?? 0
    if (left > 0) {
      shared++
      counts.set(token, left - 1)
    }
  }
  return (2 * shared) / (ta.length + tb.length)
}

function mergeRanges(ranges: TextRange[], source: string): TextRange[] {
  if (ranges.length <= 1) return ranges
  const merged: TextRange[] = [{ ...ranges[0]! }]
  for (let i = 1; i < ranges.length; i++) {
    const prev = merged[merged.length - 1]!
    const next = ranges[i]!
    const gap = source.slice(prev.to, next.from)
    if (next.from <= prev.to || (/^\s+$/.test(gap) && gap.length <= 2)) {
      prev.to = Math.max(prev.to, next.to)
    } else {
      merged.push({ ...next })
    }
  }
  return merged
}

function isWordChar(code: number): boolean {
  return (code >= 48 && code <= 57) || (code >= 65 && code <= 90) || (code >= 97 && code <= 122) || code === 95 || code === 36
}

function diffPairedLines(oldText: string, newText: string): { oldRanges: TextRange[]; newRanges: TextRange[] } {
  if (oldText === newText || (!oldText.trim() && !newText.trim())) {
    return { oldRanges: [], newRanges: [] }
  }

  // Trim shared prefix and suffix first for O(n) speed, aligned to word boundaries
  // so identifiers like `BPopover` / `BProvider` never split mid-token (`opover, BP`).
  let prefix = 0
  const minLen = Math.min(oldText.length, newText.length)
  while (prefix < minLen && oldText.charCodeAt(prefix) === newText.charCodeAt(prefix)) prefix++
  while (
    prefix > 0 &&
    isWordChar(oldText.charCodeAt(prefix - 1)) &&
    ((prefix < oldText.length && isWordChar(oldText.charCodeAt(prefix))) ||
      (prefix < newText.length && isWordChar(newText.charCodeAt(prefix))))
  ) {
    prefix--
  }

  let suffix = 0
  while (
    suffix < minLen - prefix &&
    oldText.charCodeAt(oldText.length - 1 - suffix) === newText.charCodeAt(newText.length - 1 - suffix)
  ) {
    suffix++
  }
  while (
    suffix > 0 &&
    isWordChar(oldText.charCodeAt(oldText.length - suffix)) &&
    ((oldText.length - suffix > prefix && isWordChar(oldText.charCodeAt(oldText.length - suffix - 1))) ||
      (newText.length - suffix > prefix && isWordChar(newText.charCodeAt(newText.length - suffix - 1))))
  ) {
    suffix--
  }

  const oldMid = oldText.slice(prefix, oldText.length - suffix)
  const newMid = newText.slice(prefix, newText.length - suffix)

  if (!oldMid && !newMid) return { oldRanges: [], newRanges: [] }

  const oldTokens = tokenize(oldMid, prefix)
  const newTokens = tokenize(newMid, prefix)

  if (oldTokens.length * newTokens.length > MAX_LCS_CELLS) {
    const oldChanged = oldMid.length
    const newChanged = newMid.length
    const oldRatio = oldText.length ? oldChanged / oldText.length : 1
    const newRatio = newText.length ? newChanged / newText.length : 1
    if (oldRatio > 0.85 && newRatio > 0.85) return { oldRanges: [], newRanges: [] }
    return {
      oldRanges: oldMid ? [{ from: prefix, to: oldText.length - suffix }] : [],
      newRanges: newMid ? [{ from: prefix, to: newText.length - suffix }] : [],
    }
  }

  const m = oldTokens.length
  const n = newTokens.length
  const dp = new Uint16Array((m + 1) * (n + 1))
  const stride = n + 1

  for (let i = m - 1; i >= 0; i--) {
    const rowOff = i * stride
    const nextOff = (i + 1) * stride
    const tokenI = oldTokens[i]!.text
    for (let j = n - 1; j >= 0; j--) {
      if (tokenI === newTokens[j]!.text) {
        dp[rowOff + j] = (dp[nextOff + j + 1] ?? 0) + 1
      } else {
        const down = dp[nextOff + j] ?? 0
        const right = dp[rowOff + j + 1] ?? 0
        dp[rowOff + j] = down >= right ? down : right
      }
    }
  }

  const oldChanged: TextRange[] = []
  const newChanged: TextRange[] = []
  let unchangedNonWs = 0
  let i = 0
  let j = 0
  while (i < m && j < n) {
    if (oldTokens[i]!.text === newTokens[j]!.text) {
      if (oldTokens[i]!.text.trim().length > 0) unchangedNonWs++
      i++
      j++
    } else if ((dp[(i + 1) * stride + j] ?? 0) >= (dp[i * stride + j + 1] ?? 0)) {
      oldChanged.push({ from: oldTokens[i]!.from, to: oldTokens[i]!.to })
      i++
    } else {
      newChanged.push({ from: newTokens[j]!.from, to: newTokens[j]!.to })
      j++
    }
  }
  while (i < m) {
    oldChanged.push({ from: oldTokens[i]!.from, to: oldTokens[i]!.to })
    i++
  }
  while (j < n) {
    newChanged.push({ from: newTokens[j]!.from, to: newTokens[j]!.to })
    j++
  }

  // Count shared prefix/suffix non-whitespace anchors too.
  if (prefix > 0 && oldText.slice(0, prefix).trim().length > 0) unchangedNonWs += 2
  if (suffix > 0 && oldText.slice(oldText.length - suffix).trim().length > 0) unchangedNonWs += 2

  const oldMerged = mergeRanges(oldChanged, oldText)
  const newMerged = mergeRanges(newChanged, newText)
  const oldSpan = oldMerged.reduce((sum, r) => sum + (r.to - r.from), 0)
  const newSpan = newMerged.reduce((sum, r) => sum + (r.to - r.from), 0)
  const oldRatio = oldText.length ? oldSpan / oldText.length : 1
  const newRatio = newText.length ? newSpan / newText.length : 1

  // Suppress noisy speckles when a line was completely rewritten with no real anchors.
  if (oldRatio > 0.85 && newRatio > 0.85 && unchangedNonWs < 2) {
    return { oldRanges: [], newRanges: [] }
  }

  return { oldRanges: oldMerged, newRanges: newMerged }
}

function pairBlockLines(removed: DiffRow[], added: DiffRow[]): Array<[DiffRow, DiffRow]> {
  if (!removed.length || !added.length) return []
  if (removed.length === added.length) {
    return removed.map((row, idx) => [row, added[idx]!])
  }
  if (removed.length > 24 || added.length > 24) {
    const count = Math.min(removed.length, added.length)
    return Array.from({ length: count }, (_, idx) => [removed[idx]!, added[idx]!])
  }

  const pairs: Array<[DiffRow, DiffRow]> = []
  let addCursor = 0
  for (const rem of removed) {
    const remCode = diffLineCode(rem)
    let bestIdx = -1
    let bestScore = 0.32
    const searchLimit = Math.min(added.length, addCursor + 4)
    for (let j = addCursor; j < searchLimit; j++) {
      const score = tokenSimilarity(remCode, diffLineCode(added[j]!))
      if (score > bestScore) {
        bestScore = score
        bestIdx = j
      }
    }
    if (bestIdx !== -1) {
      pairs.push([rem, added[bestIdx]!])
      addCursor = bestIdx + 1
    }
  }
  return pairs
}

export function computeInlineChanges(rows: readonly DiffRow[]): Map<number, TextRange[]> {
  const result = new Map<number, TextRange[]>()
  let removed: DiffRow[] = []
  let added: DiffRow[] = []

  const flush = () => {
    for (const [rem, add] of pairBlockLines(removed, added)) {
      const { oldRanges, newRanges } = diffPairedLines(diffLineCode(rem), diffLineCode(add))
      if (oldRanges.length) result.set(rem.index, oldRanges)
      if (newRanges.length) result.set(add.index, newRanges)
    }
    removed = []
    added = []
  }

  for (const row of rows) {
    if (row.kind === 'remove') removed.push(row)
    else if (row.kind === 'add') added.push(row)
    else flush()
  }
  flush()

  return result
}

function detectVueHunkLanguageKey(lines: string[]): CodeLanguageKey {
  const joined = lines.join('\n')
  if (/<(?:template|script|style)\b/i.test(joined)) return 'html'
  const hasHtmlTag = /<[a-zA-Z][\w-]*[\s>/]|<\/[a-zA-Z]/.test(joined)
  if (!hasHtmlTag) {
    const looksJs = /\b(?:import|export|const|let|var|function|return|async|await|interface|type)\b|=>|\b(?:computed|ref|watch|defineProps|defineEmits)\s*\(/.test(joined)
    if (looksJs) return 'ts'
    const looksCss = /(?:^|\n)\s*(?:\.[\w-]+|#[\w-]+|@(?:media|container|keyframes)|[a-z-]+\s*:\s*[^;]+;)/m.test(joined)
    if (looksCss) return 'css'
  }
  return 'html'
}

function resolveHunkLanguage(filePath: string | undefined, lines: string[]): LanguageSupport | undefined {
  if (!filePath) return undefined
  const ext = filePath.toLowerCase().split('.').at(-1) ?? ''
  if (ext === 'vue') return getLoadedCodeLanguage(detectVueHunkLanguageKey(lines))
  return codeLanguage(filePath, lines[0])
}

export async function ensureDiffLanguage(filePath: string | undefined, rows: readonly DiffRow[]): Promise<boolean> {
  if (!filePath) return false
  const ext = filePath.toLowerCase().split('.').at(-1) ?? ''
  if (ext === 'vue') {
    const keys: CodeLanguageKey[] = ['html', 'ts', 'css']
    const missing = keys.filter(key => !getLoadedCodeLanguage(key))
    if (!missing.length) return false
    await Promise.all(missing.map(key => loadCodeLanguageByKey(key)))
    return true
  }
  const firstCodeRow = rows.find(row => row.kind === 'context' || row.kind === 'add' || row.kind === 'remove')
  const firstLine = firstCodeRow ? diffLineCode(firstCodeRow) : undefined
  if (codeLanguage(filePath, firstLine)) return false
  return Boolean(await loadCodeLanguage(filePath, firstLine))
}

function highlightSideBlock(
  entries: Array<{ index: number; code: string }>,
  support: LanguageSupport,
  target: Map<number, SyntaxSpan[]>,
) {
  if (!entries.length) return
  const joined = entries.map(e => e.code).join('\n')
  if (joined.length > MAX_HUNK_HIGHLIGHT_CHARS) return

  // Compute line start offsets in the joined text.
  const lineStarts: number[] = []
  let cursor = 0
  for (const entry of entries) {
    lineStarts.push(cursor)
    cursor += entry.code.length + 1
  }

  const local = new Map<number, SyntaxSpan[]>()
  let lineCursor = 0
  try {
    highlightTree(support.language.parser.parse(joined), classHighlighter, (from, to, className) => {
      if (!className || from >= to) return
      // Advance lineCursor to the line containing `from`.
      while (lineCursor + 1 < entries.length && lineStarts[lineCursor + 1]! <= from) {
        lineCursor++
      }
      let idx = lineCursor
      while (idx < entries.length) {
        const start = lineStarts[idx]!
        const len = entries[idx]!.code.length
        const end = start + len
        if (start >= to) break
        const segFrom = Math.max(from, start) - start
        const segTo = Math.min(to, end) - start
        if (segTo > segFrom) {
          const rowIndex = entries[idx]!.index
          let list = local.get(rowIndex)
          if (!list) {
            list = []
            local.set(rowIndex, list)
          }
          list.push({ from: segFrom, to: segTo, className })
        }
        if (to <= end + 1) break
        idx++
      }
    })
    for (const [rowIndex, spans] of local) target.set(rowIndex, spans)
  } catch {
    // Fall back to unhighlighted text if parser throws on malformed partial code.
  }
}

function mergeLineSegments(
  code: string,
  syntax: readonly SyntaxSpan[] | undefined,
  changes: readonly TextRange[] | undefined,
): DiffSegment[] {
  if (!code) return [{ text: ' ' }]
  if (!syntax?.length && !changes?.length) return [{ text: code }]

  const points = new Set<number>([0, code.length])
  if (syntax) {
    for (const s of syntax) {
      if (s.from >= 0 && s.from <= code.length) points.add(s.from)
      if (s.to >= 0 && s.to <= code.length) points.add(s.to)
    }
  }
  if (changes) {
    for (const c of changes) {
      if (c.from >= 0 && c.from <= code.length) points.add(c.from)
      if (c.to >= 0 && c.to <= code.length) points.add(c.to)
    }
  }

  const sorted = [...points].sort((a, b) => a - b)
  const segments: DiffSegment[] = []
  let sIdx = 0
  let cIdx = 0

  for (let i = 0; i < sorted.length - 1; i++) {
    const from = sorted[i]!
    const to = sorted[i + 1]!
    if (to <= from) continue

    while (syntax && sIdx < syntax.length && syntax[sIdx]!.to <= from) sIdx++
    while (changes && cIdx < changes.length && changes[cIdx]!.to <= from) cIdx++

    const className = syntax && sIdx < syntax.length && syntax[sIdx]!.from <= from ? syntax[sIdx]!.className : undefined
    const changed = Boolean(changes && cIdx < changes.length && changes[cIdx]!.from <= from)

    const prev = segments[segments.length - 1]
    const slice = code.slice(from, to)
    if (prev && prev.className === className && Boolean(prev.changed) === changed) {
      prev.text += slice
    } else {
      const seg: DiffSegment = { text: slice }
      if (className) seg.className = className
      if (changed) seg.changed = true
      segments.push(seg)
    }
  }

  return segments
}

export function highlightDiffRows(rows: readonly DiffRow[], filePath?: string): Map<number, DiffSegment[]> {
  const inlineChanges = computeInlineChanges(rows)
  const syntaxByRow = new Map<number, SyntaxSpan[]>()

  if (filePath) {
    // Group rows by hunk so multi-line constructs parse cleanly in context.
    const hunks = new Map<number, DiffRow[]>()
    for (const row of rows) {
      if (row.kind !== 'add' && row.kind !== 'remove' && row.kind !== 'context') continue
      let list = hunks.get(row.hunk)
      if (!list) {
        list = []
        hunks.set(row.hunk, list)
      }
      list.push(row)
    }

    for (const hunkRows of hunks.values()) {
      const allCode = hunkRows.map(diffLineCode)
      const support = resolveHunkLanguage(filePath, allCode)
      if (!support) continue

      const oldEntries: Array<{ index: number; code: string }> = []
      const newEntries: Array<{ index: number; code: string }> = []
      for (const row of hunkRows) {
        const code = diffLineCode(row)
        if (row.kind === 'context') {
          oldEntries.push({ index: row.index, code })
          newEntries.push({ index: row.index, code })
        } else if (row.kind === 'remove') {
          oldEntries.push({ index: row.index, code })
        } else if (row.kind === 'add') {
          newEntries.push({ index: row.index, code })
        }
      }

      // Highlight old side first, then new side (new side overwrites context lines identically, keeping both crisp).
      highlightSideBlock(oldEntries, support, syntaxByRow)
      highlightSideBlock(newEntries, support, syntaxByRow)
    }
  }

  const segmentsByRow = new Map<number, DiffSegment[]>()
  for (const row of rows) {
    if (row.kind === 'add' || row.kind === 'remove' || row.kind === 'context') {
      const code = diffLineCode(row)
      segmentsByRow.set(row.index, mergeLineSegments(code, syntaxByRow.get(row.index), inlineChanges.get(row.index)))
    }
  }
  return segmentsByRow
}
