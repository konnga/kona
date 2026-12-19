<script setup lang="ts">
import { t } from '../i18n'
import { BButton, BScrollArea } from '@buddy-ui/vue'
import { Quote } from '@lucide/vue'
import { onMounted, onUnmounted, ref, watch } from 'vue'
import { Compartment, EditorState, Text, Transaction } from '@codemirror/state'
import { EditorView, GutterMarker, gutter, highlightActiveLine, highlightActiveLineGutter, keymap, lineNumbers, drawSelection } from '@codemirror/view'
import { bracketMatching, foldGutter, HighlightStyle, indentOnInput, syntaxHighlighting } from '@codemirror/language'
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands'
import { highlightSelectionMatches } from '@codemirror/search'
import { tags } from '@lezer/highlight'
import { codeLanguage, loadCodeLanguage } from '../code-language'
import { workbenchPreferences } from '../workbench-preferences'
const props = withDefaults(defineProps<{ text: string; path: string; editable: boolean; wrap?: boolean; disabled?: boolean; showLineNumbers?: boolean; range?: readonly [number, number] | null }>(), { showLineNumbers: true })
const emit = defineEmits<{ change: [text: string]; save: []; find: [query?: string]; selectLine: [line: number, extend: boolean]; quote: [payload: { text: string; startLine: number; endLine: number }] }>()
const host = ref<HTMLElement>()
const selectedQuote = ref<{ text: string; startLine: number; endLine: number } | null>(null)
let editor: EditorView | undefined, pendingReveal: { line: number; column?: number; endColumn?: number } | undefined
let lastEmittedText: string | null = null, languageGeneration = 0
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
const wrapping = new Compartment(), access = new Compartment(), language = new Compartment(), separator = new Compartment(), markers = new Compartment(), tabSizeComp = new Compartment()
const theme = EditorView.theme({
  '&': { minHeight: '100%', color: 'var(--au-text)', backgroundColor: 'var(--au-surface)', fontSize: 'var(--kona-code-font-size, 12px)' },
  '.cm-scroller': { fontFamily: 'var(--au-font-mono)', fontVariantLigatures: 'var(--kona-code-ligatures, normal)', overflow: 'visible', height: 'auto', flex: '1 0 auto', lineHeight: '1.7' },
  '.cm-content': { padding: '10px 0', caretColor: 'var(--au-text)' },
  '.cm-line': { padding: '0 10px 0 4px' },
  '.cm-gutters': { backgroundColor: 'var(--au-surface)', color: 'var(--au-text-secondary)', borderRight: '1px solid var(--au-line)' },
  '.cm-activeLine, .cm-activeLineGutter': { backgroundColor: 'var(--au-surface-muted)' },
  '&.cm-focused': { outline: 'none' },
  '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection': { backgroundColor: 'var(--au-selection-surface)' },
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
class LineMarker extends GutterMarker {
  constructor(readonly number: number, readonly selected: boolean) { super() }
  eq(other: LineMarker) { return other.number === this.number && other.selected === this.selected }
  toDOM() { const button = document.createElement('button'); button.type = 'button'; button.textContent = String(this.number); button.setAttribute('aria-label', t('选择第 {0} 行', { 0: this.number })); button.setAttribute('aria-pressed', String(this.selected)); button.className = 'code-line-button'; button.onclick = event => emit('selectLine', this.number, event.shiftKey); return button }
}
function lineGutter() {
  if (!props.showLineNumbers && props.range === undefined) return []
  return props.range === undefined ? lineNumbers() : gutter({ class: 'code-line-gutter', lineMarker: (view, line) => { const number = view.state.doc.lineAt(line.from).number; return new LineMarker(number, !!props.range && number >= props.range[0] && number <= props.range[1]) } })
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
const lineEnding = () => props.text.includes('\r\n') && !props.text.replaceAll('\r\n', '').includes('\n') ? '\r\n' : '\n'
function editorAccess() {
  const writable = props.editable && !props.disabled
  return [
    EditorState.readOnly.of(!writable), EditorView.editable.of(writable),
    EditorView.contentAttributes.of({ 'aria-label': props.editable ? t('代码编辑器') : t('代码预览'), 'aria-readonly': String(!writable) }),
    ...(props.editable ? [highlightActiveLine(), highlightActiveLineGutter()] : []),
  ]
}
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
}
defineExpose({ revealLine, focus: () => editor?.focus() })
onMounted(() => {
  if (!host.value) return
  editor = new EditorView({ parent: host.value, state: EditorState.create({ doc: props.text, extensions: [
    theme, wrapping.of(props.wrap ? EditorView.lineWrapping : []), tabSizeComp.of(EditorState.tabSize.of(workbenchPreferences.editorTabSize)), syntaxHighlighting(highlighting), language.of(codeLanguage(props.path, props.text) ?? []), separator.of(EditorState.lineSeparator.of(lineEnding())), access.of(editorAccess()), markers.of(lineGutter()),
    history(), drawSelection(), bracketMatching(), indentOnInput(), foldGutter(), highlightSelectionMatches(),
    EditorState.phrases.of({ 'Fold line': t('折叠行'), 'Unfold line': t('展开行') }),
    keymap.of([
      { key: 'Mod-s', preventDefault: true, run: () => { if (props.editable && !props.disabled) emit('save'); return true } },
      {
        key: 'Mod-f',
        preventDefault: true,
        run: view => {
          const main = view.state.selection.main
          const selected = !main.empty && main.to - main.from <= 200 ? view.state.sliceDoc(main.from, main.to) : ''
          emit('find', selected.includes('\n') ? '' : selected.trim())
          return true
        },
      },
      ...defaultKeymap,
      ...historyKeymap,
      indentWithTab,
    ]),
    EditorView.updateListener.of(update => {
      if (update.selectionSet || update.docChanged) updateSelectionQuote(update.state)
      if (props.editable && !props.disabled && update.transactions.some(tr => tr.docChanged && !tr.annotation(Transaction.remote))) {
        const nextText = update.state.sliceDoc()
        lastEmittedText = nextText
        emit('change', nextText)
      }
    }),
  ] }) })
  if (!codeLanguage(props.path, props.text)) syncLanguage(props.path, props.text)
  if (props.range !== undefined) editor.dom.querySelector('.cm-gutters')?.removeAttribute('aria-hidden')
  if (pendingReveal !== undefined) { const target = pendingReveal; pendingReveal = undefined; revealLine(target.line, target.column, target.endColumn) }
})
watch(() => props.text, text => {
  if (!editor) return
  if (lastEmittedText !== null && text === lastEmittedText) { lastEmittedText = null; return }
  lastEmittedText = null
  if (editor.state.sliceDoc() === text) return
  const ending = lineEnding()
  editor.dispatch({
    changes: { from: 0, to: editor.state.doc.length, insert: Text.of(text.split(ending)) },
    effects: separator.reconfigure(EditorState.lineSeparator.of(ending)),
    annotations: [Transaction.remote.of(true), Transaction.addToHistory.of(false)],
  })
})
watch(() => props.path, path => syncLanguage(path, props.text))
watch(() => props.wrap, wrap => editor?.dispatch({ effects: wrapping.reconfigure(wrap ? EditorView.lineWrapping : []) }))
watch([() => props.editable, () => props.disabled], () => editor?.dispatch({ effects: access.reconfigure(editorAccess()) }))
watch([() => props.range, () => props.showLineNumbers], () => editor?.dispatch({ effects: markers.reconfigure(lineGutter()) }))
watch(() => workbenchPreferences.editorTabSize, size => editor?.dispatch({ effects: tabSizeComp.reconfigure(EditorState.tabSize.of(size)) }))
onUnmounted(() => { languageGeneration++; editor?.destroy() })
</script>
<template>
  <div class="code-editor-shell">
    <BScrollArea class="code-editor" :label="editable ? t('编辑器内容') : t('代码预览内容')" orientation="both" :viewport-attrs="{ tabindex: -1 }">
      <div ref="host" class="code-editor-host" />
    </BScrollArea>
    <BButton v-if="selectedQuote" size="sm" class="selection-quote-pill" @mousedown.prevent @click="sendQuote"><Quote aria-hidden="true" />{{ t('引用到对话') }}</BButton>
  </div>
</template>
