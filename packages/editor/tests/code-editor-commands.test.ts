import test from 'node:test'
import assert from 'node:assert/strict'
import { EditorSelection, EditorState, type TransactionSpec } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import {
  clearLastLineCopy,
  copyEmptySelectionLine,
  cutEmptySelectionLine,
  expandLineSelection,
  fullLineDeletionChanges,
  fullLineTextForSelection,
  handleEditorContextMouseDown,
  insertBlankLineAbove,
  pasteTextWithLineSupport,
  selectLineRange,
} from '../src/code-editor-commands.ts'

function createFakeView(doc: string, selection?: EditorSelection, readOnly = false) {
  let state = EditorState.create({
    doc,
    selection,
    extensions: [
      EditorState.allowMultipleSelections.of(true),
      ...(readOnly ? [EditorState.readOnly.of(true)] : []),
    ],
  })
  const view = {
    get state() {
      return state
    },
    dispatch(...specs: TransactionSpec[]) {
      state = state.update(...specs).state
    },
  } as unknown as EditorView
  return view
}

test('expandLineSelection selects full line then progressively extends downward', () => {
  const view = createFakeView('alpha\nbeta\ngamma', EditorSelection.cursor(2))

  assert.equal(expandLineSelection(view), true)
  assert.equal(view.state.sliceDoc(view.state.selection.main.from, view.state.selection.main.to), 'alpha\n')

  assert.equal(expandLineSelection(view), true)
  assert.equal(view.state.sliceDoc(view.state.selection.main.from, view.state.selection.main.to), 'alpha\nbeta\n')

  assert.equal(expandLineSelection(view), true)
  assert.equal(view.state.sliceDoc(view.state.selection.main.from, view.state.selection.main.to), 'alpha\nbeta\ngamma')
})

test('expandLineSelection merges overlapping multi-cursor ranges safely', () => {
  const view = createFakeView('one\ntwo\nthree', EditorSelection.create([
    EditorSelection.cursor(1),
    EditorSelection.cursor(2),
    EditorSelection.cursor(5),
  ]))
  assert.equal(expandLineSelection(view), true)
  assert.equal(view.state.selection.ranges.length, 1)
  assert.equal(view.state.sliceDoc(view.state.selection.main.from, view.state.selection.main.to), 'one\ntwo\n')
})

test('selectLineRange supports forward and reverse line ranges including trailing newline', () => {
  const view = createFakeView('l1\nl2\nl3\nl4')
  selectLineRange(view, 2, 3)
  assert.equal(view.state.selection.main.anchor, 3)
  assert.equal(view.state.selection.main.head, 9)
  assert.equal(view.state.sliceDoc(view.state.selection.main.from, view.state.selection.main.to), 'l2\nl3\n')

  // Reverse drag (from line 3 up to line 2) keeps anchor at bottom and head at top
  selectLineRange(view, 3, 2)
  assert.equal(view.state.selection.main.anchor, 9)
  assert.equal(view.state.selection.main.head, 3)

  // Deleting selected lines leaves no stray empty line
  view.dispatch(view.state.replaceSelection(''))
  assert.equal(view.state.sliceDoc(), 'l1\nl4')
})

test('empty-selection cut deletes middle, last, and multi-cursor lines cleanly', () => {
  clearLastLineCopy()
  const middle = createFakeView('a\nb\nc', EditorSelection.cursor(2))
  assert.equal(cutEmptySelectionLine(middle), true)
  assert.equal(middle.state.sliceDoc(), 'a\nc')

  const last = createFakeView('a\nb\nc', EditorSelection.cursor(4))
  assert.equal(cutEmptySelectionLine(last), true)
  assert.equal(last.state.sliceDoc(), 'a\nb')

  const single = createFakeView('only', EditorSelection.cursor(2))
  assert.equal(cutEmptySelectionLine(single), true)
  assert.equal(single.state.sliceDoc(), '')

  const multi = createFakeView('l1\nl2\nl3\nl4', EditorSelection.create([
    EditorSelection.cursor(4),
    EditorSelection.cursor(7),
  ]))
  assert.equal(fullLineTextForSelection(multi.state), 'l2\nl3\n')
  assert.equal(fullLineDeletionChanges(multi.state).length, 1)
  assert.equal(cutEmptySelectionLine(multi), true)
  assert.equal(multi.state.sliceDoc(), 'l1\nl4')
})

test('copyEmptySelectionLine and smart paste insert copied line above cursor like VSCode', () => {
  clearLastLineCopy()
  const view = createFakeView('first\nsecond\nthird', EditorSelection.cursor(8))
  assert.equal(copyEmptySelectionLine(view), true)

  // Move cursor to middle of first line ("fi|rst") and paste the copied full line
  view.dispatch({ selection: EditorSelection.cursor(2) })
  assert.equal(pasteTextWithLineSupport(view, 'second\n'), true)
  assert.equal(view.state.sliceDoc(), 'second\nfirst\nsecond\nthird')
  // Cursor stays at col 2 of "first" (now on line 2)
  assert.equal(view.state.selection.main.head, 9)

  // Non-empty selection returns false from copyEmptySelectionLine so native copy runs
  view.dispatch({ selection: EditorSelection.range(0, 6) })
  assert.equal(copyEmptySelectionLine(view), false)
})

test('pasteTextWithLineSupport distributes matching lines across multiple cursors like VSCode', () => {
  clearLastLineCopy()
  const view = createFakeView('a = 1\nb = 2\nc = 3', EditorSelection.create([
    EditorSelection.range(4, 5),
    EditorSelection.range(10, 11),
    EditorSelection.range(16, 17),
  ]))
  assert.equal(pasteTextWithLineSupport(view, '10\n20\n30'), true)
  assert.equal(view.state.sliceDoc(), 'a = 10\nb = 20\nc = 30')
})

test('insertBlankLineAbove inserts indented blank line above current line', () => {
  const view = createFakeView('function f() {\n  const a = 1\n}', EditorSelection.cursor(22))
  assert.equal(insertBlankLineAbove(view), true)
  assert.equal(view.state.sliceDoc(), 'function f() {\n  \n  const a = 1\n}')
  assert.equal(view.state.selection.main.head, 17)
})

test('handleEditorContextMouseDown preserves right-click inside selection and moves cursor outside', () => {
  const view = createFakeView('hello world\nsecond line', EditorSelection.range(6, 11)) as unknown as EditorView & {
    contentDOM: { contains: (node: unknown) => boolean }
    posAtCoords: (coords: { x: number; y: number }) => number | null
  }
  view.contentDOM = { contains: () => true }

  let prevented = false
  view.posAtCoords = () => 8
  assert.equal(handleEditorContextMouseDown({ button: 2, clientX: 0, clientY: 0, target: null, preventDefault() { prevented = true } } as unknown as MouseEvent, view), true)
  assert.equal(prevented, true)
  assert.equal(view.state.selection.main.from, 6)
  assert.equal(view.state.selection.main.to, 11)

  prevented = false
  view.posAtCoords = () => 15
  assert.equal(handleEditorContextMouseDown({ button: 2, clientX: 0, clientY: 0, target: null, preventDefault() { prevented = true } } as unknown as MouseEvent, view), false)
  assert.equal(prevented, false)
  assert.equal(view.state.selection.main.from, 15)
  assert.equal(view.state.selection.main.to, 15)
})
