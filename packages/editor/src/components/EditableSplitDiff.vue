<script setup lang="ts">
import { t } from '@kona/shared/i18n'
import { BContextMenu, BScrollArea, type MenuEntry } from '@buddy-ui/vue'
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { Compartment, EditorState, RangeSetBuilder, Text, Transaction } from '@codemirror/state'
import {
  Decoration,
  EditorView,
  GutterMarker,
  WidgetType,
  crosshairCursor,
  drawSelection,
  dropCursor,
  gutter,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  keymap,
  lineNumbers,
  lineNumberMarkers,
  rectangularSelection,
} from '@codemirror/view'
import {
  HighlightStyle,
  bracketMatching,
  indentOnInput,
  indentUnit,
  syntaxHighlighting,
} from '@codemirror/language'
import {
  addCursorAbove,
  addCursorBelow,
  defaultKeymap,
  deleteLine,
  history,
  historyKeymap,
  indentWithTab,
  selectAll,
  selectParentSyntax,
} from '@codemirror/commands'
import {
  gotoLine,
  highlightSelectionMatches,
  openSearchPanel,
  search,
  searchKeymap,
  selectSelectionMatches,
} from '@codemirror/search'
import { MergeView } from '@codemirror/merge'
import { tags } from '@lezer/highlight'
import { codeLanguage, loadCodeLanguage } from '../code-language'
import { attachVirtualWheel, flushEditorMeasure } from '../virtual-wheel'
import {
  copyEmptySelectionLine,
  copySelectionOrLines,
  cutEmptySelectionLine,
  cutSelectionOrLines,
  expandLineSelection,
  handleCopyEvent,
  handleCutEvent,
  handleEditorContextMouseDown,
  handlePasteEvent,
  insertBlankLineAbove,
  openReplacePanel,
  pasteTextWithLineSupport,
} from '../code-editor-commands'

export interface SplitDiffLineChoice {
  id: string
  patchLine: number
}

type ReviewSide = 'old' | 'new'

const CHANGE_SYNC_MS = 120

const props = withDefaults(defineProps<{
  originalText: string
  text: string
  path: string
  label?: string
  editable: boolean
  disabled?: boolean
  wrap?: boolean
  hideContext?: boolean
  tabSize?: number
  oldLineChoices?: ReadonlyMap<number, SplitDiffLineChoice>
  newLineChoices?: ReadonlyMap<number, SplitDiffLineChoice>
  selectedLineIds?: ReadonlySet<string>
  stageDisabled?: boolean
  reviewLines?: Record<ReviewSide, ReadonlyMap<number, { text: string; index: number }>>
  reviewDrag?: { side: ReviewSide; start: number; end: number } | undefined
  reviewSelection?: { side: ReviewSide; start: number; end: number; opposite: number | null } | null
}>(), {
  label: t('提交差异'),
  disabled: false,
  wrap: false,
  hideContext: false,
  tabSize: 2,
  stageDisabled: false,
})

const emit = defineEmits<{
  change: [text: string]
  save: []
  blur: []
  reviewLine: [index: number, side: ReviewSide, event: MouseEvent]
  chooseLine: [patchLine: number, checked: boolean, shiftKey: boolean]
}>()

const rootEl = ref<HTMLElement>()
const commentBox = ref<HTMLElement>()
const dragHighlight = new Compartment()
const reviewA = new Compartment()
const reviewB = new Compartment()
const hostA = ref<HTMLElement>()
const hostB = ref<HTMLElement>()
const scrollAreaA = ref<InstanceType<typeof BScrollArea>>()
const scrollAreaB = ref<InstanceType<typeof BScrollArea>>()
const scrollTargetA = ref<HTMLElement | null>(null)
const scrollTargetB = ref<HTMLElement | null>(null)
const isMac = (window as { desktop?: { isMac?: boolean } }).desktop?.isMac ?? navigator.platform.startsWith('Mac')

let merge: MergeView | undefined
let resizeObserver: ResizeObserver | undefined
let lastEmittedText: string | null = null
let languageGeneration = 0
let changeTimer: ReturnType<typeof setTimeout> | undefined
let hasDeferredChange = false
let scrollRefreshFrame: number | undefined
let detachWheel: (() => void) | undefined

const wrappingA = new Compartment()
const wrappingB = new Compartment()
const languageA = new Compartment()
const languageB = new Compartment()
const separatorB = new Compartment()
const accessB = new Compartment()
const tabSizeA = new Compartment()
const tabSizeB = new Compartment()
const phrasesA = new Compartment()
const phrasesB = new Compartment()
const choiceGutterA = new Compartment()
const choiceGutterB = new Compartment()

function scheduleScrollRefresh() {
  if (scrollRefreshFrame !== undefined) return
  scrollRefreshFrame = requestAnimationFrame(() => {
    scrollRefreshFrame = undefined
    positionComment()
    scrollAreaA.value?.refresh()
    scrollAreaB.value?.refresh()
  })
}

function detectLineEnding(text: string): '\r\n' | '\n' {
  return text.includes('\r\n') && !text.replaceAll('\r\n', '').includes('\n') ? '\r\n' : '\n'
}

function collapseConfig(hideContext: boolean) {
  return hideContext ? { margin: 0, minSize: 1 } : { margin: 3, minSize: 4 }
}

function flush() {
  if (changeTimer !== undefined) {
    clearTimeout(changeTimer)
    changeTimer = undefined
  }
  if (!hasDeferredChange || !merge || !props.editable || props.disabled) return
  hasDeferredChange = false
  const nextText = merge.b.state.sliceDoc()
  if (nextText !== lastEmittedText) {
    lastEmittedText = nextText
    emit('change', nextText)
  }
}

function notifyDocChanged(state: EditorState) {
  if (!props.editable || props.disabled) return
  if (changeTimer === undefined) {
    hasDeferredChange = false
    const nextText = state.sliceDoc()
    lastEmittedText = nextText
    emit('change', nextText)
    changeTimer = setTimeout(() => {
      changeTimer = undefined
      if (hasDeferredChange) flush()
    }, CHANGE_SYNC_MS)
  } else {
    hasDeferredChange = true
  }
}

function syncLanguage(path: string, text: string) {
  const cached = codeLanguage(path, text)
  if (cached) {
    merge?.a.dispatch({ effects: languageA.reconfigure(cached) })
    merge?.b.dispatch({ effects: languageB.reconfigure(cached) })
    return
  }
  merge?.a.dispatch({ effects: languageA.reconfigure([]) })
  merge?.b.dispatch({ effects: languageB.reconfigure([]) })
  const seq = ++languageGeneration
  void loadCodeLanguage(path, text).then(loaded => {
    if (loaded && seq === languageGeneration) {
      merge?.a.dispatch({ effects: languageA.reconfigure(loaded) })
      merge?.b.dispatch({ effects: languageB.reconfigure(loaded) })
    }
  })
}

const theme = EditorView.theme({
  '&': {
    color: 'var(--au-text)',
    backgroundColor: 'var(--au-surface)',
    fontSize: 'var(--kona-code-font-size, 12px)',
  },
  '.cm-scroller': {
    fontFamily: 'var(--au-font-mono)',
    fontVariantLigatures: 'var(--kona-code-ligatures, normal)',
    overflowX: 'auto',
    lineHeight: '1.6',
  },
  '.cm-content': {
    padding: '0',
    caretColor: 'var(--au-text)',
  },
  '.cm-line': {
    padding: '0 8px 0 6px',
    lineHeight: '22px',
  },
  '.cm-gutters': {
    backgroundColor: 'var(--au-surface)',
    color: 'var(--au-text-secondary)',
    borderRight: '1px solid color-mix(in srgb, var(--au-line) 70%, transparent)',
    userSelect: 'none',
  },
  '.cm-lineNumbers .cm-gutterElement': {
    minWidth: '28px',
    padding: '0 6px 0 2px',
    lineHeight: '22px',
    fontVariantNumeric: 'tabular-nums',
  },
  '.cm-activeLine': {
    backgroundColor: 'var(--kona-editor-active-line)',
  },
  '.cm-activeLineGutter': {
    backgroundColor: 'var(--kona-editor-active-line)',
    color: 'var(--au-text)',
  },
  '&.cm-focused': { outline: 'none' },
  '&.cm-editor > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground': {
    backgroundColor: 'var(--kona-editor-selection-inactive)',
  },
  '&.cm-editor.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground': {
    backgroundColor: 'var(--kona-editor-selection)',
  },
  '.cm-selectionMatch': {
    backgroundColor: 'var(--kona-editor-selection-match)',
    boxShadow: 'inset 0 0 0 1px var(--kona-editor-selection-match-border)',
    borderRadius: '2px',
  },
  '.cm-searchMatch': {
    backgroundColor: 'color-mix(in srgb, var(--au-warning, #d97706) 28%, transparent)',
    borderRadius: '2px',
  },
  '.cm-searchMatch.cm-searchMatch-selected': {
    backgroundColor: 'color-mix(in srgb, var(--au-accent) 34%, transparent)',
    outline: '1px solid var(--au-accent)',
  },
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--au-text)' },
  '&.cm-merge-a .cm-changedLine': {
    backgroundColor: 'var(--diff-remove-bg)',
  },
  '&.cm-editor.cm-merge-a .cm-changedText': {
    background: 'var(--diff-remove-word)',
    borderRadius: '3px',
    padding: '1px 0',
  },
  '&.cm-editor.cm-merge-a .cm-changedLineGutter': {
    backgroundColor: 'var(--diff-remove-bar)',
  },
  '&.cm-merge-b .cm-changedLine': {
    backgroundColor: 'var(--diff-add-bg)',
  },
  '&.cm-editor.cm-merge-b .cm-changedText': {
    background: 'var(--diff-add-word)',
    borderRadius: '3px',
    padding: '1px 0',
  },
  '&.cm-editor.cm-merge-b .cm-changedLineGutter': {
    backgroundColor: 'var(--diff-add-bar)',
  },
  '.cm-changeGutter': {
    width: '3px',
    paddingLeft: '0',
  },
  '.cm-mergeSpacer': {
    backgroundColor: 'var(--diff-empty-bg)',
    backgroundImage: 'repeating-linear-gradient(-45deg, var(--diff-hatch) 0 1px, transparent 1px 7px)',
  },
  '&.cm-editor .cm-collapsedLines': {
    display: 'flex',
    alignItems: 'center',
    gap: '5px',
    height: '26px',
    padding: '0 8px',
    background: 'var(--diff-hunk-bg)',
    color: 'var(--au-text-secondary)',
    fontFamily: 'var(--au-font)',
    fontSize: '12px',
    lineHeight: '26px',
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    contain: 'inline-size',
    borderBlock: '1px solid color-mix(in srgb, var(--au-line) 70%, transparent)',
    boxSizing: 'border-box',
    cursor: 'pointer',
    userSelect: 'none',
    transition: 'background 120ms ease, color 120ms ease',
  },
  '.cm-collapsedLines:before': {
    content: '"↕"',
    marginInlineEnd: '2px',
    color: 'var(--au-text-tertiary)',
  },
  '.cm-collapsedLines:after': {
    content: 'none',
  },
  '&.cm-editor .cm-collapsedLines:hover': {
    background: 'color-mix(in srgb, var(--au-accent) 8%, var(--diff-hunk-bg))',
    color: 'var(--au-accent-text, var(--au-accent))',
  },
  '.cm-panels': { backgroundColor: 'var(--au-bg)', color: 'var(--au-text)', borderColor: 'var(--au-line)' },
  '.cm-panels.cm-panels-top': { borderBottom: '1px solid var(--au-line)' },
  '.cm-panel.cm-search': { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px', padding: '7px 32px 7px 10px', fontFamily: 'var(--au-font)', fontSize: '12px' },
  '.cm-panel.cm-search br': { flexBasis: '100%', height: '0', content: '""' },
  '.cm-panel.cm-search .cm-textfield': {
    minWidth: '120px',
    flex: '1 1 130px',
    maxWidth: '240px',
    height: '26px',
    padding: '0 8px',
    border: '1px solid var(--au-control-border, var(--au-line))',
    borderRadius: 'var(--au-radius-small, 6px)',
    backgroundColor: 'var(--au-surface)',
    color: 'var(--au-text)',
    fontFamily: 'var(--au-font)',
    fontSize: '12px',
    outline: 'none',
  },
  '.cm-panel.cm-search .cm-textfield:focus': {
    borderColor: 'var(--au-accent)',
    boxShadow: 'var(--au-control-focus-shadow)',
  },
  '.cm-panel.cm-search .cm-button': {
    height: '26px',
    padding: '0 8px',
    border: '1px solid var(--au-control-border, var(--au-line))',
    borderRadius: 'var(--au-radius-small, 6px)',
    backgroundImage: 'none',
    backgroundColor: 'var(--au-surface)',
    color: 'var(--au-text)',
    fontFamily: 'var(--au-font)',
    fontSize: '12px',
    cursor: 'pointer',
  },
  '.cm-panel.cm-search .cm-button:hover': {
    backgroundColor: 'var(--au-control-hover, var(--au-surface-muted))',
  },
  '.cm-panel.cm-search label': {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '4px',
    margin: '0 2px',
    fontSize: '12px',
    color: 'var(--au-text-secondary)',
    cursor: 'pointer',
    userSelect: 'none',
  },
  '.cm-panel.cm-search button[name="close"]': {
    position: 'absolute',
    top: '6px',
    right: '6px',
    width: '24px',
    height: '24px',
    padding: '0',
    border: '0',
    borderRadius: 'var(--au-radius-small, 6px)',
    backgroundColor: 'transparent',
    color: 'var(--au-text-secondary)',
    fontSize: '15px',
    lineHeight: '24px',
    cursor: 'pointer',
  },
  '.cm-panel.cm-search button[name="close"]:hover': {
    backgroundColor: 'var(--au-control-hover, var(--au-surface-muted))',
    color: 'var(--au-text)',
  },
})

const highlighting = HighlightStyle.define([
  { tag: [tags.keyword, tags.tagName, tags.attributeName, tags.heading], color: 'var(--kona-code-keyword)' },
  { tag: [tags.string, tags.special(tags.string), tags.link, tags.url], color: 'var(--kona-code-string)' },
  { tag: [tags.number, tags.bool, tags.null, tags.atom], color: 'var(--kona-code-number)' },
  { tag: [tags.comment, tags.meta], color: 'var(--au-text-secondary)', fontStyle: 'italic' },
  { tag: [tags.function(tags.variableName), tags.definition(tags.variableName), tags.typeName, tags.className, tags.propertyName], color: 'var(--kona-code-function)' },
  { tag: [tags.operator, tags.punctuation], color: 'color-mix(in srgb, var(--au-text) 78%, var(--au-text-secondary))' },
  { tag: tags.invalid, color: 'var(--au-danger)' },
])

class ReviewLineMarker extends GutterMarker {
  constructor(readonly side: ReviewSide, readonly line: number, readonly index: number, readonly selected: boolean) { super() }
  eq(other: ReviewLineMarker) { return this.index === other.index && this.line === other.line && this.side === other.side && this.selected === other.selected }
  toDOM() {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'split-review-line'
    button.textContent = String(this.line)
    button.setAttribute('aria-description', t('点击添加批注，拖动选择多行'))
    button.dataset.reviewIndex = String(this.index)
    button.dataset.reviewSide = this.side
    button.setAttribute('aria-label', this.side === 'old' ? t('选择原文件第 {0} 行', { 0: this.line }) : t('选择当前文件第 {0} 行', { 0: this.line }))
    button.setAttribute('aria-pressed', String(this.selected))
    button.onmousedown = event => event.stopPropagation()
    button.onclick = event => { event.stopPropagation(); emit('reviewLine', this.index, this.side, event) }
    return button
  }
}

// Keep the Vue form outside the editable document so its keystrokes never edit source.
class CommentGap extends WidgetType {
  get estimatedHeight() { return 120 }
  toDOM() {
    const gap = document.createElement('div')
    gap.className = 'split-review-gap'
    gap.style.height = this.estimatedHeight + 'px'
    return gap
  }
}

function reviewExtensions(view: EditorView, side: ReviewSide) {
  const lines = props.reviewLines?.[side]
  if (!lines?.size) return []
  const doc = view.state.doc, selection = props.reviewSelection
  const markers = new RangeSetBuilder<GutterMarker>()
  const decorations = []
  for (const [number, { text, index }] of lines) {
    if (number > doc.lines) continue
    const line = doc.line(number)
    if (line.text !== text) continue
    const selected = selection?.side === side && number >= selection.start && number <= selection.end
    markers.add(line.from, line.from, new ReviewLineMarker(side, number, index, selected))
    if (selected) decorations.push(Decoration.line({ class: 'split-review-selected' }).range(line.from))
    if (selection && number === (selection.side === side ? selection.end : selection.opposite)) {
      const widget = new CommentGap()
      decorations.push(Decoration.widget({ widget, side: 1, block: true }).range(line.to))
    }
  }
  return [lineNumberMarkers.of(markers.finish()), EditorView.decorations.of(Decoration.set(decorations, true))]
}

function positionComment() {
  const box = commentBox.value, root = rootEl.value
  if (!box || !root || !merge) return
  // Wrapped lines can end at different heights. Keep both panes clear until the form ends.
  const gaps = [merge.a, merge.b].flatMap(view => {
    const gap = view.dom.querySelector<HTMLElement>('.split-review-gap')
    return gap ? [{ gap, top: gap.getBoundingClientRect().top }] : []
  })
  if (!gaps.length) return
  const top = Math.max(...gaps.map(gap => gap.top))
  const bottom = top + box.offsetHeight
  box.style.top = (top - root.getBoundingClientRect().top) + 'px'
  let resized = false
  for (const entry of gaps) {
    const height = Math.round(bottom - entry.top) + 'px'
    if (entry.gap.style.height === height) continue
    entry.gap.style.height = height
    resized = true
  }
  if (resized) {
    flushEditorMeasure(merge.a)
    flushEditorMeasure(merge.b)
    merge.reconfigure({})
  }
}

function syncReview() {
  if (!merge) return
  merge.a.dispatch({ effects: reviewA.reconfigure(reviewExtensions(merge.a, 'old')) })
  merge.b.dispatch({ effects: reviewB.reconfigure(reviewExtensions(merge.b, 'new')) })
  merge.reconfigure({})
  positionComment()
  scheduleScrollRefresh()
}

let hovered: HTMLElement | null = null
function highlightNumber(event?: PointerEvent) {
  if (!props.reviewLines && !hovered) return
  const target = event?.target instanceof HTMLElement ? event.target : null
  const gutter = target?.closest('.cm-scroller')?.querySelector('.cm-lineNumbers')
  const bounds = gutter?.getBoundingClientRect()
  const cell = bounds && event ? document.elementFromPoint(bounds.left + bounds.width / 2, event.clientY)?.closest('.cm-gutterElement') : null
  const button = cell?.querySelector<HTMLElement>('.split-review-line') ?? null
  if (button === hovered) return
  hovered?.removeAttribute('data-hover')
  hovered = button
  hovered?.setAttribute('data-hover', '')
}

class LineChoiceMarker extends GutterMarker {
  constructor(
    readonly side: 'a' | 'b',
    readonly lineNumber: number,
    readonly choice: SplitDiffLineChoice,
    readonly checked: boolean,
    readonly disabled: boolean,
  ) { super() }

  eq(other: LineChoiceMarker) {
    return this.side === other.side
      && this.lineNumber === other.lineNumber
      && this.choice.id === other.choice.id
      && this.choice.patchLine === other.choice.patchLine
      && this.checked === other.checked
      && this.disabled === other.disabled
  }

  toDOM() {
    const button = document.createElement('button')
    button.type = 'button'
    button.setAttribute('role', 'checkbox')
    button.setAttribute('aria-checked', String(this.checked))
    button.setAttribute('aria-label', t('选择{0}行 {1}', { 0: this.side === 'a' ? t('删除') : t('新增'), 1: this.lineNumber }))
    button.className = 'split-diff-checkbox'
    if (this.checked) button.dataset.checked = ''
    button.disabled = this.disabled
    if (this.checked) {
      button.innerHTML = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 6.2 4.9 8.6 9.5 3.6" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>'
    }
    button.onmousedown = event => {
      event.stopPropagation()
    }
    button.onclick = event => {
      event.stopPropagation()
      if (this.disabled) return
      emit('chooseLine', this.choice.patchLine, !this.checked, event.shiftKey)
    }
    return button
  }
}

function buildChoiceGutter(side: 'a' | 'b') {
  const hasChoices = (props.oldLineChoices?.size ?? 0) > 0 || (props.newLineChoices?.size ?? 0) > 0
  if (!hasChoices) return []
  const map = side === 'a' ? props.oldLineChoices : props.newLineChoices
  const selected = props.selectedLineIds
  const disabled = props.stageDisabled
  return gutter({
    class: 'split-diff-choice-gutter',
    lineMarker: (view, line) => {
      if (!map || !map.size) return null
      const lineNumber = view.state.doc.lineAt(line.from).number
      const choice = map.get(lineNumber)
      if (!choice) return null
      return new LineChoiceMarker(side, lineNumber, choice, Boolean(selected?.has(choice.id)), disabled)
    },
  })
}

function syncChoiceGutters() {
  if (!merge) return
  merge.a.dispatch({ effects: choiceGutterA.reconfigure(buildChoiceGutter('a')) })
  merge.b.dispatch({ effects: choiceGutterB.reconfigure(buildChoiceGutter('b')) })
  const hasChoices = (props.oldLineChoices?.size ?? 0) > 0 || (props.newLineChoices?.size ?? 0) > 0
  if (hasChoices || props.reviewLines) {
    merge.a.dom.querySelector('.cm-gutters')?.removeAttribute('aria-hidden')
    merge.b.dom.querySelector('.cm-gutters')?.removeAttribute('aria-hidden')
  }
}

function tabExtensions(size: number) {
  return [EditorState.tabSize.of(size), indentUnit.of(' '.repeat(Math.max(1, size)))]
}

function rightAccess() {
  const canEdit = props.editable && !props.disabled
  return [
    EditorState.readOnly.of(!canEdit),
    EditorView.editable.of(canEdit),
    EditorView.contentAttributes.of({
      'aria-label': canEdit ? t('代码编辑器') : t('修改后内容'),
      'aria-readonly': String(!canEdit),
    }),
    ...(canEdit ? [highlightActiveLine(), highlightActiveLineGutter()] : []),
  ]
}

const editorPhrases = computed<Record<string, string>>(() => ({
  '$ unchanged lines': t('{0} 行未改动', { 0: '$' }),
  'Fold line': t('折叠行'),
  'Unfold line': t('展开行'),
  'Find': t('查找'),
  'Replace': t('替换'),
  'next': t('下一个'),
  'previous': t('上一个'),
  'all': t('全部'),
  'match case': t('区分大小写'),
  'regexp': t('正则'),
  'by word': t('全字匹配'),
  'replace': t('替换'),
  'replace all': t('全部替换'),
  'close': t('关闭'),
  'Go to line': t('跳转到行'),
  'go': t('跳转'),
}))

const writable = computed(() => props.editable && !props.disabled)

const leftContextItems = computed<MenuEntry[]>(() => {
  const mod = isMac ? '⌘' : 'Ctrl+'
  return [
    { id: 'copy', label: t('复制'), shortcut: `${mod}C` },
    { id: 'select-all', label: t('全选'), shortcut: `${mod}A`, separatorBefore: true },
    { id: 'find', label: t('查找'), shortcut: `${mod}F`, separatorBefore: true },
  ]
})

const rightContextItems = computed<MenuEntry[]>(() => {
  const mod = isMac ? '⌘' : 'Ctrl+'
  return [
    { id: 'cut', label: t('剪切'), shortcut: `${mod}X`, disabled: !writable.value },
    { id: 'copy', label: t('复制'), shortcut: `${mod}C` },
    { id: 'paste', label: t('粘贴'), shortcut: `${mod}V`, disabled: !writable.value },
    { id: 'select-all', label: t('全选'), shortcut: `${mod}A`, separatorBefore: true },
    { id: 'delete-line', label: t('删除行'), shortcut: isMac ? '⇧⌘K' : 'Ctrl+Shift+K', disabled: !writable.value },
    { id: 'find', label: writable.value ? t('查找与替换') : t('查找'), shortcut: `${mod}F`, separatorBefore: true },
  ]
})

function onLeftContextShellFocus(event: FocusEvent) {
  if (event.target === event.currentTarget) merge?.a.focus()
}

function onRightContextShellFocus(event: FocusEvent) {
  if (event.target === event.currentTarget) merge?.b.focus()
}

function runLeftContextAction(id: string) {
  const view = merge?.a
  if (!view) return
  view.focus()
  if (id === 'copy') copySelectionOrLines(view)
  else if (id === 'select-all') selectAll(view)
  else if (id === 'find') openSearchPanel(view)
}

async function runRightContextAction(id: string) {
  const view = merge?.b
  if (!view) return
  view.focus()
  if (id === 'copy') {
    copySelectionOrLines(view)
  } else if (id === 'cut') {
    cutSelectionOrLines(view)
  } else if (id === 'paste') {
    if (!writable.value) return
    try {
      const text = await navigator.clipboard.readText()
      if (text) pasteTextWithLineSupport(view, text)
    } catch {
      // Clipboard read denied or empty.
    }
  } else if (id === 'select-all') {
    selectAll(view)
  } else if (id === 'select-matches') {
    selectSelectionMatches(view)
  } else if (id === 'delete-line') {
    if (writable.value) deleteLine(view)
  } else if (id === 'find') {
    openSearchPanel(view)
  }
}

function openFind() {
  if (!merge) return
  merge.b.focus()
  openSearchPanel(merge.b)
}

function openReplace() {
  if (!merge) return
  merge.b.focus()
  openReplacePanel(merge.b)
}

defineExpose({
  focus: () => merge?.b.focus(),
  hasFocus: () => Boolean(merge?.b.hasFocus),
  flush,
  openFind,
  openReplace,
})

onMounted(() => {
  if (!hostA.value || !hostB.value) return
  const initialLang = codeLanguage(props.path, props.text) ?? []
  const ending = detectLineEnding(props.text)
  const docA = Text.of(props.originalText.replace(/\r\n/g, '\n').split('\n'))
  const docB = Text.of(props.text.split(ending))

  merge = new MergeView({
    highlightChanges: true,
    gutter: true,
    collapseUnchanged: collapseConfig(props.hideContext),
    a: {
      doc: docA,
      extensions: [
        theme,
        wrappingA.of(props.wrap ? EditorView.lineWrapping : []),
        tabSizeA.of(tabExtensions(props.tabSize)),
        syntaxHighlighting(highlighting),
        languageA.of(initialLang),
        EditorState.readOnly.of(true),
        EditorView.editable.of(false),
        EditorView.contentAttributes.of({ 'aria-label': t('修改前内容'), 'aria-readonly': 'true' }),
        choiceGutterA.of(buildChoiceGutter('a')),
        reviewA.of([]),
        dragHighlight.of([]),
        lineNumbers(),
        drawSelection({ cursorBlinkRate: 0 }),
        highlightSpecialChars(),
        search({ top: true }),
        highlightSelectionMatches(),
        phrasesA.of(EditorState.phrases.of(editorPhrases.value)),
        EditorView.domEventHandlers({ mousedown: handleEditorContextMouseDown, copy: handleCopyEvent }),
        keymap.of([
          { key: 'Mod-c', run: copyEmptySelectionLine },
          ...searchKeymap,
          ...defaultKeymap,
        ]),
        EditorView.updateListener.of(update => {
          if (update.docChanged || update.geometryChanged || update.viewportChanged) scheduleScrollRefresh()
        }),
      ],
    },
    b: {
      doc: docB,
      extensions: [
        theme,
        wrappingB.of(props.wrap ? EditorView.lineWrapping : []),
        tabSizeB.of(tabExtensions(props.tabSize)),
        syntaxHighlighting(highlighting),
        languageB.of(initialLang),
        separatorB.of(EditorState.lineSeparator.of(ending)),
        accessB.of(rightAccess()),
        choiceGutterB.of(buildChoiceGutter('b')),
        reviewB.of([]),
        dragHighlight.of([]),
        lineNumbers(),
        EditorState.allowMultipleSelections.of(true),
        EditorView.clickAddsSelectionRange.of(event => isMac ? (event.altKey || event.metaKey) && !event.ctrlKey : (event.altKey || event.ctrlKey)),
        history(),
        drawSelection({ cursorBlinkRate: 530, drawRangeCursor: true }),
        dropCursor(),
        rectangularSelection({ eventFilter: event => event.altKey && event.shiftKey && event.button === 0 }),
        crosshairCursor(),
        highlightSpecialChars(),
        bracketMatching(),
        indentOnInput(),
        search({ top: true }),
        highlightSelectionMatches(),
        phrasesB.of(EditorState.phrases.of(editorPhrases.value)),
        EditorView.domEventHandlers({
          mousedown: handleEditorContextMouseDown,
          copy: handleCopyEvent,
          cut: handleCutEvent,
          paste: handlePasteEvent,
          blur: () => { flush(); emit('blur') },
        }),
        keymap.of([
          { key: 'Mod-s', preventDefault: true, run: () => { flush(); if (props.editable && !props.disabled) emit('save'); return true } },
          { key: 'Mod-l', preventDefault: true, run: expandLineSelection },
          { key: 'Mod-Shift-Enter', preventDefault: true, run: insertBlankLineAbove },
          { mac: 'Ctrl-Shift-ArrowRight', win: 'Shift-Alt-ArrowRight', linux: 'Shift-Alt-ArrowRight', preventDefault: true, run: selectParentSyntax },
          { mac: 'Mod-Alt-f', win: 'Ctrl-h', linux: 'Ctrl-h', preventDefault: true, run: openReplacePanel },
          { mac: 'Ctrl-g', preventDefault: true, run: gotoLine },
          { key: 'Mod-Alt-ArrowUp', preventDefault: true, run: addCursorAbove },
          { key: 'Mod-Alt-ArrowDown', preventDefault: true, run: addCursorBelow },
          { key: 'Mod-c', run: copyEmptySelectionLine },
          { key: 'Mod-x', run: cutEmptySelectionLine },
          ...searchKeymap,
          ...defaultKeymap,
          ...historyKeymap,
          indentWithTab,
        ]),
        EditorView.updateListener.of(update => {
          if (update.docChanged || update.geometryChanged || update.viewportChanged) scheduleScrollRefresh()
          if (update.transactions.some(tr => tr.docChanged && !tr.annotation(Transaction.remote))) {
            notifyDocChanged(update.state)
          }
        }),
      ],
    },
  })

  hostA.value.appendChild(merge.a.dom)
  hostB.value.appendChild(merge.b.dom)
  scrollTargetA.value = merge.a.scrollDOM
  scrollTargetB.value = merge.b.scrollDOM
  const verticalViewport = rootEl.value?.closest<HTMLElement>('.au-scroll-area-viewport') ?? null
  if (verticalViewport) {
    detachWheel = attachVirtualWheel(verticalViewport, {
      isActive: () => Boolean(merge),
      getViewport: () => verticalViewport,
      getLineHeight: () => merge?.b.defaultLineHeight ?? 22,
      onScrollTo: (nextTop) => {
        if (!merge) return
        verticalViewport.scrollTop = nextTop
        flushEditorMeasure(merge.a)
        flushEditorMeasure(merge.b)
      },
    })
  }
  syncChoiceGutters()
  syncReview()
  merge.a.requestMeasure()
  merge.b.requestMeasure()
  if (rootEl.value && typeof ResizeObserver !== 'undefined') {
    let lastWidth = rootEl.value.clientWidth
    resizeObserver = new ResizeObserver(() => {
      if (!merge || !rootEl.value) return
      const width = rootEl.value.clientWidth
      if (width === lastWidth) return
      lastWidth = width
      merge.a.requestMeasure()
      merge.b.requestMeasure()
      requestAnimationFrame(() => {
        merge?.reconfigure({})
        scheduleScrollRefresh()
      })
    })
    resizeObserver.observe(rootEl.value)
  }
  if (!codeLanguage(props.path, props.text)) syncLanguage(props.path, props.text)
  scheduleScrollRefresh()
})

// Avoid rebuilding every line marker on each pointer move.
watch(() => props.reviewDrag, (range, previous) => {
  if (!merge) return
  const view = (range ?? previous)?.side === 'old' ? merge.a : merge.b
  const lines = []
  if (range) {
    const highlight = Decoration.line({ class: 'split-review-selected' })
    for (let n = range.start; n <= range.end && n <= view.state.doc.lines; n++) {
      lines.push(highlight.range(view.state.doc.line(n).from))
    }
  }
  view.dispatch({ effects: dragHighlight.reconfigure(EditorView.decorations.of(Decoration.set(lines))) })
})

watch([() => props.reviewLines, () => props.reviewSelection], syncReview, { flush: 'post' })
watch(commentBox, (box, _, onCleanup) => {
  if (!box) return
  const observer = new ResizeObserver(positionComment)
  observer.observe(box)
  onCleanup(() => observer.disconnect())
})

watch(() => props.text, text => {
  if (!merge) return
  if (lastEmittedText !== null && text === lastEmittedText) {
    if (!hasDeferredChange) lastEmittedText = null
    return
  }
  if (changeTimer !== undefined) {
    clearTimeout(changeTimer)
    changeTimer = undefined
  }
  hasDeferredChange = false
  lastEmittedText = null
  if (merge.b.state.sliceDoc() === text) return
  const ending = detectLineEnding(text)
  merge.b.dispatch({
    changes: { from: 0, to: merge.b.state.doc.length, insert: Text.of(text.split(ending)) },
    effects: separatorB.reconfigure(EditorState.lineSeparator.of(ending)),
    annotations: [Transaction.remote.of(true), Transaction.addToHistory.of(false)],
  })
  scheduleScrollRefresh()
})

watch(() => props.originalText, original => {
  if (!merge) return
  const normalized = original.replace(/\r\n/g, '\n')
  if (merge.a.state.sliceDoc() === normalized) return
  merge.a.dispatch({
    changes: { from: 0, to: merge.a.state.doc.length, insert: Text.of(normalized.split('\n')) },
    annotations: [Transaction.remote.of(true), Transaction.addToHistory.of(false)],
  })
  scheduleScrollRefresh()
})

watch(() => props.path, path => syncLanguage(path, props.text))

watch(() => props.wrap, wrap => {
  if (!merge) return
  merge.a.dispatch({ effects: wrappingA.reconfigure(wrap ? EditorView.lineWrapping : []) })
  merge.b.dispatch({ effects: wrappingB.reconfigure(wrap ? EditorView.lineWrapping : []) })
  merge.a.requestMeasure()
  merge.b.requestMeasure()
  scheduleScrollRefresh()
})

watch(() => props.hideContext, hideContext => {
  if (!merge) return
  merge.reconfigure({ collapseUnchanged: collapseConfig(hideContext) })
  scheduleScrollRefresh()
})

watch([() => props.editable, () => props.disabled], () => {
  merge?.b.dispatch({ effects: accessB.reconfigure(rightAccess()) })
})

watch(() => props.tabSize, size => {
  if (!merge) return
  merge.a.dispatch({ effects: tabSizeA.reconfigure(tabExtensions(size)) })
  merge.b.dispatch({ effects: tabSizeB.reconfigure(tabExtensions(size)) })
})

watch(editorPhrases, phrases => {
  if (!merge) return
  merge.a.dispatch({ effects: phrasesA.reconfigure(EditorState.phrases.of(phrases)) })
  merge.b.dispatch({ effects: phrasesB.reconfigure(EditorState.phrases.of(phrases)) })
})

watch([() => props.oldLineChoices, () => props.newLineChoices, () => props.selectedLineIds, () => props.stageDisabled], () => {
  syncChoiceGutters()
})

onUnmounted(() => {
  flush()
  if (scrollRefreshFrame !== undefined) {
    cancelAnimationFrame(scrollRefreshFrame)
    scrollRefreshFrame = undefined
  }
  resizeObserver?.disconnect()
  resizeObserver = undefined
  detachWheel?.()
  detachWheel = undefined
  scrollTargetA.value = null
  scrollTargetB.value = null
  languageGeneration++
  merge?.destroy()
  merge = undefined
})
</script>

<template>
  <div ref="rootEl" class="split-diff-editor cm-mergeView" role="region" :aria-label="label">
    <div class="cm-mergeViewEditors split-diff-editors" @pointerover="highlightNumber" @pointerleave="highlightNumber()">
      <BContextMenu
        class="cm-mergeViewEditor split-diff-context split-diff-pane-a"
        tabindex="-1"
        :label="t('修改前内容')"
        :items="leftContextItems"
        @focus="onLeftContextShellFocus"
        @select="runLeftContextAction"
      >
        <BScrollArea
          ref="scrollAreaA"
          class="split-diff-scroll"
          :label="t('修改前内容')"
          orientation="horizontal"
          :scroll-target="scrollTargetA"
        >
          <div ref="hostA" class="split-diff-host" />
        </BScrollArea>
      </BContextMenu>
      <BContextMenu
        class="cm-mergeViewEditor split-diff-context split-diff-pane-b"
        tabindex="-1"
        :label="t('修改后内容')"
        :items="rightContextItems"
        @focus="onRightContextShellFocus"
        @select="runRightContextAction"
      >
        <BScrollArea
          ref="scrollAreaB"
          class="split-diff-scroll"
          :label="t('修改后内容')"
          orientation="horizontal"
          :scroll-target="scrollTargetB"
        >
          <div ref="hostB" class="split-diff-host" />
        </BScrollArea>
      </BContextMenu>
    </div>
    <div v-if="reviewSelection" ref="commentBox" class="split-review-form"><slot name="comment" /></div>
  </div>
</template>

<style scoped>
.split-review-form {
  position: absolute;
  inset-inline: 0;
  top: 0;
  z-index: 2;
  border-block: 1px solid var(--au-line);
}
.split-diff-editor :deep(.split-review-line) {
  touch-action: none;
  display: block;
  width: 100%;
  height: 22px;
  padding: 0;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: end;
  cursor: pointer;
  position: relative;
}
.split-diff-editor :deep(.split-review-line:is(:hover, :focus-visible, [data-hover])) { color: transparent; }
.split-diff-editor :deep(.split-review-line:is(:hover, :focus-visible, [data-hover])::after) {
  content: '+';
  position: absolute;
  inset: 2px 0 auto auto;
  width: 18px;
  border-radius: 5px;
  background: var(--au-text);
  color: var(--au-surface);
  font: 600 13px/18px var(--au-font);
  text-align: center;
}
.split-diff-editor :deep(.cm-line.split-review-selected) { box-shadow: inset 0 0 0 100vmax var(--au-selection-surface); }
.split-diff-editor {
  position: relative;
  width: 100%;
  min-width: 0;
  overflow: visible;
}
.split-diff-editors {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  align-items: stretch;
  width: 100%;
  min-width: 0;
}
.split-diff-context {
  display: block;
  min-width: 0;
  width: 100%;
  overflow: clip;
  outline: none;
}
.split-diff-pane-b {
  border-inline-start: 1px solid var(--au-line);
}
.split-diff-scroll {
  width: 100%;
  min-width: 0;
}
.split-diff-host {
  width: 100%;
  min-width: 0;
}
.split-diff-editor :deep(.split-diff-choice-gutter) {
  width: 22px;
}
.split-diff-editor :deep(.split-diff-choice-gutter .cm-gutterElement) {
  display: flex;
  align-items: flex-start;
  justify-content: center;
  padding: 4px 0 0;
  box-sizing: border-box;
}
.split-diff-editor :deep(.split-diff-checkbox) {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 14px;
  height: 14px;
  padding: 0;
  border: 1.5px solid var(--au-control-border, var(--au-line-strong, var(--au-line)));
  border-radius: 4px;
  background: var(--au-surface);
  color: var(--au-accent-contrast, #fff);
  cursor: pointer;
  transition: background 120ms ease, border-color 120ms ease;
}
.split-diff-editor :deep(.split-diff-checkbox:hover:not(:disabled)) {
  border-color: var(--au-accent);
}
.split-diff-editor :deep(.split-diff-checkbox[data-checked]) {
  background: var(--au-accent);
  border-color: var(--au-accent);
}
.split-diff-editor :deep(.split-diff-checkbox:disabled) {
  opacity: 0.45;
  cursor: not-allowed;
}
.split-diff-editor :deep(.split-diff-checkbox svg) {
  width: 10px;
  height: 10px;
}
</style>
