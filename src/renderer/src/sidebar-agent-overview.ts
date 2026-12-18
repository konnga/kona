import { t, liveI18n } from './i18n'
import type { AgentId, Snapshot } from '../../shared/protocol'
import type { NativeThread, NativeTurnActivity } from '../../shared/native-history'
import type { PendingWork } from '../../shared/tasks'
import { discoveryKey, type NativeDiscoveryState } from './native-discovery'
import { nativeNavigationKey } from './session-navigation'
import { workEntries } from './work-overview'

export type SidebarAgentGroupKey = 'attention' | 'completed' | 'working' | 'idle'
export type SidebarAgentStatus = 'awaiting' | 'error' | 'review' | 'working' | 'queued' | 'completed' | 'unread' | 'idle'

export interface SidebarAgentEntry {
  key: string
  group: SidebarAgentGroupKey
  projectId: string
  project: string
  agentId: AgentId
  agentName: string
  title: string
  timestamp: number
  sortAt: number
  status: SidebarAgentStatus
  statusLabel: string
  sessionId?: string
  thread?: NativeThread
  pending?: PendingWork
  detail?: string
}

export interface SidebarAgentGroup {
  key: SidebarAgentGroupKey
  title: string
  total: number
  entries: SidebarAgentEntry[]
}

export interface SidebarAgentOverviewOptions {
  observedActivity?: { sessionId: string; nativeId: string; activity: NativeTurnActivity } | null | undefined
  completedUnreadIds?: readonly string[] | undefined
  manualUnread?: ReadonlySet<string> | undefined
  idleLimit?: number | undefined
}

export const DEFAULT_SIDEBAR_IDLE_LIMIT = 5
const EXTERNAL_ACTIVITY_TTL_MS = 120_000

const GROUP_TITLES: Record<SidebarAgentGroupKey, string> = liveI18n(() => ({
  attention: t('待处理'),
  completed: t('已完成'),
  working: t('工作中'),
  idle: t('空闲'),
}))

function nativeActivityAt(thread: NativeThread): number {
  return Math.max(thread.updatedAt || thread.createdAt, thread.activity?.updatedAt ?? 0)
}

function isExternalThreadActive(
  thread: NativeThread | undefined,
  observed: NativeTurnActivity | undefined,
  now: number,
): boolean {
  const latest = observed && (!thread?.activity || observed.observedAt >= thread.activity.observedAt)
    ? observed
    : thread?.activity
  if (latest) return latest.state === 'running' && now - latest.updatedAt < EXTERNAL_ACTIVITY_TTL_MS
  return !!thread?.active
}

function attentionRank(status: SidebarAgentStatus): number {
  if (status === 'awaiting') return 0
  if (status === 'error') return 1
  return 2
}

export function sidebarAgentGroups(
  snapshot: Snapshot,
  discovery: NativeDiscoveryState,
  now: number,
  options: SidebarAgentOverviewOptions = {},
): SidebarAgentGroup[] {
  const idleLimit = options.idleLimit ?? DEFAULT_SIDEBAR_IDLE_LIMIT
  const unreadIds = new Set(options.completedUnreadIds ?? [])
  const observed = options.observedActivity ?? null
  const projectsById = new Map(snapshot.projects.map(project => [project.id, project]))
  const agentsById = new Map(snapshot.agents.map(agent => [agent.id, agent]))
  const allSessionsById = new Map(snapshot.sessions.map(session => [session.id, session]))

  const linkedThreads = new Map<string, NativeThread>()
  const unlinkedThreads: Array<{
    projectId: string
    agentId: AgentId
    profileId: string
    thread: NativeThread
  }> = []

  for (const project of snapshot.projects) {
    const agentIds = new Set<AgentId>([
      ...snapshot.agents.map(agent => agent.id),
      ...snapshot.sessions.filter(session => session.projectId === project.id).map(session => session.agentId),
    ])
    for (const agentId of agentIds) {
      const scan = discovery[discoveryKey(project.id, agentId)]
      if (!scan?.threads.length) continue
      const localSessions = snapshot.sessions.filter(
        session => session.projectId === project.id && session.agentId === agentId,
      )
      for (const thread of scan.threads) {
        const linked = localSessions.find(
          session => (session.profileId ?? '') === scan.profileId && session.nativeId === thread.id,
        )
        if (linked) {
          if (!linked.archived) linkedThreads.set(linked.id, thread)
          continue
        }
        unlinkedThreads.push({ projectId: project.id, agentId, profileId: scan.profileId, thread })
      }
    }
  }

  const attention: SidebarAgentEntry[] = []
  const completed: SidebarAgentEntry[] = []
  const working: SidebarAgentEntry[] = []
  const idle: SidebarAgentEntry[] = []

  function addInactive(entry: Omit<SidebarAgentEntry, 'group' | 'status' | 'statusLabel' | 'sortAt'>) {
    const group = unreadIds.has(entry.key) ? 'completed' : 'idle'
    const list = group === 'completed' ? completed : idle
    const unread = group === 'idle' && options.manualUnread?.has(entry.key)
    list.push({ ...entry, group, status: unread ? 'unread' : group, statusLabel: unread ? t('未读') : GROUP_TITLES[group], sortAt: entry.timestamp })
  }

  for (const entry of workEntries(snapshot)) {
    const { session, run, queue, pending, activity } = entry
    if (!allSessionsById.has(session.id)) continue
    const thread = linkedThreads.get(session.id)
    const localUpdatedAt = session.updatedAt || session.createdAt
    const nativeAt = thread ? nativeActivityAt(thread) : 0
    const updatedAt = thread
      ? (session.nativeLinked && session.updatedAt === session.createdAt ? nativeAt : Math.max(localUpdatedAt, nativeAt))
      : localUpdatedAt
    const observedForSession = observed && observed.sessionId === session.id && observed.nativeId === session.nativeId
      ? observed.activity
      : undefined
    const externalActive = isExternalThreadActive(thread, observedForSession, now)
    const detail = activity?.label || (queue && ['queued', 'blocked', 'interrupted', 'failed'].includes(queue.state) ? queue.reason : '')

    if (entry.group === 'attention') {
      const status: SidebarAgentStatus = session.state === 'awaiting'
        ? 'awaiting'
        : session.state === 'error' || run?.status === 'failed' || queue?.state === 'failed'
          ? 'error'
          : 'review'
      attention.push({
        key: session.id,
        group: 'attention',
        projectId: session.projectId,
        project: entry.project,
        agentId: session.agentId,
        agentName: entry.agent,
        title: entry.title || session.title || entry.agent,
        timestamp: updatedAt,
        sortAt: updatedAt,
        status,
        statusLabel: entry.state,
        sessionId: session.id,
        ...(thread ? { thread } : {}),
        ...(pending[0] ? { pending: pending[0] } : {}),
        ...(detail ? { detail } : {}),
      })
      continue
    }

    if (entry.group === 'running' || entry.group === 'queued' || externalActive) {
      const isQueued = entry.group === 'queued' && !externalActive
      const startedAt = entry.group === 'running' && run?.status === 'running'
        ? run.startedAt
        : externalActive
          ? (observedForSession?.updatedAt ?? thread?.activity?.updatedAt ?? updatedAt)
          : updatedAt
      working.push({
        key: session.id,
        group: 'working',
        projectId: session.projectId,
        project: entry.project,
        agentId: session.agentId,
        agentName: entry.agent,
        title: entry.title || session.title || entry.agent,
        timestamp: startedAt,
        sortAt: Math.max(updatedAt, startedAt),
        status: isQueued ? 'queued' : 'working',
        statusLabel: isQueued ? entry.state : externalActive && entry.group !== 'running' ? t('原生会话运行中') : entry.state,
        sessionId: session.id,
        ...(thread ? { thread } : {}),
        ...(detail ? { detail } : {}),
      })
      continue
    }

    const endedAt = Math.max(run?.endedAt ?? 0, thread?.activity?.endedAt ?? 0, observedForSession?.endedAt ?? 0)
    addInactive({
      key: session.id,
      projectId: session.projectId,
      project: entry.project,
      agentId: session.agentId,
      agentName: entry.agent,
      title: entry.title || session.title || entry.agent,
      timestamp: unreadIds.has(session.id) && endedAt ? endedAt : updatedAt,
      sessionId: session.id,
      ...(thread ? { thread } : {}),
    })
  }

  for (const { projectId, agentId, profileId, thread } of unlinkedThreads) {
    const project = projectsById.get(projectId)?.name ?? ''
    const agentName = agentsById.get(agentId)?.name ?? agentId
    const key = nativeNavigationKey(projectId, agentId, profileId, thread.id)
    const updatedAt = nativeActivityAt(thread)
    const active = isExternalThreadActive(thread, undefined, now)
    if (active) {
      working.push({
        key,
        group: 'working',
        projectId,
        project,
        agentId,
        agentName,
        title: thread.title || agentName,
        timestamp: thread.activity?.updatedAt ?? updatedAt,
        sortAt: updatedAt,
        status: 'working',
        statusLabel: t('原生会话运行中'),
        thread,
      })
    } else {
      addInactive({
        key,
        projectId,
        project,
        agentId,
        agentName,
        title: thread.title || agentName,
        timestamp: unreadIds.has(key) ? thread.activity?.endedAt ?? updatedAt : updatedAt,
        thread,
      })
    }
  }

  attention.sort((a, b) => attentionRank(a.status) - attentionRank(b.status) || b.sortAt - a.sortAt || a.key.localeCompare(b.key))
  working.sort((a, b) => Number(a.status === 'queued') - Number(b.status === 'queued') || b.sortAt - a.sortAt || a.key.localeCompare(b.key))
  const recentFirst = (a: SidebarAgentEntry, b: SidebarAgentEntry) => b.sortAt - a.sortAt || a.key.localeCompare(b.key)
  completed.sort(recentFirst)
  idle.sort((a, b) => Number(b.status === 'unread') - Number(a.status === 'unread') || recentFirst(a, b))

  const groups: SidebarAgentGroup[] = []
  if (attention.length) groups.push({ key: 'attention', title: GROUP_TITLES.attention, total: attention.length, entries: attention })
  if (completed.length) groups.push({ key: 'completed', title: GROUP_TITLES.completed, total: completed.length, entries: completed })
  if (working.length) groups.push({ key: 'working', title: GROUP_TITLES.working, total: working.length, entries: working })
  if (idle.length) {
    groups.push({
      key: 'idle',
      title: GROUP_TITLES.idle,
      total: idle.length,
      entries: idleLimit > 0 ? idle.slice(0, idleLimit) : idle,
    })
  }
  return groups
}

export function formatCompactDuration(timestamp: number, now: number, mode: 'elapsed' | 'relative' = 'relative'): string {
  if (!timestamp) return ''
  const diffMs = Math.max(0, now - timestamp)
  const minutes = Math.floor(diffMs / 60_000)
  if (minutes < 1) return mode === 'elapsed' ? t('<1分') : t('刚刚')
  if (minutes < 60) return t('{0}分', { 0: minutes })
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return t('{0}小时', { 0: hours })
  const days = Math.floor(hours / 24)
  if (days < 30) return t('{0}天', { 0: days })
  const months = Math.floor(days / 30)
  return t('{0}月', { 0: months })
}
