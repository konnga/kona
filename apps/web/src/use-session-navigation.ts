import { reactive, watch } from 'vue'
import type { AgentId } from '@kona/shared/protocol'
import { additionalSessionLimit, agentNavigationKey, recentSessionLimit, type NavigationProject } from './session-navigation'

export type SessionSort = 'recent' | 'manual'
export type SessionGrouping = 'agent' | 'project'
export type SessionRowDisplay = {
  agentIcon: boolean
  project: boolean
  title: boolean
  branch: boolean
  activityTime: boolean
  status: boolean
}
const storageKey = 'kona.navigation.sessions'
const stringList = (value: unknown): string[] =>
  Array.isArray(value) ? [...new Set(value.filter((id): id is string => typeof id === 'string' && !!id))] : []
const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}

function stored(key: string): Record<string, unknown> {
  try { return record(JSON.parse(localStorage.getItem(key) ?? '{}')) }
  catch { return {} }
}

export function useSessionNavigation() {
  const saved = stored(storageKey)
  const legacy = stored('kona.navigation.collapsedAgents')
  const legacyCollapsed = Object.keys(legacy).filter(key => legacy[key] === true)
  const collapsed = stringList(saved.collapsed ?? legacyCollapsed.filter(key => key.startsWith('project:')))
  if (saved.grouping !== 'agent' && saved.grouping !== 'project')
    collapsed.push(...legacyCollapsed.filter(key => key.includes(':') && !key.startsWith('project:')).map(key => 'agent:' + key))
  const rowDisplay = record(saved.overviewRowDisplay)
  const overviewRowDisplay: SessionRowDisplay = {
    agentIcon: rowDisplay.agentIcon !== false,
    project: rowDisplay.project !== false || rowDisplay.title !== true,
    title: rowDisplay.title === true,
    branch: rowDisplay.branch === true,
    activityTime: rowDisplay.activityTime !== false,
    status: rowDisplay.status !== false,
  }
  const preferences = reactive({
    collapsed: [...new Set(collapsed)],
    projectsCollapsed: saved.projectsCollapsed === true,
    projectOrder: stringList(saved.projectOrder),
    agentOrder: stringList(saved.agentOrder),
    grouping: (saved.grouping === 'project' ? 'project' : 'agent') as SessionGrouping,
    sort: (saved.sort === 'manual' ? 'manual' : 'recent') as SessionSort,
    sessionOrders: Object.fromEntries(Object.entries(record(saved.sessionOrders)).map(([key, value]) => [key, stringList(value)])),
    pinned: stringList(saved.pinned),
    completedUnread: stringList(saved.completedUnread),
    overviewRowDisplay,
  })
  const limits = reactive<Record<string, number>>({})
  watch(preferences, () => { try { localStorage.setItem(storageKey, JSON.stringify(preferences)) } catch {} })

  function setExpanded(key: string, expanded: boolean) {
    if (expanded) preferences.collapsed = preferences.collapsed.filter(id => id !== key)
    else {
      if (!preferences.collapsed.includes(key)) preferences.collapsed.push(key)
      const project = key.startsWith('project:')
      if (project || key.startsWith('agent:')) {
        const id = key.slice(key.indexOf(':') + 1)
        const current = sessionScope(id, false), archived = sessionScope(id, true)
        for (const scope of Object.keys(limits)) {
          if (scope === current || scope === archived ||
              project && (scope.startsWith(current + ':') || scope.startsWith(archived + ':'))) delete limits[scope]
        }
      }
    }
  }
  function reveal(projectId: string, pinned: boolean, agentId?: AgentId) {
    if (!pinned) preferences.projectsCollapsed = false
    setExpanded(pinned ? 'pinned' : 'project:' + projectId, true)
    if (!pinned && agentId && preferences.grouping === 'agent') setExpanded(agentNavigationKey(projectId, agentId), true)
  }
  function setSort(sort: SessionSort, projects: NavigationProject[], archived: boolean) {
    if (sort === 'manual') for (const { project, rows } of projects) {
      const key = sessionScope(project.id, archived)
      preferences.sessionOrders[key] ??= rows.map(row => row.orderKey)
    }
    preferences.sort = sort
  }
  function showMore(projectId: string, archived: boolean, agentId?: AgentId) {
    const key = sessionScope(projectId, archived, agentId)
    return limits[key] = (limits[key] ?? recentSessionLimit) + additionalSessionLimit
  }
  function togglePinned(id: string) {
    preferences.pinned = preferences.pinned.includes(id)
      ? preferences.pinned.filter(key => key !== id)
      : [...preferences.pinned, id]
  }
  function forgetProject(projectId: string, removedSessionIds: readonly string[] = []) {
    const removedSessions = new Set(removedSessionIds)
    const projectKey = 'project:' + projectId
    const agentPrefix = 'agent:' + projectId + ':'
    const nativePrefix = 'native:' + projectId + ':'
    const currentScope = sessionScope(projectId, false)
    const archivedScope = sessionScope(projectId, true)
    preferences.projectOrder = preferences.projectOrder.filter(id => id !== projectId)
    preferences.collapsed = preferences.collapsed.filter(key => key !== projectKey && !key.startsWith(agentPrefix))
    preferences.pinned = preferences.pinned.filter(key =>
      !key.startsWith(nativePrefix) && !(key.startsWith('session:') && removedSessions.has(key.slice(8))),
    )
    preferences.completedUnread = preferences.completedUnread.filter(id => !removedSessions.has(id))
    for (const scope of Object.keys(preferences.sessionOrders)) {
      if (scope === currentScope || scope === archivedScope || scope.startsWith(currentScope + ':') || scope.startsWith(archivedScope + ':')) {
        delete preferences.sessionOrders[scope]
      }
    }
    for (const scope of Object.keys(limits)) {
      if (scope === currentScope || scope === archivedScope || scope.startsWith(currentScope + ':') || scope.startsWith(archivedScope + ':')) {
        delete limits[scope]
      }
    }
  }
  function forgetSession(id: string) {
    preferences.pinned = preferences.pinned.filter(key => key !== id && key !== `session:${id}`)
    preferences.completedUnread = preferences.completedUnread.filter(key => key !== id)
    for (const scope of Object.keys(preferences.sessionOrders)) {
      const list = preferences.sessionOrders[scope]
      if (list) preferences.sessionOrders[scope] = list.filter(key => key !== id)
    }
  }
  return { preferences, limits, setExpanded, reveal, setSort, showMore, togglePinned, forgetProject, forgetSession }
}

export const sessionScope = (projectId: string, archived: boolean, agentId?: AgentId) =>
  (archived ? 'archived:' : 'current:') + projectId + (agentId ? ':' + agentId : '')
export type SessionNavigationState = ReturnType<typeof useSessionNavigation>
