<script lang="ts">
import { ref as moduleRef } from 'vue'

interface ExplorerClipboard {
  workspaceId: string
  path: string
  kind: 'file' | 'directory'
  mode: 'copy' | 'cut'
}

const explorerClipboard = moduleRef<ExplorerClipboard | null>(null)
</script>
<script setup lang="ts">
import { t } from '../i18n'
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, shallowReactive, shallowRef, watch } from 'vue'
import { BAlertDialog, BButton, BMenu, BSpinner, BTreeView, type MenuEntry, type TreeNode, BScrollArea } from '@buddy-ui/vue'
import {
  CaseSensitive,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  ClipboardCopy,
  ClipboardPaste,
  Copy,
  Ellipsis,
  FilePlus,
  FileText,
  FolderClosed,
  FolderOpen,
  FolderPlus,
  Link,
  List,
  ListTree,
  Pencil,
  RefreshCw,
  Regex,
  Scissors,
  Search,
  Trash2,
  WholeWord,
  X,
} from '@lucide/vue'
import type { FileEntry, FileSearch, TextSearchFileResult, TextSearchMatch, TextSearchOptions, TextSearchResult } from '../../../shared/files'
import { useAppMessage } from '../message'
import FileEntryIcon from './FileEntryIcon.vue'
import FileNameEditor from './FileNameEditor.vue'

type EntryKind = 'root' | FileEntry['kind']

const props = withDefaults(defineProps<{
  workspaceId?: string | undefined
  cwd?: string | undefined
  folder: string
  activePath: string
  open: boolean
  hidden: boolean
  version: number
  canMutate?: boolean
  canReference?: boolean
  hasDirtyPath?: (path: string, isDirectory: boolean) => boolean
  hasSavingPath?: (path: string, isDirectory: boolean) => boolean
}>(), {
  canMutate: false,
  canReference: false,
})

const emit = defineEmits<{
  file: [path: string, focusEditor?: boolean]
  openMatch: [payload: { path: string; line: number; column: number; endColumn: number }]
  reference: [path: string, kind: 'file' | 'directory']
  renamed: [from: string, to: string, kind: FileEntry['kind']]
  deleted: [path: string, kind: FileEntry['kind']]
}>()

const message = useAppMessage()
const root = '/' // API paths are relative, so a real entry cannot collide with the root.
const creatingId = '/__kona_file_creating__'
const listings = shallowReactive(new Map<string, FileEntry[]>())
const requests = new Map<string, Promise<void>>()
const expanded = ref<string[]>([root]), selected = ref<string[]>([]), loading = ref<string[]>([])
const revision = ref(0)
const creating = ref<{ parent: string; kind: 'file' | 'directory' } | null>(null)
const creatingDraft = ref('')
const renaming = ref('')
const deleteTarget = ref<{ path: string; name: string; kind: FileEntry['kind'] } | null>(null)
const deleteOpen = ref(false)

const entries = computed(() => new Map([...listings.values()].flat().map(entry => [entry.path, entry])))

function entryKind(path: string): EntryKind {
  if (path === root) return 'root'
  return entries.value.get(path)?.kind ?? 'file'
}

function parentDirOf(path: string): string {
  if (path === root) return root
  const slash = path.lastIndexOf('/')
  return slash > 0 ? path.slice(0, slash) : root
}

function entryNameOf(path: string): string {
  if (path === root) return props.folder
  return path.split('/').at(-1) ?? path
}

const tree = computed<TreeNode[]>(() => {
  const pendingCreate = creating.value
  function node(id: string, label: string): TreeNode {
    const kind = id === root ? 'directory' : entries.value.get(id)?.kind
    const children = listings.get(id)
    const childNodes = children ? children.map(entry => node(entry.path, entry.name)) : undefined
    const withCreate = pendingCreate && pendingCreate.parent === id
      ? [{ id: creatingId, label: '', hasChildren: false }, ...(childNodes ?? [])]
      : childNodes
    return {
      id,
      label,
      disabled: kind === 'other' || kind === 'symlink',
      hasChildren: kind === 'directory' && (!withCreate || withCreate.length > 0),
      ...(withCreate ? { children: withCreate } : {}),
    }
  }
  return [node(root, props.folder)]
})

const visiblePaths = computed(() => {
  const paths: string[] = [], open = new Set(expanded.value)
  function visit(item: TreeNode) {
    paths.push(item.id)
    if (open.has(item.id)) item.children?.forEach(visit)
  }
  tree.value.forEach(visit)
  return paths
})

const treeView = ref<InstanceType<typeof BTreeView>>(), viewport = ref<HTMLElement>(), height = ref(240)
const searchInput = ref<HTMLInputElement>(), resultList = ref<InstanceType<typeof BScrollArea>>()
let observer: ResizeObserver | undefined, navigation = 0
onMounted(() => {
  observer = new ResizeObserver(([item]) => { if (item && item.contentRect.height > 0) height.value = Math.floor(item.contentRect.height) })
  if (viewport.value) observer.observe(viewport.value)
})
function failure(cause: unknown) { return cause instanceof Error ? cause.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : t('无法读取项目文件。') }

function load(path: string, force = false) {
  const id = props.workspaceId, scope = revision.value
  if (!id || (!force && listings.has(path))) return
  const pending = requests.get(path)
  if (pending && !force) return pending
  if (!loading.value.includes(path)) loading.value.push(path)
  const job = (async () => {
    if (!window.desktop) throw new Error(t('请在桌面应用中查看文件。'))
    const result = await window.desktop.listFiles(id, path === root ? '' : path, props.hidden)
    if (scope !== revision.value) return
    const existingSize = listings.get(path)?.length ?? 0
    if (entries.value.size - existingSize + result.entries.length > 6000) throw new Error(t('已加载目录较多，请刷新后展开所需目录。'))
    listings.set(path, result.entries)
    if (result.truncated) message.info(t('目录 {0} 仅显示前 1000 项。', { 0: path }), { id: 'file-explorer:notice', duration: 3500 })
  })().catch(cause => { if (scope === revision.value) message.error(failure(cause), { id: 'file-explorer:error', duration: 4500, closable: true }) }).finally(() => {
    if (scope === revision.value) {
      if (requests.get(path) === job) requests.delete(path)
      loading.value = loading.value.filter(item => item !== path)
    }
  })
  requests.set(path, job)
  return job
}

const query = ref('')
const rawQuery = computed(() => query.value)
const term = computed(() => query.value.trim())
const normalizedFileQuery = computed(() => term.value.replace(/^[?？]+/, '').trim())
const caseSensitive = ref(false)
const wholeWord = ref(false)
const regex = ref(false)
const showFilters = ref(false)
const include = ref('')
const exclude = ref('')
const showAllFileMatches = ref(false)
const searchFocused = ref(false)
const searchTreeMode = ref(true)
const showSearchBar = computed(() => Boolean(term.value || searchFocused.value || showFilters.value || caseSensitive.value || wholeWord.value || regex.value || include.value.trim() || exclude.value.trim()))
const collapsedNodes = reactive(new Set<string>())
const searchTrigger = ref(0)

const fileResult = ref<FileSearch>({ paths: [], truncated: false })
const textResult = ref<TextSearchResult | null>(null)
const searchingFiles = ref(false)
const searchingText = ref(false)
const searchError = ref('')

const textSearchOptions = computed<TextSearchOptions>(() => ({
  ...(caseSensitive.value ? { caseSensitive: true } : {}),
  ...(wholeWord.value ? { wholeWord: true } : {}),
  ...(regex.value ? { regex: true } : {}),
  ...(include.value.trim() ? { include: include.value.trim() } : {}),
  ...(exclude.value.trim() ? { exclude: exclude.value.trim() } : {}),
}))

watch(
  [rawQuery, caseSensitive, wholeWord, regex, include, exclude, () => props.workspaceId, () => props.open, revision, searchTrigger],
  ([q, , , , , , id, open], _, cleanup) => {
    const trimmed = q.trim()
    const fileTerm = normalizedFileQuery.value
    showAllFileMatches.value = false
    searchError.value = ''
    if (!trimmed || !id || !open) {
      fileResult.value = { paths: [], truncated: false }
      textResult.value = null
      searchingFiles.value = false
      searchingText.value = false
      return
    }
    let current = true
    searchingFiles.value = Boolean(fileTerm && !regex.value && !wholeWord.value && !include.value.trim() && !exclude.value.trim())
    searchingText.value = Boolean(window.desktop?.searchText)
    const timer = setTimeout(() => {
      if (searchingFiles.value && window.desktop?.searchFiles) {
        void window.desktop.searchFiles(id, fileTerm).then(
          found => { if (current) fileResult.value = found },
          () => { if (current) fileResult.value = { paths: [], truncated: false } },
        ).finally(() => { if (current) searchingFiles.value = false })
      } else {
        fileResult.value = { paths: [], truncated: false }
        searchingFiles.value = false
      }
      if (window.desktop?.searchText) {
        void window.desktop.searchText(id, q, textSearchOptions.value).then(
          found => {
            if (!current) return
            textResult.value = found
            collapsedNodes.clear()
          },
          cause => {
            if (!current) return
            textResult.value = null
            searchError.value = failure(cause)
          },
        ).finally(() => { if (current) searchingText.value = false })
      } else {
        searchingText.value = false
      }
    }, 180)
    cleanup(() => { current = false; clearTimeout(timer) })
  },
)

const fileMatches = computed(() => {
  const needle = normalizedFileQuery.value
  if (!needle || regex.value || wholeWord.value || include.value.trim() || exclude.value.trim()) return []
  const lower = needle.toLocaleLowerCase()
  const seen = new Set<string>()
  const list: string[] = []
  for (const path of fileResult.value.paths) {
    if (caseSensitive.value && !path.includes(needle)) continue
    if (!seen.has(path)) { seen.add(path); list.push(path) }
  }
  for (const path of visiblePaths.value) {
    const entry = entries.value.get(path)
    if (entry?.kind !== 'directory' && entry?.kind !== 'file') continue
    const hit = caseSensitive.value ? path.includes(needle) : path.toLocaleLowerCase().includes(lower)
    if (hit && !seen.has(path)) { seen.add(path); list.push(path) }
  }
  return list
})
const displayedFileMatches = computed(() => showAllFileMatches.value ? fileMatches.value : fileMatches.value.slice(0, 6))
const contentFiles = computed(() => textResult.value?.files ?? [])
const searching = computed(() => searchingFiles.value || searchingText.value)

interface SearchTreeFolder {
  kind: 'folder'
  id: string
  name: string
  path: string
  count: number
  children: SearchTreeNode[]
}
interface SearchTreeFile {
  kind: 'file'
  id: string
  file: TextSearchFileResult
  name: string
  dir: string
}
type SearchTreeNode = SearchTreeFolder | SearchTreeFile

interface ContentRow {
  key: string
  depth: number
  kind: 'folder' | 'file' | 'match'
  id: string
  folder?: SearchTreeFolder
  fileNode?: SearchTreeFile
  match?: TextSearchMatch
}

function buildContentTree(files: readonly TextSearchFileResult[]): SearchTreeNode[] {
  interface MutableFolder {
    name: string
    path: string
    folders: Map<string, MutableFolder>
    files: TextSearchFileResult[]
  }
  const rootDir: MutableFolder = { name: '', path: '', folders: new Map(), files: [] }
  for (const file of files) {
    const parts = file.path.split('/')
    let node = rootDir
    for (let i = 0; i < parts.length - 1; i++) {
      const seg = parts[i]!
      const path = node.path ? `${node.path}/${seg}` : seg
      let child = node.folders.get(seg)
      if (!child) {
        child = { name: seg, path, folders: new Map(), files: [] }
        node.folders.set(seg, child)
      }
      node = child
    }
    node.files.push(file)
  }

  function compact(folder: MutableFolder): SearchTreeFolder {
    let curr = folder
    let label = curr.name
    while (curr.files.length === 0 && curr.folders.size === 1) {
      const [only] = curr.folders.values()
      if (!only) break
      label = label ? `${label} / ${only.name}` : only.name
      curr = only
    }
    const childFolders = [...curr.folders.values()]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map(compact)
    const childFiles: SearchTreeFile[] = curr.files
      .slice()
      .sort((a, b) => a.path.localeCompare(b.path))
      .map(file => {
        const slash = file.path.lastIndexOf('/')
        return {
          kind: 'file',
          id: `file:${file.path}`,
          file,
          name: slash >= 0 ? file.path.slice(slash + 1) : file.path,
          dir: slash >= 0 ? file.path.slice(0, slash) : '',
        }
      })
    const count = childFolders.reduce((sum, item) => sum + item.count, 0) + childFiles.reduce((sum, item) => sum + item.file.totalMatches, 0)
    return { kind: 'folder', id: `dir:${curr.path}`, name: label, path: curr.path, count, children: [...childFolders, ...childFiles] }
  }

  const topFolders = [...rootDir.folders.values()].sort((a, b) => a.name.localeCompare(b.name)).map(compact)
  const topFiles: SearchTreeFile[] = rootDir.files.map(file => ({
    kind: 'file',
    id: `file:${file.path}`,
    file,
    name: file.path,
    dir: '',
  }))
  return [...topFolders, ...topFiles]
}

const contentTreeNodes = computed<SearchTreeNode[]>(() => buildContentTree(contentFiles.value))
const contentFlatFiles = computed<SearchTreeFile[]>(() => contentFiles.value.map(file => {
  const slash = file.path.lastIndexOf('/')
  return {
    kind: 'file',
    id: `file:${file.path}`,
    file,
    name: slash >= 0 ? file.path.slice(slash + 1) : file.path,
    dir: slash >= 0 ? file.path.slice(0, slash) : '',
  }
}))

const contentRows = computed<ContentRow[]>(() => {
  const rows: ContentRow[] = []
  if (!searchTreeMode.value) {
    for (const fileNode of contentFlatFiles.value) {
      rows.push({ key: fileNode.id, depth: 0, kind: 'file', id: fileNode.id, fileNode })
      if (!collapsedNodes.has(fileNode.id)) {
        for (const match of fileNode.file.matches) {
          rows.push({ key: `${fileNode.id}:${match.line}:${match.column}`, depth: 1, kind: 'match', id: fileNode.id, fileNode, match })
        }
      }
    }
    return rows
  }
  function walk(nodes: readonly SearchTreeNode[], depth: number) {
    for (const node of nodes) {
      if (node.kind === 'folder') {
        rows.push({ key: node.id, depth, kind: 'folder', id: node.id, folder: node })
        if (!collapsedNodes.has(node.id)) walk(node.children, depth + 1)
      } else {
        rows.push({ key: node.id, depth, kind: 'file', id: node.id, fileNode: node })
        if (!collapsedNodes.has(node.id)) {
          for (const match of node.file.matches) {
            rows.push({ key: `${node.id}:${match.line}:${match.column}`, depth: depth + 1, kind: 'match', id: node.id, fileNode: node, match })
          }
        }
      }
    }
  }
  walk(contentTreeNodes.value, 0)
  return rows
})

const collapsibleNodeIds = computed(() => {
  const ids: string[] = []
  if (!searchTreeMode.value) {
    for (const file of contentFlatFiles.value) ids.push(file.id)
    return ids
  }
  function collect(nodes: readonly SearchTreeNode[]) {
    for (const node of nodes) {
      ids.push(node.id)
      if (node.kind === 'folder') collect(node.children)
    }
  }
  collect(contentTreeNodes.value)
  return ids
})
const allContentCollapsed = computed(() => collapsibleNodeIds.value.length > 0 && collapsibleNodeIds.value.every(id => collapsedNodes.has(id)))

const searchSummary = computed(() => {
  if (searching.value && !fileMatches.value.length && !contentFiles.value.length) return t('搜索中…')
  const fileCount = fileMatches.value.length
  const contentFilesCount = textResult.value?.totalFiles ?? 0
  const contentHits = textResult.value?.totalMatches ?? 0
  const filePlus = fileResult.value.truncated ? '+' : ''
  const hitPlus = textResult.value?.truncated ? '+' : ''
  if (fileCount && contentHits) return t('文件 {0}{1} · 内容 {2}{3} 处', { 0: fileCount, 1: filePlus, 2: contentHits, 3: hitPlus })
  if (contentHits) return t('{0} 个文件 · {1}{2} 处', { 0: contentFilesCount, 1: contentHits, 2: hitPlus })
  if (fileCount) return t('{0}{1} 个文件', { 0: fileCount, 1: filePlus })
  return ''
})

function toggleSearchNode(id: string) {
  if (collapsedNodes.has(id)) collapsedNodes.delete(id)
  else collapsedNodes.add(id)
}
function toggleAllContentCollapsed() {
  if (allContentCollapsed.value) collapsedNodes.clear()
  else for (const id of collapsibleNodeIds.value) collapsedNodes.add(id)
}
function displaySnippet(match: TextSearchMatch) {
  const { text, matchStart, matchEnd } = match
  const before = text.slice(0, matchStart)
  const hit = text.slice(matchStart, matchEnd)
  const after = text.slice(matchEnd)
  const maxBefore = 14
  const trimmedBefore = before.length > maxBefore ? `…${before.slice(before.length - maxBefore)}` : before
  return { before: trimmedBefore, hit, after }
}
function clearSearch() {
  query.value = ''
  fileResult.value = { paths: [], truncated: false }
  textResult.value = null
  searchError.value = ''
  collapsedNodes.clear()
  void nextTick(() => searchInput.value?.focus())
}
function rerunSearch() {
  if (!term.value) return
  searchTrigger.value++
}
function submitSearch() {
  const firstContent = contentFiles.value[0]
  if (fileMatches.value[0]) {
    choose(fileMatches.value[0])
    return
  }
  if (firstContent?.matches[0]) {
    const m = firstContent.matches[0]
    emit('openMatch', { path: firstContent.path, line: m.line, column: m.column, endColumn: m.endColumn })
    return
  }
  rerunSearch()
}
function focusSearch(initialQuery?: string) {
  if (initialQuery) query.value = initialQuery
  void nextTick(() => {
    searchInput.value?.focus()
    searchInput.value?.select()
  })
}

async function reveal(path: string, folder = false) {
  const ticket = ++navigation
  const parts = path === root ? [] : path.split('/')
  const folders = [root, ...parts.slice(0, folder ? parts.length : -1).map((_, i) => parts.slice(0, i + 1).join('/'))]
  for (const dir of folders) {
    if (dir !== root && entries.value.get(dir)?.kind !== 'directory') return
    await load(dir)
    if (ticket !== navigation || !props.open) return
    if (!expanded.value.includes(dir)) expanded.value.push(dir)
  }
  selected.value = path === root || entries.value.has(path) ? [path] : []
  await nextTick()
  const index = visiblePaths.value.indexOf(path)
  if (ticket === navigation && index >= 0 && !term.value) {
    treeView.value?.scrollToIndex(index)
    if (folder) {
      await nextTick()
      if (ticket === navigation) viewport.value?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus({ preventScroll: true })
    }
  }
}
function showFolder(path: string) { query.value = ''; return reveal(path, true) }

function choose(path?: string, focusEditor = false) {
  if (!path || path === creatingId) return
  const filtered = !!term.value
  query.value = ''
  if (path === root || entries.value.get(path)?.kind === 'directory') {
    if (filtered) { void showFolder(path); return }
    navigation++; selected.value = [path]
    if (expanded.value.includes(path)) expanded.value = expanded.value.filter(id => id !== path)
    else { expanded.value.push(path); void load(path) }
  } else {
    selected.value = [path]
    if (filtered && props.activePath === path) void reveal(path)
    emit('file', path, focusEditor || filtered)
  }
}

function refresh() {
  creating.value = null; creatingDraft.value = ''; renaming.value = ''
  revision.value++; navigation++; requests.clear(); listings.clear()
  expanded.value = [root]; selected.value = []; loading.value = []
  if (props.open) { if (props.activePath) void reveal(props.activePath); else void load(root) }
}

async function reloadDirectory(dir: string) {
  const expandedChildren = expanded.value.filter(path => path !== dir && (dir === root ? path !== root : path.startsWith(`${dir}/`)))
  await load(dir, true)
  const knownDirs = new Set([...entries.value.values()].filter(item => item.kind === 'directory').map(item => item.path))
  for (const child of expandedChildren) {
    if (child.startsWith(`${dir}/`) && !knownDirs.has(child) && !entries.value.has(child)) {
      listings.delete(child)
    } else if (listings.has(child)) {
      await load(child, true)
    }
  }
}

watch([() => props.workspaceId, () => props.hidden, () => props.version], ([id], previous) => {
  if (id !== previous[0]) query.value = ''
  refresh()
}, { immediate: true })
watch([() => props.open, () => props.activePath], ([open, path]) => {
  if (!open) { navigation++; creating.value = null; renaming.value = ''; return }
  if (path) void reveal(path)
  else { selected.value = []; void load(root) }
})
function focusTree() { viewport.value?.querySelector<HTMLElement>('[role="treeitem"][tabindex="0"]')?.focus() }

function joinWorkspacePath(cwd: string, relative: string) {
  if (!relative || relative === root) return cwd
  const sep = cwd.includes('\\') && !cwd.includes('/') ? '\\' : '/'
  const base = cwd.replace(/[\\/]+$/, '')
  const tail = relative.replace(/^[\\/]+/, '').split('/').join(sep)
  return base ? `${base}${sep}${tail}` : tail
}

// Shared context menu for tree rows, search rows, and empty tree area.
const menuTrigger = ref<HTMLButtonElement>()
const context = shallowRef<{ path: string; kind: EntryKind; anchor: HTMLElement | null; x: number; y: number }>()
const menuSide = computed(() => context.value && context.value.x + 200 > window.innerWidth ? 'bottom' : 'right')
let afterMenuClose: (() => void) | null = null

function rowFromTarget(target: EventTarget | null): { path: string; kind: EntryKind; anchor: HTMLElement } | null {
  if (!(target instanceof Element)) return null
  const treeItem = target.closest<HTMLElement>('.au-tree-item')
  if (treeItem) {
    const marker = treeItem.querySelector<HTMLElement>('[data-file-path]')
    const path = marker?.dataset.filePath
    if (!path || path === creatingId) return null
    return { path, kind: (marker.dataset.fileKind as EntryKind | undefined) ?? entryKind(path), anchor: treeItem }
  }
  const searchItem = target.closest<HTMLElement>('[data-file-path]')
  if (searchItem?.dataset.filePath) {
    const path = searchItem.dataset.filePath
    return { path, kind: (searchItem.dataset.fileKind as EntryKind | undefined) ?? entryKind(path), anchor: searchItem }
  }
  return null
}

function openContextMenu(event: MouseEvent | KeyboardEvent) {
  if (!props.workspaceId) return
  if (creating.value || renaming.value) return
  let row = rowFromTarget(event.target)
  if (!row) {
    if (event instanceof MouseEvent && event.target instanceof Element && event.target.closest('.file-tree-viewport')) {
      row = { path: root, kind: 'root', anchor: viewport.value ?? (event.currentTarget as HTMLElement) }
    } else {
      return
    }
  }
  event.preventDefault()
  event.stopPropagation()
  const rect = row.anchor.getBoundingClientRect()
  const pointer = event instanceof MouseEvent && (event.clientX || event.clientY)
  const x = pointer ? event.clientX : rect.left + 18
  const y = pointer ? event.clientY : rect.bottom
  context.value = { ...row, x, y }
  void nextTick(() => menuTrigger.value?.click())
}

function closeContextMenu(event: Event) {
  event.preventDefault()
  const current = context.value
  const deferred = afterMenuClose
  afterMenuClose = null
  context.value = undefined
  if (deferred) {
    deferred()
  } else if (document.activeElement === document.body || document.activeElement === menuTrigger.value) {
    current?.anchor?.focus({ preventScroll: true })
  }
}

const isMac = computed(() => !!window.desktop?.isMac)
const revealLabel = computed(() => isMac.value ? t('在 Finder 中显示') : t('在文件管理器中显示'))
const revealRootLabel = computed(() => isMac.value ? t('在 Finder 中打开') : t('在文件管理器中打开'))
const canPaste = computed(() => Boolean(props.canMutate && props.workspaceId && explorerClipboard.value && explorerClipboard.value.workspaceId === props.workspaceId))
const cutPath = computed(() => explorerClipboard.value?.mode === 'cut' && explorerClipboard.value.workspaceId === props.workspaceId ? explorerClipboard.value.path : '')
const pasting = ref(false)
let lastClipboardEvent: { action: 'copy' | 'cut' | 'paste'; time: number } = { action: 'copy', time: 0 }

const menuIcons: Record<string, typeof Copy> = {
  open: FileText,
  'toggle-expand': FolderOpen,
  'new-file': FilePlus,
  'new-folder': FolderPlus,
  'refresh-dir': RefreshCw,
  'refresh-all': RefreshCw,
  'collapse-all': ChevronsDownUp,
  cut: Scissors,
  copy: Copy,
  paste: ClipboardPaste,
  rename: Pencil,
  'copy-path': Copy,
  'copy-abs-path': ClipboardCopy,
  'reveal-os': FolderOpen,
  reference: Link,
  delete: Trash2,
}

const contextItems = computed<MenuEntry[]>(() => {
  const target = context.value
  if (!target) return []
  const canReveal = !!window.desktop?.revealWorkspacePath
  const canTrash = props.canMutate && !!window.desktop?.trashWorkspaceEntry
  const mod = isMac.value ? '⌘' : 'Ctrl+'
  const cutShortcut = `${mod}X`
  const copyShortcut = `${mod}C`
  const pasteShortcut = `${mod}V`
  const copyAbsShortcut = isMac.value ? '⌥⌘C' : 'Shift+Alt+C'
  const copyRelShortcut = isMac.value ? '⇧⌥⌘C' : 'Ctrl+Shift+Alt+C'
  const deleteShortcut = isMac.value ? '⌘⌫' : 'Del'
  const items: MenuEntry[] = []

  if (target.kind === 'root') {
    items.push(
      { id: 'new-file', label: t('新建文件…'), disabled: !props.canMutate },
      { id: 'new-folder', label: t('新建文件夹…'), disabled: !props.canMutate },
      { id: 'paste', label: t('粘贴'), shortcut: pasteShortcut, separatorBefore: true, disabled: !canPaste.value || pasting.value },
      { id: 'refresh-all', label: t('刷新目录'), separatorBefore: true },
      { id: 'collapse-all', label: t('全部折叠'), disabled: expanded.value.length <= 1 },
      { id: 'copy-abs-path', label: t('复制绝对路径'), shortcut: copyAbsShortcut, separatorBefore: true, disabled: !props.cwd },
    )
    if (canReveal) items.push({ id: 'reveal-os', label: revealRootLabel.value })
    return items
  }

  if (target.kind === 'symlink' || target.kind === 'other') {
    items.push(
      { id: 'copy-abs-path', label: t('复制绝对路径'), shortcut: copyAbsShortcut, disabled: !props.cwd },
      { id: 'copy-path', label: t('复制相对路径'), shortcut: copyRelShortcut },
    )
    if (canReveal) items.push({ id: 'reveal-os', label: revealLabel.value })
    return items
  }

  if (target.kind === 'directory') {
    const isExpanded = expanded.value.includes(target.path)
    items.push(
      { id: 'toggle-expand', label: isExpanded ? t('折叠') : t('展开') },
      { id: 'new-file', label: t('新建文件…'), separatorBefore: true, disabled: !props.canMutate },
      { id: 'new-folder', label: t('新建文件夹…'), disabled: !props.canMutate },
      { id: 'refresh-dir', label: t('刷新') },
      { id: 'cut', label: t('剪切'), shortcut: cutShortcut, separatorBefore: true, disabled: !props.canMutate },
      { id: 'copy', label: t('复制'), shortcut: copyShortcut },
      { id: 'paste', label: t('粘贴'), shortcut: pasteShortcut, disabled: !canPaste.value || pasting.value },
      { id: 'copy-abs-path', label: t('复制绝对路径'), shortcut: copyAbsShortcut, separatorBefore: true, disabled: !props.cwd },
      { id: 'copy-path', label: t('复制相对路径'), shortcut: copyRelShortcut },
      { id: 'rename', label: t('重命名'), shortcut: 'F2', separatorBefore: true, disabled: !props.canMutate },
    )
    if (canReveal) items.push({ id: 'reveal-os', label: revealLabel.value })
    if (props.canReference) items.push({ id: 'reference', label: t('引用路径到会话'), separatorBefore: true })
    items.push({ id: 'delete', label: t('移至废纸篓'), shortcut: deleteShortcut, separatorBefore: true, danger: true, disabled: !canTrash })
    return items
  }

  // Regular file
  items.push(
    { id: 'open', label: t('打开') },
    { id: 'new-file', label: t('新建文件…'), separatorBefore: true, disabled: !props.canMutate },
    { id: 'new-folder', label: t('新建文件夹…'), disabled: !props.canMutate },
    { id: 'cut', label: t('剪切'), shortcut: cutShortcut, separatorBefore: true, disabled: !props.canMutate },
    { id: 'copy', label: t('复制'), shortcut: copyShortcut },
    { id: 'paste', label: t('粘贴'), shortcut: pasteShortcut, disabled: !canPaste.value || pasting.value },
    { id: 'copy-abs-path', label: t('复制绝对路径'), shortcut: copyAbsShortcut, separatorBefore: true, disabled: !props.cwd },
    { id: 'copy-path', label: t('复制相对路径'), shortcut: copyRelShortcut },
    { id: 'rename', label: t('重命名'), shortcut: 'F2', separatorBefore: true, disabled: !props.canMutate },
  )
  if (canReveal) items.push({ id: 'reveal-os', label: revealLabel.value })
  if (props.canReference) items.push({ id: 'reference', label: t('引用文件路径到会话'), separatorBefore: true })
  items.push({ id: 'delete', label: t('移至废纸篓'), shortcut: deleteShortcut, separatorBefore: true, danger: true, disabled: !canTrash })
  return items
})

async function beginCreate(parent: string, kind: 'file' | 'directory') {
  if (!props.workspaceId || !props.canMutate) return
  renaming.value = ''
  query.value = ''
  if (parent !== root) await reveal(parent, true)
  else {
    await load(root)
    if (!expanded.value.includes(root)) expanded.value = [root, ...expanded.value]
  }
  creatingDraft.value = ''
  creating.value = { parent, kind }
  await nextTick()
  const index = visiblePaths.value.indexOf(creatingId)
  if (index >= 0) treeView.value?.scrollToIndex(index, 'center')
}

async function finishCreate(name?: string) {
  const pending = creating.value
  creating.value = null
  creatingDraft.value = ''
  if (!pending || !name || !props.workspaceId) return
  const parentApiPath = pending.parent === root ? '' : pending.parent
  try {
    const created = await window.desktop!.createWorkspaceEntry(props.workspaceId, parentApiPath, name, pending.kind)
    await reloadDirectory(pending.parent)
    selected.value = [created.path]
    if (created.kind === 'file') {
      emit('file', created.path, true)
    } else if (created.kind === 'directory') {
      if (!expanded.value.includes(created.path)) expanded.value = [...expanded.value, created.path]
      listings.set(created.path, [])
    }
    await nextTick()
    const index = visiblePaths.value.indexOf(created.path)
    if (index >= 0) treeView.value?.scrollToIndex(index)
  } catch (cause) {
    message.error(failure(cause), { id: 'file-explorer:error', duration: 4500, closable: true })
  }
}

async function beginRename(path: string, kind: EntryKind) {
  if (!props.workspaceId || !props.canMutate || path === root || kind === 'symlink' || kind === 'other') return
  if (props.hasDirtyPath?.(path, kind === 'directory')) {
    message.error(t('请先保存或放弃该文件或目录中未保存的修改，再重命名。'), { id: 'file-explorer:error', duration: 4500, closable: true })
    return
  }
  creating.value = null
  if (term.value) {
    query.value = ''
    await reveal(path, kind === 'directory')
  }
  const index = visiblePaths.value.indexOf(path)
  if (index >= 0) {
    treeView.value?.scrollToIndex(index, 'center')
    await nextTick()
  }
  renaming.value = path
}

async function finishRename(path: string, newName?: string) {
  renaming.value = ''
  if (!newName || !props.workspaceId) return
  const oldName = entryNameOf(path)
  if (newName === oldName) return
  const parent = parentDirOf(path)
  try {
    const renamed = await window.desktop!.renameWorkspaceEntry(props.workspaceId, path, newName)
    if (renamed.kind === 'directory') {
      const oldPrefix = `${path}/`
      const newPrefix = `${renamed.path}/`
      expanded.value = expanded.value.map(item =>
        item === path ? renamed.path : item.startsWith(oldPrefix) ? `${newPrefix}${item.slice(oldPrefix.length)}` : item,
      )
      for (const key of [...listings.keys()]) {
        if (key === path || key.startsWith(oldPrefix)) listings.delete(key)
      }
    }
    await reloadDirectory(parent)
    selected.value = [renamed.path]
    if (explorerClipboard.value && explorerClipboard.value.workspaceId === props.workspaceId) {
      const clip = explorerClipboard.value
      if (clip.path === path) explorerClipboard.value = { ...clip, path: renamed.path }
      else if (renamed.kind === 'directory' && clip.path.startsWith(`${path}/`)) {
        explorerClipboard.value = { ...clip, path: `${renamed.path}${clip.path.slice(path.length)}` }
      }
    }
    emit('renamed', path, renamed.path, renamed.kind)
  } catch (cause) {
    message.error(failure(cause), { id: 'file-explorer:error', duration: 4500, closable: true })
  }
}

function askDelete(path: string, kind: FileEntry['kind']) {
  if (!props.workspaceId || !props.canMutate || path === root) return
  if (props.hasSavingPath?.(path, kind === 'directory')) {
    message.error(t('文件正在保存，请稍后再试。'), { id: 'file-explorer:error', duration: 4500, closable: true })
    return
  }
  deleteTarget.value = { path, name: entryNameOf(path), kind }
  deleteOpen.value = true
}

const deleteDescription = computed(() => {
  const target = deleteTarget.value
  if (!target) return ''
  const parts = [target.path]
  if (target.kind === 'directory') parts.push(t('该文件夹及其中的所有内容将被移至废纸篓。'))
  if (props.hasDirtyPath?.(target.path, target.kind === 'directory')) parts.push(t('未保存的草稿将一并丢弃。'))
  return parts.join('\n')
})

async function confirmDelete() {
  const target = deleteTarget.value
  deleteTarget.value = null
  if (!target || !props.workspaceId || !window.desktop?.trashWorkspaceEntry) return
  const parent = parentDirOf(target.path)
  try {
    await window.desktop.trashWorkspaceEntry(props.workspaceId, target.path)
    if (target.kind === 'directory') {
      const prefix = `${target.path}/`
      expanded.value = expanded.value.filter(item => item !== target.path && !item.startsWith(prefix))
      for (const key of [...listings.keys()]) {
        if (key === target.path || key.startsWith(prefix)) listings.delete(key)
      }
    }
    selected.value = selected.value.filter(item => item !== target.path && !item.startsWith(`${target.path}/`))
    if (explorerClipboard.value && explorerClipboard.value.workspaceId === props.workspaceId
      && (explorerClipboard.value.path === target.path || explorerClipboard.value.path.startsWith(`${target.path}/`))) {
      explorerClipboard.value = null
    }
    await reloadDirectory(parent)
    emit('deleted', target.path, target.kind)
    message.success(t('已移至废纸篓'), { id: 'file-explorer:notice', duration: 1800 })
  } catch (cause) {
    message.error(failure(cause), { id: 'file-explorer:error', duration: 4500, closable: true })
  }
}

function stageClipboard(path: string, kind: EntryKind, mode: 'copy' | 'cut') {
  if (!props.workspaceId || (kind !== 'file' && kind !== 'directory')) return
  if (mode === 'cut') {
    if (!props.canMutate) return
    if (props.hasDirtyPath?.(path, kind === 'directory')) {
      message.error(t('请先保存或放弃该文件或目录中未保存的修改，再移动。'), { id: 'file-explorer:error', duration: 4500, closable: true })
      return
    }
  }
  explorerClipboard.value = { workspaceId: props.workspaceId, path, kind, mode }
  message.success(
    mode === 'cut' ? t('已剪切 {0}', { 0: entryNameOf(path) }) : t('已复制 {0}', { 0: entryNameOf(path) }),
    { id: 'file-explorer:notice', duration: 1600 },
  )
}

async function pasteInto(targetPath: string, targetKind: EntryKind) {
  const clip = explorerClipboard.value
  if (!clip || !props.workspaceId || !props.canMutate || clip.workspaceId !== props.workspaceId || pasting.value) return
  if (clip.mode === 'cut' && props.hasDirtyPath?.(clip.path, clip.kind === 'directory')) {
    message.error(t('请先保存或放弃该文件或目录中未保存的修改，再移动。'), { id: 'file-explorer:error', duration: 4500, closable: true })
    return
  }
  const targetParent = targetKind === 'root' || targetKind === 'directory' ? targetPath : parentDirOf(targetPath)
  const targetApiParent = targetParent === root ? '' : targetParent
  pasting.value = true
  try {
    if (clip.mode === 'copy') {
      const copied = await window.desktop!.copyWorkspaceEntry(props.workspaceId, clip.path, targetApiParent)
      if (term.value) query.value = ''
      if (targetParent !== root) {
        await reveal(targetParent, true)
      } else if (!expanded.value.includes(root)) {
        expanded.value = [root, ...expanded.value]
      }
      await reloadDirectory(targetParent)
      selected.value = [copied.path]
      await nextTick()
      const index = visiblePaths.value.indexOf(copied.path)
      if (index >= 0) {
        treeView.value?.scrollToIndex(index)
        await nextTick()
        viewport.value?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus({ preventScroll: true })
      }
    } else {
      const oldParent = parentDirOf(clip.path)
      const moved = await window.desktop!.moveWorkspaceEntry(props.workspaceId, clip.path, targetApiParent)
      explorerClipboard.value = null
      if (moved.path === clip.path) return
      if (moved.kind === 'directory') {
        const oldPrefix = `${clip.path}/`
        const newPrefix = `${moved.path}/`
        expanded.value = expanded.value.map(item =>
          item === clip.path ? moved.path : item.startsWith(oldPrefix) ? `${newPrefix}${item.slice(oldPrefix.length)}` : item,
        )
        for (const key of [...listings.keys()]) {
          if (key === clip.path || key.startsWith(oldPrefix)) listings.delete(key)
        }
      }
      if (term.value) query.value = ''
      if (targetParent !== root) {
        await reveal(targetParent, true)
      } else if (!expanded.value.includes(root)) {
        expanded.value = [root, ...expanded.value]
      }
      await reloadDirectory(targetParent)
      if (oldParent !== targetParent) await reloadDirectory(oldParent)
      selected.value = [moved.path]
      emit('renamed', clip.path, moved.path, moved.kind)
      await nextTick()
      const index = visiblePaths.value.indexOf(moved.path)
      if (index >= 0) {
        treeView.value?.scrollToIndex(index)
        await nextTick()
        viewport.value?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus({ preventScroll: true })
      }
    }
  } catch (cause) {
    message.error(failure(cause), { id: 'file-explorer:error', duration: 4500, closable: true })
  } finally {
    pasting.value = false
  }
}

async function copyText(text: string, label: string) {
  try {
    await navigator.clipboard.writeText(text)
    message.success(label, { id: 'file-explorer:notice', duration: 1800 })
  } catch {
    message.error(t('无法写入剪贴板'), { id: 'file-explorer:error', duration: 4000, closable: true })
  }
}

async function runContextAction(action: string) {
  const target = context.value
  if (!target) return
  if (action === 'open') {
    afterMenuClose = () => choose(target.path, true)
    return
  }
  if (action === 'toggle-expand') {
    if (expanded.value.includes(target.path)) {
      expanded.value = expanded.value.filter(id => id !== target.path)
    } else {
      expanded.value = [...expanded.value, target.path]
      void load(target.path)
    }
    return
  }
  if (action === 'new-file' || action === 'new-folder') {
    const parent = target.kind === 'root' || target.kind === 'directory' ? target.path : parentDirOf(target.path)
    const kind = action === 'new-folder' ? 'directory' : 'file'
    afterMenuClose = () => { void beginCreate(parent, kind) }
    return
  }
  if (action === 'refresh-dir') {
    void reloadDirectory(target.path)
    return
  }
  if (action === 'refresh-all') {
    refresh()
    return
  }
  if (action === 'collapse-all') {
    expanded.value = [root]
    return
  }
  if (action === 'cut' || action === 'copy') {
    stageClipboard(target.path, target.kind, action)
    return
  }
  if (action === 'paste') {
    void pasteInto(target.path, target.kind)
    return
  }
  if (action === 'rename') {
    afterMenuClose = () => { void beginRename(target.path, target.kind) }
    return
  }
  if (action === 'copy-path') {
    void copyText(target.path, t('已复制相对路径'))
    return
  }
  if (action === 'copy-abs-path' && props.cwd) {
    void copyText(joinWorkspacePath(props.cwd, target.path), t('已复制绝对路径'))
    return
  }
  if (action === 'reveal-os' && props.workspaceId && window.desktop?.revealWorkspacePath) {
    try {
      await window.desktop.revealWorkspacePath(props.workspaceId, target.path === root ? '' : target.path)
    } catch (cause) {
      message.error(failure(cause), { id: 'file-explorer:error', duration: 4500, closable: true })
    }
    return
  }
  if (action === 'reference' && (target.kind === 'file' || target.kind === 'directory')) {
    emit('reference', target.path, target.kind)
    return
  }
  if (action === 'delete' && target.kind !== 'root') {
    const { path, kind } = target
    afterMenuClose = () => askDelete(path, kind)
  }
}

function searchKeys(event: KeyboardEvent) {
  if (event.key === 'Escape' && term.value) { event.preventDefault(); event.stopPropagation(); clearSearch(); return }
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
  if (!term.value && event.key === 'ArrowDown' && event.target instanceof HTMLInputElement) { event.preventDefault(); focusTree(); return }
  const buttons = [...(resultList.value?.viewport?.querySelectorAll<HTMLElement>('button, [role="treeitem"]') ?? [])]
  if (!buttons.length) return
  event.preventDefault()
  const at = buttons.indexOf(document.activeElement as HTMLElement)
  buttons[Math.max(0, Math.min(buttons.length - 1, at + (event.key === 'ArrowDown' ? 1 : -1)))]?.focus()
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target.isContentEditable
}

function activeTreeEntry(target: EventTarget | null): { path: string; kind: EntryKind } | null {
  const fromTarget = rowFromTarget(target)
  if (fromTarget) return { path: fromTarget.path, kind: fromTarget.kind }
  const picked = selected.value[0]
  if (picked && picked !== creatingId) return { path: picked, kind: entryKind(picked) }
  return null
}

function triggerTreeClipboard(action: 'copy' | 'cut' | 'paste', target: EventTarget | null): boolean {
  if (creating.value || renaming.value || isEditableTarget(target)) return false
  if ((action === 'copy' || action === 'cut') && window.getSelection()?.toString()) return false
  const entry = activeTreeEntry(target)
  if (action === 'paste') {
    if (!canPaste.value) return false
    lastClipboardEvent = { action, time: performance.now() }
    void pasteInto(entry?.path ?? root, entry?.kind ?? 'root')
    return true
  }
  if (!entry || (entry.kind !== 'file' && entry.kind !== 'directory')) return false
  if (action === 'cut' && !props.canMutate) return false
  lastClipboardEvent = { action, time: performance.now() }
  stageClipboard(entry.path, entry.kind, action)
  return true
}

function onTreeClipboard(event: ClipboardEvent, action: 'copy' | 'cut' | 'paste') {
  const now = performance.now()
  if (lastClipboardEvent.action === action && now - lastClipboardEvent.time < 120) {
    event.preventDefault()
    return
  }
  if (triggerTreeClipboard(action, event.target)) {
    event.preventDefault()
    event.stopPropagation()
  }
}

function treeKey(event: KeyboardEvent) {
  if (event.isComposing || isEditableTarget(event.target)) return
  if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
    openContextMenu(event)
    return
  }
  if (event.key === 'Escape' && explorerClipboard.value?.workspaceId === props.workspaceId) {
    explorerClipboard.value = null
    return
  }
  const mod = isMac.value ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey
  const key = event.key.toLowerCase()
  if (mod && !event.altKey && !event.shiftKey) {
    if (key === 'c' || event.code === 'KeyC') {
      if (triggerTreeClipboard('copy', event.target)) { event.preventDefault(); event.stopPropagation() }
      return
    }
    if (key === 'x' || event.code === 'KeyX') {
      if (triggerTreeClipboard('cut', event.target)) { event.preventDefault(); event.stopPropagation() }
      return
    }
    if (key === 'v' || event.code === 'KeyV') {
      if (triggerTreeClipboard('paste', event.target)) { event.preventDefault(); event.stopPropagation() }
      return
    }
  }
  // Copy absolute / relative path shortcuts (VS Code parity: Opt+Cmd+C / Shift+Opt+Cmd+C on Mac, Shift+Alt+C / Ctrl+Shift+Alt+C on Win/Linux)
  if ((key === 'c' || event.code === 'KeyC') && event.altKey) {
    const entry = activeTreeEntry(event.target)
    if (entry) {
      if (isMac.value && event.metaKey && !event.ctrlKey && !event.shiftKey && props.cwd) {
        event.preventDefault(); event.stopPropagation()
        void copyText(joinWorkspacePath(props.cwd, entry.path), t('已复制绝对路径'))
        return
      }
      if (isMac.value && event.metaKey && !event.ctrlKey && event.shiftKey && entry.path !== root) {
        event.preventDefault(); event.stopPropagation()
        void copyText(entry.path, t('已复制相对路径'))
        return
      }
      if (!isMac.value && !event.metaKey && event.shiftKey && !event.ctrlKey && props.cwd) {
        event.preventDefault(); event.stopPropagation()
        void copyText(joinWorkspacePath(props.cwd, entry.path), t('已复制绝对路径'))
        return
      }
      if (!isMac.value && !event.metaKey && event.shiftKey && event.ctrlKey && entry.path !== root) {
        event.preventDefault(); event.stopPropagation()
        void copyText(entry.path, t('已复制相对路径'))
        return
      }
    }
  }
  if ((isMac.value && event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey && event.key === 'Backspace')
    || (!isMac.value && !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey && event.key === 'Delete')) {
    const entry = activeTreeEntry(event.target)
    if (entry && entry.kind !== 'root' && props.canMutate && window.desktop?.trashWorkspaceEntry) {
      event.preventDefault(); event.stopPropagation()
      askDelete(entry.path, entry.kind)
      return
    }
  }
  if (event.key === 'F2' && !event.metaKey && !event.ctrlKey && !event.altKey) {
    const entry = activeTreeEntry(event.target)
    if (entry && entry.kind !== 'root' && entry.kind !== 'symlink' && entry.kind !== 'other') {
      event.preventDefault()
      void beginRename(entry.path, entry.kind)
    }
  }
}

onUnmounted(() => { navigation++; revision.value++; observer?.disconnect() })
defineExpose({ refresh, showFolder, focusTree, focusSearch })
</script>
<template>
  <div class="file-tree" @keydown="searchKeys">
    <div
      class="file-name-search"
      @focusin="searchFocused = true"
      @focusout="event => { if (!(event.currentTarget as HTMLElement).contains(event.relatedTarget as Node | null)) searchFocused = false }"
    >
      <div class="file-search-box">
        <Search class="file-search-icon" aria-hidden="true" />
        <input
          ref="searchInput"
          v-model="query"
          type="text"
          class="file-search-input"
          :placeholder="t('搜索文件名或内容')"
          :aria-label="t('搜索文件名或文件内容')"
          spellcheck="false"
          autocomplete="off"
          :maxlength="512"
          @keydown.enter.prevent="submitSearch"
        />
        <button
          v-if="query"
          type="button"
          class="file-search-clear"
          :aria-label="t('清除搜索')"
          :title="t('清除搜索')"
          @click="clearSearch"
        >
          <X aria-hidden="true" />
        </button>
      </div>
      <div v-if="showSearchBar" class="file-search-controls">
        <div class="file-search-toggles" role="group" :aria-label="t('搜索选项')">
          <button
            type="button"
            class="workspace-search-flag"
            :data-active="caseSensitive || undefined"
            :aria-pressed="caseSensitive"
            :title="t('区分大小写')"
            :aria-label="t('区分大小写')"
            @click="caseSensitive = !caseSensitive"
          >
            <CaseSensitive aria-hidden="true" />
          </button>
          <button
            type="button"
            class="workspace-search-flag"
            :data-active="wholeWord || undefined"
            :aria-pressed="wholeWord"
            :title="t('全字匹配')"
            :aria-label="t('全字匹配')"
            @click="wholeWord = !wholeWord"
          >
            <WholeWord aria-hidden="true" />
          </button>
          <button
            type="button"
            class="workspace-search-flag"
            :data-active="regex || undefined"
            :aria-pressed="regex"
            :title="t('使用正则表达式')"
            :aria-label="t('使用正则表达式')"
            @click="regex = !regex"
          >
            <Regex aria-hidden="true" />
          </button>
        </div>
        <div class="file-search-meta-actions">
          <button
            v-if="term"
            type="button"
            class="workspace-search-flag"
            :title="t('刷新搜索结果')"
            :aria-label="t('刷新搜索结果')"
            :disabled="searching"
            @click="rerunSearch"
          >
            <RefreshCw aria-hidden="true" />
          </button>
          <button
            v-if="contentFiles.length"
            type="button"
            class="workspace-search-flag"
            :title="searchTreeMode ? t('以列表形式查看') : t('以树形形式查看')"
            :aria-label="searchTreeMode ? t('以列表形式查看') : t('以树形形式查看')"
            @click="searchTreeMode = !searchTreeMode"
          >
            <List v-if="searchTreeMode" aria-hidden="true" />
            <ListTree v-else aria-hidden="true" />
          </button>
          <button
            v-if="contentFiles.length"
            type="button"
            class="workspace-search-flag"
            :title="allContentCollapsed ? t('全部展开') : t('全部折叠')"
            :aria-label="allContentCollapsed ? t('全部展开') : t('全部折叠')"
            @click="toggleAllContentCollapsed"
          >
            <ChevronsUpDown v-if="allContentCollapsed" aria-hidden="true" />
            <ChevronsDownUp v-else aria-hidden="true" />
          </button>
          <button
            type="button"
            class="workspace-search-flag"
            :data-active="showFilters || Boolean(include.trim() || exclude.trim()) || undefined"
            :aria-expanded="showFilters"
            :title="t('包含/排除文件')"
            :aria-label="t('切换包含与排除文件')"
            @click="showFilters = !showFilters"
          >
            <Ellipsis aria-hidden="true" />
          </button>
        </div>
      </div>
      <div v-if="showFilters" class="file-search-filters">
        <input v-model="include" type="text" :placeholder="t('包含文件，如 src/**, *.ts')" :aria-label="t('包含的文件')" spellcheck="false" autocomplete="off" />
        <input v-model="exclude" type="text" :placeholder="t('排除文件，如 dist, *.test.ts')" :aria-label="t('排除的文件')" spellcheck="false" autocomplete="off" />
      </div>
      <div v-if="term && (searching || searchSummary)" class="file-search-summary">
        <BSpinner v-if="searching" size="sm" :label="t('正在搜索')" />
        <span>{{ searchSummary }}</span>
      </div>
    </div>
    <BScrollArea v-if="term" ref="resultList" orientation="vertical" class="file-search-list" :label="t('项目搜索结果')" @contextmenu="openContextMenu">
      <p v-if="searchError" role="alert" class="file-search-error">{{ searchError }}</p>
      <template v-if="fileMatches.length">
        <div v-if="contentFiles.length" class="file-search-section-label">{{ t('文件') }}</div>
        <BButton
          v-for="path in displayedFileMatches"
          :key="`file:${path}`"
          variant="ghost"
          size="sm"
          :aria-label="path"
          :title="path"
          :data-file-path="path"
          :data-file-kind="entries.get(path)?.kind ?? 'file'"
          :data-context-target="context?.path === path || undefined"
          @click="choose(path)"
        >
          <FileEntryIcon :path="path" :kind="entries.get(path)?.kind ?? 'file'" />
          <span>{{ path.split('/').at(-1) }}</span><small v-if="path.includes('/')">{{ path.slice(0, path.lastIndexOf('/')) }}</small>
        </BButton>
        <button
          v-if="!showAllFileMatches && fileMatches.length > 6"
          type="button"
          class="file-search-more"
          @click="showAllFileMatches = true"
        >
          {{ t('展开其余') }} {{ fileMatches.length - 6 }} {{ t('个文件') }}
        </button>
      </template>

      <template v-if="contentFiles.length">
        <div v-if="fileMatches.length" class="file-search-section-label">{{ t('文件内容') }}</div>
        <div class="file-content-results" role="tree" :aria-label="t('文件内容搜索结果')">
          <template v-for="row in contentRows" :key="row.key">
            <button
              v-if="row.kind === 'folder' && row.folder"
              type="button"
              role="treeitem"
              class="search-row search-row-folder"
              :style="{ '--depth': row.depth }"
              :aria-expanded="!collapsedNodes.has(row.id)"
              :title="row.folder.path"
              @click="toggleSearchNode(row.id)"
            >
              <ChevronRight v-if="collapsedNodes.has(row.id)" class="search-chevron" aria-hidden="true" />
              <ChevronDown v-else class="search-chevron" aria-hidden="true" />
              <span class="search-folder-name">{{ row.folder.name }}</span>
              <span class="search-count-badge">{{ row.folder.count }}</span>
            </button>
            <button
              v-else-if="row.kind === 'file' && row.fileNode"
              type="button"
              role="treeitem"
              class="search-row search-row-file"
              :style="{ '--depth': row.depth }"
              :aria-expanded="!collapsedNodes.has(row.id)"
              :title="row.fileNode.file.path"
              :data-file-path="row.fileNode.file.path"
              data-file-kind="file"
              :data-context-target="context?.path === row.fileNode.file.path || undefined"
              @click="toggleSearchNode(row.id)"
            >
              <ChevronRight v-if="collapsedNodes.has(row.id)" class="search-chevron" aria-hidden="true" />
              <ChevronDown v-else class="search-chevron" aria-hidden="true" />
              <FileEntryIcon :path="row.fileNode.file.path" kind="file" />
              <span class="search-file-name">{{ row.fileNode.name }}</span>
              <span v-if="!searchTreeMode && row.fileNode.dir" class="search-file-dir">{{ row.fileNode.dir }}</span>
              <span class="search-count-badge">{{ row.fileNode.file.totalMatches }}</span>
            </button>
            <button
              v-else-if="row.kind === 'match' && row.fileNode && row.match"
              type="button"
              role="treeitem"
              class="search-row search-row-match"
              :style="{ '--depth': row.depth }"
              :title="`${row.fileNode.file.path}:${row.match.line}`"
              @click="emit('openMatch', { path: row.fileNode.file.path, line: row.match.line, column: row.match.column, endColumn: row.match.endColumn })"
            >
              <span class="search-match-line">{{ row.match.line }}</span>
              <span class="search-match-snippet">
                <span>{{ displaySnippet(row.match).before }}</span><mark class="search-match-hit">{{ displaySnippet(row.match).hit }}</mark><span>{{ displaySnippet(row.match).after }}</span>
              </span>
            </button>
          </template>
        </div>
      </template>

      <p v-if="!searching && !searchError && !fileMatches.length && !contentFiles.length" role="status" class="file-search-empty">
        {{ t('未找到匹配的文件或内容') }}
      </p>
      <p v-if="textResult?.truncated || fileResult.truncated" role="status" class="file-search-truncated">
        {{ t('仅显示部分结果，请缩小搜索范围。') }}
      </p>
    </BScrollArea>
    <div
      v-show="!term"
      ref="viewport"
      class="file-tree-viewport"
      @contextmenu="openContextMenu"
      @keydown.capture="treeKey"
      @copy="onTreeClipboard($event, 'copy')"
      @cut="onTreeClipboard($event, 'cut')"
      @paste="onTreeClipboard($event, 'paste')"
    >
      <BTreeView ref="treeView" :model-value="selected" v-model:expanded="expanded" :items="tree" :loading-ids="loading" :label="t('工作目录文件')" show-lines virtual sticky-scroll :height="height" :item-height="30" @load="load($event.id)" @update:model-value="choose($event[0], false)">
        <template #icon="{ item, expanded: open }">
          <FileEntryIcon
            v-if="item.id === creatingId && creating"
            :path="creatingDraft || (creating.kind === 'directory' ? 'folder' : 'file')"
            :kind="creating.kind"
          />
          <FileEntryIcon
            v-else
            :path="item.id === root ? folder : item.id"
            :root="item.id === root"
            :kind="item.id === root ? 'directory' : entries.get(item.id)?.kind ?? 'file'"
            :expanded="open"
          />
        </template>
        <template #label="{ item }">
          <FileNameEditor
            v-if="item.id === creatingId && creating"
            :label="creating.kind === 'directory' ? t('新建文件夹名称') : t('新建文件名称')"
            :placeholder="creating.kind === 'directory' ? t('文件夹名称') : t('文件名称')"
            @draft="creatingDraft = $event"
            @finish="finishCreate"
          />
          <FileNameEditor
            v-else-if="renaming === item.id"
            :initial-value="item.label"
            :label="t('重命名')"
            :select-stem="entryKind(item.id) === 'file'"
            @finish="finishRename(item.id, $event)"
          />
          <span
            v-else
            class="file-tree-label-text"
            :data-file-path="item.id"
            :data-file-kind="entryKind(item.id)"
            :data-context-target="context?.path === item.id || undefined"
            :data-cut="cutPath === item.id || undefined"
            @dblclick="entryKind(item.id) === 'file' && choose(item.id, true)"
          >{{ item.label }}</span>
        </template>
      </BTreeView>
    </div>
    <Teleport to="body">
      <BMenu class="file-context-menu" :items="contextItems" :side="menuSide" align="start" @select="runContextAction" @close-auto-focus="closeContextMenu">
        <button
          ref="menuTrigger"
          type="button"
          class="file-context-anchor"
          tabindex="-1"
          :aria-label="context ? entryNameOf(context.path) : t('文件菜单')"
          :style="context && { left: `${context.x}px`, top: `${context.y}px` }"
        />
        <template #item="{ item }">
          <span class="file-tab-menu-item">
            <component
              :is="item.id === 'toggle-expand' && context && expanded.includes(context.path) ? FolderClosed : menuIcons[item.id]"
              v-if="menuIcons[item.id]"
              class="file-tab-menu-icon"
              aria-hidden="true"
            />
            <span>{{ item.label }}</span>
          </span>
        </template>
      </BMenu>
    </Teleport>
    <BAlertDialog
      v-model:open="deleteOpen"
      :title="t('将「{0}」移至废纸篓？', { 0: deleteTarget?.name ?? '' })"
      :description="deleteDescription"
      :confirm-label="t('移至废纸篓')"
      :cancel-label="t('取消')"
      danger
      @confirm="confirmDelete"
      @cancel="deleteTarget = null"
    />
  </div>
</template>
