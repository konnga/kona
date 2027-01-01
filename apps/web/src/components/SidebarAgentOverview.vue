<script setup lang="ts">
import { t } from '../i18n'
import ActionButton from './ActionButton.vue'
import AgentIcon from './AgentIcon.vue'
import NavigationResize from './NavigationResize.vue'
import { Check, ChevronDown, ChevronRight, Clock, Columns2, GitBranch, LayoutDashboard, SlidersHorizontal } from '@lucide/vue'
import { computed, onUnmounted, reactive, ref, watch } from 'vue'
import { BButton, BPopover, BScrollArea, BSpinner } from '@buddy-ui/vue'
import type { Snapshot } from '@kona/shared/protocol'
import type { NativeThread, NativeTurnActivity } from '@kona/shared/native-history'
import type { PendingWork } from '@kona/shared/tasks'
import { isScratchProject, projectWorkspace, type WorkspaceContext } from '@kona/shared/workspace'
import type { NativeDiscoveryState } from '../native-discovery'
import {
  DEFAULT_SIDEBAR_IDLE_LIMIT,
  formatCompactDuration,
  sidebarAgentGroups,
  type SidebarAgentEntry,
} from '../sidebar-agent-overview'
import { startSessionDrag } from '../session-drag'
import { readSessionGit } from '../session-status-read'
import type { SessionRowDisplay } from '../use-session-navigation'

const STORAGE_KEY = 'kona.layout.agentDockCollapsed'
const HEIGHT_KEY = 'kona.layout.agentDockHeight'
const MIN_DOCK_HEIGHT = 104
const MIN_PROJECTS_HEIGHT = 80
const MIN_ROW_HEIGHT = 28
const DISPLAY_MENU_RIGHT_SPACE = 226

const props = withDefaults(defineProps<{
  snapshot: Snapshot
  discovery: NativeDiscoveryState
  activeId: string
  openSessionIds?: readonly string[]
  opening: string
  available: boolean
  gitReadable: boolean
  observedActivity?: { sessionId: string; nativeId: string; activity: NativeTurnActivity } | null
  completedIds?: readonly string[]
  manualUnread?: ReadonlySet<string>
  scrollable?: boolean
}>(), {
  scrollable: true,
})

const rowDisplay = defineModel<SessionRowDisplay>('rowDisplay', { required: true })
const displayOptionsOpen = ref(false)
const displayOptionsSide = ref<'right' | 'bottom'>('right')
const displayOptionsAnchor = ref<HTMLElement>()
const displayFields = computed(() => {
  const { agentIcon, project, title, branch, activityTime, status } = rowDisplay.value
  return [
    { id: 'agentIcon', label: t('Agent 图标'), checked: agentIcon },
    { id: 'project', label: t('项目名称'), checked: project, disabled: !title },
    { id: 'title', label: t('会话标题'), checked: title, disabled: !project },
    { id: 'branch', label: t('分支名称'), checked: branch },
    { id: 'activityTime', label: t('活动时间'), checked: activityTime },
    { id: 'status', label: t('状态指示'), checked: status },
  ] satisfies { id: keyof SessionRowDisplay; label: string; checked: boolean; disabled?: boolean }[]
})

const emit = defineEmits<{
  select: [id: string]
  openPending: [item: PendingWork]
  openNative: [projectId: string, thread: NativeThread]
  splitSession: [id: string]
  splitNative: [projectId: string, thread: NativeThread]
  openOverview: []
}>()

function readCollapsed(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'true'
  } catch {
    return false
  }
}

const collapsed = ref(readCollapsed())
watch(collapsed, value => {
  try {
    localStorage.setItem(STORAGE_KEY, String(value))
  } catch {}
})

function readHeight() {
  try {
    const value = Number(localStorage.getItem(HEIGHT_KEY))
    if (Number.isFinite(value) && value >= MIN_DOCK_HEIGHT) return value
  } catch {}
}

const dock = ref<HTMLElement>()
const preferredHeight = ref(readHeight())
const previewHeight = ref<number>()
const customHeight = computed(() => previewHeight.value ?? preferredHeight.value)
const measuredHeight = ref(MIN_DOCK_HEIGHT)
const maxHeight = ref(MIN_DOCK_HEIGHT)
const resizable = computed(() => props.scrollable && !collapsed.value)
const dockHeight = computed(() => Math.min(customHeight.value ?? measuredHeight.value, maxHeight.value))
const idleLimit = computed(() => props.scrollable && customHeight.value !== undefined
  ? Math.max(DEFAULT_SIDEBAR_IDLE_LIMIT, Math.ceil(dockHeight.value / MIN_ROW_HEIGHT))
  : DEFAULT_SIDEBAR_IDLE_LIMIT)

watch(dock, (element, _, onCleanup) => {
  const projects = element?.parentElement?.querySelector('.sessions-scroll')
  if (!props.scrollable || !element || !projects) return
  const measure = () => {
    if (!element.offsetHeight) return
    measuredHeight.value = Math.max(MIN_DOCK_HEIGHT, element.offsetHeight)
    // The project list and the dock share the space below the navigation actions.
    const available = element.getBoundingClientRect().height + projects.getBoundingClientRect().height
    maxHeight.value = Math.max(MIN_DOCK_HEIGHT, Math.floor(available - MIN_PROJECTS_HEIGHT))
  }
  let frame = 0
  const observer = new ResizeObserver(() => {
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(measure)
  })
  measure()
  observer.observe(element)
  observer.observe(projects)
  onCleanup(() => { observer.disconnect(); cancelAnimationFrame(frame) })
})

function saveHeight(value: number | undefined) {
  preferredHeight.value = value
  previewHeight.value = undefined
  try {
    if (value === undefined) localStorage.removeItem(HEIGHT_KEY)
    else localStorage.setItem(HEIGHT_KEY, String(value))
  } catch {}
}

const now = ref(Date.now())
const timer = setInterval(() => {
  now.value = Date.now()
}, 15_000)
onUnmounted(() => clearInterval(timer))

const groups = computed(() => sidebarAgentGroups(props.snapshot, props.discovery, now.value, {
  idleLimit: idleLimit.value,
  observedActivity: props.observedActivity,
  completedUnreadIds: props.completedIds,
  manualUnread: props.manualUnread,
}))

const summaryGroups = computed(() => groups.value.filter(group => group.key !== 'idle'))

const branchWorkspaces = computed(() => {
  const workspaces = new Map<string, WorkspaceContext>()
  if (!rowDisplay.value.branch || collapsed.value || !props.gitReadable) return workspaces
  const sessions = new Map(props.snapshot.sessions.map(session => [session.id, session]))
  const projects = new Map(props.snapshot.projects.map(project => [project.id, project]))
  for (const group of groups.value) for (const entry of group.entries) {
    if (isScratchProject(entry.projectId)) continue
    const project = projects.get(entry.projectId)
    const workspace = entry.sessionId ? sessions.get(entry.sessionId) : project && projectWorkspace(project)
    if (workspace) workspaces.set(entry.key, workspace)
  }
  return workspaces
})
const branchTargets = computed(() => {
  const targets = new Map<string, string>()
  for (const { cwd, id } of branchWorkspaces.value.values()) {
    const previous = targets.get(cwd)
    if (!previous || id < previous) targets.set(cwd, id)
  }
  return targets
})
const branches = reactive(new Map<string, string>())
watch(() => JSON.stringify([...branchTargets.value].sort()), (_, _previous, onCleanup) => {
  const targets = branchTargets.value
  for (const cwd of branches.keys()) if (!targets.has(cwd)) branches.delete(cwd)
  if (!targets.size) return
  let stopped = false
  let runningPoll = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const schedule = () => {
    clearTimeout(timer)
    if (stopped || document.hidden) return
    timer = setTimeout(() => { void refreshBranches() }, 15_000)
  }
  async function refreshBranches() {
    if (stopped || runningPoll || document.hidden) return
    const bridge = window.desktop
    if (!bridge) return
    runningPoll = true
    try {
      for (const [cwd, id] of targets) {
        const value = await readSessionGit(bridge, id, false).then(result => result.value).catch(() => undefined)
        if (stopped) return
        if (value?.state === 'ready') {
          if (value.branch) branches.set(cwd, value.branch)
          else branches.delete(cwd)
        } else if (value?.state === 'not-git' || value?.state === 'no-git') {
          branches.delete(cwd)
        }
      }
    } finally {
      runningPoll = false
      schedule()
    }
  }
  const onVisible = () => {
    if (document.hidden) clearTimeout(timer)
    else void refreshBranches()
  }
  document.addEventListener('visibilitychange', onVisible)
  window.addEventListener('focus', onVisible)
  onCleanup(() => {
    stopped = true
    clearTimeout(timer)
    document.removeEventListener('visibilitychange', onVisible)
    window.removeEventListener('focus', onVisible)
  })
  void refreshBranches()
}, { immediate: true })

function branchFor(entry: SidebarAgentEntry) {
  const workspace = branchWorkspaces.value.get(entry.key)
  return workspace && branches.get(workspace.cwd)
}

function setFieldVisible(id: keyof SessionRowDisplay, event: Event) {
  const input = event.currentTarget as HTMLInputElement
  rowDisplay.value = { ...rowDisplay.value, [id]: input.checked }
}

function placeDisplayOptions() {
  const right = displayOptionsAnchor.value?.getBoundingClientRect().right ?? 0
  displayOptionsSide.value = window.innerWidth - right >= DISPLAY_MENU_RIGHT_SPACE ? 'right' : 'bottom'
}

function isDisabled(entry: SidebarAgentEntry): boolean {
  return !entry.sessionId && (!props.available || props.opening === entry.key)
}

function isSelected(entry: SidebarAgentEntry): boolean {
  return Boolean(entry.sessionId && entry.sessionId === props.activeId)
}

function isOpenInPane(entry: SidebarAgentEntry): boolean {
  return Boolean(entry.sessionId && props.openSessionIds?.includes(entry.sessionId) && entry.sessionId !== props.activeId)
}

function timeText(entry: SidebarAgentEntry): string {
  return formatCompactDuration(
    entry.timestamp,
    now.value,
    entry.status === 'working' || entry.status === 'completed' ? 'elapsed' : 'relative',
  )
}

function rowTooltip(entry: SidebarAgentEntry): string {
  const head = entry.project ? `${entry.project} · ${entry.title}` : entry.title
  const meta = [entry.agentName, entry.statusLabel].filter(Boolean).join(' · ')
  return [head, branchFor(entry), meta, entry.detail].filter(Boolean).join('\n')
}

function openSplit(entry: SidebarAgentEntry) {
  if (isDisabled(entry)) return
  if (entry.sessionId) {
    emit('splitSession', entry.sessionId)
    return
  }
  if (entry.thread) {
    emit('splitNative', entry.projectId, entry.thread)
  }
}

function beginDrag(entry: SidebarAgentEntry, event: PointerEvent) {
  if (isDisabled(entry)) return
  if (entry.sessionId) {
    startSessionDrag({
      kind: 'session',
      sessionId: entry.sessionId,
      title: entry.title,
      agentId: entry.agentId,
      project: entry.project || undefined,
    }, event)
    return
  }
  if (entry.thread) {
    startSessionDrag({
      kind: 'native',
      projectId: entry.projectId,
      thread: entry.thread,
      title: entry.title,
      agentId: entry.agentId,
      project: entry.project || undefined,
    }, event)
  }
}

function activate(entry: SidebarAgentEntry, event?: MouseEvent) {
  if (isDisabled(entry)) return
  if (event && (event.metaKey || event.ctrlKey)) {
    openSplit(entry)
    return
  }
  if (entry.group === 'attention' && entry.pending) {
    emit('openPending', entry.pending)
    return
  }
  if (entry.sessionId) {
    emit('select', entry.sessionId)
    return
  }
  if (entry.thread) {
    emit('openNative', entry.projectId, entry.thread)
  }
}
</script>

<template>
  <section
    v-if="groups.length"
    ref="dock"
    :id="scrollable ? 'sidebar-sessions' : undefined"
    class="agent-dock"
    :style="resizable && customHeight !== undefined ? { height: dockHeight + 'px', maxHeight: 'none' } : undefined"
    :data-collapsed="collapsed || undefined"
    :data-embedded="!scrollable || undefined"
    :aria-label="t('会话')"
  >
    <NavigationResize
      v-if="resizable"
      edge="top"
      :model-value="dockHeight"
      :min="MIN_DOCK_HEIGHT"
      :max="maxHeight"
      @update:model-value="previewHeight = $event"
      @commit="saveHeight(customHeight)"
      @cancel="previewHeight = undefined"
      @reset="saveHeight(undefined)"
    />
    <header class="agent-dock-header">
      <BButton
        class="agent-dock-disclosure"
        variant="ghost"
        size="sm"
        :aria-expanded="!collapsed"
        @click="collapsed = !collapsed"
      >
        <ChevronRight v-if="collapsed" aria-hidden="true" />
        <ChevronDown v-else aria-hidden="true" />
        <span>{{ t('会话') }}</span>
        <span v-if="collapsed && summaryGroups.length" class="agent-dock-summary">
          <span v-for="group in summaryGroups" :key="group.key" class="agent-dock-badge" :data-tone="group.key">
            <span class="au-sr-only">{{ group.title }}</span><span class="agent-dock-dot" />{{ group.total }}
          </span>
        </span>
      </BButton>
      <div ref="displayOptionsAnchor" class="agent-dock-actions">
        <ActionButton variant="ghost" size="sm" icon-only :label="t('打开总览')" @click="emit('openOverview')">
          <LayoutDashboard aria-hidden="true" />
        </ActionButton>
        <BPopover
          v-model:open="displayOptionsOpen"
          :label="t('显示选项')"
          :side="displayOptionsSide"
          :align="displayOptionsSide === 'right' ? 'start' : 'end'"
          :width="190"
          class="agent-dock-display-menu"
        >
          <template #trigger>
            <ActionButton
              variant="ghost"
              size="sm"
              icon-only
              :label="t('显示选项')"
              :tooltip-disabled="displayOptionsOpen"
              @click.capture="placeDisplayOptions"
            >
              <SlidersHorizontal aria-hidden="true" />
            </ActionButton>
          </template>
          <label
            v-for="field in displayFields"
            :key="field.id"
            class="au-menu-item agent-dock-display-option"
            :data-disabled="field.disabled || undefined"
          >
            <input
              type="checkbox"
              class="au-sr-only"
              :checked="field.checked"
              :disabled="field.disabled"
              @change="setFieldVisible(field.id, $event)"
            />
            <span class="au-menu-check" aria-hidden="true"><Check v-if="field.checked" /></span>
            <span>{{ field.label }}</span>
          </label>
        </BPopover>
      </div>
    </header>

    <component
      :is="scrollable ? BScrollArea : 'div'"
      v-if="!collapsed"
      v-bind="scrollable ? { label: t('会话'), class: 'agent-dock-scroll' } : { class: 'agent-dock-plain' }"
    >
      <div class="agent-dock-body">
        <div v-for="group in groups" :key="group.key" class="agent-dock-group" :data-group="group.key">
          <div class="agent-dock-group-heading">
            <span>{{ group.title }}</span>
            <span class="agent-dock-group-count">{{ group.total }}</span>
          </div>
          <div
            v-for="entry in group.entries"
            :key="entry.key"
            class="agent-dock-item"
            :data-active="isSelected(entry) ? '' : undefined"
            :data-open-pane="isOpenInPane(entry) ? '' : undefined"
          >
            <button
              type="button"
              class="agent-dock-row"
              :disabled="isDisabled(entry)"
              :data-active="isSelected(entry) ? '' : undefined"
              :data-status="entry.status"
              :data-session-id="entry.sessionId"
              :aria-current="isSelected(entry) ? 'page' : undefined"
              :aria-description="rowTooltip(entry)"
              @pointerdown="beginDrag(entry, $event)"
              @click="activate(entry, $event)"
            >
              <AgentIcon v-if="rowDisplay.agentIcon" :agent="entry.agentId" class="agent-dock-icon" />
              <span class="agent-dock-copy" :data-stacked="(rowDisplay.title && (rowDisplay.project || Boolean(branchFor(entry)))) || undefined">
                <span v-if="rowDisplay.title" class="agent-dock-title">{{ entry.title }}</span>
                <span v-if="rowDisplay.project || branchFor(entry)" class="agent-dock-meta">
                  <span v-if="rowDisplay.project" class="agent-dock-project">{{ entry.project || entry.agentName }}</span>
                  <span v-if="branchFor(entry)" class="agent-dock-branch">
                    <GitBranch aria-hidden="true" />
                    <span>{{ branchFor(entry) }}</span>
                  </span>
                </span>
              </span>
              <span v-if="rowDisplay.activityTime && timeText(entry)" class="agent-dock-time">{{ timeText(entry) }}</span>
              <span
                v-if="rowDisplay.status || opening === entry.key"
                class="agent-dock-indicator"
                :data-status="entry.status"
                :aria-label="opening === entry.key ? t('正在打开会话') : entry.statusLabel"
              >
                <BSpinner
                  v-if="entry.status === 'working' || opening === entry.key"
                  size="sm"
                  :label="opening === entry.key ? t('正在打开会话') : entry.statusLabel"
                  class="agent-dock-spinner"
                />
                <Clock v-else-if="entry.status === 'queued'" class="agent-dock-queued-icon" aria-hidden="true" />
                <span v-else-if="entry.status === 'idle'" class="agent-dock-ring" aria-hidden="true" />
                <span v-else class="agent-dock-dot" aria-hidden="true" />
              </span>
            </button>
            <button
              v-if="!isDisabled(entry)"
              type="button"
              class="agent-dock-split-btn"
              :aria-label="t('在分屏中打开')"
              @click.stop="openSplit(entry)"
            >
              <Columns2 aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
    </component>
  </section>
</template>

<style scoped>
.agent-dock {
  position: relative;
  z-index: 1;
  flex: 0 1 auto;
  min-height: 0;
  max-height: 44%;
  display: flex;
  flex-direction: column;
  margin: 6px -8px 0;
  padding: 6px 8px 2px;
  border-top: 1px solid var(--au-line);
}

.agent-dock[data-embedded] {
  max-height: none;
  margin: 12px 0 0;
  padding: 8px 0 4px;
}

.agent-dock-header {
  display: flex;
  align-items: center;
  gap: 4px;
  flex: none;
  height: 32px;
  min-height: 32px;
  padding: 0 4px 0 0;
  border-radius: calc(var(--au-radius) - 4px);
  position: relative;
  isolation: isolate;
}
.agent-dock-header::before {
  content: '';
  position: absolute;
  inset-block: 1px;
  inset-inline: 0;
  z-index: -1;
  border-radius: inherit;
  background: transparent;
  transition: background-color 120ms ease;
  pointer-events: none;
}
.agent-dock-header:hover::before {
  background: var(--au-item-hover);
}

.agent-dock-disclosure.au-button {
  flex: 1 1 auto;
  min-width: 0;
  height: 32px;
  min-height: 32px;
  justify-content: flex-start;
  gap: 5px;
  padding-inline: 6px;
  font-size: 12px;
  font-weight: 550;
  color: var(--au-text-secondary);
}

.agent-dock-disclosure.au-button:is(:hover, :active) {
  background: transparent;
}

.agent-dock-header:hover .agent-dock-disclosure.au-button {
  color: var(--au-text);
}

.agent-dock-disclosure .lucide {
  width: 12px;
  height: 12px;
}

.agent-dock-summary {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  margin-left: 2px;
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  color: var(--au-text-secondary);
}

.agent-dock-badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.agent-dock-badge[data-tone='attention'],
.agent-dock-badge[data-tone='working'] {
  color: var(--au-warning);
}

.agent-dock-badge[data-tone='completed'] {
  color: var(--au-accent);
}

.agent-dock-badge[data-tone='working'] .agent-dock-dot {
  background: transparent;
  border: 1px solid currentColor;
}

.agent-dock-badge .agent-dock-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: currentColor;
}

.agent-dock-actions {
  display: flex;
  align-items: center;
  flex: none;
  gap: 2px;
}

.agent-dock-actions :deep(.au-button) {
  width: 24px;
  min-width: 24px;
  height: 24px;
  min-height: 24px;
  padding: 0;
  color: var(--au-text-secondary);
}

.agent-dock-actions :deep(.au-button .lucide) {
  width: 14px;
  height: 14px;
}

.agent-dock-actions :deep(.au-button[aria-expanded='true']) {
  color: var(--au-text);
  background: var(--au-selection-surface);
}

/* Clear the space between the trigger and the navigation divider. */
:global(.agent-dock-display-menu[data-side='right']) {
  margin-left: 16px;
}

:global(.agent-dock-display-menu .au-popover-scroll > .au-scroll-area-viewport) {
  padding: var(--au-menu-padding);
}

.agent-dock-display-option:not([data-disabled]):hover,
.agent-dock-display-option:has(:focus-visible) {
  background: color-mix(in srgb, var(--au-text) 8%, transparent);
}

.agent-dock-display-option .lucide {
  width: 100%;
  height: 100%;
}

.agent-dock-scroll {
  flex: 1 1 auto;
  min-height: 0;
  margin-inline: -12px;
}

.agent-dock-scroll > :deep(.au-scroll-area-viewport > .au-scroll-area-content) {
  padding: 2px 12px 4px;
}

.agent-dock-body {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.agent-dock-group {
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.agent-dock-group-heading {
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 4px 6px 2px;
  font-size: 11px;
  font-weight: 550;
  line-height: 1.3;
  color: var(--au-text-secondary);
  user-select: none;
}

.agent-dock-group[data-group='attention'] .agent-dock-group-heading,
.agent-dock-group[data-group='working'] .agent-dock-group-heading {
  color: var(--au-warning);
}

.agent-dock-group[data-group='completed'] .agent-dock-group-heading {
  color: var(--au-accent-text);
}

.agent-dock-group-count {
  font-variant-numeric: tabular-nums;
  opacity: 0.72;
}

.agent-dock-item {
  position: relative;
  display: flex;
  align-items: center;
  border-radius: var(--au-radius-control);
  transition: background-color 120ms ease;
}

.agent-dock-item:hover,
.agent-dock-item:focus-within {
  background: color-mix(in srgb, var(--au-selection-surface) 75%, transparent);
}

.agent-dock-item[data-active] {
  background: var(--au-selection-surface);
}

.agent-dock-item[data-open-pane] {
  background: color-mix(in srgb, var(--au-selection-surface) 45%, transparent);
}

.agent-dock-row {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: 1 1 auto;
  min-width: 0;
  min-height: 28px;
  padding: 0 6px;
  border: 0;
  border-radius: inherit;
  background: transparent;
  color: var(--au-text);
  font-size: 12.5px;
  line-height: 1.3;
  text-align: left;
}

.agent-dock-row:focus-visible {
  outline: none;
  box-shadow: inset 0 0 0 1.5px var(--au-focus-ring, var(--au-accent));
}

.agent-dock-row:disabled {
  opacity: 0.52;
  cursor: default;
}

.agent-dock-split-btn {
  display: none;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 22px;
  height: 22px;
  margin-right: 3px;
  padding: 0;
  border: 0;
  border-radius: var(--au-radius-small);
  background: transparent;
  color: var(--au-text-secondary);
}

.agent-dock-split-btn .lucide {
  width: 13px;
  height: 13px;
}

.agent-dock-item:hover .agent-dock-split-btn,
.agent-dock-item:focus-within .agent-dock-split-btn {
  display: inline-flex;
}

.agent-dock-item:hover .agent-dock-time,
.agent-dock-item:focus-within .agent-dock-time {
  display: none;
}

.agent-dock-split-btn:hover,
.agent-dock-split-btn:focus-visible {
  background: color-mix(in srgb, var(--au-text) 10%, transparent);
  color: var(--au-text);
  outline: none;
}

.agent-dock-icon {
  --au-icon-size: 14px;
  width: 14px;
  height: 14px;
  flex: none;
}

.agent-dock-copy {
  flex: 1 1 auto;
  min-width: 0;
}

.agent-dock-title,
.agent-dock-project {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--au-text);
  font-weight: 500;
}

.agent-dock-copy[data-stacked] {
  padding-block: 3px;
}

.agent-dock-meta {
  display: flex;
  align-items: center;
  gap: 8px;
}

.agent-dock-meta:has(> .agent-dock-branch) > .agent-dock-project {
  flex: none;
  max-width: 50%;
}

.agent-dock-title + .agent-dock-meta .agent-dock-project,
.agent-dock-branch {
  color: var(--au-text-secondary);
  font-size: 11px;
  font-weight: 400;
}

.agent-dock-branch {
  display: flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
}

.agent-dock-branch .lucide {
  flex: none;
  width: 11px;
  height: 11px;
}

.agent-dock-branch span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.agent-dock-time {
  flex: none;
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  color: var(--au-text-tertiary, var(--au-text-secondary));
  opacity: 0.78;
}

.agent-dock-indicator {
  flex: none;
  width: 14px;
  height: 14px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.agent-dock-spinner {
  --au-spinner-size: 12px;
  color: var(--au-warning);
}

.agent-dock-queued-icon {
  width: 12px;
  height: 12px;
  color: var(--au-text-secondary);
}

.agent-dock-ring {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  border: 1.5px solid color-mix(in srgb, var(--au-text-secondary) 46%, transparent);
}

.agent-dock-indicator .agent-dock-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--au-accent);
}

.agent-dock-indicator[data-status='completed'] .agent-dock-dot {
  width: 8px;
  height: 8px;
}

.agent-dock-indicator[data-status='awaiting'] .agent-dock-dot,
.agent-dock-indicator[data-status='review'] .agent-dock-dot {
  background: var(--au-warning);
}

.agent-dock-indicator[data-status='error'] .agent-dock-dot {
  background: var(--au-danger);
}
</style>
