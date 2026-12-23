import { EditorSelection, type ChangeSpec, type EditorState, Transaction } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import { openSearchPanel } from '@codemirror/search'

let lastCopiedLineText: string | null = null

function normalizeLF(text: string): string {
  return text.replace(/\r\n/g, '\n')
}

export function clearLastLineCopy(): void {
  lastCopiedLineText = null
}

export function isLastLineCopy(text: string): boolean {
  return lastCopiedLineText !== null && normalizeLF(text) === lastCopiedLineText
}

export function setLastLineCopy(text: string): void {
  lastCopiedLineText = normalizeLF(text)
}

function uniqueSortedLines(state: EditorState): number[] {
  const lines = new Set<number>()
  for (const range of state.selection.ranges) {
    lines.add(state.doc.lineAt(range.head).number)
  }
  return [...lines].sort((a, b) => a - b)
}

export function fullLineTextForSelection(state: EditorState): string {
  const sep = state.lineBreak
  const lineNumbers = uniqueSortedLines(state)
  return lineNumbers.map(n => state.doc.line(n).text).join(sep) + sep
}

export function fullLineDeletionChanges(state: EditorState): ChangeSpec[] {
  const lineNumbers = uniqueSortedLines(state)
  if (!lineNumbers.length) return []
  const runs: Array<[number, number]> = []
  let start = lineNumbers[0]!
  let end = start
  for (let i = 1; i < lineNumbers.length; i++) {
    const n = lineNumbers[i]!
    if (n === end + 1) {
      end = n
    } else {
      runs.push([start, end])
      start = n
      end = n
    }
  }
  runs.push([start, end])

  const doc = state.doc
  return runs.map(([first, last]) => {
    if (last < doc.lines) {
      return { from: doc.line(first).from, to: doc.line(last + 1).from }
    }
    if (first > 1) {
      return { from: doc.line(first - 1).to, to: doc.line(last).to }
    }
    return { from: 0, to: doc.length }
  })
}

export function selectLineRange(view: EditorView, startLine: number, endLine: number): void {
  const doc = view.state.doc
  const clampedStart = Math.max(1, Math.min(doc.lines, startLine))
  const clampedEnd = Math.max(1, Math.min(doc.lines, endLine))
  const first = Math.min(clampedStart, clampedEnd)
  const last = Math.max(clampedStart, clampedEnd)
  const from = doc.line(first).from
  const to = last < doc.lines ? doc.line(last + 1).from : doc.line(last).to
  const anchor = clampedStart <= clampedEnd ? from : to
  const head = clampedStart <= clampedEnd ? to : from
  view.dispatch({
    selection: EditorSelection.single(anchor, head),
    scrollIntoView: true,
    userEvent: 'select.pointer',
  })
}

/**
 * VSCode-style Mod-L: selects the entire current line (including its trailing newline),
 * and repeated presses keep extending selection downward one full line at a time.
 */
export function expandLineSelection(view: EditorView): boolean {
  const doc = view.state.doc
  const expanded = view.state.selection.ranges.map(range => {
    const startLine = doc.lineAt(range.from)
    const targetLine = doc.lineAt(range.to)
    const to = targetLine.number < doc.lines ? doc.line(targetLine.number + 1).from : targetLine.to
    return { from: startLine.from, to }
  }).sort((a, b) => a.from - b.from || a.to - b.to)

  const merged: Array<{ from: number; to: number }> = []
  for (const r of expanded) {
    const prev = merged[merged.length - 1]
    if (prev && r.from <= prev.to) {
      prev.to = Math.max(prev.to, r.to)
    } else {
      merged.push({ ...r })
    }
  }
  const nextRanges = merged.map(r => EditorSelection.range(r.from, r.to))
  view.dispatch({
    selection: EditorSelection.create(nextRanges, Math.min(view.state.selection.mainIndex, nextRanges.length - 1)),
    scrollIntoView: true,
    userEvent: 'select',
  })
  return true
}

function writeClipboard(text: string): void {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    void navigator.clipboard.writeText(text).catch(() => {})
  }
}

export function copyEmptySelectionLine(view: EditorView): boolean {
  if (!view.state.selection.ranges.every(r => r.empty)) {
    clearLastLineCopy()
    return false
  }
  const text = fullLineTextForSelection(view.state)
  setLastLineCopy(text)
  writeClipboard(text)
  return true
}

export function cutEmptySelectionLine(view: EditorView): boolean {
  if (view.state.readOnly) return false
  if (!view.state.selection.ranges.every(r => r.empty)) {
    clearLastLineCopy()
    return false
  }
  const text = fullLineTextForSelection(view.state)
  setLastLineCopy(text)
  writeClipboard(text)
  const changes = fullLineDeletionChanges(view.state)
  if (changes.length) {
    view.dispatch({
      changes,
      scrollIntoView: true,
      annotations: Transaction.userEvent.of('delete.cut'),
    })
  }
  return true
}

export function copySelectionOrLines(view: EditorView): string {
  const { state } = view
  if (state.selection.ranges.every(r => r.empty)) {
    const text = fullLineTextForSelection(state)
    setLastLineCopy(text)
    writeClipboard(text)
    return text
  }
  clearLastLineCopy()
  const text = state.selection.ranges
    .map(r => state.sliceDoc(r.from, r.to))
    .join(state.lineBreak)
  writeClipboard(text)
  return text
}

export function cutSelectionOrLines(view: EditorView): boolean {
  if (view.state.readOnly) return false
  if (view.state.selection.ranges.every(r => r.empty)) {
    return cutEmptySelectionLine(view)
  }
  copySelectionOrLines(view)
  view.dispatch({
    ...view.state.replaceSelection(''),
    scrollIntoView: true,
    annotations: Transaction.userEvent.of('delete.cut'),
  })
  return true
}

export function pasteTextWithLineSupport(view: EditorView, text: string): boolean {
  if (view.state.readOnly || !text) return false
  const { state } = view
  if (state.selection.ranges.every(r => r.empty) && isLastLineCopy(text)) {
    const doc = state.doc
    const seen = new Set<number>()
    const changes: ChangeSpec[] = []
    for (const range of state.selection.ranges) {
      const line = doc.lineAt(range.from)
      if (seen.has(line.number)) continue
      seen.add(line.number)
      changes.push({ from: line.from, insert: text })
    }
    const changeSet = state.changes(changes)
    const nextSelection = state.selection.map(changeSet, 1)
    view.dispatch({
      changes: changeSet,
      selection: nextSelection,
      scrollIntoView: true,
      annotations: Transaction.userEvent.of('input.paste'),
    })
    return true
  }
  const ranges = state.selection.ranges
  if (ranges.length > 1) {
    const normalized = text.replace(/\r\n/g, '\n')
    const pieces = normalized.split('\n')
    if (pieces.length === ranges.length) {
      let index = 0
      view.dispatch(state.changeByRange(range => {
        const piece = pieces[index++] ?? ''
        return {
          changes: { from: range.from, to: range.to, insert: piece },
          range: EditorSelection.cursor(range.from + piece.length),
        }
      }), {
        scrollIntoView: true,
        annotations: Transaction.userEvent.of('input.paste'),
      })
      return true
    }
  }
  view.dispatch({
    ...state.replaceSelection(text),
    scrollIntoView: true,
    annotations: Transaction.userEvent.of('input.paste'),
  })
  return true
}

/**
 * VSCode-style right-click selection handling:
 * - Right-clicking inside an existing non-empty selection preserves it for Copy/Cut.
 * - Right-clicking outside any selection moves the cursor to the clicked position.
 */
export function handleEditorContextMouseDown(event: MouseEvent, view: EditorView): boolean {
  if (event.button !== 2) return false
  if (typeof Element !== 'undefined' && event.target instanceof Element && !view.contentDOM.contains(event.target)) return false
  const pos = view.posAtCoords({ x: event.clientX, y: event.clientY })
  if (pos === null) return false
  const insideSelection = view.state.selection.ranges.some(r => !r.empty && pos >= r.from && pos <= r.to)
  if (insideSelection) {
    event.preventDefault()
    return true
  }
  view.dispatch({
    selection: EditorSelection.cursor(pos),
    userEvent: 'select.pointer',
  })
  return false
}

/**
 * VSCode-style Mod-Shift-Enter: inserts a blank line above the current line,
 * preserving its leading indentation and placing the cursor on the new line.
 */
export function insertBlankLineAbove(view: EditorView): boolean {
  if (view.state.readOnly) return false
  const { state } = view
  const sep = state.lineBreak
  view.dispatch(state.changeByRange(range => {
    const line = state.doc.lineAt(range.head)
    const indent = /^[ \t]*/.exec(line.text)?.[0] ?? ''
    const insert = indent + sep
    return {
      changes: { from: line.from, to: line.from, insert },
      range: EditorSelection.cursor(line.from + indent.length),
    }
  }), {
    scrollIntoView: true,
    userEvent: 'input',
  })
  return true
}

export function handleCopyEvent(event: ClipboardEvent, view: EditorView): boolean {
  if (!view.state.selection.ranges.every(r => r.empty)) {
    clearLastLineCopy()
    return false
  }
  const text = fullLineTextForSelection(view.state)
  setLastLineCopy(text)
  if (event.clipboardData) {
    event.clipboardData.setData('text/plain', text)
    event.preventDefault()
    return true
  }
  writeClipboard(text)
  event.preventDefault()
  return true
}

export function handleCutEvent(event: ClipboardEvent, view: EditorView): boolean {
  if (view.state.readOnly) return false
  if (!view.state.selection.ranges.every(r => r.empty)) {
    clearLastLineCopy()
    return false
  }
  const text = fullLineTextForSelection(view.state)
  setLastLineCopy(text)
  if (event.clipboardData) {
    event.clipboardData.setData('text/plain', text)
  } else {
    writeClipboard(text)
  }
  event.preventDefault()
  const changes = fullLineDeletionChanges(view.state)
  if (changes.length) {
    view.dispatch({
      changes,
      scrollIntoView: true,
      annotations: Transaction.userEvent.of('delete.cut'),
    })
  }
  return true
}

export function handlePasteEvent(event: ClipboardEvent, view: EditorView): boolean {
  if (view.state.readOnly) return false
  const text = event.clipboardData?.getData('text/plain')
  if (!text) return false
  if (view.state.selection.ranges.every(r => r.empty) && isLastLineCopy(text)) {
    event.preventDefault()
    return pasteTextWithLineSupport(view, text)
  }
  return false
}

export function openReplacePanel(view: EditorView): boolean {
  openSearchPanel(view)
  if (!view.state.readOnly) {
    queueMicrotask(() => {
      const replaceInput = view.dom.querySelector<HTMLInputElement>('.cm-search input[name="replace"]')
      if (replaceInput) {
        replaceInput.focus()
        replaceInput.select()
      }
    })
  }
  return true
}
