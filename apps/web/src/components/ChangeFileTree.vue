<script setup lang="ts">
import { t } from '../i18n'
import { BSearchField, BSkeleton, BTreeView, type TreeNode } from '@buddy-ui/vue'
import { computed, onMounted, onUnmounted, ref, useSlots, watch } from 'vue'
import type { ChangeFile, ChangeFileGroup } from '../change-workspace'
import { gitStatusLabels } from '../git-changes'
import FileEntryIcon from './FileEntryIcon.vue'

const VIRTUAL_NODE_THRESHOLD = 200

const props = defineProps<{
  files: readonly ChangeFile[]
  groups?: readonly ChangeFileGroup[] | undefined
  selected: string
  disabled?: boolean
  loading?: boolean
}>()
const slots = useSlots()
const treeSkeletonRows = [
  { indent: 0, width: '48%' },
  { indent: 12, width: '64%' },
  { indent: 24, width: '76%' },
  { indent: 24, width: '58%' },
  { indent: 12, width: '52%' },
  { indent: 24, width: '70%' },
  { indent: 24, width: '62%' },
]
const emit = defineEmits<{ select: [path: string, group?: string]; openFile: [path: string, group?: string] }>()
const query = ref(''), expanded = ref<string[]>([])
const hoveredId = ref<string | null>(null), focusedId = ref<string | null>(null)
const search = ref<InstanceType<typeof BSearchField>>()
const viewport = ref<HTMLElement>(), height = ref(240)
const grouped = computed(() => props.groups !== undefined)
const groupById = computed(() => new Map((props.groups ?? []).map(group => ['g:' + group.id, group])))
const byId = computed(() => {
  const map = new Map<string, { file: ChangeFile; name: string; groupId?: string }>()
  if (props.groups !== undefined) {
    for (const group of props.groups) {
      for (const file of group.files) {
        map.set(`f:${group.id}:${file.path}`, { file, name: file.path.split('/').at(-1) ?? file.path, groupId: group.id })
      }
    }
  } else {
    for (const file of props.files) {
      map.set('f:' + file.path, { file, name: file.path.split('/').at(-1) ?? file.path })
    }
  }
  return map
})
const term = computed(() => query.value.trim().toLowerCase())

function buildFolderNodes(files: readonly ChangeFile[], groupId?: string) {
  const items: TreeNode[] = [], folders = new Map<string, TreeNode[]>(), folderPaths = new Map<string, string>()
  let fileCount = 0
  for (const file of files) {
    if (term.value && !file.path.toLowerCase().includes(term.value)) continue
    fileCount++
    const segments = file.path.split('/'), name = segments.pop() ?? file.path
    let prefix = '', children = items
    for (const segment of segments) {
      prefix += prefix ? '/' + segment : segment
      const key = groupId ? `d:${groupId}:${prefix}` : 'd:' + prefix
      let folder = folders.get(key)
      if (!folder) {
        folder = []
        folders.set(key, folder)
        folderPaths.set(key, prefix)
        children.push({ id: key, label: segment, children: folder })
      }
      children = folder
    }
    const id = groupId ? `f:${groupId}:${file.path}` : 'f:' + file.path
    children.push({ id, label: file.path || name })
  }
  for (const nodes of [items, ...folders.values()]) nodes.sort((a, b) =>
    Number(!!b.children) - Number(!!a.children) || a.label.localeCompare(b.label, undefined, { numeric: true }),
  )
  return { items, folders: [...folders.keys()], folderPaths, totalNodes: folders.size + fileCount }
}

const tree = computed(() => {
  if (props.groups === undefined) return buildFolderNodes(props.files)
  const items: TreeNode[] = [], folders: string[] = [], folderPaths = new Map<string, string>()
  let totalNodes = 0
  for (const group of props.groups) {
    const built = buildFolderNodes(group.files, group.id)
    if (!built.items.length) continue
    const key = 'g:' + group.id
    items.push({ id: key, label: group.label, children: built.items })
    folders.push(key, ...built.folders)
    totalNodes += 1 + built.totalNodes
    for (const [id, path] of built.folderPaths) folderPaths.set(id, path)
  }
  return { items, folders, folderPaths, totalNodes }
})
const useVirtual = computed(() => tree.value.totalNodes > VIRTUAL_NODE_THRESHOLD)

let knownFolders = new Set<string>()
watch(() => tree.value.folders, folders => {
  if (term.value) return
  const next = new Set(folders)
  expanded.value = [...new Set([...expanded.value.filter(id => next.has(id)), ...folders.filter(id => !knownFolders.has(id))])]
  knownFolders = next
}, { immediate: true })
watch(() => props.selected, value => {
  if (!value) return
  if (grouped.value) {
    const sep = value.indexOf(':')
    if (sep <= 0) return
    const groupId = value.slice(0, sep), path = value.slice(sep + 1)
    const parts = path.split('/')
    const parents = ['g:' + groupId, ...parts.slice(0, -1).map((_, i) => `d:${groupId}:${parts.slice(0, i + 1).join('/')}`)]
    expanded.value = [...new Set([...expanded.value, ...parents])]
  } else {
    const parts = value.split('/')
    const parents = parts.slice(0, -1).map((_, i) => 'd:' + parts.slice(0, i + 1).join('/'))
    if (parents.length) expanded.value = [...new Set([...expanded.value, ...parents])]
  }
})

function choose(ids: string[]) {
  const id = ids[0]
  if (!id) return
  const entry = byId.value.get(id)
  if (entry) emit('select', entry.file.path, entry.groupId)
  else if (!term.value) expanded.value = expanded.value.includes(id) ? expanded.value.filter(key => key !== id) : [...expanded.value, id]
}
function openFile(id: string) {
  const entry = byId.value.get(id)
  if (entry) emit('openFile', entry.file.path, entry.groupId)
}
function title(file: ChangeFile): string {
  const state = gitStatusLabels[file.status as keyof typeof gitStatusLabels] ?? file.status
  return [file.path, state, file.stats?.binary ? t('二进制') : file.stats ? `+${file.stats.additions} −${file.stats.deletions}` : ''].filter(Boolean).join(' · ')
}
function fileActionIdFromTarget(target: EventTarget | null): string | null {
  if (!(target instanceof Element)) return null
  const row = target.closest<HTMLElement>('[role="treeitem"]')
  return row?.querySelector<HTMLElement>('[data-file-action-id]')?.dataset.fileActionId ?? null
}
function onViewportPointerOver(event: PointerEvent) {
  if (!slots.fileActions) return
  hoveredId.value = fileActionIdFromTarget(event.target)
}
function onViewportPointerLeave() {
  hoveredId.value = null
}
function onViewportFocusIn(event: FocusEvent) {
  if (!slots.fileActions) return
  focusedId.value = fileActionIdFromTarget(event.target)
}
function onViewportFocusOut(event: FocusEvent) {
  if (!slots.fileActions) return
  focusedId.value = fileActionIdFromTarget(event.relatedTarget)
}
function isFileActionsActive(id: string): boolean {
  return Boolean(slots.fileActions) && (hoveredId.value === id || focusedId.value === id)
}
watch(byId, map => {
  if (hoveredId.value && !map.has(hoveredId.value)) hoveredId.value = null
  if (focusedId.value && !map.has(focusedId.value)) focusedId.value = null
})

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
    <div ref="viewport" class="change-tree-viewport" @pointerover="onViewportPointerOver" @pointerleave="onViewportPointerLeave" @focusin="onViewportFocusIn" @focusout="onViewportFocusOut">
      <div v-if="loading && !tree.items.length" class="change-tree-skeleton" role="status" :aria-label="t('正在加载…')">
        <div v-for="(row, idx) in treeSkeletonRows" :key="idx" class="change-tree-skeleton-row" :style="{ paddingInlineStart: `${row.indent + 8}px` }">
          <BSkeleton class="change-tree-skeleton-icon" shape="rectangle" :label="t('正在加载…')" />
          <BSkeleton class="change-tree-skeleton-name" shape="text" :lines="1" :style="{ width: row.width }" :label="t('正在加载…')" />
        </div>
      </div>
      <BTreeView v-else :items="tree.items" :model-value="selected ? ['f:' + selected] : []"
        :expanded="term ? tree.folders : expanded" :disabled="disabled ?? false" :label="t('已更改的文件')"
        :empty-label="term ? t('没有匹配的文件') : t('没有文件变更')" show-lines :virtual="useVirtual" sticky-scroll :height="height" :item-height="28"
        @update:model-value="choose" @update:expanded="!term && (expanded = $event)" @activate="openFile">
        <template #icon="{ item, expanded: open }">
          <FileEntryIcon v-if="!groupById.has(item.id)" :path="byId.get(item.id)?.file.path ?? tree.folderPaths.get(item.id) ?? ''" :kind="item.children ? 'directory' : 'file'" :expanded="open" />
        </template>
        <template #label="{ item }">
          <span v-if="groupById.has(item.id)" class="change-tree-group" :data-group="groupById.get(item.id)!.id">
            <span class="change-tree-group-label">{{ groupById.get(item.id)!.label }}</span>
            <span class="change-tree-group-count">{{ groupById.get(item.id)!.files.length }}</span>
          </span>
          <span v-else-if="byId.has(item.id)" class="change-tree-file" :data-file-action-id="item.id" :data-actions-active="isFileActionsActive(item.id) || undefined" :aria-description="title(byId.get(item.id)!.file)" :data-status="byId.get(item.id)!.file.status">
            <span class="change-tree-name">{{ byId.get(item.id)!.name }}</span>
            <span v-if="byId.get(item.id)!.file.stats && !byId.get(item.id)!.file.stats!.binary" class="change-tree-stats">
              <span v-if="byId.get(item.id)!.file.stats!.additions" class="git-additions">+{{ byId.get(item.id)!.file.stats!.additions }}</span>
              <span v-if="byId.get(item.id)!.file.stats!.deletions" class="git-deletions">−{{ byId.get(item.id)!.file.stats!.deletions }}</span>
            </span>
            <span v-if="byId.get(item.id)!.file.stats?.binary" class="change-tree-status" role="img" :aria-label="t('二进制')">B</span>
            <span v-else class="change-tree-status">{{ byId.get(item.id)!.file.status }}</span>
          </span>
          <span v-else :aria-description="tree.folderPaths.get(item.id) ?? item.label">{{ item.label }}</span>
        </template>
        <template v-if="$slots.groupActions || $slots.fileActions" #actions="{ item }">
          <span v-if="groupById.has(item.id) && $slots.groupActions" class="change-tree-group-actions" @click.stop>
            <slot name="groupActions" :group="groupById.get(item.id)!" />
          </span>
          <span v-else-if="isFileActionsActive(item.id) && byId.has(item.id)" class="change-tree-file-actions" @click.stop>
            <slot name="fileActions" :file="byId.get(item.id)!.file" :group-id="byId.get(item.id)!.groupId" />
          </span>
        </template>
      </BTreeView>
    </div>
  </div>
</template>

<style scoped>
.change-file-tree { display: flex; flex-direction: column; height: 100%; min-height: 0; min-width: 0; padding: 8px 5px 0; }
.change-file-tree > :first-child { flex: none; margin: 0 4px 6px; }
.change-tree-viewport { flex: 1; min-height: 0; min-width: 0; overflow: hidden; contain: strict; }
.change-tree-viewport :deep(.au-tree) { height: 100%; --au-tree-row-gap: 0px; --au-tree-item-inset: 1px; border: 0; border-radius: 0; background: transparent; --au-tree-sticky-bg: var(--au-bg); }
.change-tree-viewport :deep(.au-tree-scroll) { height: 100%; max-height: 100%; border: 0; border-radius: 0; background: transparent; }
.change-tree-viewport :deep(.au-tree-item) { box-sizing: border-box; height: 28px; min-height: 28px; padding-block: 0; padding-inline-end: 5px; gap: 3px; --au-tree-indent: 12px; --au-tree-padding-start: 4px; --au-tree-toggle-size: 16px; font-size: 12px; }
.change-tree-viewport :deep(.au-tree-item > span:not(.au-tree-toggle):empty) { display: none; }
.change-tree-group { display: inline-flex; align-items: center; gap: 6px; min-width: 0; }
.change-tree-group-label { font-size: 12px; font-weight: 600; color: var(--au-text-secondary); }
.change-tree-group-count { padding: 0 5px; border-radius: 999px; background: var(--au-surface-muted); color: var(--au-text-secondary); font-size: 11px; font-weight: 500; line-height: 16px; font-variant-numeric: tabular-nums; }
.change-tree-group-actions, .change-tree-file-actions { display: inline-flex; align-items: center; gap: 1px; flex: none; }
.change-tree-file[data-actions-active] :is(.change-tree-stats, .change-tree-status) { display: none; }
.change-tree-group-actions :deep(.au-button), .change-tree-file-actions :deep(.au-button) { width: 20px; min-width: 20px; height: 20px; min-height: 20px; padding: 0; border-radius: 4px; color: var(--au-text-secondary); }
.change-tree-group-actions :deep(.au-button:hover:not(:disabled)), .change-tree-file-actions :deep(.au-button:hover:not(:disabled)) { color: var(--au-text); }
.change-tree-group-actions :deep(.lucide), .change-tree-file-actions :deep(.lucide) { width: 13px; height: 13px; }
.change-tree-skeleton { display: grid; gap: 2px; padding-block: 4px; }
.change-tree-skeleton-row { display: flex; align-items: center; gap: 7px; height: 28px; padding-inline-end: 8px; }
.change-tree-skeleton-icon { width: 14px; flex: none; }
.change-tree-skeleton-icon :deep(.au-skeleton-block) { min-height: 14px; height: 14px; border-radius: 3px; }
.change-tree-skeleton-name { min-width: 0; }
.change-tree-skeleton-name :deep(.au-skeleton-block) { width: 100%; height: 11px; }
.change-tree-file { display: flex; align-items: center; width: 100%; min-width: 0; gap: 5px; }
.change-tree-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.change-tree-stats { display: flex; gap: 4px; flex: none; font-size: 12px; font-variant-numeric: tabular-nums; }
.change-tree-status { flex: none; color: var(--au-text-secondary); font-size: 12px; }
.change-tree-file:is([data-status='A'], [data-status='?']) .change-tree-status { color: var(--au-success-text); }
.change-tree-file:is([data-status='D'], [data-status='U']) .change-tree-status { color: var(--au-danger); }
@container change-files (max-width: 165px) { .change-tree-stats { display: none; } }
</style>
