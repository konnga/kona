<script setup lang="ts">
import { t } from '../i18n'
import { onBeforeUnmount, ref, type Component } from 'vue'
import { BButton, BDisclosureGroup, BScrollArea } from '@buddy-ui/vue'
import { ChevronDown, ChevronRight, Folder, MessageSquare } from '@lucide/vue'
import AgentIcon from './AgentIcon.vue'

interface Choice { value: string; label: string; count?: number | undefined }
interface ProjectChoice extends Choice { path: string; agents: Choice[] }
const props = defineProps<{
  collapsed: boolean
  width?: number
  minWidth?: number
  maxWidth?: number
  page: string
  views: (Choice & { icon: Component })[]
  agent: string
  agents: Choice[]
  scope: string
  projects: ProjectChoice[]
  session: boolean
}>()
const emit = defineEmits<{
  navigate: [value: string]
  agent: [value: string]
  scope: [value: string, agent?: string]
  'update:width': [value: number]
  resetWidth: []
}>()
const agentsOpen = ref(true)
const projectsOpen = ref(true)
const expandedProjects = ref(new Set<string>())
function toggleProject(id: string) {
  if (expandedProjects.value.has(id)) expandedProjects.value.delete(id)
  else expandedProjects.value.add(id)
}

const resizeHandle = ref<HTMLElement>()
const dragging = ref(false)
let pointerId: number | null = null
let startX = 0
let startWidth = 0

function updateWidth(next: number) {
  const min = props.minWidth ?? 148
  const max = props.maxWidth ?? 360
  emit('update:width', Math.round(Math.max(min, Math.min(max, next))))
}

function onResizeDown(event: PointerEvent) {
  if (event.button !== 0 || !event.isPrimary || pointerId !== null || props.collapsed) return
  event.preventDefault()
  pointerId = event.pointerId
  startX = event.clientX
  startWidth = props.width ?? resizeHandle.value?.parentElement?.getBoundingClientRect().width ?? 200
  dragging.value = true
  resizeHandle.value?.focus({ preventScroll: true })
  resizeHandle.value?.setPointerCapture(event.pointerId)
}

function onResizeMove(event: PointerEvent) {
  if (event.pointerId === pointerId) updateWidth(startWidth + event.clientX - startX)
}

function finishResize() {
  const id = pointerId
  pointerId = null
  dragging.value = false
  if (id !== null && resizeHandle.value?.hasPointerCapture(id)) {
    resizeHandle.value.releasePointerCapture(id)
  }
}

function onResizeUp(event: PointerEvent) {
  if (event.pointerId === pointerId) {
    onResizeMove(event)
    finishResize()
  }
}

function onResizeCancel() {
  if (pointerId !== null) updateWidth(startWidth)
  finishResize()
}

function onResizeKey(event: KeyboardEvent) {
  if (event.key === 'Escape' && dragging.value) {
    event.preventDefault()
    event.stopPropagation()
    onResizeCancel()
    return
  }
  if (event.ctrlKey || event.metaKey || event.altKey || dragging.value) return
  const current = props.width ?? 200
  const min = props.minWidth ?? 148
  const max = props.maxWidth ?? 360
  const step = event.shiftKey ? 32 : 8
  if (event.key === 'ArrowLeft') updateWidth(current - step)
  else if (event.key === 'ArrowRight') updateWidth(current + step)
  else if (event.key === 'Home') updateWidth(min)
  else if (event.key === 'End') updateWidth(max)
  else return
  event.preventDefault()
}

onBeforeUnmount(finishResize)
</script>
<template>
  <aside
    class="cap-sidebar"
    :data-collapsed="collapsed || undefined"
    :style="!collapsed && width ? { width: `${width}px` } : undefined"
    :aria-label="t('管理侧栏')"
  >
    <BScrollArea class="cap-sidebar-scroll" :label="t('管理侧栏内容')">
      <nav class="cap-nav-list" :aria-label="t('管理视图')">
        <BButton v-for="item in views" :key="item.value" variant="ghost" size="sm"
          :aria-current="page === item.value ? 'page' : undefined" :aria-label="item.label"
          :title="collapsed ? item.label : undefined" @click="emit('navigate', item.value)">
          <component :is="item.icon" aria-hidden="true" />
          <template v-if="!collapsed"><span class="cap-nav-label">{{ item.label }}</span><span class="cap-nav-count">{{ item.count }}</span></template>
        </BButton>
      </nav>
      <div v-show="!collapsed" class="cap-context-nav">
        <BDisclosureGroup v-if="agents.length" v-model:open="agentsOpen" label="Agent" variant="plain">
          <div class="cap-nav-list" role="group" :aria-label="t('管理 Agent')">
            <BButton v-for="item in agents" :key="item.value" variant="ghost" size="sm" :aria-label="item.label"
              :aria-pressed="!page && scope === 'all' && agent === item.value" :title="item.label" @click="emit('agent', item.value)">
              <AgentIcon :agent="item.value" /><span class="cap-nav-label">{{ item.label }}</span><span class="cap-nav-count">{{ item.count }}</span>
            </BButton>
          </div>
        </BDisclosureGroup>
        <BDisclosureGroup v-if="projects.length || session" v-model:open="projectsOpen" :label="t('项目')" variant="plain">
          <div class="cap-nav-list" role="group" :aria-label="t('管理范围')">
            <div v-for="project in projects" :key="project.value" class="cap-project-group">
              <div class="cap-project-row">
                <BButton v-if="project.agents.length" variant="ghost" size="sm" icon-only class="cap-project-toggle"
                  :aria-expanded="expandedProjects.has(project.value)" :aria-label="t('展开或收起 ') + project.label + t(' 的 Agent')" @click="toggleProject(project.value)">
                  <ChevronDown v-if="expandedProjects.has(project.value)" aria-hidden="true" /><ChevronRight v-else aria-hidden="true" />
                </BButton>
                <BButton variant="ghost" size="sm" :aria-label="project.label" :title="project.path"
                  :aria-pressed="!page && scope === project.value && agent === 'all'" @click="emit('scope', project.value)">
                  <Folder aria-hidden="true" /><span class="cap-nav-label">{{ project.label }}</span><span class="cap-nav-count">{{ project.count }}</span>
                </BButton>
              </div>
              <div v-if="expandedProjects.has(project.value)" class="cap-project-agents" role="group" :aria-label="project.label + t(' 的 Agent')">
                <BButton v-for="item in project.agents" :key="item.value" variant="ghost" size="sm" :aria-label="item.label"
                  :aria-pressed="!page && scope === project.value && agent === item.value" @click="emit('scope', project.value, item.value)">
                  <AgentIcon :agent="item.value" /><span class="cap-nav-label">{{ item.label }}</span><span class="cap-nav-count">{{ item.count }}</span>
                </BButton>
              </div>
            </div>
            <BButton v-if="session" variant="ghost" size="sm" :aria-pressed="!page && scope === 'current'" @click="emit('scope', 'current')">
              <MessageSquare aria-hidden="true" /><span class="cap-nav-label">{{ t('当前会话') }}</span>
            </BButton>
          </div>
        </BDisclosureGroup>
      </div>
    </BScrollArea>
    <div
      v-if="!collapsed"
      ref="resizeHandle"
      class="cap-sidebar-resize"
      role="separator"
      tabindex="0"
      :aria-label="t('管理侧栏宽度')"
      aria-orientation="vertical"
      :aria-valuemin="minWidth ?? 148"
      :aria-valuemax="maxWidth ?? 360"
      :aria-valuenow="width ?? 200"
      :aria-valuetext="t('{0} 像素', { 0: width ?? 200 })"
      :data-dragging="dragging || undefined"
      :title="t('拖动调整侧栏宽度，双击恢复默认')"
      @pointerdown="onResizeDown"
      @pointermove="onResizeMove"
      @pointerup="onResizeUp"
      @pointercancel="onResizeCancel"
      @lostpointercapture="finishResize"
      @keydown="onResizeKey"
      @dblclick="emit('resetWidth')"
    />
  </aside>
</template>
<style scoped>
.cap-sidebar {
  position: relative;
  display: flex; flex-direction: column; flex: none; width: clamp(156px, 26cqw, 224px);
  min-height: 0; border-inline-end: 1px solid var(--au-line); background: var(--au-bg);
}
.cap-sidebar-scroll { flex: 1; min-height: 0; }
.cap-sidebar-scroll :deep(.au-scroll-area-content) { padding: 8px 6px 18px; }
.cap-nav-list, .cap-project-agents { display: grid; grid-template-columns: minmax(0, 1fr); gap: 1px; min-width: 0; }
.cap-context-nav { display: grid; grid-template-columns: minmax(0, 1fr); margin-block-start: 14px; gap: 12px; min-width: 0; }
.cap-project-group { min-width: 0; }
.cap-nav-list .au-button {
  justify-content: flex-start; min-width: 0; width: 100%; gap: 7px; padding: 5px 9px; border-radius: var(--au-radius-small);
  font-size: 13px; font-weight: 400; color: var(--au-text); --au-icon-size: 15px;
}
.cap-nav-label { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; text-align: left; }
.cap-nav-count { flex: none; margin-inline-start: auto; color: var(--au-text-secondary); font-size: 12px; font-variant-numeric: tabular-nums; }
.cap-nav-list .au-button:is([aria-current='page'], [aria-pressed='true']),
.cap-nav-list .au-button:is([aria-current='page'], [aria-pressed='true']):hover {
  background: var(--au-selection-surface);
  color: var(--au-text);
  font-weight: 500;
}
.cap-nav-list .au-button:is([aria-current='page'], [aria-pressed='true']) > .lucide {
  color: var(--au-accent-text, var(--au-accent));
}
.cap-context-nav :deep(.au-disclosure) { min-width: 0; }
.cap-context-nav :deep(.au-disclosure-trigger) { min-height: 28px; padding: 3px 7px; font-size: 12px; color: var(--au-text-secondary); }
.cap-context-nav :deep(.au-disclosure-content) { padding: 0; min-width: 0; }
.cap-project-row { display: flex; align-items: center; min-width: 0; }
.cap-project-row .cap-project-toggle { flex: none; width: 18px; padding: 0; justify-content: center; --au-icon-size: 12px; }
.cap-project-row > .au-button:not(.cap-project-toggle) { flex: 1; width: auto; min-width: 0; }
.cap-project-agents { padding-inline-start: 16px; }
.cap-sidebar[data-collapsed] { width: 46px; }
.cap-sidebar[data-collapsed] .cap-sidebar-scroll :deep(.au-scroll-area-content) { padding-inline: 2px; }
.cap-sidebar[data-collapsed] .cap-nav-list .au-button { justify-content: center; padding-inline: 0; }
.cap-sidebar-resize {
  position: absolute;
  inset-block: 0;
  inset-inline-end: -4px;
  width: 8px;
  z-index: 3;
  cursor: col-resize;
  touch-action: none;
  -webkit-app-region: no-drag;
  outline: none;
}
.cap-sidebar-resize::after {
  content: '';
  position: absolute;
  inset-block: 0;
  inset-inline-start: 4px;
  width: 1px;
  background: transparent;
  pointer-events: none;
}
.cap-sidebar-resize:is(:hover, :focus-visible, [data-dragging])::after {
  background: var(--au-accent);
}
.cap-sidebar-resize:focus-visible::after {
  width: 2px;
}
:global(.cap-workbench:has(.cap-sidebar-resize[data-dragging])),
:global(.cap-workbench:has(.cap-sidebar-resize[data-dragging]) *) {
  cursor: col-resize !important;
  user-select: none !important;
}
</style>
