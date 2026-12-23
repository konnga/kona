<script setup lang="ts">
import { t } from '@kona/shared/i18n'
import { BButton, BContextMenu, BScrollArea, type MenuEntry } from '@buddy-ui/vue'
import { Quote } from '@lucide/vue'
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { Compartment, EditorState, Text, Transaction } from '@codemirror/state'
import {
  EditorView,
  GutterMarker,
  crosshairCursor,
  drawSelection,
  dropCursor,
  gutter,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  keymap,
  lineNumbers,
  rectangularSelection,
  scrollPastEnd,
} from '@codemirror/view'
import {
  HighlightStyle,
  bracketMatching,
  foldGutter,
  foldKeymap,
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
  selectLineRange,
} from '../code-editor-commands'

const CHANGE_SYNC_MS = 120

const props = withDefaults(defineProps<{ text: string; path: string; editable: boolean; wrap?: boolean; disabled?: boolean; showLineNumbers?: boolean; tabSize?: number; range?: readonly [number, number] | null }>(), { showLineNumbers: true, tabSize: 2 })
const emit = defineEmits<{ change: [text: string]; save: []; blur: []; find: [query?: string]; selectLine: [line: number, extend: boolean]; clearLineRange: []; quote: [payload: { text: string; startLine: number; endLine: number }] }>()
const host = ref<HTMLElement>()
const scrollArea = ref<InstanceType<typeof BScrollArea>>()
const scrollTarget = ref<HTMLElement | null>(null)
const selectedQuote = ref<{ text: string; startLine: number; endLine: number } | null>(null)
const isMac = (window as { desktop?: { isMac?: boolean } }).desktop?.isMac ?? navigator.platform.startsWith('Mac')

let editor: EditorView | undefined, pendingReveal: { line: number; column?: number; endColumn?: number } | undefined
let lastEmittedText: string | null = null, languageGeneration = 0
let changeTimer: ReturnType<typeof setTimeout> | undefined
let hasDeferredChange = false
let scrollRefreshFrame: number | undefined
let gutterAnchorLine: number | null = null
let gutterSelecting = false
let stopGutterDrag: (() => void) | undefined
let detachWheel: (() => void) | undefined

function scheduleScrollRefresh() {
  if (scrollRefreshFrame !== undefined) return
  scrollRefreshFrame = requestAnimationFrame(() => {
    scrollRefreshFrame = undefined
    scrollArea.value?.refresh()
  })
}

function flush() {
  if (changeTimer !== undefined) {
    clearTimeout(changeTimer)
    changeTimer = undefined
  }
  if (!hasDeferredChange || !editor || !props.editable || props.disabled) return
  hasDeferredChange = false
  const nextText = editor.state.sliceDoc()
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
    editor?.dispatch({ effects: language.reconfigure(cached) })
    return
  }
  editor?.dispatch({ effects: language.reconfigure([]) })
  const seq = ++languageGeneration
  void loadCodeLanguage(path, text).then(loaded => {
    if (loaded && seq === languageGeneration) editor?.dispatch({ effects: language.reconfigure(loaded) })
  })
}

const wrapping = new Compartment(), access = new Compartment(), language = new Compartment(), separator = new Compartment(), markers = new Compartment(), tabSizeComp = new Compartment(), phrasesComp = new Compartment()

const theme = EditorView.theme({
  '&': { height: '100%', color: 'var(--au-text)', backgroundColor: 'var(--au-surface)', fontSize: 'var(--kona-code-font-size, 12px)' },
  '.cm-scroller': { fontFamily: 'var(--au-font-mono)', fontVariantLigatures: 'var(--kona-code-ligatures, normal)', overflow: 'auto', flex: '1 1 auto', minHeight: '0', lineHeight: '1.7' },
  '.cm-content': { padding: '10px 0', caretColor: 'var(--au-text)' },
  '.cm-line': { padding: '0 10px 0 4px' },
  '.cm-gutters': { backgroundColor: 'var(--au-surface)', color: 'var(--au-text-secondary)', borderRight: '1px solid var(--au-line)' },
  '.cm-activeLine': { backgroundColor: 'var(--kona-editor-active-line)' },
  '.cm-activeLineGutter': { backgroundColor: 'var(--kona-editor-active-line)', color: 'var(--au-text)' },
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
  '.cm-searchMatch': { backgroundColor: 'color-mix(in srgb, var(--au-warning, #d97706) 28%, transparent)', borderRadius: '2px' },
  '.cm-searchMatch.cm-searchMatch-selected': { backgroundColor: 'color-mix(in srgb, var(--au-accent) 34%, transparent)', outline: '1px solid var(--au-accent)' },
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--au-text)' },
  '.cm-panels': { backgroundColor: 'var(--au-bg)', color: 'var(--au-text)', borderColor: 'var(--au-line)' },
  '.cm-panels.cm-panels-top': { borderBottom: '1px solid var(--au-line)' },
  '.cm-panel.cm-search': { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px', padding: '7px 32px 7px 10px', fontFamily: 'var(--au-font)', fontSize: '12px' },
  '.cm-panel.cm-search br': { flexBasis: '100%', height: '0', content: '""' },
  '.cm-panel.cm-search .cm-textfield': {
    minWidth: '140px',
    flex: '1 1 160px',
    maxWidth: '280px',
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

function startGutterLineSelect(lineNumber: number, shiftKey: boolean, emitRange: boolean, attachDrag: boolean) {
  const view = editor
  if (!view) return
  stopGutterDrag?.()
  stopGutterDrag = undefined

  gutterSelecting = true
  try {
    if (shiftKey && gutterAnchorLine !== null) {
      selectLineRange(view, gutterAnchorLine, lineNumber)
      if (emitRange) emit('selectLine', lineNumber, true)
    } else {
      gutterAnchorLine = lineNumber
      selectLineRange(view, lineNumber, lineNumber)
      if (emitRange) emit('selectLine', lineNumber, false)
    }
  } finally {
    gutterSelecting = false
  }
  view.focus()

  if (!attachDrag) return
  let lastLine = lineNumber
  const onMove = (event: MouseEvent) => {
    if (!editor || gutterAnchorLine === null) return
    const rect = editor.scrollDOM.getBoundingClientRect()
    if (event.clientY < rect.top + 16) editor.scrollDOM.scrollTop -= Math.min(24, rect.top + 16 - event.clientY)
    else if (event.clientY > rect.bottom - 16) editor.scrollDOM.scrollTop += Math.min(24, event.clientY - (rect.bottom - 16))
    const clampedY = Math.max(rect.top + 2, Math.min(rect.bottom - 2, event.clientY))
    const block = editor.lineBlockAtHeight(clampedY - editor.documentTop)
    const targetLine = editor.state.doc.lineAt(block.from).number
    if (targetLine !== lastLine) {
      lastLine = targetLine
      gutterSelecting = true
      try {
        selectLineRange(editor, gutterAnchorLine, targetLine)
        if (emitRange) emit('selectLine', targetLine, true)
      } finally {
        gutterSelecting = false
      }
    }
  }
  const onUp = () => {
    stopGutterDrag?.()
    stopGutterDrag = undefined
  }
  window.addEventListener('mousemove', onMove)
  window.addEventListener('mouseup', onUp)
  stopGutterDrag = () => {
    window.removeEventListener('mousemove', onMove)
    window.removeEventListener('mouseup', onUp)
  }
}

class LineMarker extends GutterMarker {
  constructor(readonly number: number, readonly selected: boolean) { super() }
  eq(other: LineMarker) { return other.number === this.number && other.selected === this.selected }
  toDOM() {
    const button = document.createElement('button')
    button.type = 'button'
    button.textContent = String(this.number)
    button.setAttribute('aria-label', t('选择第 {0} 行', { 0: this.number }))
    button.setAttribute('aria-pressed', String(this.selected))
    button.className = 'code-line-button'
    button.onmousedown = event => {
      if (event.button !== 0) return
      event.preventDefault()
      startGutterLineSelect(this.number, event.shiftKey, true, true)
    }
    button.onclick = event => {
      // Pointer clicks are already handled on mousedown; preserve keyboard activation.
      if (event.detail !== 0) return
      startGutterLineSelect(this.number, event.shiftKey, true, false)
    }
    return button
  }
}

function lineGutter() {
  if (!props.showLineNumbers && props.range === undefined) return []
  if (props.range === undefined) {
    return lineNumbers({
      domEventHandlers: {
        mousedown(view, line, event) {
          if (!(event instanceof MouseEvent) || event.button !== 0) return false
          event.preventDefault()
          const lineNumber = view.state.doc.lineAt(line.from).number
          startGutterLineSelect(lineNumber, event.shiftKey, false, true)
          return true
        },
      },
    })
  }
  return gutter({
    class: 'code-line-gutter',
    lineMarker: (view, line) => {
      const number = view.state.doc.lineAt(line.from).number
      return new LineMarker(number, !!props.range && number >= props.range[0] && number <= props.range[1])
    },
  })
}

function updateSelectionQuote(state: EditorState) {
  const main = state.selection.main
  if (main.empty) { selectedQuote.value = null; return }
  const text = state.sliceDoc(main.from, main.to).trim()
  if (!text || text.length > 8000) { selectedQuote.value = null; return }
  const startLine = state.doc.lineAt(main.from).number
  const endLine = state.doc.lineAt(Math.max(main.from, main.to - 1)).number
  selectedQuote.value = { text, startLine, endLine }
}

function sendQuote() {
  if (!selectedQuote.value) return
  emit('quote', selectedQuote.value)
  selectedQuote.value = null
}

const writable = computed(() => props.editable && !props.disabled)

const contextMenuItems = computed<MenuEntry[]>(() => {
  const mod = isMac ? '⌘' : 'Ctrl+'
  const items: MenuEntry[] = [
    { id: 'cut', label: t('剪切'), shortcut: `${mod}X`, disabled: !writable.value },
    { id: 'copy', label: t('复制'), shortcut: `${mod}C` },
    { id: 'paste', label: t('粘贴'), shortcut: `${mod}V`, disabled: !writable.value },
    { id: 'select-all', label: t('全选'), shortcut: `${mod}A`, separatorBefore: true },
    ...(selectedQuote.value ? [{ id: 'select-matches', label: t('选择所有匹配项'), shortcut: isMac ? '⇧⌘L' : 'Ctrl+Shift+L' }] : []),
    { id: 'delete-line', label: t('删除行'), shortcut: isMac ? '⇧⌘K' : 'Ctrl+Shift+K', disabled: !writable.value },
    { id: 'find', label: writable.value ? t('查找与替换') : t('查找'), shortcut: `${mod}F`, separatorBefore: true },
  ]
  if (selectedQuote.value && props.range !== undefined) {
    items.push({ id: 'quote', label: t('引用到对话'), separatorBefore: true })
  }
  return items
})

function onContextShellFocus(event: FocusEvent) {
  if (event.target === event.currentTarget) editor?.focus()
}

async function runContextAction(id: string) {
  const view = editor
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
  } else if (id === 'quote') {
    sendQuote()
  }
}

const lineEnding = () => props.text.includes('\r\n') && !props.text.replaceAll('\r\n', '').includes('\n') ? '\r\n' : '\n'

function editorAccess() {
  const canEdit = props.editable && !props.disabled
  return [
    EditorState.readOnly.of(!canEdit),
    EditorView.editable.of(canEdit),
    EditorView.contentAttributes.of({ 'aria-label': props.editable ? t('代码编辑器') : t('代码预览'), 'aria-readonly': String(!canEdit) }),
    ...(props.editable ? [highlightActiveLine(), highlightActiveLineGutter(), scrollPastEnd()] : []),
  ]
}

function tabExtensions(size: number) {
  return [EditorState.tabSize.of(size), indentUnit.of(' '.repeat(Math.max(1, size)))]
}

const editorPhrases = computed<Record<string, string>>(() => ({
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

function revealLine(number: number, column?: number, endColumn?: number) {
  if (!editor) {
    pendingReveal = {
      line: number,
      ...(column !== undefined ? { column } : {}),
      ...(endColumn !== undefined ? { endColumn } : {}),
    }
    return
  }
  const line = editor.state.doc.line(Math.max(1, Math.min(editor.state.doc.lines, number)))
  const anchor = column !== undefined ? Math.min(line.to, line.from + Math.max(0, column - 1)) : line.from
  const head = endColumn !== undefined ? Math.min(line.to, Math.max(anchor, line.from + Math.max(0, endColumn - 1))) : anchor
  editor.dispatch({
    selection: { anchor, head },
    effects: EditorView.scrollIntoView(anchor, { y: 'center' }),
  })
  scheduleScrollRefresh()
}

function openFind() {
  if (!editor) return
  editor.focus()
  openSearchPanel(editor)
}

function openReplace() {
  if (!editor) return
  editor.focus()
  openReplacePanel(editor)
}

defineExpose({ revealLine, focus: () => editor?.focus(), hasFocus: () => Boolean(editor?.hasFocus), openFind, openReplace, flush })

onMounted(() => {
  if (!host.value) return
  editor = new EditorView({
    parent: host.value,
    state: EditorState.create({
      doc: props.text,
      extensions: [
        theme,
        wrapping.of(props.wrap ? EditorView.lineWrapping : []),
        tabSizeComp.of(tabExtensions(props.tabSize)),
        syntaxHighlighting(highlighting),
        language.of(codeLanguage(props.path, props.text) ?? []),
        separator.of(EditorState.lineSeparator.of(lineEnding())),
        access.of(editorAccess()),
        markers.of(lineGutter()),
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
        foldGutter(),
        search({ top: true }),
        highlightSelectionMatches(),
        phrasesComp.of(EditorState.phrases.of(editorPhrases.value)),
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
          ...foldKeymap,
          ...defaultKeymap,
          ...historyKeymap,
          indentWithTab,
        ]),
        EditorView.updateListener.of(update => {
          if (update.selectionSet || update.docChanged) updateSelectionQuote(update.state)
          if (update.selectionSet && !gutterSelecting && props.range && update.transactions.some(tr => tr.isUserEvent('select'))) {
            emit('clearLineRange')
          }
          if (update.docChanged || update.geometryChanged || update.viewportChanged) scheduleScrollRefresh()
          if (update.transactions.some(tr => tr.docChanged && !tr.annotation(Transaction.remote))) {
            notifyDocChanged(update.state)
          }
        }),
      ],
    }),
  })
  scrollTarget.value = editor.scrollDOM
  detachWheel = attachVirtualWheel(editor.scrollDOM, {
    isActive: () => Boolean(editor),
    getViewport: () => editor?.scrollDOM,
    getLineHeight: () => editor?.defaultLineHeight ?? 20,
    onScrollTo: (nextTop, nextLeft) => {
      if (!editor) return
      scrollArea.value?.scrollTo({
        top: nextTop,
        ...(nextLeft !== undefined ? { left: nextLeft } : {}),
      })
      flushEditorMeasure(editor)
    },
  })
  if (!codeLanguage(props.path, props.text)) syncLanguage(props.path, props.text)
  if (props.range !== undefined) editor.dom.querySelector('.cm-gutters')?.removeAttribute('aria-hidden')
  if (pendingReveal !== undefined) { const target = pendingReveal; pendingReveal = undefined; revealLine(target.line, target.column, target.endColumn) }
  scheduleScrollRefresh()
})

watch(() => props.text, text => {
  if (!editor) return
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
  if (editor.state.sliceDoc() === text) return
  const ending = lineEnding()
  editor.dispatch({
    changes: { from: 0, to: editor.state.doc.length, insert: Text.of(text.split(ending)) },
    effects: separator.reconfigure(EditorState.lineSeparator.of(ending)),
    annotations: [Transaction.remote.of(true), Transaction.addToHistory.of(false)],
  })
  scheduleScrollRefresh()
})
watch(() => props.path, path => syncLanguage(path, props.text))
watch(() => props.wrap, wrap => { editor?.dispatch({ effects: wrapping.reconfigure(wrap ? EditorView.lineWrapping : []) }); scheduleScrollRefresh() })
watch([() => props.editable, () => props.disabled], () => editor?.dispatch({ effects: access.reconfigure(editorAccess()) }))
watch([() => props.range, () => props.showLineNumbers], () => editor?.dispatch({ effects: markers.reconfigure(lineGutter()) }))
watch(() => props.tabSize, size => editor?.dispatch({ effects: tabSizeComp.reconfigure(tabExtensions(size)) }))
watch(editorPhrases, phrases => editor?.dispatch({ effects: phrasesComp.reconfigure(EditorState.phrases.of(phrases)) }))

onUnmounted(() => {
  flush()
  if (scrollRefreshFrame !== undefined) {
    cancelAnimationFrame(scrollRefreshFrame)
    scrollRefreshFrame = undefined
  }
  stopGutterDrag?.()
  stopGutterDrag = undefined
  detachWheel?.()
  detachWheel = undefined
  scrollTarget.value = null
  languageGeneration++
  editor?.destroy()
})
</script>
<template>
  <div class="code-editor-shell">
    <BContextMenu
      class="code-editor-context"
      tabindex="-1"
      :label="t('编辑器操作')"
      :items="contextMenuItems"
      @focus="onContextShellFocus"
      @select="runContextAction"
    >
      <BScrollArea
        ref="scrollArea"
        class="code-editor"
        :label="editable ? t('编辑器内容') : t('代码预览内容')"
        orientation="both"
        :scroll-target="scrollTarget"
      >
        <div ref="host" class="code-editor-host" />
      </BScrollArea>
    </BContextMenu>
    <BButton v-if="selectedQuote" size="sm" class="selection-quote-pill" @mousedown.prevent @click="sendQuote"><Quote aria-hidden="true" />{{ t('引用到对话') }}</BButton>
  </div>
</template>
