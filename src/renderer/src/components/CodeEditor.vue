<script setup lang="ts">
import { BScrollArea } from '@buddy-ui/vue'
import { onMounted, onUnmounted, ref, watch } from 'vue'
import { Compartment, EditorState, Text, Transaction } from '@codemirror/state'
import { EditorView, GutterMarker, gutter, highlightActiveLine, highlightActiveLineGutter, keymap, lineNumbers, drawSelection } from '@codemirror/view'
import { bracketMatching, foldGutter, HighlightStyle, indentOnInput, syntaxHighlighting } from '@codemirror/language'
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands'
import { searchKeymap, highlightSelectionMatches, openSearchPanel } from '@codemirror/search'
import { tags } from '@lezer/highlight'
import { codeLanguage } from '../code-language'
const props = defineProps<{ text: string; path: string; editable: boolean; wrap?: boolean; disabled?: boolean; range?: readonly [number, number] | null }>()
const emit = defineEmits<{ change: [text: string]; save: []; selectLine: [line: number, extend: boolean] }>()
const host = ref<HTMLElement>()
let editor: EditorView | undefined, pendingLine: number | undefined
const wrapping = new Compartment(), access = new Compartment(), language = new Compartment(), separator = new Compartment(), markers = new Compartment()
const theme = EditorView.theme({
  '&': { minHeight: '100%', color: 'var(--au-text)', backgroundColor: 'var(--au-surface)', fontSize: 'var(--kona-code-font-size, 12px)' },
  '.cm-scroller': { fontFamily: 'var(--au-font-mono)', overflow: 'visible', height: 'auto', flex: '1 0 auto', lineHeight: '1.7' },
  '.cm-content': { padding: '10px 0', caretColor: 'var(--au-text)' },
  '.cm-line': { padding: '0 10px 0 4px' },
  '.cm-gutters': { backgroundColor: 'var(--au-surface)', color: 'var(--au-text-secondary)', borderRight: '1px solid var(--au-line)' },
  '.cm-activeLine, .cm-activeLineGutter': { backgroundColor: 'var(--au-surface-muted)' },
  '&.cm-focused': { outline: 'none' },
  '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection': { backgroundColor: 'var(--au-selection-surface)' },
  '.cm-panels': { color: 'var(--au-text)', backgroundColor: 'var(--au-surface-muted)' },
  '.cm-search input': { color: 'var(--au-text)', background: 'var(--au-surface)', border: '1px solid var(--au-line)' },
  '.cm-button': { color: 'var(--au-text)', background: 'var(--au-surface)', border: '1px solid var(--au-line)' },
})
const highlighting = HighlightStyle.define([
  { tag: tags.keyword, color: 'var(--kona-code-keyword)' }, { tag: [tags.string, tags.special(tags.string)], color: 'var(--kona-code-string)' },
  { tag: [tags.number, tags.bool, tags.null], color: 'var(--kona-code-number)' }, { tag: tags.comment, color: 'var(--au-text-secondary)', fontStyle: 'italic' },
  { tag: [tags.function(tags.variableName), tags.typeName, tags.className], color: 'var(--kona-code-function)' },
  { tag: [tags.tagName, tags.attributeName], color: 'var(--kona-code-keyword)' }, { tag: tags.invalid, color: 'var(--au-danger)' },
])
class LineMarker extends GutterMarker {
  constructor(readonly number: number, readonly selected: boolean) { super() }
  eq(other: LineMarker) { return other.number === this.number && other.selected === this.selected }
  toDOM() { const button = document.createElement('button'); button.type = 'button'; button.textContent = String(this.number); button.setAttribute('aria-label', `选择第 ${this.number} 行`); button.setAttribute('aria-pressed', String(this.selected)); button.className = 'code-line-button'; button.onclick = event => emit('selectLine', this.number, event.shiftKey); return button }
}
function lineGutter() { return props.range === undefined ? lineNumbers() : gutter({ class: 'code-line-gutter', lineMarker: (view, line) => { const number = view.state.doc.lineAt(line.from).number; return new LineMarker(number, !!props.range && number >= props.range[0] && number <= props.range[1]) } }) }
const lineEnding = () => props.text.includes('\r\n') && !props.text.replaceAll('\r\n', '').includes('\n') ? '\r\n' : '\n'
function editorAccess() {
  const writable = props.editable && !props.disabled
  return [
    EditorState.readOnly.of(!writable), EditorView.editable.of(writable),
    EditorView.contentAttributes.of({ 'aria-label': props.editable ? '代码编辑器' : '代码预览', 'aria-readonly': String(!writable) }),
    ...(props.editable ? [highlightActiveLine(), highlightActiveLineGutter()] : []),
  ]
}
function find() { if (editor) openSearchPanel(editor) }
function revealLine(number: number) { if (!editor) { pendingLine = number; return }; const line = editor.state.doc.line(Math.max(1, Math.min(editor.state.doc.lines, number))); editor.dispatch({ selection: { anchor: line.from }, effects: EditorView.scrollIntoView(line.from, { y: 'center' }) }) }
defineExpose({ find, revealLine, focus: () => editor?.focus() })
onMounted(() => {
  if (!host.value) return
  editor = new EditorView({ parent: host.value, state: EditorState.create({ doc: props.text, extensions: [
    theme, wrapping.of(props.wrap ? EditorView.lineWrapping : []), syntaxHighlighting(highlighting), language.of(codeLanguage(props.path) ?? []), separator.of(EditorState.lineSeparator.of(lineEnding())), access.of(editorAccess()), markers.of(lineGutter()),
    history(), drawSelection(), bracketMatching(), indentOnInput(), foldGutter(), highlightSelectionMatches(),
    EditorState.phrases.of({ 'Find': '查找', 'Replace': '替换', 'next': '下一个', 'previous': '上一个', 'all': '全选', 'match case': '区分大小写', 'regexp': '正则', 'by word': '整词', 'replace': '替换', 'replace all': '全部替换', 'close': '关闭', 'Fold line': '折叠行', 'Unfold line': '展开行' }),
    keymap.of([{ key: 'Mod-s', preventDefault: true, run: () => { if (props.editable && !props.disabled) emit('save'); return true } }, ...defaultKeymap, ...historyKeymap, ...searchKeymap, indentWithTab]),
    EditorView.updateListener.of(update => {
      if (props.editable && !props.disabled && update.transactions.some(tr => tr.docChanged && !tr.annotation(Transaction.remote))) emit('change', update.state.sliceDoc())
    }),
  ] }) })
  if (props.range !== undefined) editor.dom.querySelector('.cm-gutters')?.removeAttribute('aria-hidden')
  if (pendingLine !== undefined) { revealLine(pendingLine); pendingLine = undefined }
})
watch(() => props.text, text => {
  if (!editor || editor.state.sliceDoc() === text) return
  const ending = lineEnding()
  editor.dispatch({
    changes: { from: 0, to: editor.state.doc.length, insert: Text.of(text.split(ending)) },
    effects: separator.reconfigure(EditorState.lineSeparator.of(ending)),
    annotations: [Transaction.remote.of(true), Transaction.addToHistory.of(false)],
  })
})
watch(() => props.wrap, wrap => editor?.dispatch({ effects: wrapping.reconfigure(wrap ? EditorView.lineWrapping : []) }))
watch([() => props.editable, () => props.disabled], () => editor?.dispatch({ effects: access.reconfigure(editorAccess()) }))
watch(() => props.range, () => editor?.dispatch({ effects: markers.reconfigure(lineGutter()) }))
onUnmounted(() => editor?.destroy())
</script>
<template>
  <BScrollArea class="code-editor" :label="editable ? '编辑器内容' : '代码预览内容'" orientation="both" :viewport-attrs="{ tabindex: -1 }">
    <div ref="host" class="code-editor-host" />
  </BScrollArea>
</template>
