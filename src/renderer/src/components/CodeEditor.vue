<script setup lang="ts">
import { nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { Compartment, EditorState, type Extension } from '@codemirror/state'
import { EditorView, GutterMarker, gutter, highlightActiveLine, highlightActiveLineGutter, keymap, lineNumbers, drawSelection } from '@codemirror/view'
import { bracketMatching, foldGutter, HighlightStyle, indentOnInput, syntaxHighlighting } from '@codemirror/language'
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands'
import { searchKeymap, highlightSelectionMatches, openSearchPanel } from '@codemirror/search'
import { tags } from '@lezer/highlight'
import { javascript } from '@codemirror/lang-javascript'
import { json } from '@codemirror/lang-json'
import { html } from '@codemirror/lang-html'
import { css } from '@codemirror/lang-css'
import { markdown } from '@codemirror/lang-markdown'
import { python } from '@codemirror/lang-python'
import { rust } from '@codemirror/lang-rust'
import { yaml } from '@codemirror/lang-yaml'
const props = defineProps<{ text: string; path: string; editable: boolean; disabled?: boolean; range?: readonly [number, number] | null }>()
const emit = defineEmits<{ change: [text: string]; save: []; selectLine: [line: number, extend: boolean] }>()
const host = ref<HTMLElement>()
let editor: EditorView | undefined
const access = new Compartment(), language = new Compartment(), separator = new Compartment(), markers = new Compartment()
function languageFor(path: string): Extension {
  const extension = path.split('.').at(-1)?.toLowerCase()
  if (['js', 'jsx', 'ts', 'tsx', 'mjs', 'cjs'].includes(extension ?? '')) return javascript({ typescript: ['ts', 'tsx'].includes(extension!), jsx: ['jsx', 'tsx'].includes(extension!) })
  if (extension === 'json') return json()
  if (['html','htm','vue','svg'].includes(extension ?? '')) return html()
  if (['css','scss'].includes(extension ?? '')) return css()
  if (['md','markdown'].includes(extension ?? '')) return markdown()
  if (extension === 'py') return python()
  if (extension === 'rs') return rust()
  if (['yaml','yml'].includes(extension ?? '')) return yaml()
  return []
}
const theme = EditorView.theme({
  '&': { height: '100%', color: 'var(--au-text)', backgroundColor: 'var(--au-surface)', fontSize: '12px' },
  '.cm-scroller': { fontFamily: 'var(--au-font-mono)', overflow: 'auto', lineHeight: '1.7' },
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
function lineGutter() { return props.editable ? lineNumbers() : gutter({ class: 'code-line-gutter', lineMarker: (view, line) => { const number = view.state.doc.lineAt(line.from).number; return new LineMarker(number, !!props.range && number >= props.range[0] && number <= props.range[1]) } }) }
const lineEnding = () => props.text.includes('\r\n') && !props.text.replaceAll('\r\n', '').includes('\n') ? '\r\n' : '\n'
function readonly() { return [EditorState.readOnly.of(!props.editable || !!props.disabled), EditorView.editable.of(props.editable && !props.disabled)] }
function find() { if (editor) openSearchPanel(editor) }
defineExpose({ find, focus: () => editor?.focus() })
onMounted(async () => {
  await nextTick(); if (!host.value) return
  editor = new EditorView({ parent: host.value, state: EditorState.create({ doc: props.text, extensions: [
    theme, syntaxHighlighting(highlighting), language.of(languageFor(props.path)), separator.of(EditorState.lineSeparator.of(lineEnding())), access.of(readonly()), markers.of(lineGutter()),
    history(), drawSelection(), bracketMatching(), indentOnInput(), foldGutter(), highlightSelectionMatches(), ...(props.editable ? [highlightActiveLine(), highlightActiveLineGutter()] : []),
    EditorState.phrases.of({ 'Find': '查找', 'Replace': '替换', 'next': '下一个', 'previous': '上一个', 'all': '全选', 'match case': '区分大小写', 'regexp': '正则', 'by word': '整词', 'replace': '替换', 'replace all': '全部替换', 'close': '关闭', 'Fold line': '折叠行', 'Unfold line': '展开行' }),
    keymap.of([{ key: 'Mod-s', preventDefault: true, run: () => { if (props.editable && !props.disabled) emit('save'); return true } }, ...defaultKeymap, ...historyKeymap, ...searchKeymap, indentWithTab]),
    EditorView.contentAttributes.of({ 'aria-label': props.editable ? '代码编辑器' : '代码预览' }),
    EditorView.updateListener.of(update => { if (update.docChanged && props.editable) emit('change', update.state.sliceDoc()) }),
  ] }) })
  // Our preview gutter contains real line-selection buttons rather than purely
  // decorative numbers, so expose it to assistive technology.
  if (!props.editable) editor.dom.querySelector('.cm-gutters')?.removeAttribute('aria-hidden')
})
watch(() => props.text, text => { if (editor && editor.state.sliceDoc() !== text) editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: text }, effects: separator.reconfigure(EditorState.lineSeparator.of(lineEnding())) }) })
watch(() => props.disabled, () => editor?.dispatch({ effects: access.reconfigure(readonly()) }))
watch(() => props.range, () => editor?.dispatch({ effects: markers.reconfigure(lineGutter()) }))
onUnmounted(() => editor?.destroy())
</script>
<template><div ref="host" class="code-editor" /></template>
