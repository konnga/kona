<script setup lang="ts">
import { t } from '../i18n'
import ActionButton from './ActionButton.vue'
import { X, PanelRight, RefreshCw, Search, Link, Eye, Code2, Globe, Ellipsis, CircleX, ArrowRightToLine, Trash2, Copy, ClipboardCopy, FolderTree, FolderOpen, GitCompare } from '@lucide/vue'
import { computed, defineAsyncComponent, inject, nextTick, onMounted, onUnmounted, ref, shallowRef, useId, watch } from 'vue'
import { BAlertDialog, BBreadcrumb, BButton, BContextMenu, BMenu, BScrollArea, BSheet, BSpinner, BSplitView, type MenuEntry } from '@buddy-ui/vue'
import FileExplorer from './FileExplorer.vue'
import FileEntryIcon from './FileEntryIcon.vue'
import ImageViewer from './ImageViewer.vue'
import { imageSource, svgPreviewFile, type ViewerImage } from '../image-viewer'
import { isSvgText } from '@kona/shared/image-actions'
import { workspaceFolderName } from '../workspace-tabs'
import type { WorkspaceContext } from '@kona/shared/workspace'
import type { FileEntry, FilePreview } from '@kona/shared/files'
import MarkdownMessage from './MarkdownMessage.vue'
import type CodeEditorComponent from '@kona/editor/CodeEditor.vue'
import { fileDrafts, fileDraftsFull, draftLimitMessage, draftKey, openDraft, discardDraft, workspaceFileVersions } from '../file-drafts'
import { useAppMessage } from '../message'
import { workbenchPreferences } from '../workbench-preferences'
import { openBrowserKey } from '../browser-context'
import { isHtmlFile, workspaceFileUrl } from '../conversation-workspace'
const CodeEditor = defineAsyncComponent(() => import('@kona/editor/CodeEditor.vue'))
const props = defineProps<{ open: boolean; session: WorkspaceContext | null; embedded?: boolean; hideHeading?: boolean; returnLabel?: string; fileTarget?: { path: string; line?: number } | null; storageKey?: string }>()
const emit = defineEmits<{ 'update:open': [value: boolean]; reference: [value: { sessionId: string; text: string }]; dock: []; returnToReview: []; openChanges: [] }>()
const message = useAppMessage()
const openBrowser = inject(openBrowserKey, undefined)
const hidden = ref(false), wrap = ref(workbenchPreferences.codeWrap)
const fileOptionsMenu = computed<MenuEntry[]>(() => [
  { id: 'hidden', label: t('显示隐藏文件'), checked: hidden.value },
  { id: 'wrap', label: t('自动换行'), checked: wrap.value },
  { id: 'autoSave', label: t('自动保存'), checked: workbenchPreferences.editorAutoSave === 'delay' },
  { id: 'refresh', label: t('刷新目录'), separatorBefore: true },
])
function onOptionCheck(id: string, value: boolean) {
  if (id === 'hidden') hidden.value = value
  else if (id === 'wrap') wrap.value = value
  else if (id === 'autoSave') workbenchPreferences.editorAutoSave = value ? 'delay' : 'off'
}
function onOptionSelect(id: string) {
  if (id === 'refresh') explorer.value?.refresh()
}
const tabs = shallowRef<FilePreview[]>([]), activePath = ref('')
const explorerOpen = ref(true), treeWidth = ref(32), tablist = ref<HTMLElement>()
const previewWidth = computed({
  get: () => 100 - treeWidth.value,
  set: value => { treeWidth.value = 100 - value },
})
const explorer = ref<InstanceType<typeof FileExplorer>>()
const filePanelId = `file-preview-${useId()}`
const folderName = computed(() => workspaceFolderName(props.session?.cwd ?? ''))
const fileVersion = computed(() => workspaceFileVersions[props.session?.id ?? ''] ?? 0)
const breadcrumbs = computed(() => {
  const parts = activePath.value.split('/')
  return [{ value: '/', label: folderName.value, href: '#' }, ...parts.map((label, index) => ({
    value: parts.slice(0, index + 1).join('/'), label, ...(index < parts.length - 1 ? { href: '#' } : {}),
  }))]
})
async function navigateFolder(path: string, event: MouseEvent) {
  event.preventDefault()
  explorerOpen.value = true
  await nextTick()
  await explorer.value?.showFolder(path)
}
async function openSearchMatch(payload: { path: string; line: number; column: number; endColumn: number }) {
  const selected = selectTab(payload.path), seq = readGeneration
  await selected
  await nextTick()
  if (!props.open || seq !== readGeneration || activePath.value !== payload.path) return
  if (active.value?.kind === 'text') {
    markdownPreview.value = false
    svgSourceMode.value = true
    await nextTick()
    code.value?.revealLine(payload.line, payload.column, payload.endColumn)
    code.value?.focus()
  }
}
function filename(path: string) { return path.split('/').at(-1) ?? path }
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
const busy = ref(false), loading = ref(false)
const anchor = ref<number | null>(null), focus = ref<number | null>(null)
const fileDraft = computed(() => props.session ? fileDrafts.get(draftKey(props.session.id, activePath.value)) : undefined)
const active = computed(() => fileDraft.value?.base ?? tabs.value.find(tab => tab.path === activePath.value))
const dirty = computed(() => !!fileDraft.value && fileDraft.value.text !== fileDraft.value.base.text)
const code = ref<InstanceType<typeof CodeEditorComponent>>()
async function openProjectSearch(initialQuery?: string) {
  explorerOpen.value = true
  await nextTick()
  explorer.value?.focusSearch(initialQuery)
}
function openActiveSearch() {
  if (active.value?.kind === 'text' && !markdownPreview.value && !svgPreview.value && code.value) {
    code.value.openFind()
    return
  }
  void openProjectSearch()
}
const isMac = window.desktop?.isMac ?? navigator.platform.startsWith('Mac')
function onPanelKeydown(event: KeyboardEvent) {
  if (event.defaultPrevented || event.isComposing || event.altKey || event.shiftKey) return
  const mod = isMac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey
  if (!mod) return
  if (event.key.toLowerCase() === 'f' || event.code === 'KeyF') {
    event.preventDefault()
    event.stopPropagation()
    openActiveSearch()
  }
}
const reviewBack = ref<InstanceType<typeof BButton>>()
const discardTarget = ref<{ sessionId: string; path: string; close: boolean; useDisk: boolean } | null>(null)
const discardOpen = ref(false)
watch(discardTarget, value => { if (value) discardOpen.value = true })
const draftLimitReached = computed(() => !fileDraft.value && fileDraftsFull.value)
const editable = computed(() => active.value?.kind === 'text' && !!active.value.saveRevision && !!props.session
  && !props.session.archived && !draftLimitReached.value)
const sessionBusy = computed(() => ['starting', 'running', 'awaiting', 'stopping'].includes(props.session?.state ?? ''))
function canSaveDraftFor(session: WorkspaceContext | null | undefined, path: string, allowConflict = false) {
  if (!session || !path || session.archived || ['starting', 'running', 'awaiting', 'stopping'].includes(session.state)) return false
  const draft = fileDrafts.get(draftKey(session.id, path))
  if (!draft || draft.saving || !draft.base.saveRevision || draft.text === draft.base.text) return false
  if (!allowConflict && draft.disk) return false
  return true
}
const canMutateFiles = computed(() => !!props.session && !props.session.archived && !sessionBusy.value)
const canReferenceFiles = computed(() => !!props.embedded && !!props.session && !props.session.archived)
const isDirty = (path: string) => { const draft = props.session && fileDrafts.get(draftKey(props.session.id, path)); return !!draft && draft.text !== draft.base.text }
function matchesEntryPath(filePath: string, target: string, isDirectory: boolean) {
  return filePath === target || (isDirectory && filePath.startsWith(`${target}/`))
}
function hasDirtyUnder(target: string, isDirectory: boolean) {
  const id = props.session?.id
  if (!id) return false
  for (const draft of fileDrafts.values()) {
    if (draft.sessionId === id && matchesEntryPath(draft.path, target, isDirectory) && (draft.saving || draft.text !== draft.base.text)) return true
  }
  return false
}
function hasSavingUnder(target: string, isDirectory: boolean) {
  const id = props.session?.id
  if (!id) return false
  for (const draft of fileDrafts.values()) {
    if (draft.sessionId === id && matchesEntryPath(draft.path, target, isDirectory) && draft.saving) return true
  }
  return false
}
function onEntryRenamed(from: string, to: string, kind: FileEntry['kind']) {
  const id = props.session?.id
  if (!id) return
  const isDir = kind === 'directory'
  const remap = (path: string) => path === from ? to : isDir && path.startsWith(`${from}/`) ? `${to}${path.slice(from.length)}` : path
  for (const [key, draft] of [...fileDrafts.entries()]) {
    if (draft.sessionId === id && matchesEntryPath(draft.path, from, isDir) && !draft.saving && draft.text === draft.base.text) {
      fileDrafts.delete(key)
    }
  }
  let changed = false
  tabs.value = tabs.value.map(tab => {
    const nextPath = remap(tab.path)
    if (nextPath === tab.path) return tab
    changed = true
    return { ...tab, path: nextPath, ...(tab.kind === 'text' ? { saveRevision: null } : {}) }
  })
  const nextActive = remap(activePath.value)
  if (nextActive !== activePath.value) {
    activePath.value = nextActive
    void read(nextActive)
  } else if (changed && activePath.value) {
    void read(activePath.value)
  }
}
function onEntryDeleted(target: string, kind: FileEntry['kind']) {
  const id = props.session?.id
  if (!id) return
  const isDir = kind === 'directory'
  for (const [key, draft] of [...fileDrafts.entries()]) {
    if (draft.sessionId === id && matchesEntryPath(draft.path, target, isDir) && !draft.saving) fileDrafts.delete(key)
  }
  const previousIndex = tabs.value.findIndex(tab => tab.path === activePath.value)
  const hadActive = matchesEntryPath(activePath.value, target, isDir)
  tabs.value = tabs.value.filter(tab => !matchesEntryPath(tab.path, target, isDir))
  if (hadActive) {
    const next = tabs.value[Math.min(Math.max(previousIndex, 0), tabs.value.length - 1)]?.path ?? ''
    activePath.value = next
    if (next) void selectTab(next)
    else { readGeneration++; loading.value = false; rangeReset() }
  }
}
function referenceExplorerEntry(path: string, kind: 'file' | 'directory') {
  if (!props.session || props.session.archived) return
  const text = kind === 'directory'
    ? t('请查看工作目录中的目录 {0}。', { 0: JSON.stringify(path) })
    : t('请查看工作目录中的文件 {0}。', { 0: JSON.stringify(path) })
  emit('reference', { sessionId: props.session.id, text })
  message.success(t('已加入会话草稿。'), { id: 'file-panel:notice', duration: 2400 })
}
const markdownPreview = ref(false)
const svgSourceMode = ref(false)
const isMarkdown = computed(() => active.value?.kind === 'text' && /\.(md|markdown)$/i.test(active.value.path))
const isSvg = computed(() => active.value?.kind === 'text' && /\.svg$/i.test(active.value.path) && isSvgText(fileDraft.value?.text ?? active.value.text))
const isHtml = computed(() => active.value?.kind === 'text' && isHtmlFile(active.value.path))
const svgPreview = computed(() => isSvg.value && !svgSourceMode.value)
async function openHtmlInBrowser() {
  const current = active.value
  const currentSession = props.session
  if (!currentSession?.cwd || !current || !openBrowser) return
  flushCurrentAutoSave()
  const pendingSave = activeSaves.get(draftKey(currentSession.id, current.path))
  if (pendingSave) await pendingSave
  const url = workspaceFileUrl(currentSession.cwd, current.path)
  if (url) void openBrowser(url).catch(() => message.error(t('无法打开链接。'), { id: 'file-panel:error', duration: 3500 }))
}
function toViewerImage(tab: FilePreview): ViewerImage | null {
  const location = props.session?.id ? { kind: 'workspace' as const, sessionId: props.session.id, path: tab.path, revision: tab.revision } : undefined
  if (tab.kind === 'image') {
    return { id: tab.path, alt: tab.path, file: tab, ...(location ? { location } : {}) }
  }
  if (tab.kind === 'text' && /\.svg$/i.test(tab.path)) {
    const draft = props.session ? fileDrafts.get(draftKey(props.session.id, tab.path)) : undefined
    const text = draft?.text ?? tab.text
    if (!isSvgText(text)) return null
    const file = svgPreviewFile(tab.path, text, draft ? `${tab.revision}:draft` : tab.revision)
    return { id: tab.path, alt: tab.path, file, ...(!draft && location ? { location } : {}) }
  }
  return null
}
const viewerImages = computed<ViewerImage[]>(() =>
  tabs.value.flatMap(tab => {
    const item = toViewerImage(tab)
    return item ? [item] : []
  }),
)
const activeViewerImage = computed<ViewerImage | null>(() => {
  const file = active.value
  if (!file) return null
  return viewerImages.value.find(item => item.id === file.path) ?? toViewerImage(file)
})
const range = computed(() => anchor.value !== null && focus.value !== null ? [Math.min(anchor.value, focus.value), Math.max(anchor.value, focus.value)] as const : null)
interface SavedFiles { paths: string[]; activePath: string; treeWidth?: number; wrap?: boolean }
function savedFiles(): Record<string, SavedFiles> { try { const value = JSON.parse(localStorage.getItem('kona.files') ?? '{}'); return value && typeof value === 'object' && !Array.isArray(value) ? value : {} } catch { return {} } }
function saveFiles() {
  const id = props.storageKey ?? props.session?.id; if (!id) return
  const saved = savedFiles(); delete saved[id]; saved[id] = { paths: tabs.value.map(tab => tab.path), activePath: activePath.value, treeWidth: treeWidth.value, wrap: wrap.value }
  try { localStorage.setItem('kona.files', JSON.stringify(Object.fromEntries(Object.entries(saved).slice(-20)))) } catch {}
}
let generation = 0, readGeneration = 0
let autoSaveTimer: ReturnType<typeof setTimeout> | undefined
const activeSaves = new Map<string, Promise<boolean>>()
function clearAutoSave() {
  if (autoSaveTimer !== undefined) { clearTimeout(autoSaveTimer); autoSaveTimer = undefined }
}
function scheduleAutoSave() {
  clearAutoSave()
  if (workbenchPreferences.editorAutoSave !== 'delay') return
  if (!props.session || !activePath.value || fileDraft.value?.disk) return
  autoSaveTimer = setTimeout(() => {
    autoSaveTimer = undefined
    if (workbenchPreferences.editorAutoSave === 'delay' && canSaveDraftFor(props.session, activePath.value)) {
      void saveDraft(props.session!, activePath.value, { silent: true })
    }
  }, 1000)
}
function flushCurrentAutoSave(session: WorkspaceContext | null | undefined = props.session, path = activePath.value) {
  clearAutoSave()
  if (workbenchPreferences.editorAutoSave !== 'delay') return
  if (session?.id === props.session?.id && path === activePath.value) code.value?.flush()
  if (canSaveDraftFor(session, path)) void saveDraft(session!, path, { silent: true })
}
function onEditorBlur() {
  flushCurrentAutoSave()
}
function onWindowBlur() {
  if (props.open) flushCurrentAutoSave()
}
function api() { if (!window.desktop) throw new Error(t('请在桌面应用中查看文件。')); return window.desktop }
function failure(value: unknown) { return value instanceof Error ? value.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : t('文件读取失败。') }
async function read(path: string) {
  const id = props.session?.id, seq = ++readGeneration, scope = generation; if (!id) return
  loading.value = true; rangeReset()
  try {
    const preview = await api().readWorkspaceFile(id, path); if (seq !== readGeneration || scope !== generation) return
    const draft = fileDrafts.get(draftKey(id, path))
    if (draft && draft.text !== draft.base.text) {
      if (!tabs.value.some(tab => tab.path === path)) tabs.value = [...tabs.value, draft.base]
      if (preview.kind !== 'text' || preview.saveRevision !== draft.base.saveRevision) { draft.disk = preview; draft.error = t('未保存草稿已保留，下方显示重新读取的磁盘版本。') }
      activePath.value = path; return
    }
    if (draft) discardDraft(id, path)
    const existing = tabs.value.findIndex(tab => tab.path === path)
    if (existing >= 0) tabs.value = tabs.value.map((tab, i) => i === existing ? preview : tab)
    else {
      let next = tabs.value
      if (next.length >= 8) {
        const oldest = next.findIndex(tab => !isDirty(tab.path))
        if (oldest < 0) throw new Error(t('已有 8 个未保存标签，请先保存或放弃修改。'))
        next = next.filter((_, i) => i !== oldest)
      }
      tabs.value = [...next, preview]
    }
    activePath.value = path
  } catch (value) { if (seq === readGeneration && scope === generation) message.error(failure(value), { id: 'file-panel:error', duration: 4500, closable: true }) }
  finally { if (seq === readGeneration) loading.value = false }
}
function rangeReset() { anchor.value = null; focus.value = null; markdownPreview.value = false; svgSourceMode.value = false }
function selectTab(path: string) {
  if (path !== activePath.value) flushCurrentAutoSave()
  if (!tabs.value.some(tab => tab.path === path && tab.revision)) return read(path)
  readGeneration++; loading.value = false; rangeReset(); activePath.value = path
}
async function activateFile(path: string, focusEditor = true) {
  const selected = selectTab(path), seq = readGeneration
  await selected
  await nextTick()
  if (focusEditor && props.open && seq === readGeneration && activePath.value === path && editable.value) code.value?.focus()
}
async function openMarkdownFile(target: { path: string; line?: number }) {
  const selected = selectTab(target.path), seq = readGeneration
  await selected
  if (seq !== readGeneration || activePath.value !== target.path) return
  if (!target.line && /\.(md|markdown)$/i.test(target.path) && active.value?.kind === 'text') {
    markdownPreview.value = true
    return
  }
  await nextTick()
  if (target.line) {
    anchor.value = target.line
    focus.value = target.line
    code.value?.revealLine(target.line)
  } else if (props.open && editable.value) {
    code.value?.focus()
  }
}
function selectLine(line: number, extend: boolean) { if (!extend || anchor.value === null) anchor.value = line; focus.value = line }
function removeTab(path: string) {
  const index = tabs.value.findIndex(tab => tab.path === path)
  const restore = !!tablist.value?.contains(document.activeElement)
  tabs.value = tabs.value.filter(tab => tab.path !== path)
  if (activePath.value === path) {
    activePath.value = tabs.value[Math.min(index, tabs.value.length - 1)]?.path ?? ''
    if (activePath.value) selectTab(activePath.value)
    else { readGeneration++; loading.value = false; rangeReset() }
  }
  if (restore) void nextTick(() => {
    const tab = tablist.value?.querySelector<HTMLElement>('[aria-selected="true"]')
    if (tab) tab.focus(); else explorer.value?.focusTree()
  })
}
async function closeTab(path: string) {
  const session = props.session; if (!session) return
  const id = session.id, key = draftKey(id, path)
  if (path === activePath.value) code.value?.flush()
  const inFlight = activeSaves.get(key)
  if (inFlight) {
    const saved = await inFlight
    if (!saved || props.session?.id !== id) return
  }
  const draft = fileDrafts.get(key); if (draft?.saving) return
  if (isDirty(path) && workbenchPreferences.editorAutoSave === 'delay' && canSaveDraftFor(session, path)) {
    const saved = await saveDraft(session, path, { silent: true })
    if (!saved || props.session?.id !== id || isDirty(path)) return
  }
  if (isDirty(path)) { discardTarget.value = { sessionId: id, path, close: true, useDisk: false }; return }
  discardDraft(id, path); removeTab(path)
}
function closeTabsBatch(paths: string[]) {
  const id = props.session?.id; if (!id || !paths.length) return
  const targets = new Set(paths)
  let skipped = 0
  const removable = new Set<string>()
  for (const path of targets) {
    const draft = fileDrafts.get(draftKey(id, path))
    if (draft?.saving || isDirty(path)) { skipped++; continue }
    discardDraft(id, path)
    removable.add(path)
  }
  if (removable.size) {
    const previousIndex = tabs.value.findIndex(tab => tab.path === activePath.value)
    tabs.value = tabs.value.filter(tab => !removable.has(tab.path))
    if (removable.has(activePath.value)) {
      const next = tabs.value[Math.min(Math.max(previousIndex, 0), tabs.value.length - 1)]?.path ?? ''
      activePath.value = next
      if (next) void selectTab(next)
      else { readGeneration++; loading.value = false; rangeReset() }
    }
  }
  if (skipped) message.info(t('已跳过 {0} 个未保存文件。', { 0: skipped }), { id: 'file-panel:notice', duration: 3000 })
}
function joinWorkspacePath(cwd: string, relative: string) {
  const sep = cwd.includes('\\') && !cwd.includes('/') ? '\\' : '/'
  const base = cwd.replace(/[\\/]+$/, '')
  const tail = relative.replace(/^[\\/]+/, '').split('/').join(sep)
  return base ? `${base}${sep}${tail}` : tail
}
function tabContextItems(tab: FilePreview, index: number): MenuEntry[] {
  const hasOthers = tabs.value.length > 1
  const hasRight = index < tabs.value.length - 1
  const items: MenuEntry[] = [
    { id: 'close', label: t('关闭') },
    { id: 'close-others', label: t('关闭其他'), disabled: !hasOthers },
    { id: 'close-right', label: t('关闭右侧'), disabled: !hasRight },
    { id: 'close-all', label: t('关闭全部') },
    { id: 'copy-path', label: t('复制相对路径'), separatorBefore: true },
    { id: 'copy-abs-path', label: t('复制绝对路径'), disabled: !props.session?.cwd },
    { id: 'reveal-tree', label: t('在目录树中定位') },
  ]
  const revealableImage = tab.kind === 'image' || (tab.kind === 'text' && /\.svg$/i.test(tab.path) && isSvgText(tab.text))
  if (props.session?.id && (window.desktop?.revealWorkspacePath || (revealableImage && window.desktop?.revealImage))) {
    items.push({ id: 'reveal-os', label: window.desktop.isMac ? t('在 Finder 中显示') : t('在文件管理器中显示') })
  }
  if (props.embedded && props.session && !props.session.archived) {
    items.push({ id: 'reference', label: t('引用文件路径到会话'), separatorBefore: true })
  }
  return items
}
const tabMenuIcons: Record<string, unknown> = {
  close: X,
  'close-others': CircleX,
  'close-right': ArrowRightToLine,
  'close-all': Trash2,
  'copy-path': Copy,
  'copy-abs-path': ClipboardCopy,
  'reveal-tree': FolderTree,
  'reveal-os': FolderOpen,
  reference: Link,
}
async function runTabAction(action: string, tab: FilePreview, index: number) {
  if (action === 'close') { closeTab(tab.path); return }
  if (action === 'close-others') { closeTabsBatch(tabs.value.filter(item => item.path !== tab.path).map(item => item.path)); return }
  if (action === 'close-right') { closeTabsBatch(tabs.value.slice(index + 1).map(item => item.path)); return }
  if (action === 'close-all') { closeTabsBatch(tabs.value.map(item => item.path)); return }
  if (action === 'copy-path' || action === 'copy-abs-path') {
    const text = action === 'copy-abs-path' && props.session?.cwd ? joinWorkspacePath(props.session.cwd, tab.path) : tab.path
    try {
      await navigator.clipboard.writeText(text)
      message.success(action === 'copy-abs-path' ? t('已复制绝对路径。') : t('已复制相对路径。'), { id: 'file-panel:notice', duration: 2400 })
    } catch { message.error(t('无法写入剪贴板。'), { id: 'file-panel:error', duration: 4000, closable: true }) }
    return
  }
  if (action === 'reveal-tree') {
    const slash = tab.path.lastIndexOf('/')
    const folder = slash > 0 ? tab.path.slice(0, slash) : '/'
    explorerOpen.value = true
    await nextTick()
    await explorer.value?.showFolder(folder)
    return
  }
  if (action === 'reveal-os' && props.session?.id) {
    try {
      if (window.desktop?.revealWorkspacePath) await window.desktop.revealWorkspacePath(props.session.id, tab.path)
      else if (tab.kind === 'image' || (tab.kind === 'text' && /\.svg$/i.test(tab.path))) await window.desktop?.revealImage({ kind: 'workspace', sessionId: props.session.id, path: tab.path, revision: tab.revision })
    } catch (cause) { message.error(failure(cause), { id: 'file-panel:error', duration: 4500, closable: true }) }
    return
  }
  if (action === 'reference' && props.session && !props.session.archived) {
    emit('reference', { sessionId: props.session.id, text: t('请查看工作目录中的文件 {0}。', { 0: JSON.stringify(tab.path) }) })
    message.success(t('已加入会话草稿。'), { id: 'file-panel:notice', duration: 2400 })
  }
}
function change(text: string) {
  const file = active.value
  if (!props.session || file?.kind !== 'text' || !editable.value) return
  const draft = fileDraft.value ?? openDraft(props.session.id, file)
  if (draft.text === text) return
  draft.text = text
  anchor.value = null; focus.value = null
  if (!draft.saving && !draft.disk) scheduleAutoSave()
}
function saveDraft(session: WorkspaceContext, path: string, options?: { silent?: boolean }): Promise<boolean> {
  const silent = Boolean(options?.silent)
  const id = session.id, key = draftKey(id, path)
  if (id === props.session?.id && path === activePath.value) {
    clearAutoSave()
    code.value?.flush()
  }
  if (!canSaveDraftFor(session, path, !silent)) return Promise.resolve(false)
  const draft = fileDrafts.get(key)!
  draft.saving = true; draft.error = ''
  const rawText = draft.text
  const editorFocused = id === props.session?.id && path === activePath.value && Boolean(code.value?.hasFocus())
  const sent = (!silent || !editorFocused) && workbenchPreferences.editorInsertFinalNewline && rawText.length > 0 && !rawText.endsWith('\n')
    ? rawText + (rawText.includes('\r\n') ? '\r\n' : '\n')
    : rawText
  if (sent !== draft.text) draft.text = sent
  const task = (async () => {
    try {
      const saved = await api().saveWorkspaceFile(id, draft.path, draft.base.saveRevision!, sent)
      if (saved.kind !== 'text') throw new Error(t('保存结果无法读取为文本，请核对文件。'))
      draft.base = saved; draft.disk = null
      if (props.session?.id === id) {
        const at = tabs.value.findIndex(tab => tab.path === draft.path)
        if (at >= 0) tabs.value = tabs.value.map((tab, i) => i === at ? saved : tab)
        if (!silent) message.success(t('文件已保存。'), { id: 'file-panel:save', duration: 2400 })
      }
      return true
    } catch (value) {
      draft.error = failure(value)
      try { const disk = await api().readWorkspaceFile(id, draft.path); if (disk.kind !== 'text' || disk.saveRevision !== draft.base.saveRevision) draft.disk = disk } catch {}
      return false
    } finally {
      activeSaves.delete(key)
      draft.saving = false
      if (draft.text !== draft.base.text && !draft.disk && workbenchPreferences.editorAutoSave === 'delay'
        && props.session?.id === id && activePath.value === draft.path) {
        scheduleAutoSave()
      }
    }
  })()
  activeSaves.set(key, task)
  return task
}
function save() {
  if (props.session && activePath.value) void saveDraft(props.session, activePath.value, { silent: false })
}
function askDiscard(useDisk = false) { if (props.session && active.value && !fileDraft.value?.saving) discardTarget.value = { sessionId: props.session.id, path: active.value.path, close: false, useDisk } }
function confirmDiscard() {
  const target = discardTarget.value; if (!target) return
  const draft = fileDrafts.get(draftKey(target.sessionId, target.path)); if (!draft || draft.saving) return
  const replacement = target.useDisk && draft.disk ? draft.disk : draft.base
  if (target.sessionId === props.session?.id) { const at = tabs.value.findIndex(tab => tab.path === target.path); if (at >= 0) tabs.value = tabs.value.map((tab, i) => i === at ? replacement : tab); if (target.close) removeTab(target.path) }
  discardDraft(target.sessionId, target.path); discardTarget.value = null
}
function rebaseDraft() {
  const draft = fileDraft.value
  if (draft?.disk?.kind === 'text' && draft.disk.saveRevision && !draft.saving) {
    draft.base = draft.disk
    const at = tabs.value.findIndex(tab => tab.path === draft.path); if (at >= 0) tabs.value = tabs.value.map((tab, i) => i === at ? draft.disk! : tab)
    draft.disk = null; draft.error = ''
    if (workbenchPreferences.editorAutoSave === 'delay') scheduleAutoSave()
    message.info(t('保存基准已更新，请核对草稿后保存。'), { id: 'file-panel:notice', duration: 3200 })
  }
}
async function reference() {
  const file = active.value, id = props.session?.id, selected = range.value, scope = generation
  if (!file || !id || busy.value || dirty.value || fileDraft.value?.saving) return
  busy.value = true
  try {
    let text = t('请查看工作目录中的文件 {0}。', { 0: JSON.stringify(file.path) })
    if (file.kind === 'text' && selected) {
      const [start, end] = selected, source = file.text.split('\n').slice(start - 1, end).join('\n')
      if (end - start >= 200 || source.length > 12000) throw new Error(t('每次引用最多 200 行、12000 字符，请缩小范围。'))
      const current = await api().readWorkspaceFile(id, file.path)
      if (current.revision !== file.revision) throw new Error(t('文件已变化，请刷新文件后重新选择。'))
      text = t('请查看文件 {0} 第 {1}{2} 行。以下为当前审阅片段，请核对实际文件：\n{3}', { 0: JSON.stringify(file.path), 1: start, 2: end === start ? '' : `–${end}`, 3: source.split('\n').map(line => `> ${line}`).join('\n') })
    }
    if (scope !== generation) return
    emit('reference', { sessionId: id, text }); message.success(t('已加入会话草稿。'), { id: 'file-panel:notice', duration: 2400 })
  } catch (value) { if (scope === generation) message.error(failure(value), { id: 'file-panel:error', duration: 4500, closable: true }) }
  finally { if (scope === generation) busy.value = false }
}
function quoteSelection(payload: { text: string; startLine: number; endLine: number }) {
  const file = active.value, id = props.session?.id
  if (!file || !id || props.session?.archived) return
  const linesLabel = payload.startLine === payload.endLine ? t('第 {0} 行', { 0: payload.startLine }) : t('第 {0}–{1} 行', { 0: payload.startLine, 1: payload.endLine })
  const snippet = payload.text.split('\n').map(line => `> ${line}`).join('\n')
  emit('reference', { sessionId: id, text: t('请查看文件 {0} {1}：\n{2}', { 0: JSON.stringify(file.path), 1: linesLabel, 2: snippet }) })
  message.success(t('已引用到会话草稿。'), { id: 'file-panel:notice', duration: 2400 })
}
let appliedTarget: typeof props.fileTarget
let lastSession: WorkspaceContext | null = null
watch([() => props.session?.id, () => workspaceFileVersions[props.session?.id ?? '']], ([id], prev) => {
  const oldId = prev?.[0]
  if (oldId && oldId !== id && lastSession?.id === oldId) flushCurrentAutoSave(lastSession, activePath.value)
  else clearAutoSave()
  lastSession = props.session
  generation++; readGeneration++; busy.value = false; loading.value = false; rangeReset()
  const saved = id ? savedFiles()[props.storageKey ?? id] : null, paths: string[] = Array.isArray(saved?.paths) ? saved.paths.filter(path => typeof path === 'string' && path.length > 0 && path.length <= 4096).slice(-8) : []
  treeWidth.value = typeof saved?.treeWidth === 'number' && saved.treeWidth >= 20 && saved.treeWidth <= 60 ? saved.treeWidth : 32
  wrap.value = typeof saved?.wrap === 'boolean' ? saved.wrap : workbenchPreferences.codeWrap
  const drafts = [...fileDrafts.values()].filter(draft => draft.sessionId === id && (!props.storageKey || paths.includes(draft.path) || props.fileTarget?.path === draft.path))
  const restoredPaths = [...new Set([...drafts.map(draft => draft.path), ...paths])].slice(0, 8)
  tabs.value = restoredPaths.map(path => drafts.find(draft => draft.path === path)?.base ?? { path, kind: 'unsupported', reason: t('选择标签读取文件。'), revision: '', size: 0 }); activePath.value = saved && restoredPaths.includes(saved.activePath) ? saved.activePath : restoredPaths[0] ?? ''
  if (props.open && id) void openFiles()
}, { immediate: true })
async function openFiles() {
  const target = props.fileTarget
  const seq = generation
  if (target && target !== appliedTarget) {
    await read(target.path)
    if (seq !== generation || target !== props.fileTarget || activePath.value !== target.path) return
    appliedTarget = target
    await nextTick()
    if (props.open && target === props.fileTarget) {
      if (target.line && active.value?.kind === 'text' && active.value.path === target.path) { markdownPreview.value = false; svgSourceMode.value = true; await nextTick(); code.value?.revealLine(target.line) }
      else if (reviewBack.value) (reviewBack.value.$el as HTMLElement).focus()
      else if (editable.value) code.value?.focus()
    }
  } else if (activePath.value && !dirty.value && !fileDraft.value?.saving) await read(activePath.value)
}
watch(() => props.open, open => {
  if (open) void openFiles()
  else { flushCurrentAutoSave(); generation++; readGeneration++; loading.value = false; busy.value = false }
})
watch(() => props.session?.state, () => {
  lastSession = props.session
  if (!sessionBusy.value && workbenchPreferences.editorAutoSave === 'delay' && canSaveDraftFor(props.session, activePath.value)) {
    scheduleAutoSave()
  }
})
watch(() => workbenchPreferences.editorAutoSave, mode => {
  if (mode === 'delay') {
    if (canSaveDraftFor(props.session, activePath.value)) void saveDraft(props.session!, activePath.value, { silent: true })
  } else {
    clearAutoSave()
  }
})
watch(() => workbenchPreferences.codeWrap, value => { wrap.value = value })
watch([tabs, activePath, wrap], saveFiles, { deep: true, flush: 'post' })
watch(activePath, () => tablist.value?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }), { flush: 'post' })
watch(() => props.fileTarget, target => { if (props.open && target) void openFiles() })
defineExpose({
  canClose: () => !tabs.value.some(tab => isDirty(tab.path) || fileDrafts.get(draftKey(props.session?.id ?? '', tab.path))?.saving),
  openProjectSearch,
})
onMounted(() => { window.addEventListener('blur', onWindowBlur) })
onUnmounted(() => { window.removeEventListener('blur', onWindowBlur); flushCurrentAutoSave(); generation++; readGeneration++ })
</script>
<template>
  <component :is="embedded ? 'section' : BSheet" :open="embedded ? undefined : open" :title="embedded ? undefined : t('文件')" :description="embedded ? undefined : ''" :side="embedded ? undefined : 'right'" class="file-panel" :class="{ 'file-panel-embedded': embedded }" :data-explorer="explorerOpen || undefined" :aria-label="t('文件工作区')" @keydown="onPanelKeydown" @update:open="emit('update:open', $event)">
    <div v-if="embedded && !hideHeading" class="file-embedded-heading"><strong>{{ t('文件') }}</strong><ActionButton variant="ghost" size="sm" :label="t('关闭文件分屏')" @click="emit('update:open', false)"><X aria-hidden="true" /></ActionButton></div>
    <div class="file-workspace">
      <div class="file-toolbar">
        <BScrollArea class="file-tab-scroll" :label="t('文件标签')" orientation="horizontal" :viewport-attrs="{ tabindex: -1 }">
          <div ref="tablist" class="file-tabs" role="tablist" :aria-label="t('文件标签')">
            <BContextMenu
              v-for="(tab, index) in tabs"
              :key="tab.path"
              class="file-tab"
              :data-active="activePath === tab.path || undefined"
              tabindex="-1"
              :label="t('文件标签 {0}', { 0: tab.path })"
              :items="tabContextItems(tab, index)"
              @select="runTabAction($event, tab, index)"
            >
              <BButton :id="`${filePanelId}-tab-${index}`" role="tab" :tabindex="activePath === tab.path ? 0 : -1" :aria-selected="activePath === tab.path" :aria-controls="filePanelId" :aria-label="tab.path" variant="ghost" size="sm" @keydown="tabKey($event, index)" @click="activateFile(tab.path)"><FileEntryIcon :path="tab.path" /><span>{{ filename(tab.path) }}</span><span v-if="isDirty(tab.path)" class="file-dirty-dot" :aria-label="t('未保存')">●</span></BButton>
              <ActionButton variant="ghost" size="sm" icon-only :label="t('关闭文件 {0}', { 0: tab.path })" :hint="t('关闭文件')" @click="closeTab(tab.path)"><X aria-hidden="true" /></ActionButton>
              <template #item="{ item }">
                <span class="file-tab-menu-item">
                  <component :is="tabMenuIcons[item.id]" v-if="tabMenuIcons[item.id]" class="file-tab-menu-icon" aria-hidden="true" />
                  <span>{{ item.label }}</span>
                </span>
              </template>
            </BContextMenu>
          </div>
        </BScrollArea>
        <BButton v-if="fileTarget && returnLabel" ref="reviewBack" size="sm" variant="ghost" @click="emit('returnToReview')">{{ returnLabel }}</BButton>
        <BButton v-if="!embedded" size="sm" @click="emit('dock')">{{ t('分屏查看') }}</BButton>
        <ActionButton v-if="active && embedded" variant="ghost" size="sm" icon-only :label="range && active.kind === 'text' ? t('引用选中代码') : t('引用文件路径')" :disabled="loading || busy || dirty || !!fileDraft?.saving || !!session?.archived" @click="reference"><Link aria-hidden="true" /></ActionButton>
        <ActionButton variant="ghost" size="sm" icon-only :label="t('查找')" :hint="active?.kind === 'text' && !markdownPreview && !svgPreview ? t('在当前文件中查找') : t('搜索文件名或内容')" shortcut="findInFile" @click="openActiveSearch()"><Search aria-hidden="true" /></ActionButton>
        <ActionButton v-if="embedded" variant="ghost" size="sm" icon-only :label="t('查看变更')" :hint="t('查看工作区变更')" :disabled="!session" @click="emit('openChanges')"><GitCompare aria-hidden="true" /></ActionButton>
        <BMenu :items="fileOptionsMenu" @check="onOptionCheck" @select="onOptionSelect">
          <ActionButton variant="ghost" size="sm" icon-only :label="t('文件选项')"><Ellipsis aria-hidden="true" /></ActionButton>
        </BMenu>
        <ActionButton variant="ghost" size="sm" icon-only :label="t('切换文件目录')" :hint="t('显示或隐藏文件目录')" :aria-expanded="explorerOpen" @click="explorerOpen = !explorerOpen"><PanelRight aria-hidden="true" /></ActionButton>
      </div>
      <BSplitView v-model="previewWidth" :label="t('文件浏览')" :primary-label="t('文件内容')" :secondary-label="t('文件目录')" :min="40" :max="80" :responsive="false" :disabled="!explorerOpen" class="file-layout" @commit="saveFiles">
        <template #primary><div class="file-preview">
          <div :id="filePanelId" class="file-document" role="tabpanel" :aria-label="active?.path ?? t('文件内容')" :aria-labelledby="active ? `${filePanelId}-tab-${tabs.findIndex(tab => tab.path === activePath)}` : undefined">
          <div v-if="active" class="file-preview-heading">
            <BScrollArea class="file-path-scroll" :label="t('文件路径导航')" orientation="horizontal" :viewport-attrs="{ tabindex: -1 }">
              <BBreadcrumb :label="t('文件路径')" :items="breadcrumbs" @navigate="navigateFolder" />
            </BScrollArea>
            <ActionButton v-if="isMarkdown" variant="ghost" size="sm" icon-only :label="markdownPreview ? t('查看源码') : t('预览 Markdown')" @click="markdownPreview = !markdownPreview; anchor = null; focus = null"><Eye aria-hidden="true" /></ActionButton>
            <ActionButton v-if="isSvg" variant="ghost" size="sm" icon-only :label="svgSourceMode ? t('预览 SVG') : t('查看源码')" @click="svgSourceMode = !svgSourceMode; anchor = null; focus = null"><Eye v-if="svgSourceMode" aria-hidden="true" /><Code2 v-else aria-hidden="true" /></ActionButton>
            <ActionButton v-if="isHtml && openBrowser" variant="ghost" size="sm" icon-only :label="t('在浏览器中预览')" @click="openHtmlInBrowser"><Globe aria-hidden="true" /></ActionButton>
            <ActionButton variant="ghost" size="sm" icon-only :label="dirty ? t('读取磁盘版本') : t('刷新文件')" :disabled="loading || busy || !!fileDraft?.saving" @click="read(active!.path)"><RefreshCw aria-hidden="true" /></ActionButton>
          </div>
          <p v-if="fileDraft?.error" role="alert" class="inspection-error">{{ fileDraft.error }}</p>
          <p v-if="active?.kind === 'text' && active.readOnlyReason" class="muted">{{ active.readOnlyReason }}</p>
          <p v-else-if="active?.kind === 'text' && draftLimitReached" class="muted">{{ draftLimitMessage }}</p>
          <BSpinner v-if="loading" :label="t('读取文件')" />
          <template v-else-if="active?.kind === 'text'">
            <ImageViewer v-if="svgPreview && activeViewerImage" :images="viewerImages" v-slot="{ open: preview }">
              <BScrollArea :label="t('SVG 预览')" orientation="both" class="file-content">
                <button
                  type="button"
                  class="image-viewer-trigger file-image-trigger"
                  aria-haspopup="dialog"
                  :aria-label="t('查看大图 {0}', { 0: active.path })"
                  @click="preview(activeViewerImage.id, $event)"
                >
                  <img class="file-image file-svg-image" :src="imageSource(activeViewerImage.file)" :alt="active.path" draggable="false" />
                </button>
              </BScrollArea>
            </ImageViewer>
            <BScrollArea v-else-if="isMarkdown && markdownPreview" :label="t('Markdown 预览')" class="file-content"><MarkdownMessage class="file-markdown" :text="fileDraft?.text ?? active.text" :session-id="session?.id ?? ''" :cwd="session?.cwd ?? ''" :base-path="active.path" inline-images @open-file="openMarkdownFile" /></BScrollArea>
            <div v-if="!markdownPreview && !svgPreview" role="region" :aria-label="editable ? t('文件编辑') : t('文件预览')" class="file-content file-code-content"><CodeEditor :key="`${session?.id}:${active.path}`" ref="code" :text="fileDraft?.text ?? active.text" :path="active.path" :wrap="wrap" :show-line-numbers="workbenchPreferences.codeLineNumbers" :tab-size="workbenchPreferences.editorTabSize" :editable="editable" :range="range" @change="change" @save="save" @blur="onEditorBlur" @find="openProjectSearch" @select-line="selectLine" @clear-line-range="anchor = null; focus = null" @quote="quoteSelection" /></div>
          </template>
          <ImageViewer v-else-if="active?.kind === 'image' && activeViewerImage" :images="viewerImages" v-slot="{ open: preview }">
            <BScrollArea :label="t('图片预览')" orientation="both" class="file-content">
              <button
                type="button"
                class="image-viewer-trigger file-image-trigger"
                aria-haspopup="dialog"
                :aria-label="t('查看大图 {0}', { 0: active.path })"
                @click="preview(activeViewerImage.id, $event)"
              >
                <img class="file-image" :src="imageSource(active)" :alt="active.path" draggable="false" />
              </button>
            </BScrollArea>
          </ImageViewer>
          <p v-else-if="active?.kind === 'unsupported'" class="muted">{{ active.reason }}</p>
          <div v-else class="file-preview-empty"><span>{{ explorerOpen ? t('选择右侧文件查看内容') : t('打开目录以选择文件') }}</span></div>
          <section v-if="fileDraft?.disk" class="file-disk-version"><strong>{{ t('磁盘版本') }}</strong><div v-if="fileDraft.disk.kind === 'text'" role="region" :aria-label="t('磁盘版本')" class="file-content file-code-content"><CodeEditor :key="fileDraft.disk.revision" :text="fileDraft.disk.text" :path="fileDraft.disk.path" :wrap="wrap" :tab-size="workbenchPreferences.editorTabSize" :editable="false" /></div><p v-else class="muted">{{ t('磁盘文件已不再是可编辑文本。') }}</p><p class="muted">{{ t('先将需要保留的磁盘改动合并到草稿，再更新保存基准。') }}</p><div class="file-edit-actions"><BButton size="sm" :disabled="fileDraft.disk.kind !== 'text' || !fileDraft.disk.saveRevision || fileDraft.saving" @click="rebaseDraft">{{ t('已合并，更新基准') }}</BButton><BButton size="sm" :disabled="fileDraft.saving" @click="askDiscard(true)">{{ t('采用磁盘版本') }}</BButton></div></section>
          <p v-if="range" class="muted">{{ t('已选择第') }} {{ range[0] }}{{ range[0] === range[1] ? '' : `–${range[1]}` }} {{ t('行') }} <BButton variant="ghost" size="sm" @click="rangeReset">{{ t('清除选择') }}</BButton></p>
          </div>
        </div></template>
        <template #secondary>
          <FileExplorer
            ref="explorer"
            :workspace-id="session?.id"
            :cwd="session?.cwd"
            :folder="folderName"
            :open="open && explorerOpen"
            :active-path="activePath"
            :hidden="hidden"
            :version="fileVersion"
            :can-mutate="canMutateFiles"
            :can-reference="canReferenceFiles"
            :has-dirty-path="hasDirtyUnder"
            :has-saving-path="hasSavingUnder"
            @file="activateFile"
            @open-match="openSearchMatch"
            @reference="referenceExplorerEntry"
            @renamed="onEntryRenamed"
            @deleted="onEntryDeleted"
          />
        </template>
      </BSplitView>
    </div>
    <template #footer><BButton :disabled="!active || loading || busy || dirty || !!fileDraft?.saving || !!session?.archived" @click="reference">{{ range && active?.kind === 'text' ? t('引用选中代码') : t('引用文件路径') }}</BButton></template>
  </component>
  <BAlertDialog v-model:open="discardOpen" :title="t('放弃未保存的修改？')" :description="discardTarget?.path ?? ''" :confirm-label="t('放弃修改')" :cancel-label="t('继续编辑')" danger @confirm="confirmDiscard" @cancel="discardTarget = null" />
</template>
