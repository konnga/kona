<script setup lang="ts">
import { t } from '../i18n'
import ActionButton from './ActionButton.vue'
import AgentIcon from './AgentIcon.vue'
import { ChevronDown, ChevronRight, Clock, Columns2, LayoutDashboard } from '@lucide/vue'
import { computed, onUnmounted, ref, watch } from 'vue'
import { BButton, BScrollArea, BSpinner } from '@buddy-ui/vue'
import type { Snapshot } from '../../../shared/protocol'
import type { NativeThread, NativeTurnActivity } from '../../../shared/native-history'
import type { PendingWork } from '../../../shared/tasks'
import type { NativeDiscoveryState } from '../native-discovery'
import {
  formatCompactDuration,
  sidebarAgentGroups,
  type SidebarAgentEntry,
} from '../sidebar-agent-overview'
import { startSessionDrag } from '../session-drag'

const STORAGE_KEY = 'kona.layout.agentDockCollapsed'

const props = withDefaults(defineProps<{
  snapshot: Snapshot
  discovery: NativeDiscoveryState
  activeId: string
  openSessionIds?: readonly string[]
  opening: string
  available: boolean
  observedActivity?: { sessionId: string; nativeId: string; activity: NativeTurnActivity } | null
  completedIds?: readonly string[]
  manualUnread?: ReadonlySet<string>
  scrollable?: boolean
}>(), {
  scrollable: true,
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

const now = ref(Date.now())
const timer = setInterval(() => {
  now.value = Date.now()
}, 15_000)
onUnmounted(() => clearInterval(timer))

const groups = computed(() => sidebarAgentGroups(props.snapshot, props.discovery, now.value, {
  observedActivity: props.observedActivity,
  completedUnreadIds: props.completedIds,
  manualUnread: props.manualUnread,
}))

const hasEntries = computed(() => groups.value.length > 0)
const summaryGroups = computed(() => groups.value.filter(group => group.key !== 'idle'))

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
  return [head, meta, entry.detail].filter(Boolean).join('\n')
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
    v-if="hasEntries"
    class="agent-dock"
    :data-collapsed="collapsed || undefined"
    :data-embedded="!scrollable || undefined"
    :aria-label="t('Agent 总览')"
  >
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
        <span>Agent</span>
        <span v-if="collapsed && summaryGroups.length" class="agent-dock-summary">
          <span v-for="group in summaryGroups" :key="group.key" class="agent-dock-badge" :data-tone="group.key">
            <span class="au-sr-only">{{ group.title }}</span><span class="agent-dock-dot" />{{ group.total }}
          </span>
        </span>
      </BButton>
      <ActionButton
        class="agent-dock-overview"
        variant="ghost"
        size="sm"
        icon-only
        :label="t('打开总览')"
        side="top"
        @click="emit('openOverview')"
      >
        <LayoutDashboard aria-hidden="true" />
      </ActionButton>
    </header>

    <component
      :is="scrollable ? BScrollArea : 'div'"
      v-if="!collapsed"
      v-bind="scrollable ? { label: t('活跃 Agent'), class: 'agent-dock-scroll' } : { class: 'agent-dock-plain' }"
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
              :title="rowTooltip(entry)"
              @pointerdown="beginDrag(entry, $event)"
              @click="activate(entry, $event)"
            >
              <AgentIcon :agent="entry.agentId" class="agent-dock-icon" />
              <span class="agent-dock-copy">
                <span class="agent-dock-project">{{ entry.project || entry.agentName }}</span>
              </span>
              <span v-if="timeText(entry)" class="agent-dock-time">{{ timeText(entry) }}</span>
              <span class="agent-dock-indicator" :data-status="entry.status" :aria-label="entry.statusLabel">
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
              :title="t('在分屏中打开')"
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
  margin: 6px -12px 0;
  padding: 6px 12px 2px;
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
  min-height: 28px;
}

.agent-dock-disclosure.au-button {
  flex: 1 1 auto;
  min-width: 0;
  justify-content: flex-start;
  gap: 5px;
  padding-inline: 6px;
  font-size: 12px;
  font-weight: 550;
  color: var(--au-text-secondary);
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

.agent-dock-overview {
  color: var(--au-text-secondary);
}

.agent-dock-header :deep(.au-button) {
  color: var(--au-text-secondary);
}

.agent-dock-overview .lucide {
  width: 14px;
  height: 14px;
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
  display: flex;
  align-items: baseline;
  gap: 4px;
  overflow: hidden;
}

.agent-dock-project {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--au-text);
  font-weight: 500;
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
