<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { BButton, BContextMenu, BMenu, BScrollArea, type MenuEntry } from '@buddy-ui/vue'
import { ChevronDown, Maximize2, Minimize2, Minus, PanelRight, Plus, X } from '@lucide/vue'
import { t } from '../i18n'
import ActionButton from './ActionButton.vue'
import AgentIcon from './AgentIcon.vue'
import type { WorkspaceTab, WorkspaceTabKind } from '../workspace-tabs'
import {
  clampFloatingBounds,
  FLOATING_EDGE_MARGIN,
  FLOATING_MIN_HEIGHT,
  FLOATING_MIN_WIDTH,
  floatingStatusBarHeight,
  floatingTopInset,
  loadFloatingBounds,
  saveFloatingBounds,
  type FloatingWorkspaceBounds,
} from '../floating-workspace'

type ResizeDir = 'n' | 's' | 'e' | 'w' | 'nw' | 'ne' | 'sw' | 'se'
const resizeDirs: ResizeDir[] = ['n', 's', 'e', 'w', 'nw', 'ne', 'sw', 'se']

const props = defineProps<{
  open: boolean
  tabs: readonly WorkspaceTab[]
  activeId: string
  error: string
  originContext?: { title: string; project?: string; agentId?: string } | null
  iconFor: (kind: WorkspaceTabKind) => unknown
  tooltipFor: (tab: WorkspaceTab) => string
  contextItemsFor: (tab: WorkspaceTab, index: number) => MenuEntry[]
  canSwitchProjectFor?: (tab: WorkspaceTab) => boolean
  projectItemsFor?: (tab: WorkspaceTab) => MenuEntry[]
  menuIcons: Record<string, unknown>
  canNewTab: boolean
}>()

const emit = defineEmits<{
  select: [tab: WorkspaceTab, focus?: boolean]
  closeTab: [tab: WorkspaceTab]
  newTab: []
  tabAction: [action: string, tab: WorkspaceTab, index: number]
  switchProject: [tab: WorkspaceTab, action: string]
  dockActive: []
  minimize: []
  cycleTab: [direction: number, index: number]
}>()

const bodyEl = ref<HTMLElement | null>(null)
const tabScroll = ref<InstanceType<typeof BScrollArea>>()
const viewportWidth = ref(typeof window !== 'undefined' ? window.innerWidth : 1280)
const viewportHeight = ref(typeof window !== 'undefined' ? window.innerHeight : 800)
const bounds = ref<FloatingWorkspaceBounds>(loadFloatingBounds(viewportWidth.value, viewportHeight.value))
const maximized = ref(false)
const dragging = ref<'move' | ResizeDir | null>(null)

const narrow = computed(() => viewportWidth.value <= 767)
const fitted = computed(() => narrow.value || maximized.value)

const windowStyle = computed(() => {
  if (fitted.value) return undefined
  return {
    left: `${bounds.value.x}px`,
    top: `${bounds.value.y}px`,
    width: `${bounds.value.width}px`,
    height: `${bounds.value.height}px`,
  }
})

let dragSession: {
  mode: 'move' | ResizeDir
  pointerId: number
  target: HTMLElement
  startX: number
  startY: number
  start: FloatingWorkspaceBounds
} | null = null

function updateViewport() {
  viewportWidth.value = window.innerWidth
  viewportHeight.value = window.innerHeight
  bounds.value = clampFloatingBounds(bounds.value, viewportWidth.value, viewportHeight.value)
}

function startMove(event: PointerEvent) {
  if (event.button !== 0 || fitted.value) return
  const target = event.target instanceof Element ? event.target : null
  if (target?.closest('button, [role="tab"], input, a, .au-scroll-area-bar')) return
  const handle = event.currentTarget as HTMLElement | null
  if (!handle) return
  event.preventDefault()
  handle.setPointerCapture(event.pointerId)
  dragging.value = 'move'
  dragSession = {
    mode: 'move',
    pointerId: event.pointerId,
    target: handle,
    startX: event.clientX,
    startY: event.clientY,
    start: { ...bounds.value },
  }
}

function startResize(dir: ResizeDir, event: PointerEvent) {
  if (event.button !== 0 || fitted.value) return
  const handle = event.currentTarget as HTMLElement | null
  if (!handle) return
  event.preventDefault()
  event.stopPropagation()
  handle.setPointerCapture(event.pointerId)
  dragging.value = dir
  dragSession = {
    mode: dir,
    pointerId: event.pointerId,
    target: handle,
    startX: event.clientX,
    startY: event.clientY,
    start: { ...bounds.value },
  }
}

function onPointerMove(event: PointerEvent) {
  const session = dragSession
  if (!session || event.pointerId !== session.pointerId) return
  const dx = event.clientX - session.startX
  const dy = event.clientY - session.startY
  const vw = viewportWidth.value
  const vh = viewportHeight.value
  if (session.mode === 'move') {
    bounds.value = clampFloatingBounds(
      {
        x: session.start.x + dx,
        y: session.start.y + dy,
        width: session.start.width,
        height: session.start.height,
      },
      vw,
      vh,
    )
    return
  }

  const statusBar = floatingStatusBarHeight(vw)
  const topInset = floatingTopInset()
  const maxAvailW = Math.max(280, vw - FLOATING_EDGE_MARGIN * 2)
  const maxAvailH = Math.max(240, vh - statusBar - topInset - FLOATING_EDGE_MARGIN)
  const minW = Math.min(FLOATING_MIN_WIDTH, maxAvailW)
  const minH = Math.min(FLOATING_MIN_HEIGHT, maxAvailH)

  let { x, y, width, height } = session.start
  const right = session.start.x + session.start.width
  const bottom = session.start.y + session.start.height

  if (session.mode.includes('w')) {
    x = Math.round(Math.max(FLOATING_EDGE_MARGIN, Math.min(right - minW, session.start.x + dx)))
    width = right - x
  } else if (session.mode.includes('e')) {
    const maxW = vw - FLOATING_EDGE_MARGIN - session.start.x
    width = Math.round(Math.max(minW, Math.min(maxW, session.start.width + dx)))
  }

  if (session.mode.includes('n')) {
    y = Math.round(Math.max(topInset, Math.min(bottom - minH, session.start.y + dy)))
    height = bottom - y
  } else if (session.mode.includes('s')) {
    const maxH = vh - statusBar - FLOATING_EDGE_MARGIN - session.start.y
    height = Math.round(Math.max(minH, Math.min(maxH, session.start.height + dy)))
  }

  bounds.value = { x, y, width, height }
}

function finishDrag(event: PointerEvent) {
  const session = dragSession
  if (!session || event.pointerId !== session.pointerId) return
  if (session.target.hasPointerCapture(event.pointerId)) {
    session.target.releasePointerCapture(event.pointerId)
  }
  dragSession = null
  dragging.value = null
  saveFloatingBounds(bounds.value)
}

function toggleMaximized(event?: MouseEvent) {
  if (narrow.value) return
  if (event) {
    const target = event.target instanceof Element ? event.target : null
    if (target?.closest('button, [role="tab"], input, a')) return
  }
  maximized.value = !maximized.value
}

function tabKey(event: KeyboardEvent, index: number) {
  if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
    event.preventDefault()
    emit('cycleTab', event.key === 'ArrowRight' ? 1 : -1, index)
    return
  }
  if (event.key === 'Delete') {
    event.preventDefault()
    const target = props.tabs[index]
    if (target) emit('closeTab', target)
    return
  }
  if (event.key === 'Home' || event.key === 'End') {
    event.preventDefault()
    const target = props.tabs[event.key === 'Home' ? 0 : props.tabs.length - 1]
    if (target) emit('select', target, true)
  }
}

function onKeydown(event: KeyboardEvent) {
  if (event.key !== 'Escape' || event.defaultPrevented) return
  if (document.querySelector('.au-tooltip[data-state$="open"]')) return
  const modal = [...document.querySelectorAll('[role="dialog"], [role="alertdialog"]')].some(el => el.getClientRects().length)
  if (!modal) {
    event.stopPropagation()
    emit('minimize')
  }
}

function revealActiveTab() {
  document.getElementById(`workspace-tab-${props.activeId}`)?.parentElement?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
}

function focusActiveTab() {
  document.getElementById(`workspace-tab-${props.activeId}`)?.focus()
}

watch(() => props.open, open => {
  if (open) updateViewport()
})

onMounted(() => {
  updateViewport()
  window.addEventListener('resize', updateViewport)
})

onUnmounted(() => {
  window.removeEventListener('resize', updateViewport)
  dragSession = null
  dragging.value = null
})

defineExpose({ bodyEl, revealActiveTab, focusActiveTab })
</script>

<template>
  <section
    v-show="open"
    class="floating-workspace workspace-tabs-host"
    :style="windowStyle"
    :data-maximized="maximized || undefined"
    :data-narrow="narrow || undefined"
    :data-dragging="dragging || undefined"
    :aria-label="t('悬浮工作区窗口')"
    @keydown="onKeydown"
  >
    <template v-if="!fitted">
      <div
        v-for="dir in resizeDirs"
        :key="dir"
        class="floating-workspace-resize"
        :data-dir="dir"
        aria-hidden="true"
        @pointerdown="startResize(dir, $event)"
        @pointermove="onPointerMove"
        @pointerup="finishDrag"
        @pointercancel="finishDrag"
      />
    </template>

    <header
      class="floating-workspace-header"
      @pointerdown="startMove"
      @pointermove="onPointerMove"
      @pointerup="finishDrag"
      @pointercancel="finishDrag"
      @dblclick="toggleMaximized"
    >
      <BScrollArea ref="tabScroll" :label="t('悬浮工作区标签栏')" orientation="horizontal" class="floating-workspace-tab-scroll">
        <div role="tablist" :aria-label="t('悬浮工作区视图')" class="workspace-tab-list">
          <BContextMenu
            v-for="(tab, index) in tabs"
            :key="tab.id"
            class="workspace-content-tab floating-workspace-tab"
            :data-kind="tab.kind"
            :data-active="activeId === tab.id || undefined"
            :data-switchable-project="canSwitchProjectFor?.(tab) || undefined"
            tabindex="-1"
            :label="t('悬浮标签 {0}', { 0: tab.title })"
            :items="contextItemsFor(tab, index)"
            @select="emit('tabAction', $event, tab, index)"
            @check="emit('tabAction', $event, tab, index)"
          >
            <BButton
              :id="`workspace-tab-${tab.id}`"
              role="tab"
              :aria-controls="`workspace-pane-${tab.id}`"
              :aria-selected="activeId === tab.id"
              :tabindex="activeId === tab.id ? 0 : -1"
              :aria-label="tab.title"
              :aria-description="tooltipFor(tab)"
              variant="ghost"
              size="sm"
              @click="emit('select', tab)"
              @keydown="tabKey($event, index)"
            >
              <component :is="iconFor(tab.kind)" aria-hidden="true" />
              <span>{{ tab.title }}</span>
            </BButton>
            <BMenu
              v-if="canSwitchProjectFor?.(tab) && projectItemsFor"
              :items="projectItemsFor(tab)"
              align="start"
              @select="emit('switchProject', tab, $event)"
              @check="emit('switchProject', tab, $event)"
            >
              <ActionButton
                variant="ghost"
                size="sm"
                icon-only
                class="workspace-tab-project-trigger"
                :label="t('切换项目')"
                :tabindex="activeId === tab.id ? 0 : -1"
                @click.stop
              >
                <ChevronDown aria-hidden="true" />
              </ActionButton>
            </BMenu>
            <ActionButton
              variant="ghost"
              size="sm"
              icon-only
              :label="t('关闭标签 {0}', { 0: tab.title })"
              :tabindex="activeId === tab.id ? 0 : -1"
              @click="emit('closeTab', tab)"
            >
              <X aria-hidden="true" />
            </ActionButton>
            <template #item="{ item }">
              <span class="file-tab-menu-item">
                <component :is="menuIcons[item.id]" v-if="menuIcons[item.id]" class="file-tab-menu-icon" aria-hidden="true" />
                <span>{{ item.label }}</span>
              </span>
            </template>
          </BContextMenu>
        </div>
      </BScrollArea>

      <ActionButton
        variant="ghost"
        size="sm"
        icon-only
        class="floating-workspace-new-tab"
        :label="t('新建悬浮标签页')"
        :disabled="!canNewTab"
        @click="emit('newTab')"
      >
        <Plus aria-hidden="true" />
      </ActionButton>

      <div class="floating-workspace-actions">
        <ActionButton
          variant="ghost"
          size="sm"
          icon-only
          :label="t('停靠回右侧')"
          :hint="t('停靠回右侧边栏')"
          @click="emit('dockActive')"
        >
          <PanelRight aria-hidden="true" />
        </ActionButton>
        <ActionButton
          v-if="!narrow"
          variant="ghost"
          size="sm"
          icon-only
          :label="maximized ? t('还原窗口') : t('最大化窗口')"
          @click="toggleMaximized()"
        >
          <Minimize2 v-if="maximized" aria-hidden="true" />
          <Maximize2 v-else aria-hidden="true" />
        </ActionButton>
        <ActionButton
          variant="ghost"
          size="sm"
          icon-only
          :label="t('收起到底部状态栏')"
          :hint="t('收起窗口')"
          @click="emit('minimize')"
        >
          <Minus aria-hidden="true" />
        </ActionButton>
      </div>
    </header>

    <div v-if="originContext" class="workspace-overlay-context floating-workspace-origin">
      <AgentIcon v-if="originContext.agentId" :agent="originContext.agentId" class="workspace-overlay-context-icon" />
      <span v-if="originContext.project" class="workspace-overlay-context-project">{{ originContext.project }}</span>
      <span v-if="originContext.project" class="workspace-overlay-context-sep" aria-hidden="true">·</span>
      <span class="workspace-overlay-context-title">{{ originContext.title }}</span>
    </div>

    <p v-if="error" role="alert" class="workspace-tab-error">{{ error }}</p>

    <div ref="bodyEl" class="floating-workspace-body" />
  </section>
</template>

<style>
.floating-workspace-host {
  position: fixed;
  inset: 0;
  z-index: 35;
  pointer-events: none;
}

.floating-workspace {
  position: fixed;
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  pointer-events: auto;
  -webkit-app-region: no-drag;
  border: 1px solid var(--au-line);
  border-radius: var(--au-radius-card);
  background: var(--au-surface);
  box-shadow:
    0 20px 52px color-mix(in srgb, #000 18%, transparent),
    0 4px 14px color-mix(in srgb, #000 8%, transparent);
  overflow: hidden;
  isolation: isolate;
}

.workspace[data-theme='dark'] .floating-workspace {
  box-shadow:
    0 24px 60px color-mix(in srgb, #000 54%, transparent),
    0 4px 16px color-mix(in srgb, #000 32%, transparent);
}

.floating-workspace[data-maximized] {
  left: 12px;
  right: 12px;
  top: 12px;
  bottom: 44px;
}

.floating-workspace[data-narrow] {
  left: 8px;
  right: 8px;
  top: 8px;
  bottom: 52px;
}

html[data-window-chrome='macos'] .floating-workspace[data-maximized],
html[data-window-chrome='macos'] .floating-workspace[data-narrow] {
  top: 56px;
}

.floating-workspace[data-dragging],
.floating-workspace[data-dragging] * {
  user-select: none !important;
  -webkit-user-select: none !important;
}

.floating-workspace[data-dragging='move'] {
  cursor: grabbing;
}

.floating-workspace-header {
  display: flex;
  align-items: center;
  gap: 2px;
  min-height: 40px;
  padding: 4px 8px 4px 8px;
  flex: none;
  border-bottom: 1px solid var(--au-line);
  background: var(--au-bg);
  -webkit-app-region: no-drag;
  cursor: grab;
  user-select: none;
  -webkit-user-select: none;
}

.floating-workspace[data-maximized] .floating-workspace-header,
.floating-workspace[data-narrow] .floating-workspace-header {
  cursor: default;
}

.floating-workspace-header:active {
  cursor: grabbing;
}

.floating-workspace[data-maximized] .floating-workspace-header:active,
.floating-workspace[data-narrow] .floating-workspace-header:active {
  cursor: default;
}

.floating-workspace-tab-scroll {
  flex: 0 1 auto;
  min-width: 60px;
  max-width: calc(100% - 136px);
}

.workspace-content-tab.floating-workspace-tab {
  min-width: 96px;
  max-width: 196px;
  min-height: 30px;
}

.workspace-content-tab.floating-workspace-tab[data-active] {
  background: var(--au-surface);
  box-shadow: inset 0 0 0 1px var(--au-line);
}

.workspace-content-tab.floating-workspace-tab[data-switchable-project] {
  min-width: 112px;
  max-width: 216px;
}

.workspace-content-tab.floating-workspace-tab > [role='tab'] {
  min-height: 30px;
  height: 30px;
  padding: 0 30px 0 8px;
}

.workspace-content-tab.floating-workspace-tab[data-switchable-project] > [role='tab'] {
  padding-inline-end: 48px;
}

.workspace-content-tab.floating-workspace-tab > .workspace-tab-project-trigger.au-button {
  inset-inline-end: 26px;
  min-width: 20px;
  width: 20px;
  min-height: 20px;
  height: 20px;
}

.workspace-content-tab.floating-workspace-tab > .workspace-tab-project-trigger.au-button .lucide {
  width: 12px;
  height: 12px;
}

.workspace-content-tab.floating-workspace-tab > button:last-child.au-button {
  inset-inline-end: 5px;
  min-width: 20px;
  width: 20px;
  min-height: 20px;
  height: 20px;
}

.workspace-content-tab.floating-workspace-tab > button:last-child.au-button .lucide {
  width: 12px;
  height: 12px;
}

.floating-workspace-new-tab {
  flex: none;
}

.floating-workspace-actions {
  display: flex;
  align-items: center;
  gap: 2px;
  margin-left: auto;
  flex: none;
  -webkit-app-region: no-drag;
}

.floating-workspace-origin {
  flex: none;
}

.floating-workspace-body {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  background: var(--au-surface);
}

.floating-workspace-body > .workspace-dock-pane {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}

.floating-workspace-body > .workspace-dock-pane > .file-panel-embedded {
  flex: 1;
}

.floating-workspace-resize {
  position: absolute;
  z-index: 6;
  touch-action: none;
}

.floating-workspace-resize[data-dir='n'] {
  top: 0;
  left: 10px;
  right: 10px;
  height: 5px;
  cursor: ns-resize;
}

.floating-workspace-resize[data-dir='s'] {
  bottom: 0;
  left: 10px;
  right: 10px;
  height: 5px;
  cursor: ns-resize;
}

.floating-workspace-resize[data-dir='w'] {
  left: 0;
  top: 10px;
  bottom: 10px;
  width: 5px;
  cursor: ew-resize;
}

.floating-workspace-resize[data-dir='e'] {
  right: 0;
  top: 10px;
  bottom: 10px;
  width: 5px;
  cursor: ew-resize;
}

.floating-workspace-resize[data-dir='nw'] {
  top: 0;
  left: 0;
  width: 12px;
  height: 12px;
  cursor: nwse-resize;
}

.floating-workspace-resize[data-dir='ne'] {
  top: 0;
  right: 0;
  width: 12px;
  height: 12px;
  cursor: nesw-resize;
}

.floating-workspace-resize[data-dir='sw'] {
  bottom: 0;
  left: 0;
  width: 12px;
  height: 12px;
  cursor: nesw-resize;
}

.floating-workspace-resize[data-dir='se'] {
  bottom: 0;
  right: 0;
  width: 12px;
  height: 12px;
  cursor: nwse-resize;
}
</style>
