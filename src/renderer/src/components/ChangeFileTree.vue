<script setup lang="ts">
import { t } from '../i18n'
import { BSearchField, BTreeView, type TreeNode } from '@buddy-ui/vue'
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import type { ChangeFile } from '../change-workspace'
import { gitStatusLabels } from '../git-changes'
import FileEntryIcon from './FileEntryIcon.vue'

const props = defineProps<{ files: readonly ChangeFile[]; selected: string; disabled?: boolean }>()
const emit = defineEmits<{ select: [path: string]; openFile: [path: string] }>()
const query = ref(''), expanded = ref<string[]>([])
const search = ref<InstanceType<typeof BSearchField>>()
const viewport = ref<HTMLElement>(), height = ref(240)
const byId = computed(() => new Map(props.files.map(file => ['f:' + file.path, file])))
const term = computed(() => query.value.trim().toLowerCase())
const tree = computed(() => {
  const items: TreeNode[] = [], folders = new Map<string, TreeNode[]>()
  for (const [id, file] of byId.value) {
    if (term.value && !file.path.toLowerCase().includes(term.value)) continue
    const segments = file.path.split('/'), name = segments.pop() ?? file.path
    let prefix = '', children = items
    for (const segment of segments) {
      prefix += prefix ? '/' + segment : segment
      const key = 'd:' + prefix
      let folder = folders.get(key)
      if (!folder) {
        folder = []
        folders.set(key, folder)
        children.push({ id: key, label: segment, children: folder })
      }
      children = folder
    }
    children.push({ id, label: file.path || name })
  }
  for (const nodes of [items, ...folders.values()]) nodes.sort((a, b) =>
    Number(!!b.children) - Number(!!a.children) || a.label.localeCompare(b.label, undefined, { numeric: true }),
  )
  return { items, folders: [...folders.keys()] }
})
let knownFolders = new Set<string>()
watch(() => tree.value.folders, folders => {
  if (term.value) return
  const next = new Set(folders)
  expanded.value = [...new Set([...expanded.value.filter(id => next.has(id)), ...folders.filter(id => !knownFolders.has(id))])]
  knownFolders = next
}, { immediate: true })
watch(() => props.selected, path => {
  const parts = path.split('/')
  const parents = parts.slice(0, -1).map((_, i) => 'd:' + parts.slice(0, i + 1).join('/'))
  if (parents.length) expanded.value = [...new Set([...expanded.value, ...parents])]
})

function choose(ids: string[]) {
  const id = ids[0]
  if (!id) return
  const file = byId.value.get(id)
  if (file) emit('select', file.path)
  else if (!term.value) expanded.value = expanded.value.includes(id) ? expanded.value.filter(key => key !== id) : [...expanded.value, id]
}
function openFile(id: string) {
  const file = byId.value.get(id)
  if (file) emit('openFile', file.path)
}
function title(file: ChangeFile): string {
  const state = gitStatusLabels[file.status as keyof typeof gitStatusLabels] ?? file.status
  return [file.path, state, file.stats?.binary ? t('二进制') : file.stats ? `+${file.stats.additions} −${file.stats.deletions}` : ''].filter(Boolean).join(' · ')
}

let observer: ResizeObserver | undefined
onMounted(() => {
  if (!viewport.value) return
  observer = new ResizeObserver(([entry]) => { if (entry && entry.contentRect.height > 0) height.value = Math.floor(entry.contentRect.height) })
  observer.observe(viewport.value)
})
onUnmounted(() => observer?.disconnect())
defineExpose({ focusSearch: () => search.value?.focus() })
</script>

<template>
  <div class="change-file-tree">
    <BSearchField ref="search" v-model="query" :label="t('筛选文件')" hidden-label :placeholder="t('筛选…')" />
    <div ref="viewport" class="change-tree-viewport">
      <BTreeView :items="tree.items" :model-value="selected ? ['f:' + selected] : []"
        :expanded="term ? tree.folders : expanded" :disabled="disabled ?? false" :label="t('已更改的文件')"
        :empty-label="term ? t('没有匹配的文件') : t('没有文件变更')" show-lines virtual sticky-scroll :height="height" :item-height="28"
        @update:model-value="choose" @update:expanded="!term && (expanded = $event)" @activate="openFile">
        <template #icon="{ item, expanded: open }">
          <FileEntryIcon :path="item.id.slice(2)" :kind="item.children ? 'directory' : 'file'" :expanded="open" />
        </template>
        <template #label="{ item }">
          <span v-if="byId.has(item.id)" class="change-tree-file" :title="title(byId.get(item.id)!)" :data-status="byId.get(item.id)!.status">
            <span class="change-tree-name">{{ item.label.split('/').at(-1) }}</span>
            <span v-if="byId.get(item.id)!.stats && !byId.get(item.id)!.stats!.binary" class="change-tree-stats">
              <span v-if="byId.get(item.id)!.stats!.additions" class="git-additions">+{{ byId.get(item.id)!.stats!.additions }}</span>
              <span v-if="byId.get(item.id)!.stats!.deletions" class="git-deletions">−{{ byId.get(item.id)!.stats!.deletions }}</span>
            </span>
            <span v-if="byId.get(item.id)!.stats?.binary" class="change-tree-status" :title="t('二进制')">B</span>
            <span v-else class="change-tree-status">{{ byId.get(item.id)!.status }}</span>
          </span>
          <span v-else :title="item.id.slice(2)">{{ item.label }}</span>
        </template>
      </BTreeView>
    </div>
  </div>
</template>

<style scoped>
.change-file-tree { display: flex; flex-direction: column; height: 100%; min-height: 0; min-width: 0; padding: 8px 5px 0; }
.change-file-tree > :first-child { flex: none; margin: 0 4px 6px; }
.change-tree-viewport { flex: 1; min-height: 0; min-width: 0; overflow: hidden; }
.change-tree-viewport :deep(.au-tree) { border: 0; border-radius: 0; background: transparent; --au-tree-sticky-bg: var(--au-bg); }
.change-tree-viewport :deep(.au-tree-scroll) { max-height: 100%; border: 0; border-radius: 0; background: transparent; }
.change-tree-viewport :deep(.au-tree-item) { padding-inline-end: 5px; gap: 3px; --au-tree-indent: 12px; --au-tree-padding-start: 4px; --au-tree-toggle-size: 16px; font-size: 12px; }
.change-tree-file { display: flex; align-items: center; width: 100%; min-width: 0; gap: 5px; }
.change-tree-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.change-tree-stats { display: flex; gap: 4px; flex: none; font-size: 12px; font-variant-numeric: tabular-nums; }
.change-tree-status { flex: none; color: var(--au-text-secondary); font-size: 12px; }
.change-tree-file:is([data-status='A'], [data-status='?']) .change-tree-status { color: var(--au-success-text); }
.change-tree-file:is([data-status='D'], [data-status='U']) .change-tree-status { color: var(--au-danger); }
@container change-files (max-width: 165px) { .change-tree-stats { display: none; } }
</style>
