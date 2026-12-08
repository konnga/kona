<script setup lang="ts">
import { X, File, Folder, FileSymlink, FolderTree, RefreshCw, Search, Pencil, Link, Eye } from '@lucide/vue'
import { computed, nextTick, onMounted, onUnmounted, ref, useId, watch } from 'vue'
import { BAlertDialog, BButton, BCheckbox, BScrollArea, BSheet, BSpinner, BTreeView } from '@buddy-ui/vue'
import type { TreeNode } from '@buddy-ui/vue'
import type { Session } from '../../../shared/protocol'
import type { FileEntry, FilePreview } from '../../../shared/files'
import MarkdownMessage from './MarkdownMessage.vue'
import CodeEditor from './CodeEditor.vue'
import { fileDrafts, draftKey, openDraft, discardDraft, workspaceFileVersions } from '../file-drafts'
const props = defineProps<{ open: boolean; session: Session | null; embedded?: boolean; hideHeading?: boolean; returnLabel?: string; fileTarget?: { path: string; line?: number } | null; storageKey?: string }>()
const emit = defineEmits<{ 'update:open': [value: boolean]; reference: [value: { sessionId: string; text: string }]; dock: []; returnToReview: []; activeFile: [path: string] }>()
const tree = ref<TreeNode[]>([]), expanded = ref<string[]>([]), selection = ref<string[]>([]), loadingIds = ref<string[]>([]), hidden = ref(false)
const entries = ref<Record<string, FileEntry>>({}), tabs = ref<FilePreview[]>([]), activePath = ref('')
const explorerOpen = ref(true), treeViewport = ref<HTMLElement>(), treeHeight = ref(240), tablist = ref<HTMLElement>()
const filePanelId = `file-preview-${useId()}`
const folderName = computed(() => props.session?.cwd.replace(/[\\/]+$/, '').split(/[\\/]/).at(-1) ?? '文件')
function filename(path: string) { return path.split('/').at(-1) ?? path }
let treeObserver: ResizeObserver | undefined
onMounted(() => {
  treeObserver = new ResizeObserver(entries => { const height = entries[0]?.contentRect.height; if (height && height >= 120) treeHeight.value = Math.floor(height) })
  if (treeViewport.value) treeObserver.observe(treeViewport.value)
})
function tabKey(event: KeyboardEvent, index: number) {
  let target = index
  if (event.key === 'ArrowRight') target = (index + 1) % tabs.value.length
  else if (event.key === 'ArrowLeft') target = (index + tabs.value.length - 1) % tabs.value.length
  else if (event.key === 'Home') target = 0
  else if (event.key === 'End') target = tabs.value.length - 1
  else if (event.key === 'Delete') { event.preventDefault(); closeTab(tabs.value[index]!.path); return }
  else return
  event.preventDefault(); selectTab(tabs.value[target]!.path)
  void nextTick(() => tablist.value?.querySelectorAll<HTMLElement>('[role="tab"]')[target]?.focus())
}
const busy = ref(false), loading = ref(false), error = ref(''), notice = ref('')
const anchor = ref<number | null>(null), focus = ref<number | null>(null)
const active = computed(() => tabs.value.find(tab => tab.path === activePath.value))
const fileDraft = computed(() => props.session ? fileDrafts.get(draftKey(props.session.id, activePath.value)) : undefined)
const dirty = computed(() => !!fileDraft.value && fileDraft.value.text !== fileDraft.value.base.text)
const editing = computed(() => !!fileDraft.value?.editing)
const code = ref<InstanceType<typeof CodeEditor>>()
const reviewBack = ref<InstanceType<typeof BButton>>()
const discardTarget = ref<{ sessionId: string; path: string; close: boolean; useDisk: boolean } | null>(null)
const discardOpen = ref(false)
watch(discardTarget, value => { if (value) discardOpen.value = true })
const writable = computed(() => !!props.session && !props.session.archived && !['starting','running','awaiting','stopping'].includes(props.session.state) && !fileDraft.value?.saving)
const isDirty = (path: string) => { const draft = props.session && fileDrafts.get(draftKey(props.session.id, path)); return !!draft && draft.text !== draft.base.text }
const markdownPreview = ref(false)
const isMarkdown = computed(() => active.value?.kind === 'text' && /\.(md|markdown)$/i.test(active.value.path))
const lines = computed(() => active.value?.kind === 'text' ? active.value.text.split('\n') : [])
const range = computed(() => anchor.value !== null && focus.value !== null ? [Math.min(anchor.value, focus.value), Math.max(anchor.value, focus.value)] as const : null)
interface SavedFiles { paths: string[]; activePath: string }
function savedFiles(): Record<string, SavedFiles> { try { const value = JSON.parse(localStorage.getItem('kona.files') ?? '{}'); return value && typeof value === 'object' && !Array.isArray(value) ? value : {} } catch { return {} } }
function saveFiles() {
  const id = props.storageKey ?? props.session?.id; if (!id) return
  const saved = savedFiles(); delete saved[id]; saved[id] = { paths: tabs.value.map(tab => tab.path), activePath: activePath.value }
  try { localStorage.setItem('kona.files', JSON.stringify(Object.fromEntries(Object.entries(saved).slice(-20)))) } catch {}
}
let generation = 0, readGeneration = 0
function api() { if (!window.desktop) throw new Error('请在桌面应用中查看文件。'); return window.desktop }
function failure(value: unknown) { return value instanceof Error ? value.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : '文件读取失败。' }
function insert(nodes: TreeNode[], id: string, children: TreeNode[]): TreeNode[] { return nodes.map(node => node.id === id ? { ...node, children, hasChildren: children.length > 0 } : node.children ? { ...node, children: insert([...node.children], id, children) } : node) }
async function loadDirectory(path = '') {
  const id = props.session?.id, seq = generation; if (!id || loadingIds.value.includes(path)) return
  loadingIds.value = [...loadingIds.value, path]; error.value = ''
  try {
    const result = await api().listFiles(id, path, hidden.value); if (seq !== generation) return
    if (Object.keys(entries.value).length + result.entries.length > 6000) throw new Error('已加载目录较多，请刷新后展开所需目录。')
    for (const entry of result.entries) entries.value[entry.path] = entry
    const nodes = result.entries.map(entry => ({ id: entry.path, label: entry.name, hasChildren: entry.kind === 'directory', disabled: entry.kind === 'symlink' || entry.kind === 'other' }))
    if (path) tree.value = insert(tree.value, path, nodes); else tree.value = nodes
    if (result.truncated) notice.value = `目录 ${path || '/'} 仅显示前 1000 项。`
  } catch (value) { if (seq === generation) error.value = failure(value) }
  finally { if (seq === generation) loadingIds.value = loadingIds.value.filter(value => value !== path) }
}
async function refreshTree() { generation++; readGeneration++; loading.value = false; tree.value = []; expanded.value = []; selection.value = []; entries.value = {}; loadingIds.value = []; notice.value = ''; await loadDirectory() }
async function read(path: string) {
  const id = props.session?.id, seq = ++readGeneration, scope = generation; if (!id) return
  loading.value = true; error.value = ''; rangeReset()
  try {
    const preview = await api().readWorkspaceFile(id, path); if (seq !== readGeneration || scope !== generation) return
    const draft = fileDrafts.get(draftKey(id, path))
    if (draft && draft.text !== draft.base.text) {
      if (!tabs.value.some(tab => tab.path === path)) tabs.value.push(draft.base)
      if (preview.kind !== 'text' || preview.saveRevision !== draft.base.saveRevision) { draft.disk = preview; draft.error = '未保存草稿已保留，下方显示重新读取的磁盘版本。' }
      activePath.value = path; return
    }
    if (draft) discardDraft(id, path)
    const existing = tabs.value.findIndex(tab => tab.path === path)
    if (existing >= 0) tabs.value[existing] = preview
    else { if (tabs.value.length >= 8) { const oldest = tabs.value.findIndex(tab => !isDirty(tab.path)); if (oldest < 0) throw new Error('已有 8 个未保存标签，请先保存或放弃修改。'); tabs.value.splice(oldest, 1) }; tabs.value = [...tabs.value, preview] }
    activePath.value = path
  } catch (value) { if (seq === readGeneration && scope === generation) error.value = failure(value) }
  finally { if (seq === readGeneration) loading.value = false }
}
function rangeReset() { anchor.value = null; focus.value = null; markdownPreview.value = false }
function activate(path: string) {
  if (entries.value[path]?.kind !== 'file') return
  rangeReset(); error.value = ''; notice.value = ''
  if (tabs.value.some(tab => tab.path === path && tab.revision)) { readGeneration++; loading.value = false; activePath.value = path }
  else void read(path)
}
function selectTab(path: string) { rangeReset(); if (tabs.value.find(tab => tab.path === path)?.revision) { readGeneration++; loading.value = false; activePath.value = path } else void read(path) }
watch(selection, value => { if (value[0]) activate(value[0]) })
function selectLine(line: number, extend: boolean) { if (!extend || anchor.value === null) anchor.value = line; focus.value = line }
function removeTab(path: string) {
  const index = tabs.value.findIndex(tab => tab.path === path)
  const restore = !!tablist.value?.contains(document.activeElement)
  tabs.value = tabs.value.filter(tab => tab.path !== path)
  if (activePath.value === path) { activePath.value = tabs.value[Math.min(index, tabs.value.length - 1)]?.path ?? ''; rangeReset() }
  if (restore) void nextTick(() => (tablist.value?.querySelector<HTMLElement>('[aria-selected="true"]') ?? treeViewport.value?.querySelector<HTMLElement>('[role="treeitem"][tabindex="0"]'))?.focus())
}
function closeTab(path: string) {
  const id = props.session?.id; if (!id) return
  const draft = fileDrafts.get(draftKey(id, path)); if (draft?.saving) return
  if (isDirty(path)) { discardTarget.value = { sessionId: id, path, close: true, useDisk: false }; return }
  discardDraft(id, path); removeTab(path)
}
function edit() { if (active.value?.kind !== 'text' || !active.value.saveRevision || !props.session || !writable.value) return; try { openDraft(props.session.id, active.value); rangeReset(); void nextTick(() => code.value?.focus()) } catch (value) { error.value = failure(value) } }
function change(text: string) { if (fileDraft.value) fileDraft.value.text = text }
async function save() {
  const id = props.session?.id, draft = fileDraft.value; if (!id || !draft || !dirty.value || !writable.value || !draft.base.saveRevision) return
  draft.saving = true; draft.error = ''; notice.value = ''; const sent = draft.text
  try {
    const saved = await api().saveWorkspaceFile(id, draft.path, draft.base.saveRevision, sent)
    if (saved.kind !== 'text') throw new Error('保存结果无法读取为文本，请核对文件。')
    draft.base = saved; draft.disk = null
    if (props.session?.id === id) { const at = tabs.value.findIndex(tab => tab.path === draft.path); if (at >= 0) tabs.value[at] = saved; notice.value = '文件已保存。' }
  } catch (value) {
    draft.error = failure(value)
    try { const disk = await api().readWorkspaceFile(id, draft.path); if (disk.kind !== 'text' || disk.saveRevision !== draft.base.saveRevision) draft.disk = disk } catch {}
  } finally { draft.saving = false }
}
function askDiscard(useDisk = false) { if (props.session && active.value && !fileDraft.value?.saving) discardTarget.value = { sessionId: props.session.id, path: active.value.path, close: false, useDisk } }
function confirmDiscard() {
  const target = discardTarget.value; if (!target) return
  const draft = fileDrafts.get(draftKey(target.sessionId, target.path)); if (!draft || draft.saving) return
  const replacement = target.useDisk && draft.disk ? draft.disk : draft.base
  if (target.sessionId === props.session?.id) { const at = tabs.value.findIndex(tab => tab.path === target.path); if (at >= 0) tabs.value[at] = replacement; if (target.close) removeTab(target.path) }
  discardDraft(target.sessionId, target.path); discardTarget.value = null
}
function rebaseDraft() {
  const draft = fileDraft.value
  if (draft?.disk?.kind === 'text' && draft.disk.saveRevision && !draft.saving) {
    draft.base = draft.disk
    const at = tabs.value.findIndex(tab => tab.path === draft.path); if (at >= 0) tabs.value[at] = draft.disk
    draft.disk = null; draft.error = ''; notice.value = '保存基准已更新，请核对草稿后保存。'
  }
}
async function reference() {
  const file = active.value, id = props.session?.id, selected = range.value, scope = generation
  if (!file || !id || busy.value || dirty.value || fileDraft.value?.saving) return
  busy.value = true; error.value = ''; notice.value = ''
  try {
    let text = `请查看工作目录中的文件 ${JSON.stringify(file.path)}。`
    if (file.kind === 'text' && selected) {
      const [start, end] = selected, source = lines.value.slice(start - 1, end).join('\n')
      if (end - start >= 200 || source.length > 12000) throw new Error('每次引用最多 200 行、12000 字符，请缩小范围。')
      const current = await api().readWorkspaceFile(id, file.path)
      if (current.revision !== file.revision) throw new Error('文件已变化，请刷新文件后重新选择。')
      text = `请查看文件 ${JSON.stringify(file.path)} 第 ${start}${end === start ? '' : `–${end}`} 行。以下为当前审阅片段，请核对实际文件：\n${source.split('\n').map(line => `> ${line}`).join('\n')}`
    }
    if (scope !== generation) return
    emit('reference', { sessionId: id, text }); notice.value = '已加入会话草稿。'
  } catch (value) { if (scope === generation) error.value = failure(value) }
  finally { if (scope === generation) busy.value = false }
}
watch([() => props.session?.id, () => workspaceFileVersions[props.session?.id ?? '']], ([id]) => {
  generation++; readGeneration++; busy.value = false; loading.value = false; error.value = ''; notice.value = ''; rangeReset()
  const saved = id ? savedFiles()[props.storageKey ?? id] : null, paths: string[] = Array.isArray(saved?.paths) ? saved.paths.filter(path => typeof path === 'string' && path.length > 0 && path.length <= 4096).slice(-8) : []
  const drafts = [...fileDrafts.values()].filter(draft => draft.sessionId === id && (!props.storageKey || paths.includes(draft.path) || props.fileTarget?.path === draft.path))
  const restoredPaths = [...new Set([...drafts.map(draft => draft.path), ...paths])].slice(0, 8)
  tabs.value = restoredPaths.map(path => drafts.find(draft => draft.path === path)?.base ?? { path, kind: 'unsupported', reason: '选择标签读取文件。', revision: '', size: 0 }); activePath.value = saved && restoredPaths.includes(saved.activePath) ? saved.activePath : restoredPaths[0] ?? ''
  if (props.open && id) void openFiles()
}, { immediate: true })
let appliedTarget: typeof props.fileTarget
async function openFiles() {
  const target = props.fileTarget
  const job = refreshTree(), seq = generation
  await job
  if (!props.open || seq !== generation) return
  if (target && target === props.fileTarget && target !== appliedTarget) {
    await read(target.path)
    if (seq === generation) appliedTarget = target
    await nextTick()
    if (props.open && target === props.fileTarget) {
      if (target.line && active.value?.kind === 'text' && active.value.path === target.path) { markdownPreview.value = false; await nextTick(); code.value?.revealLine(target.line) }
      else (reviewBack.value?.$el as HTMLElement | undefined)?.focus()
    }
  } else if (activePath.value && !fileDrafts.has(draftKey(props.session?.id ?? '', activePath.value))) await read(activePath.value)
}
watch(() => props.open, open => { if (open) void openFiles(); else { generation++; readGeneration++; loading.value = false; busy.value = false } })
watch([tabs, activePath], saveFiles, { deep: true, flush: 'post' })
watch(() => props.fileTarget, target => { if (props.open && target) void openFiles() })
watch(activePath, path => emit('activeFile', path))
defineExpose({ canClose: () => !tabs.value.some(tab => isDirty(tab.path) || fileDrafts.get(draftKey(props.session?.id ?? '', tab.path))?.saving) })
watch(hidden, () => { if (props.open) void refreshTree() })
onUnmounted(() => { generation++; readGeneration++; treeObserver?.disconnect() })
</script>
<template>
  <component :is="embedded ? 'section' : BSheet" :open="open" title="文件" description="" side="right" class="file-panel" :class="{ 'file-panel-embedded': embedded }" :data-explorer="explorerOpen || !active || undefined" :data-has-file="!!active || undefined" aria-label="文件工作区" @update:open="emit('update:open', $event)">
    <div v-if="embedded && !hideHeading" class="file-embedded-heading"><strong>文件</strong><BButton variant="ghost" size="sm" aria-label="关闭文件分屏" @click="emit('update:open', false)"><X aria-hidden="true" /></BButton></div>
    <div class="file-workspace">
      <div class="file-toolbar"><BButton v-if="embedded" variant="ghost" size="sm" icon-only aria-label="切换文件目录" title="显示或隐藏文件目录" :aria-expanded="explorerOpen || !active" :disabled="!active" @click="explorerOpen = !explorerOpen"><FolderTree aria-hidden="true" /></BButton><strong class="file-root-name" :title="session?.cwd">{{ folderName }}</strong><BButton v-if="fileTarget && returnLabel" ref="reviewBack" size="sm" variant="ghost" @click="emit('returnToReview')">{{ returnLabel ?? '返回复审' }}</BButton><BButton v-if="!embedded" size="sm" @click="emit('dock')">分屏查看</BButton><BButton variant="ghost" size="sm" icon-only aria-label="刷新目录" title="刷新目录" :disabled="loadingIds.includes('')" @click="refreshTree"><RefreshCw aria-hidden="true" /></BButton></div>
      <p v-if="error" role="alert" class="inspection-error">{{ error }}</p><p v-if="notice" role="status" class="muted">{{ notice }}</p>
      <div class="file-layout">
        <div v-show="explorerOpen || !active || !embedded" class="file-tree"><div class="file-tree-options"><BCheckbox v-model="hidden" label="显示隐藏文件" size="sm" /><BSpinner v-if="loadingIds.includes('')" label="读取目录" /></div><div ref="treeViewport" class="file-tree-viewport"><BTreeView v-model="selection" v-model:expanded="expanded" :items="tree" :loading-ids="loadingIds" label="工作目录文件" empty-label="目录为空" :virtual="true" :height="embedded ? treeHeight : 450" @load="loadDirectory($event.id)" @activate="activate"><template #icon="{ item }"><component :is="entries[item.id]?.kind === 'directory' ? Folder : entries[item.id]?.kind === 'symlink' ? FileSymlink : File" aria-hidden="true" /></template></BTreeView></div></div>
        <div class="file-preview">
          <div v-if="tabs.length" ref="tablist" class="file-tabs" role="tablist" aria-label="文件标签"><div v-for="(tab, index) in tabs" :key="tab.path" class="file-tab" :data-active="activePath === tab.path || undefined"><BButton :id="`${filePanelId}-tab-${index}`" role="tab" :tabindex="activePath === tab.path ? 0 : -1" :aria-selected="activePath === tab.path" :aria-controls="filePanelId" :aria-label="tab.path" :title="tab.path" variant="ghost" size="sm" @keydown="tabKey($event, index)" @click="selectTab(tab.path)"><File aria-hidden="true" /><span>{{ filename(tab.path) }}</span><span v-if="isDirty(tab.path)" class="file-dirty-dot" aria-label="未保存">●</span></BButton><BButton variant="ghost" size="sm" icon-only :aria-label="`关闭文件 ${tab.path}`" title="关闭文件" @click="closeTab(tab.path)"><X aria-hidden="true" /></BButton></div></div>
          <div :id="filePanelId" class="file-document" role="tabpanel" :aria-label="active?.path ?? '文件内容'" :aria-labelledby="active ? `${filePanelId}-tab-${tabs.findIndex(tab => tab.path === activePath)}` : undefined">
          <div v-if="active" class="file-preview-heading"><code :title="active.path">{{ active.path }}</code><BButton v-if="isMarkdown && !editing" variant="ghost" size="sm" icon-only :aria-label="markdownPreview ? '查看源码' : '预览 Markdown'" :title="markdownPreview ? '查看源码' : '预览 Markdown'" @click="markdownPreview = !markdownPreview; anchor = null; focus = null"><Eye aria-hidden="true" /></BButton><BButton v-if="active.kind === 'text' && !markdownPreview" variant="ghost" size="sm" icon-only aria-label="查找" title="查找文件内容" @click="code?.find()"><Search aria-hidden="true" /></BButton><BButton v-if="active.kind === 'text' && !editing" variant="ghost" size="sm" icon-only aria-label="编辑" title="编辑文件" :disabled="!active.saveRevision || !writable" @click="edit"><Pencil aria-hidden="true" /></BButton><BButton variant="ghost" size="sm" icon-only :aria-label="dirty ? '读取磁盘版本' : '刷新文件'" :title="dirty ? '读取磁盘版本' : '刷新文件'" :disabled="loading || busy || !!fileDraft?.saving" @click="read(active!.path)"><RefreshCw aria-hidden="true" /></BButton></div>
          <div v-if="editing" class="file-edit-actions"><BButton variant="primary" size="sm" :disabled="!dirty || !writable || !fileDraft?.base.saveRevision" @click="save">{{ fileDraft?.saving ? '正在保存…' : '保存文件' }}</BButton><BButton size="sm" :disabled="!!fileDraft?.saving" @click="dirty ? askDiscard() : discardDraft(session!.id, activePath)">{{ dirty ? '放弃修改' : '退出编辑' }}</BButton></div>
          <p v-if="fileDraft?.error" role="alert" class="inspection-error">{{ fileDraft.error }}</p>
          <p v-if="active?.kind === 'text' && active.readOnlyReason" class="muted">{{ active.readOnlyReason }}</p>
          <BSpinner v-if="loading" label="读取文件" />
          <BScrollArea v-else-if="active?.kind === 'text' && isMarkdown && markdownPreview" label="Markdown 预览" class="file-content"><MarkdownMessage class="file-markdown" :text="active.text" /></BScrollArea>
          <div v-else-if="active?.kind === 'text'" role="region" :aria-label="editing ? '文件编辑' : '文件预览'" class="file-content file-code-content"><CodeEditor :key="`${session?.id}:${active.path}:${editing}`" ref="code" :text="fileDraft?.text ?? active.text" :path="active.path" :editable="editing" :disabled="!!fileDraft?.saving" :range="range" @change="change" @save="save" @select-line="selectLine" /></div>
          <BScrollArea v-else-if="active?.kind === 'image'" label="图片预览" orientation="both" class="file-content"><img class="file-image" :src="`data:${active.mime};base64,${active.data}`" :alt="active.path" /></BScrollArea>
          <p v-else-if="active?.kind === 'unsupported'" class="muted">{{ active.reason }}</p>
          <div v-else class="file-preview-empty"><File aria-hidden="true" /><span>选择文件查看内容</span></div>
          <section v-if="fileDraft?.disk" class="file-disk-version"><strong>磁盘版本</strong><div v-if="fileDraft.disk.kind === 'text'" role="region" aria-label="磁盘版本" class="file-content file-code-content"><CodeEditor :key="fileDraft.disk.revision" :text="fileDraft.disk.text" :path="fileDraft.disk.path" :editable="false" /></div><p v-else class="muted">磁盘文件已不再是可编辑文本。</p><p class="muted">先将需要保留的磁盘改动合并到草稿，再更新保存基准。</p><div class="file-edit-actions"><BButton size="sm" :disabled="fileDraft.disk.kind !== 'text' || !fileDraft.disk.saveRevision || fileDraft.saving" @click="rebaseDraft">已合并，更新基准</BButton><BButton size="sm" :disabled="fileDraft.saving" @click="askDiscard(true)">采用磁盘版本</BButton></div></section>
          <p v-if="range" class="muted">已选择第 {{ range[0] }}{{ range[0] === range[1] ? '' : `–${range[1]}` }} 行 <BButton variant="ghost" size="sm" @click="rangeReset">清除选择</BButton></p>
          </div>
        </div>
      </div>
    </div>
    <div v-if="embedded && active" class="file-embedded-footer"><BButton variant="ghost" size="sm" :disabled="loading || busy || dirty || !!fileDraft?.saving || !!session?.archived" @click="reference"><Link aria-hidden="true" />{{ range && active?.kind === 'text' ? '引用选中代码' : '引用文件路径' }}</BButton></div>
    <template #footer><BButton :disabled="!active || loading || busy || dirty || !!fileDraft?.saving || !!session?.archived" @click="reference">{{ range && active?.kind === 'text' ? '引用选中代码' : '引用文件路径' }}</BButton></template>
  </component>
  <BAlertDialog v-model:open="discardOpen" title="放弃未保存的修改？" :description="discardTarget?.path ?? ''" confirm-label="放弃修改" cancel-label="继续编辑" danger @confirm="confirmDiscard" @cancel="discardTarget = null" />
</template>
