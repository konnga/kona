import { t } from './i18n'
import type { Session, Snapshot } from '../../shared/protocol'
import type { Task, TaskRun, PendingWork } from '../../shared/tasks'
import { pendingWork, sessionActive } from '../../shared/tasks'
import type { QueueWork, WorkActivity } from '../../shared/work-overview'
import { NATIVE_HISTORY_AGENTS } from '../../shared/native-history'

export interface WorkEntry {
  session: Session
  task: Task | null
  run: TaskRun | null
  queue: QueueWork | null
  pending: PendingWork[]
  agent: string
  project: string
  title: string
  group: 'attention' | 'running' | 'queued' | 'recent'
  state: string
  activity: WorkActivity | null
}

export function workEntries(snapshot: Snapshot): WorkEntry[] {
  const tasks = new Map((snapshot.tasks ?? []).flatMap(task => task.sessionIds.map(id => [id, task] as const)))
  const runs = new Map(snapshot.latestRuns?.map(run => [run.sessionId, run]))
  const queues = new Map(snapshot.queueWork?.map(queue => [queue.sessionId, queue]))
  const pending = snapshot.pending ?? pendingWork(snapshot.tasks ?? [], snapshot.sessions)
  const pendingBySession = new Map<string, PendingWork[]>()
  for (const item of pending) {
    const entries = pendingBySession.get(item.sessionId) ?? []
    entries.push(item)
    pendingBySession.set(item.sessionId, entries)
  }
  return snapshot.sessions.filter(session => !session.archived).map(session => {
    const task = tasks.get(session.id) ?? null
    const run = runs.get(session.id) ?? (task?.latestRun?.sessionId === session.id ? task.latestRun : null)
    const entry = queues.get(session.id)
    const queue = entry && (!entry.runId || entry.runId === run?.id) ? entry : null
    const items = pendingBySession.get(session.id) ?? []
    const activity = snapshot.workActivities?.find(activity => activity.sessionId === session.id && activity.runId === run?.id
      && (activity.kind === 'failure' ? session.state === 'error' && run.status === 'failed'
        : activity.kind === 'request' ? session.state === 'awaiting' && items.some(item => item.kind === 'approval' && item.request && item.request.requestId === activity.requestId && item.request.itemId === activity.itemId)
        : session.state === 'running' && run.status === 'running')) ?? null
    let group: WorkEntry['group'] = 'recent'
    const currentTask = task?.currentSessionId === session.id ? task : null
    let state = currentTask?.status === 'accepted' ? t('已接受') : run?.status === 'completed' ? t('本轮已结束') : t('尚未执行')
    if (session.state === 'awaiting') { group = 'attention'; state = t('等待确认') }
    else if (sessionActive(session.state)) {
      group = 'running'
      state = session.state === 'starting' ? t('正在启动') : session.state === 'stopping' ? t('正在停止') : t('正在执行')
    } else if (queue?.state === 'queued') {
      group = 'queued'
      state = queue.batchState === 'paused' ? t('队列已暂停') : t('等待执行')
    } else if (session.state === 'error' || run?.status === 'failed') { group = 'attention'; state = t('运行失败') }
    else if (run?.status === 'cancelled') { group = 'attention'; state = t('已停止') }
    else if (queue && ['blocked', 'interrupted', 'failed'].includes(queue.state)) {
      group = 'attention'
      state = queue.state === 'blocked' ? t('队列受阻') : queue.state === 'interrupted' ? t('运行已中断') : t('运行失败')
    } else if (items.length) {
      group = 'attention'
      state = items.some(item => item.kind === 'review') ? t('待验收') : t('待复审')
    } else if (currentTask?.status === 'in_progress' && run?.status === 'completed') {
      group = 'attention'
      state = t('待检查结果')
    } else if (!run && session.nativeId) state = t('可继续')
    return {
      session, task, run, queue, pending: items, group, state, activity,
      title: task?.title ?? session.title,
      agent: snapshot.agents.find(agent => agent.id === session.agentId)?.name ?? session.agentId,
      project: snapshot.projects.find(project => project.id === session.projectId)?.name ?? '',
    }
  })
}

export function searchWork(entry: WorkEntry, query: string): boolean {
  const text = query.trim().toLowerCase()
  return !text || [entry.title, entry.session.title, entry.agent, entry.project, entry.session.cwd, entry.activity?.label,
    ...entry.pending.flatMap(item => item.kind === 'approval' && item.request ? [item.request.title, item.request.target] : []),
  ].join('\n').toLowerCase().includes(text)
}

export function handoffTargets(snapshot: Snapshot, session: Session) {
  return snapshot.agents.filter(agent => agent.id !== session.agentId && agent.installed && agent.supported && agent.accountConnected !== false
    && (session.historyMode !== 'native' || NATIVE_HISTORY_AGENTS.includes(agent.id)))
}

/** Presentation eligibility only; the backend checks the workspace again before handing off. */
export function canHandoff(snapshot: Snapshot, session: Session): boolean {
  return !session.archived && !sessionActive(session.state)
    && !(session.historyMode === 'native' && !session.nativeId)
    && !snapshot.sessions.some(other => other.cwd === session.cwd && sessionActive(other.state))
    && !snapshot.tasks?.some(task => task.status === 'accepted' && task.sessionIds.includes(session.id))
    && handoffTargets(snapshot, session).length > 0
}
