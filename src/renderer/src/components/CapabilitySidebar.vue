<script setup lang="ts">
import { t } from '../i18n'
import { onBeforeUnmount, ref, type Component } from 'vue'
import { BButton, BDisclosureGroup, BScrollArea } from '@buddy-ui/vue'
import { Folder, FolderOpen, MessageSquare } from '@lucide/vue'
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
function clickProject(project: ProjectChoice) {
  if (project.agents.length) toggleProject(project.value)
  emit('scope', project.value)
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
  if (event.pointerId === pointerId) updateWidth(startWidth - (event.clientX - startX))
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
  if (event.key === 'ArrowLeft') updateWidth(current + step)
  else if (event.key === 'ArrowRight') updateWidth(current - step)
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
    <BScrollArea class="cap-sidebar-scroll" :label="t('管理侧栏内容')">
      <nav class="cap-nav-list" :aria-label="t('管理视图')">
        <BButton v-for="item in views" :key="item.value" variant="ghost" size="sm"
          :aria-current="page === item.value ? 'page' : undefined" :aria-label="item.label"
          :title="collapsed ? item.label : undefined" @click="emit('navigate', item.value)">
          <component :is="item.icon" aria-hidden="true" />
          <template v-if="!collapsed"><span class="cap-nav-label">{{ item.label }}</span><span class="cap-nav-count" :data-zero="item.count === 0 || undefined">{{ item.count }}</span></template>
        </BButton>
      </nav>
      <div v-show="!collapsed" class="cap-context-nav">
        <BDisclosureGroup v-if="agents.length" v-model:open="agentsOpen" label="Agent" variant="plain">
          <div class="cap-nav-list" role="group" :aria-label="t('管理 Agent')">
            <BButton v-for="item in agents" :key="item.value" variant="ghost" size="sm" :aria-label="item.label"
              :aria-pressed="!page && scope === 'all' && agent === item.value" :title="item.label" @click="emit('agent', item.value)">
              <AgentIcon :agent="item.value" /><span class="cap-nav-label">{{ item.label }}</span><span class="cap-nav-count" :data-zero="item.count === 0 || undefined">{{ item.count }}</span>
            </BButton>
          </div>
        </BDisclosureGroup>
        <BDisclosureGroup v-if="projects.length || session" v-model:open="projectsOpen" :label="t('项目')" variant="plain">
          <div class="cap-nav-list" role="group" :aria-label="t('管理范围')">
            <div v-for="project in projects" :key="project.value" class="cap-project-group">
              <BButton
                variant="ghost"
                size="sm"
                :aria-label="project.label"
                :title="project.path"
                :aria-expanded="project.agents.length ? expandedProjects.has(project.value) : undefined"
                :aria-pressed="!page && scope === project.value && agent === 'all'"
                @click="clickProject(project)"
              >
                <FolderOpen v-if="project.agents.length && expandedProjects.has(project.value)" aria-hidden="true" /><Folder v-else aria-hidden="true" />
                <span class="cap-nav-label">{{ project.label }}</span>
                <span class="cap-nav-count" :data-zero="project.count === 0 || undefined">{{ project.count }}</span>
              </BButton>
              <div v-if="expandedProjects.has(project.value)" class="cap-project-agents" role="group" :aria-label="project.label + t(' 的 Agent')">
                <BButton v-for="item in project.agents" :key="item.value" variant="ghost" size="sm" :aria-label="item.label"
                  :aria-pressed="!page && scope === project.value && agent === item.value" @click="emit('scope', project.value, item.value)">
                  <AgentIcon :agent="item.value" /><span class="cap-nav-label">{{ item.label }}</span><span class="cap-nav-count" :data-zero="item.count === 0 || undefined">{{ item.count }}</span>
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
  </aside>
</template>
<style scoped>
.cap-sidebar {
  position: relative;
  display: flex; flex-direction: column; flex: none; width: clamp(156px, 26cqw, 224px);
  min-height: 0; border-inline-start: 1px solid var(--au-line); background: var(--au-bg);
}
.cap-sidebar-scroll { flex: 1; min-height: 0; }
.cap-sidebar-scroll :deep(.au-scroll-area-content) { padding: 10px 8px 18px; }
.cap-nav-list, .cap-project-agents { display: grid; grid-template-columns: minmax(0, 1fr); gap: 2px; min-width: 0; }
.cap-context-nav {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  margin-block-start: 12px;
  padding-block-start: 12px;
  border-top: 1px solid var(--au-line);
  gap: 14px;
  min-width: 0;
}
.cap-project-group { display: grid; grid-template-columns: minmax(0, 1fr); gap: 2px; min-width: 0; }
.cap-nav-list .au-button {
  justify-content: flex-start; min-width: 0; width: 100%; gap: 7px; padding: 5px 9px; border-radius: var(--au-radius-small);
  font-size: 13px; font-weight: 400; color: var(--au-text); --au-icon-size: 15px;
}
.cap-project-agents .au-button {
  min-height: 28px;
  padding: 3px 8px;
  font-size: 12.5px;
  color: var(--au-text-secondary);
  --au-icon-size: 14px;
}
.cap-project-agents .au-button:hover:not(:disabled) {
  color: var(--au-text);
}
.cap-nav-label { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; text-align: left; }
.cap-nav-count { flex: none; margin-inline-start: auto; color: var(--au-text-secondary); font-size: 12px; font-variant-numeric: tabular-nums; }
.cap-nav-count[data-zero] { color: var(--au-text-tertiary); }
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
.cap-context-nav :deep(.au-disclosure[data-variant='plain'] > .au-disclosure-trigger) {
  min-height: 24px;
  padding: 2px 9px;
  gap: 6px;
  border-radius: var(--au-radius-small);
  font-size: 12px;
  font-weight: 500;
  color: var(--au-text-secondary);
  transition: color 120ms ease;
}
.cap-context-nav :deep(.au-disclosure[data-variant='plain'] > .au-disclosure-trigger:hover:not(:disabled)) {
  background: transparent;
  color: var(--au-text);
}
.cap-context-nav :deep(.au-disclosure-chevron) {
  order: 1;
  margin-inline-start: auto;
  width: 12px;
  height: 12px;
  opacity: 0;
  transition: opacity 120ms ease, transform var(--au-duration) var(--au-ease);
}
.cap-context-nav :deep(.au-disclosure-trigger:is(:hover, :focus-visible) .au-disclosure-chevron) {
  opacity: 0.85;
}
.cap-context-nav :deep(.au-disclosure-trigger[data-state='closed'] .au-disclosure-chevron) {
  opacity: 0.65;
}
.cap-context-nav :deep(.au-disclosure[data-variant='plain'] > .au-disclosure-content) {
  padding: 4px 0 0;
  min-width: 0;
}
.cap-project-agents {
  margin-inline-start: 16px;
  margin-block: 2px 4px;
  padding-inline-start: 10px;
  border-inline-start: 1px solid var(--au-line);
}
.cap-sidebar[data-collapsed] { width: 46px; }
.cap-sidebar[data-collapsed] .cap-sidebar-scroll :deep(.au-scroll-area-content) { padding-inline: 4px; }
.cap-sidebar[data-collapsed] .cap-nav-list .au-button { justify-content: center; padding-inline: 0; }
.cap-sidebar-resize {
  position: absolute;
  inset-block: 0;
  inset-inline-start: -4px;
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
  inset-inline-end: 4px;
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
