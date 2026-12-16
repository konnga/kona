<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, shallowReactive, watch } from 'vue'
import { BButton, BSearchField, BSpinner, BTreeView, type TreeNode, BScrollArea } from '@buddy-ui/vue'
import type { FileEntry, FileSearch } from '../../../shared/files'
import FileEntryIcon from './FileEntryIcon.vue'

const props = defineProps<{ workspaceId?: string | undefined; folder: string; activePath: string; open: boolean; hidden: boolean; version: number }>()
const emit = defineEmits<{ file: [path: string] }>()
const root = '/' // API paths are relative, so a real entry cannot collide with the root.
const listings = shallowReactive(new Map<string, FileEntry[]>())
const requests = new Map<string, Promise<void>>()
const expanded = ref<string[]>([root]), selected = ref<string[]>([]), loading = ref<string[]>([])
const error = ref(''), notice = ref(''), revision = ref(0)
const entries = computed(() => new Map([...listings.values()].flat().map(entry => [entry.path, entry])))
const tree = computed<TreeNode[]>(() => {
  function node(id: string, label: string): TreeNode {
    const kind = id === root ? 'directory' : entries.value.get(id)?.kind
    const children = listings.get(id)
    return { id, label, disabled: kind === 'other' || kind === 'symlink',
      hasChildren: kind === 'directory' && (!children || children.length > 0),
      ...(children ? { children: children.map(entry => node(entry.path, entry.name)) } : {}) }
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
const field = ref<InstanceType<typeof BSearchField>>(), resultList = ref<InstanceType<typeof BScrollArea>>()
let observer: ResizeObserver | undefined, navigation = 0
onMounted(() => {
  observer = new ResizeObserver(([item]) => { if (item && item.contentRect.height > 0) height.value = Math.floor(item.contentRect.height) })
  if (viewport.value) observer.observe(viewport.value)
})
function failure(cause: unknown) { return cause instanceof Error ? cause.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : '无法读取项目文件。' }
function load(path: string) {
  const id = props.workspaceId, scope = revision.value
  if (!id || listings.has(path)) return
  const pending = requests.get(path)
  if (pending) return pending
  error.value = ''
  loading.value.push(path)
  const job = (async () => {
    if (!window.desktop) throw new Error('请在桌面应用中查看文件。')
    const result = await window.desktop.listFiles(id, path === root ? '' : path, props.hidden)
    if (scope !== revision.value) return
    if (entries.value.size + result.entries.length > 6000) throw new Error('已加载目录较多，请刷新后展开所需目录。')
    listings.set(path, result.entries)
    if (result.truncated) notice.value = `目录 ${path} 仅显示前 1000 项。`
  })().catch(cause => { if (scope === revision.value) error.value = failure(cause) }).finally(() => {
    if (scope === revision.value) { requests.delete(path); loading.value = loading.value.filter(id => id !== path) }
  })
  requests.set(path, job)
  return job
}
const query = ref(''), term = computed(() => query.value.trim())
const globalQuery = computed(() => /^[?？]/.test(term.value) ? term.value.slice(1).trim() : null)
const result = ref<FileSearch>({ paths: [], truncated: false }), searching = ref(false), searchError = ref('')
watch([globalQuery, () => props.workspaceId, () => props.open, revision], ([text, id, open], _, cleanup) => {
  result.value = { paths: [], truncated: false }; searchError.value = ''; searching.value = !!(text && id && open)
  if (!text || !id || !open) return
  let current = true
  const timer = setTimeout(async () => {
    try { const found = await window.desktop!.searchFiles(id, text); if (current) result.value = found }
    catch (cause) { if (current) searchError.value = failure(cause) }
    finally { if (current) searching.value = false }
  }, 180)
  cleanup(() => { current = false; clearTimeout(timer) })
})
const matches = computed(() => {
  if (globalQuery.value !== null) return result.value.paths
  const needle = term.value.toLocaleLowerCase()
  return needle ? visiblePaths.value.filter(path => {
    const entry = entries.value.get(path)
    return (entry?.kind === 'directory' || entry?.kind === 'file') && path.toLocaleLowerCase().includes(needle)
  }) : []
})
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
function choose(path?: string) {
  if (!path) return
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
    emit('file', path)
  }
}
function refresh() {
  revision.value++; navigation++; requests.clear(); listings.clear()
  expanded.value = [root]; selected.value = []; loading.value = []; error.value = ''; notice.value = ''
  if (props.open) { if (props.activePath) void reveal(props.activePath); else void load(root) }
}
watch([() => props.workspaceId, () => props.hidden, () => props.version], ([id], previous) => {
  if (id !== previous[0]) query.value = ''
  refresh()
}, { immediate: true })
watch([() => props.open, () => props.activePath], ([open, path]) => {
  if (!open) { navigation++; return }
  if (path) void reveal(path)
  else { selected.value = []; void load(root) }
})
function focusTree() { viewport.value?.querySelector<HTMLElement>('[role="treeitem"][tabindex="0"]')?.focus() }
function searchKeys(event: KeyboardEvent) {
  if (event.key === 'Escape' && term.value) { event.preventDefault(); event.stopPropagation(); query.value = ''; field.value?.focus() }
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
  if (!term.value && event.key === 'ArrowDown' && event.target instanceof HTMLInputElement) { event.preventDefault(); focusTree(); return }
  const buttons = [...(resultList.value?.viewport?.querySelectorAll<HTMLButtonElement>('button') ?? [])]
  if (!buttons.length) return
  event.preventDefault()
  const at = buttons.indexOf(document.activeElement as HTMLButtonElement)
  buttons[Math.max(0, Math.min(buttons.length - 1, at + (event.key === 'ArrowDown' ? 1 : -1)))]?.focus()
}
onUnmounted(() => { navigation++; revision.value++; observer?.disconnect() })
defineExpose({ refresh, showFolder, focusTree })
</script>
<template>
  <div class="file-tree" @keydown="searchKeys">
    <div class="file-name-search"><BSearchField ref="field" v-model="query" label="搜索文件" hidden-label placeholder="筛选，或输入 ? 搜索整个项目" :maxlength="257" @search="choose(matches[0])" /></div>
    <p v-if="error" role="alert" class="inspection-error">{{ error }}</p>
    <p v-if="notice" role="status" class="muted">{{ notice }}</p>
    <BScrollArea v-if="term" ref="resultList" class="file-search-list" label="文件搜索结果">
      <BButton v-for="path in matches" :key="path" variant="ghost" size="sm" :aria-label="path" :title="path" @click="choose(path)">
        <FileEntryIcon :path="path" :kind="entries.get(path)?.kind ?? 'file'" />
        <span>{{ path.split('/').at(-1) }}</span><small v-if="path.includes('/')">{{ path.slice(0, path.lastIndexOf('/')) }}</small>
      </BButton>
      <BSpinner v-if="searching" label="搜索整个项目" />
      <p v-else-if="searchError" role="alert">{{ searchError }}</p>
      <template v-else-if="!matches.length">
        <p role="status">{{ globalQuery === '' ? '输入文件名或相对路径' : globalQuery === null ? '已展开的目录中没有匹配项' : '未找到文件' }}</p>
        <BButton v-if="globalQuery === null" variant="ghost" size="sm" @click="query = '?' + term">搜索整个项目</BButton>
      </template>
      <p v-if="result.truncated" role="status">仅显示部分结果，请缩小搜索范围。</p>
    </BScrollArea>
    <div v-show="!term" ref="viewport" class="file-tree-viewport">
      <BTreeView ref="treeView" :model-value="selected" v-model:expanded="expanded" :items="tree" :loading-ids="loading" label="工作目录文件" show-lines virtual sticky-scroll :height="height" :item-height="30" @load="load($event.id)" @update:model-value="choose($event[0])">
        <template #icon="{ item, expanded: open }"><FileEntryIcon :path="item.id === root ? folder : item.id" :root="item.id === root" :kind="item.id === root ? 'directory' : entries.get(item.id)?.kind ?? 'file'" :expanded="open" /></template>
      </BTreeView>
    </div>
  </div>
</template>
