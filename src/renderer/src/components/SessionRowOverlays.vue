<script setup lang="ts">
import { t } from '../i18n'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { BMenu, BTooltip, type MenuEntry } from '@buddy-ui/vue'
import { Archive, ArchiveRestore, Columns2, Copy, Eye, EyeOff, Folder, GitFork, Monitor, Pencil, Pin, PinOff, Trash2 } from '@lucide/vue'
import { sessionActive } from '../../../shared/tasks'
import { formatRelativeTime } from '../relative-time'
import type { NavigationTreeNode, SessionNode, SessionRowAction } from '../session-navigation'
import { useAppToast } from '../toast'

const props = defineProps<{
  nodes: ReadonlyMap<string, NavigationTreeNode>
  projectName: (id: string) => string
  unread: ReadonlySet<string>
  available: boolean
  compact: boolean
}>()
const emit = defineEmits<{ action: [node: SessionNode, action: SessionRowAction]; rename: [id: string] }>()
const toast = useAppToast()

function sessionNode(id: string | undefined) {
  const node = id && props.nodes.get(id)
  return node && node.kind === 'session' ? node : undefined
}
function rowAt(target: EventTarget | null) {
  const anchor = target instanceof Element ? target.closest<HTMLElement>('.au-tree-item') : null
  const id = anchor?.querySelector<HTMLElement>('.navigation-session-label')?.dataset.nodeId
  return anchor && id ? { anchor, id } : null
}

const preview = shallowRef<{ anchor: HTMLElement; id: string; side: 'right' | 'bottom' }>()
const summary = computed(() => sessionNode(preview.value?.id))
const root = ref<HTMLElement>()
let viewport: Element | null | undefined
let hoveredRow: HTMLElement | undefined
let timer: ReturnType<typeof setTimeout> | undefined
function closePreview() {
  if (!hoveredRow) return
  hoveredRow = undefined
  clearTimeout(timer)
  preview.value = undefined
  window.removeEventListener('blur', closePreview)
}
function hover(event: PointerEvent) {
  if (event.pointerType === 'touch' || event.buttons || context.value) return
  if (!(event.target instanceof Element) || event.target.closest('.au-tree-actions')) return closePreview()
  if (hoveredRow?.contains(event.target)) return
  closePreview()
  const row = rowAt(event.target)
  if (!row) return
  hoveredRow = row.anchor
  window.addEventListener('blur', closePreview)
  timer = setTimeout(() => {
    if (!row.anchor.isConnected || !row.anchor.matches(':hover')) return closePreview()
    const side = window.innerWidth - row.anchor.getBoundingClientRect().right >= 300 ? 'right' : 'bottom'
    preview.value = { ...row, side }
  }, 400)
}
onMounted(() => {
  viewport = root.value?.closest('.au-scroll-area-viewport')
  viewport?.addEventListener('scroll', closePreview, { passive: true })
})
onBeforeUnmount(() => {
  viewport?.removeEventListener('scroll', closePreview)
  closePreview()
})

// Use one BMenu for the whole tree: its item slot supports icons and nested actions.
const trigger = ref<HTMLButtonElement>()
const context = shallowRef<{ id: string; anchor: HTMLElement; x: number; y: number }>()
const menuSide = computed(() => context.value && context.value.x + 204 > window.innerWidth ? 'bottom' : 'right')
const target = computed(() => sessionNode(context.value?.id))
let renameAfterClose = false
watch(context, (next, prev) => {
  if (prev?.anchor && prev.anchor !== next?.anchor) prev.anchor.removeAttribute('data-context-open')
  if (next?.anchor) next.anchor.setAttribute('data-context-open', '')
})
onBeforeUnmount(() => {
  context.value?.anchor.removeAttribute('data-context-open')
})
function openMenu(event: MouseEvent | KeyboardEvent) {
  const row = rowAt(event.target)
  if (!row) return
  event.preventDefault()
  event.stopPropagation()
  closePreview()
  const rect = row.anchor.getBoundingClientRect()
  const pointer = event instanceof MouseEvent && (event.clientX || event.clientY)
  const x = pointer ? event.clientX : rect.left + 16
  const y = pointer ? event.clientY : rect.bottom
  context.value = { ...row, x, y }
  void nextTick(() => trigger.value?.click())
}
function closeMenu(event: Event) {
  event.preventDefault()
  const row = context.value
  context.value = undefined
  if (renameAfterClose && row) emit('rename', row.id)
  else if (document.activeElement === document.body) row?.anchor.focus({ preventScroll: true })
  renameAfterClose = false
}
function treeKey(event: KeyboardEvent) {
  closePreview()
  if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) openMenu(event)
}
defineExpose({ hover, closePreview, openMenu, treeKey })

function menuKey(event: KeyboardEvent) {
  if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing || event.key.length !== 1) return
  const item = (event.currentTarget as HTMLElement).querySelector<HTMLElement>(`[data-shortcut="${CSS.escape(event.key.toUpperCase())}"]`)
  if (!item) return
  event.preventDefault()
  event.stopPropagation()
  if (!event.repeat) item.closest<HTMLElement>('[role="menuitem"]:not([data-disabled])')?.click()
}

const icons: Record<string, typeof Pin> = {
  rename: Pencil, pin: Pin, unread: Eye, read: EyeOff, split: Columns2, fork: GitFork,
  copy: Copy, archive: Archive, restore: ArchiveRestore, delete: Trash2,
}
const items = computed<MenuEntry[]>(() => {
  const node = target.value
  if (!node) return []
  const { session, thread, cwd } = node.row
  const unavailable = !!node.disabled || !props.available
  const busy = !!thread?.active || !!session && sessionActive(session.state)
  const unread = props.unread.has(node.id)
  const entries: MenuEntry[] = [{ id: 'rename', label: t('重命名'), shortcut: 'R', disabled: unavailable }]
  if (!session?.archived) {
    entries.push(
      { id: 'pin', label: node.pinned ? t('取消置顶') : t('置顶'), shortcut: 'P', disabled: !!node.disabled },
      { id: unread ? 'read' : 'unread', label: unread ? t('标记为已读') : t('标记为未读'), shortcut: 'U', disabled: !!node.disabled || busy },
    )
    if (!props.compact) entries.push({ id: 'split', label: t('在分屏中打开'), shortcut: 'W', disabled: !!node.disabled })
    if (session?.historyMode === 'local' && !session.nativeLinked) {
      entries.push({ id: 'fork', label: t('创建聊天分支'), disabled: unavailable || busy, separatorBefore: true })
    }
  }
  entries.push({ id: 'copy', label: t('复制'), separatorBefore: true, children: [
    { id: 'title', label: t('会话标题') },
    { id: 'id', label: t('会话 ID') },
    ...(session?.nativeId ? [{ id: 'native-id', label: t('原生会话 ID') }] : []),
    { id: 'cwd', label: t('工作目录'), disabled: !cwd },
  ] })
  entries.push(session?.archived
    ? { id: 'restore', label: t('恢复会话'), shortcut: 'A', separatorBefore: true, disabled: unavailable }
    : { id: 'archive', label: t('归档'), shortcut: 'A', separatorBefore: true, disabled: unavailable || busy })
  entries.push({ id: 'delete', label: t('删除'), shortcut: 'D', danger: true, disabled: unavailable || busy })
  return entries
})
async function select(action: string) {
  const node = target.value
  if (!node) return
  if (action === 'rename') {
    renameAfterClose = true
    return
  }
  const { title, session, thread, cwd } = node.row
  const values: Record<string, string | undefined> = { title, id: session?.id ?? thread?.id, 'native-id': session?.nativeId ?? undefined, cwd }
  if (!(action in values)) return emit('action', node, action as SessionRowAction)
  const text = values[action]
  if (!text) return
  try {
    await navigator.clipboard.writeText(text)
    toast.notify({ title: t('已复制'), duration: 1800 })
  } catch { toast.notify({ title: t('复制失败'), tone: 'error' }) }
}
</script>

<template>
  <BTooltip class="session-summary" :open="!!summary" :reference="preview?.anchor" :side="preview?.side ?? 'right'"
    align="start" hide-when-detached @update:open="value => { if (!value) closePreview() }">
    <span ref="root" hidden aria-hidden="true" />
    <template #content>
      <template v-if="summary">
        <div class="session-summary-heading">
          <span>{{ summary.label }}</span>
          <Monitor aria-hidden="true" />
          <time>{{ formatRelativeTime(summary.row.updatedAt) }}</time>
        </div>
        <div class="session-summary-project"><Folder aria-hidden="true" /><span>{{ projectName(summary.projectId) }}</span></div>
      </template>
    </template>
  </BTooltip>
  <Teleport to="body">
    <BMenu class="session-context-menu" :items="items" :side="menuSide" align="start"
      @select="select" @close-auto-focus="closeMenu" @keydown.capture="menuKey">
      <button ref="trigger" type="button" class="session-context-anchor" tabindex="-1" :aria-label="target?.label"
        :style="context && { left: `${context.x}px`, top: `${context.y}px` }" />
      <template #item="{ item }">
        <span class="session-context-label" :data-shortcut="item.shortcut">
          <component :is="item.id === 'pin' && target?.pinned ? PinOff : icons[item.id]" v-if="icons[item.id]" aria-hidden="true" />
          {{ item.label }}
        </span>
      </template>
    </BMenu>
  </Teleport>
</template>

<style>
.au-tooltip.session-summary[data-layout] {
  max-width: min(360px, var(--reka-tooltip-content-available-width), calc(100vw - 24px));
  padding: 7px 9px;
  border: 1px solid var(--au-line);
  border-radius: 8px;
  background: var(--au-popover-surface);
  color: var(--au-text);
  box-shadow: var(--au-shadow-popover);
  font: 400 13px/1.4 var(--au-font);
  pointer-events: none;
}
.session-summary-heading, .session-summary-project, .session-context-label {
  display: flex;
  align-items: center;
  gap: 7px;
}
.session-summary-heading > span {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
  overflow: hidden;
  min-width: 0;
  font-weight: 500;
}
.session-summary-project { margin-top: 5px; color: var(--au-text-secondary); }
.session-summary-project > span { min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.session-summary :is(svg, time) { flex: none; color: var(--au-text-tertiary); }
.session-summary svg { width: 13px; height: 13px; }
.session-summary time { font-size: 12px; white-space: nowrap; }
.session-context-anchor {
  position: fixed;
  visibility: hidden;
  pointer-events: none;
  width: 0;
  height: 0;
  padding: 0;
  border: 0;
}
.au-menu:has(.session-context-label) { min-width: 184px; padding: 5px; }
.au-menu:has(.session-context-label) .au-menu-item { padding: 5px 9px; font-size: 13px; }
@media (pointer: fine) {
  .au-menu:has(.session-context-label) .au-menu-item { min-height: 28px; margin-block-start: 0; }
}
.session-context-label > svg { width: 15px; height: 15px; flex: none; stroke-width: 1.8; }
.session-context-menu .au-menu-trailing { color: var(--au-text-tertiary); font-size: 12px; }
</style>
