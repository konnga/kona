<script setup lang="ts">
import ActionButton from './ActionButton.vue'
import AgentIcon from './AgentIcon.vue'
import EmptyStateIllustration from './EmptyStateIllustration.vue'
import SortableList from './SortableList.vue'
import { Ellipsis, FolderOpen, Info, Plus, RefreshCw } from '@lucide/vue'
import { computed, onUnmounted, ref } from 'vue'
import { BMenu, BPopover, BTreeView, type MenuEntry } from '@buddy-ui/vue'
import SessionNavigationLabel from './SessionNavigationLabel.vue'
import type { AgentId, Snapshot } from '../../../shared/protocol'
import type { NativeThread, NativeTurnActivity } from '../../../shared/native-history'
import type { NativeDiscoveryState } from '../native-discovery'
import {
  agentNavigationKey, moveNavigationItem, navigationGroups, recentSessionLimit, replaceNavigationOrder, sessionPreview, sidebarProjects, sidebarSessions,
  type NavigationAgent, type NavigationProject, type NavigationSession, type NavigationTreeNode,
} from '../session-navigation'
import { sessionScope, type SessionNavigationState } from '../use-session-navigation'

const props = defineProps<{
  snapshot: Snapshot
  discovery: NativeDiscoveryState
  navigation: SessionNavigationState
  activeId: string
  archived: boolean
  query: string
  opening: string
  openError: { projectId: string; agentId: AgentId; message: string } | null
  available: boolean
  observedActivity?: { sessionId: string; nativeId: string; activity: NativeTurnActivity } | null
  completedIds?: readonly string[]
}>()
const emit = defineEmits<{
  select: [id: string]
  create: [projectId: string, agentId?: AgentId]
  openNative: [projectId: string, thread: NativeThread]
  history: [projectId: string]
  refresh: [projectId: string, agentId?: AgentId]
  more: [projectId: string, agentId: AgentId]
  reorderAgents: [ids: readonly AgentId[]]
}>()

const preferences = computed(() => props.navigation.preferences)
const completedSet = computed(() => new Set(props.completedIds ?? []))
function isCompletedUnread(node: NavigationTreeNode | undefined) {
  return node?.kind === 'session' && !!node.row.session && completedSet.value.has(node.row.session.id)
}
const grouped = computed(() => preferences.value.grouping === 'agent')
const searching = computed(() => !!props.query.trim())
const collapsed = computed(() => new Set(preferences.value.collapsed))
const expanded = (id: string) => searching.value || !collapsed.value.has(id)
const now = ref(Date.now())
const clock = setInterval(() => { now.value = Date.now() }, 1000)
onUnmounted(() => clearInterval(clock))

const projects = computed(() => sidebarProjects(
  navigationGroups(props.snapshot, props.discovery, props.archived, props.query),
  preferences.value.projectOrder,
))
const projectsById = computed(() => new Map(projects.value.map(project => [project.project.id, project])))
const pinnedIds = computed(() => new Set(props.archived ? [] : preferences.value.pinned))
const rowsByProject = computed(() => new Map(projects.value.map(({ project, rows }) => {
  const remaining = rows.filter(row => !pinnedIds.value.has(row.key))
  const saved = preferences.value.sessionOrders[sessionScope(project.id, props.archived)]
  return [project.id, preferences.value.sort === 'manual' ? sidebarSessions(remaining, saved ?? []) : remaining]
})))

function displayedAgents(project: NavigationProject) {
  return project.agents.filter(agent => agent.rows.some(row => !pinnedIds.value.has(row.key)) || !!agent.scan?.error || !!agent.scan?.cursor)
}
function sessionRows(projectId: string, agentId?: AgentId) {
  const rows = rowsByProject.value.get(projectId) ?? []
  return agentId ? rows.filter(row => row.agentId === agentId) : rows
}
function sessionAgent(node: Extract<NavigationTreeNode, { kind: 'session' }>) {
  return grouped.value && !node.pinned ? node.row.agentId : undefined
}
const projectName = (id: string) => projectsById.value.get(id)?.project.name ?? '项目'

const tree = computed(() => {
  const nodes = new Map<string, NavigationTreeNode>()
  function add(node: NavigationTreeNode) {
    nodes.set(node.id, node)
    return node
  }
  function session(projectId: string, row: NavigationSession, pinned = false) {
    return add({
      id: row.key, label: row.title, kind: 'session', projectId, row, pinned,
      disabled: !row.session && (!props.available || props.opening === row.key),
    })
  }
  function sessionChildren(projectId: string, agents: readonly NavigationAgent[], agentId?: AgentId) {
    const scope = sessionScope(projectId, props.archived, agentId)
    const rows = sessionRows(projectId, agentId)
    const older = agents.some(({ scan }) => scan?.cursor && !scan.error)
    const limit = props.navigation.limits[scope] ?? recentSessionLimit
    const visible = searching.value ? rows : sessionPreview(rows, limit, props.activeId, older)
    const children = visible.map(row => session(projectId, row))
    if (!searching.value && (visible.length < rows.length || older)) {
      const loading = visible.length === rows.length && agents.some(({ scan }) => scan?.cursor && (scan.loading || scan.queued))
      children.push(add({
        id: 'more:' + scope, label: loading ? '正在读取会话…' : '显示更多', kind: 'more', projectId,
        ...(agentId ? { agentId } : {}),
        disabled: loading || (visible.length === rows.length && !props.available),
      }))
    }
    const error = props.openError
    if (error?.projectId === projectId && (!agentId || error.agentId === agentId))
      children.push(add({ id: 'error:' + projectId, label: error.message, kind: 'open-error', projectId, disabled: true }))
    for (const agent of agents) if (agent.scan?.error)
      children.push(add({
        id: 'scan:' + agent.key, label: '未能读取 ' + agent.name + ' 会话', kind: 'scan-error', projectId, agent,
      }))
    return children
  }
  const items: NavigationTreeNode[] = []
  const pinned = new Map(projects.value.flatMap(({ project, rows }) =>
    rows.filter(row => pinnedIds.value.has(row.key)).map(row => [row.key, { projectId: project.id, row }] as const),
  ))
  const pins = preferences.value.pinned.flatMap(id => {
    const entry = pinned.get(id)
    return entry ? [session(entry.projectId, entry.row, true)] : []
  })
  if (pins.length) items.push(add({ id: 'pinned', kind: 'pinned', label: '置顶', children: pins }))

  if (!preferences.value.projectsCollapsed || searching.value) for (const project of projects.value) {
    const id = project.project.id
    const children = grouped.value
      ? displayedAgents(project).map(agent => add({
        id: agentNavigationKey(id, agent.id), label: agent.name, kind: 'agent', projectId: id, agent,
        children: sessionChildren(id, [agent], agent.id),
      }))
      : sessionChildren(id, project.agents)
    items.push(add({ id: 'project:' + id, label: project.project.name, kind: 'project', projectId: id, children }))
  }
  const branches = [...nodes.values()].filter(isBranch)
  return { items, nodes, branches, expanded: branches.filter(item => expanded(item.id)).map(item => item.id) }
})

function isBranch(node: NavigationTreeNode) {
  return node.kind === 'project' || node.kind === 'agent' || node.kind === 'pinned'
}

function updateExpanded(ids: string[]) {
  if (searching.value) return
  const next = new Set(ids)
  for (const item of tree.value.branches) {
    const value = next.has(item.id)
    if (expanded(item.id) !== value) props.navigation.setExpanded(item.id, value)
  }
}

function showMore(projectId: string, agentId?: AgentId) {
  const project = projectsById.value.get(projectId)
  if (!project) return
  const limit = props.navigation.showMore(projectId, props.archived, agentId)
  if (!props.available) return
  const rows = sessionRows(projectId, agentId)
  const cutoff = rows[limit - 1]?.updatedAt
  for (const { id, scan } of project.agents) {
    if ((agentId && id !== agentId) || !scan?.cursor || scan.error) continue
    // A source can still contribute rows above the cutoff until its last known timestamp is older.
    const tail = scan.threads.reduce((oldest, thread) => Math.min(oldest, thread.updatedAt || thread.createdAt), Infinity)
    if (cutoff === undefined || (preferences.value.sort === 'recent' && tail >= cutoff)) emit('more', projectId, id)
  }
}

function choose(ids: string[]) {
  const node = tree.value.nodes.get(ids[0] ?? '')
  if (!node || node.disabled) return
  if (isBranch(node)) {
    if (!searching.value) props.navigation.setExpanded(node.id, !expanded(node.id))
  } else if (node.kind === 'more') showMore(node.projectId, node.agentId)
  else if (node.kind === 'session') {
    if (node.row.session) emit('select', node.row.session.id)
    else if (node.row.thread) emit('openNative', node.projectId, node.row.thread)
  }
}

function canReorder(node: NavigationTreeNode) {
  return !searching.value && (node.kind === 'project' && !props.archived ||
    node.kind === 'agent' && !props.archived && props.snapshot.agents.some(agent => agent.id === node.agent.id) ||
    node.kind === 'session' && (node.pinned || preferences.value.sort === 'manual'))
}
function ordering(node: NavigationTreeNode) {
  if (!canReorder(node)) return
  if (node.kind === 'project') return {
    group: 'projects', id: node.projectId, ids: projects.value.map(({ project }) => project.id),
  }
  if (node.kind === 'agent') {
    const project = projectsById.value.get(node.projectId)
    if (project) {
      const registered = new Set(props.snapshot.agents.map(agent => agent.id))
      return {
        group: 'agents:' + node.projectId, id: node.agent.id,
        ids: displayedAgents(project).map(agent => agent.id).filter(id => registered.has(id)),
      }
    }
  }
  if (node.kind === 'session' && node.pinned) return {
    group: 'pinned', id: node.row.key, ids: preferences.value.pinned,
  }
  if (node.kind === 'session') return {
    group: sessionScope(node.projectId, props.archived, sessionAgent(node)),
    id: node.row.orderKey, ids: sessionRows(node.projectId, sessionAgent(node)).map(row => row.orderKey),
  }
}
function commitOrder(node: NavigationTreeNode, order: readonly string[]) {
  if (node.kind === 'project') preferences.value.projectOrder = [...order]
  else if (node.kind === 'agent') emit('reorderAgents', order as readonly AgentId[])
  else if (node.kind === 'session' && node.pinned) preferences.value.pinned = [...order]
  else if (node.kind === 'session') {
    const scope = sessionScope(node.projectId, props.archived)
    const updated = replaceNavigationOrder(sessionRows(node.projectId).map(row => row.orderKey), order)
    const visible = new Set(updated)
    const previous = preferences.value.sessionOrders[scope] ?? []
    preferences.value.sessionOrders[scope] = [...updated, ...previous.filter(id => !visible.has(id))]
  }
}
function orderActions(node: NavigationTreeNode): MenuEntry[] {
  const order = ordering(node)
  if (!order || order.ids.length < 2) return []
  const index = order.ids.indexOf(order.id)
  return [
    { id: 'move-up', label: '上移', disabled: index <= 0 },
    { id: 'move-down', label: '下移', disabled: index < 0 || index === order.ids.length - 1 },
  ]
}
function actions(node: NavigationTreeNode): MenuEntry[] {
  if (node.kind !== 'project' || props.archived) return []
  const moves = orderActions(node)
  const agents = props.snapshot.agents.filter(agent => agent.supported)
  return [
    { id: 'refresh', label: '刷新会话', disabled: !props.available },
    { id: 'history', label: '查看原生会话', disabled: !props.available },
    ...(agents.length ? [{
      id: 'new-with-agent', label: '选择 Agent 新建会话',
      children: agents.map(agent => ({ id: 'create:' + agent.id, label: agent.name })),
    }] : []),
    ...moves.map((item, index) => ({ ...item, separatorBefore: index === 0 })),
  ]
}
function selectAction(node: NavigationTreeNode, action: string) {
  if (action === 'move-up' || action === 'move-down') {
    const order = ordering(node)
    if (!order) return
    const after = action === 'move-down'
    const neighbor = order.ids[order.ids.indexOf(order.id) + (after ? 1 : -1)]
    if (neighbor) commitOrder(node, moveNavigationItem(order.ids, order.id, neighbor, after))
  } else if (node.kind === 'project') {
    if (action === 'refresh') emit('refresh', node.projectId)
    else if (action === 'history') emit('history', node.projectId)
    else if (action.startsWith('create:')) emit('create', node.projectId, action.slice(7) as AgentId)
  }
}
const nodeActions = computed(() => new Map([...tree.value.nodes].map(([id, node]) => [id, actions(node)])))
function sortGroup(node: NavigationTreeNode) {
  if (!canReorder(node)) return
  if (node.kind === 'project') return 'projects'
  if (node.kind === 'agent') return 'agents:' + node.projectId
  if (node.kind === 'session') return node.pinned ? 'pinned' : sessionScope(node.projectId, props.archived, sessionAgent(node))
}
function itemBounds(handle: HTMLElement) {
  const row = handle.closest('.au-tree-item') ?? handle
  const first = row.getBoundingClientRect()
  const group = handle.dataset.sortGroup
  if (group !== 'projects' && !group?.startsWith('agents:')) return first
  const level = Number(row.getAttribute('aria-level'))
  let last = row
  while (last.nextElementSibling && Number(last.nextElementSibling.getAttribute('aria-level')) > level) last = last.nextElementSibling
  return new DOMRect(first.x, first.y, first.width, last.getBoundingClientRect().bottom - first.top)
}
function sortSource(node: NavigationTreeNode, id?: string) {
  if (node.id === id) return true
  const source = id ? tree.value.nodes.get(id) : undefined
  return source?.children?.some(child => child.id === node.id || child.children?.some(leaf => leaf.id === node.id))
}
function reorder(sourceId: string, targetId: string, after: boolean) {
  const source = tree.value.nodes.get(sourceId)
  const target = tree.value.nodes.get(targetId)
  if (!source || !target) return
  const from = ordering(source), to = ordering(target)
  if (!from || !to || from.group !== to.group) return
  const next = moveNavigationItem(from.ids, from.id, to.id, after)
  if (next.some((id, index) => id !== from.ids[index])) commitOrder(source, next)
}
</script>

<template>
  <SortableList class="session-navigation-list" keyboard :item-bounds="itemBounds" @reorder="reorder">
    <template #default="{ draggedId }">
    <BTreeView
      v-if="tree.items.length"
      class="session-tree"
      show-lines
      :items="tree.items"
      :model-value="activeId ? [activeId] : []"
      :expanded="tree.expanded"
      label="项目与会话"
      @update:model-value="choose"
      @update:expanded="updateExpanded"
    >
      <template #label="{ item, selected, expanded: rowExpanded }">
        <SessionNavigationLabel
          :node="tree.nodes.get(item.id)!"
          :opening="opening"
          :selected="selected"
          :expanded="rowExpanded"
          :grouped="grouped"
          :now="now"
          :observed-activity="observedActivity"
          :completed-unread="isCompletedUnread(tree.nodes.get(item.id))"
          :data-sort-id="canReorder(tree.nodes.get(item.id)!) ? item.id : undefined"
          :data-sort-group="sortGroup(tree.nodes.get(item.id)!)"
          :data-tree-sort-source="sortSource(tree.nodes.get(item.id)!, draggedId) || undefined"
        />
      </template>
      <template #actions="{ item }">
        <template v-for="node in [tree.nodes.get(item.id)!]" :key="node.id">
          <BMenu v-if="nodeActions.get(item.id)?.length" :items="nodeActions.get(item.id)!" @select="selectAction(node, $event)">
            <ActionButton class="project-tree-action navigation-row-menu" variant="ghost" size="sm" icon-only :label="item.label + ' 选项'">
              <Ellipsis aria-hidden="true" />
            </ActionButton>
            <template #item="{ item: entry }">
              <span v-if="entry.id.startsWith('create:')" class="navigation-menu-agent">
                <AgentIcon :agent="entry.id.slice(7)" />
                <span>{{ entry.label }}</span>
              </span>
              <template v-else>{{ entry.label }}</template>
            </template>
          </BMenu>
          <ActionButton
            v-if="!archived && (node.kind === 'project' || node.kind === 'agent')"
            variant="ghost" size="sm" icon-only class="project-tree-action"
            :label="'在 ' + projectName(node.projectId) + ' 新建' + (node.kind === 'agent' ? ' ' + node.label + ' ' : '') + '会话'" hint="新会话"
            @click="emit('create', node.projectId, node.kind === 'agent' ? node.agent.id : undefined)"
          ><Plus aria-hidden="true" /></ActionButton>
          <template v-if="node.kind === 'scan-error'">
            <BPopover v-if="node.agent.scan?.error" label="读取失败详情" side="right" align="start" :width="260" :show-close="false">
              <template #trigger>
                <ActionButton
                  class="project-tree-action navigation-scan-action"
                  variant="ghost" size="sm" icon-only
                  label="查看读取失败详情" hint="详情"
                ><Info aria-hidden="true" /></ActionButton>
              </template>
              <p class="navigation-scan-popover">{{ node.agent.scan.error }}</p>
            </BPopover>
            <ActionButton
              class="project-tree-action navigation-scan-action"
              variant="ghost" size="sm" icon-only
              :disabled="!available || !!node.agent.scan?.loading || !!node.agent.scan?.queued"
              :label="'重试读取 ' + projectName(node.projectId) + ' 的 ' + node.agent.name + ' 会话'"
              hint="重试"
              @click="emit('refresh', node.projectId, node.agent.id)"
            ><RefreshCw aria-hidden="true" /></ActionButton>
          </template>
        </template>
      </template>
    </BTreeView>
    <div v-else-if="query || archived && !preferences.projectsCollapsed" class="sidebar-empty-state">
      <EmptyStateIllustration :scene="query ? 'searchEmpty' : 'archivedEmpty'" class="sidebar-empty-illustration" />
      <p class="sidebar-empty">{{ query ? '没有匹配的项目或会话' : '没有归档会话' }}</p>
    </div>
    </template>
    <template #preview="{ id }">
      <template v-for="node in [tree.nodes.get(id)]" :key="id">
        <FolderOpen v-if="node?.kind === 'project'" aria-hidden="true" />
        <AgentIcon v-else-if="node?.kind === 'agent'" :agent="node.agent.id" />
        <AgentIcon v-else-if="node?.kind === 'session'" :agent="node.row.agentId" />
        <span>{{ node?.label }}</span>
      </template>
    </template>
  </SortableList>
</template>
<style>
.session-tree.au-tree {
  --au-tree-toggle-size: 12px;
  border: 0;
  border-radius: 0;
  background: transparent;
}
.sidebar-empty-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 36px 12px 24px;
  text-align: center;
}
.sidebar-empty-state .sidebar-empty {
  margin: 0;
  padding: 0;
}
.sidebar-empty-illustration {
  --empty-state-illustration-width: clamp(88px, 54%, 118px);
}
.session-tree .au-tree-scroll {
  max-height: none;
}
.session-tree .au-tree-scroll > .au-scroll-area-viewport {
  padding-inline: 0;
}
.session-tree .au-tree-item {
  gap: 6px;
  padding-block: 3px;
  padding-inline-end: 4px;
  font-size: 13px;
  font-weight: 400;
}
.session-tree .au-tree-item[aria-selected="true"] {
  color: var(--au-text);
  font-weight: 400;
}
.session-tree .au-tree-item:has(.navigation-scan-error) {
  cursor: default;
}
.session-tree .au-tree-item:not([aria-disabled='true']) [data-sort-id] {
  cursor: inherit;
}
.navigation-project-label {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  color: var(--au-text-secondary);
  font-size: 16px;
  font-weight: 500;
}
.navigation-project-label > svg {
  width: 16px;
  height: 16px;
  flex: none;
  stroke-width: 1.8;
}
.navigation-project-label > span {
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.session-tree .au-tree-item:has(.navigation-project-label) {
  gap: 6px;
  padding-block: 5px;
  padding-inline-end: 0;
}
.session-tree .au-tree-item:has(.navigation-project-label) > .au-tree-actions {
  gap: 2px;
}
.session-tree .navigation-project-label {
  gap: 4px;
}
.session-tree .navigation-pinned-label {
  font-size: 13px;
}
.navigation-agent-label {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  font-weight: 500;
  color: var(--au-text-secondary);
}
.navigation-agent-label > span:last-child {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.session-tree .project-tree-action.au-button {
  width: 24px;
  min-width: 24px;
  height: 28px;
  min-height: 28px;
  padding: 4px;
}
.session-tree .project-tree-action .lucide {
  width: 15px;
  height: 15px;
}
.navigation-menu-agent {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  --au-icon-size: 16px;
}
.navigation-menu-agent > :first-child {
  flex: none;
}
.navigation-menu-agent > span:last-child {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.session-tree .navigation-session-label.session-link {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 0;
  min-width: 0;
  min-height: 0;
  height: auto;
  background: transparent;
  color: inherit;
  font-weight: 400;
}
.session-tree :is(.navigation-session-label, .navigation-more).au-button[data-variant='ghost']:is(:hover, :active):not(:disabled) {
  background: transparent;
  transform: none;
}
.session-tree .navigation-session-label.au-button[data-variant='ghost']:hover:not(:disabled) {
  color: inherit;
}
.session-tree .navigation-session-label > .agent-icon,
.session-tree .navigation-session-label > [data-icon-fallback],
.session-tree .navigation-agent-label > :is(.agent-icon, [data-icon-fallback]) {
  width: 14px;
  height: 14px;
  flex: none;
  margin-inline-end: 3px;
}
.session-tree .au-tree-item:has([data-tree-sort-source]) { opacity: .27; }
.session-link-copy {
  display: grid;
  min-width: 0;
  gap: 2px;
  flex: 1;
}
.session-tree .navigation-session-spinner {
  flex: none;
  margin-left: auto;
  margin-right: 4px;
  color: var(--au-text-secondary);
  width: 12px;
  height: 12px;
}
.session-link-copy small {
  font-size: 12px;
  color: var(--au-text-secondary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.session-tree .activity-dot {
  margin-left: auto;
  margin-right: 4px;
}
.activity-dot[data-completed] {
  width: 7px;
  height: 7px;
  background: var(--au-accent);
}
.activity-dot[data-error] {
  background: var(--au-danger);
}
.navigation-scan-error {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
  max-width: 100%;
  font-size: 12px;
  color: var(--au-text-tertiary);
}
.navigation-scan-error > span {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.navigation-scan-icon {
  width: 13px;
  height: 13px;
  flex: none;
  color: var(--au-danger);
  opacity: .75;
}
.session-tree .navigation-scan-action.au-button {
  width: 22px;
  min-width: 22px;
  height: 22px;
  min-height: 22px;
  padding: 3px;
  color: var(--au-text-tertiary);
}
.session-tree .navigation-scan-action.au-button:not(:disabled):hover {
  color: var(--au-text);
}
.session-tree .navigation-scan-action .lucide {
  width: 13px;
  height: 13px;
}
.navigation-scan-popover {
  margin: 0;
  font-size: 12px;
  line-height: 1.55;
  color: var(--au-text-secondary);
  overflow-wrap: anywhere;
}
.session-tree .navigation-more {
  justify-content: flex-start;
  width: 100%;
  min-height: 0;
  padding: 0;
  background: transparent;
  color: var(--au-text-tertiary);
  font-weight: 400;
  font-size: 12px;
}
</style>
