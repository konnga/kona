import { t } from './i18n'
import type { Snapshot } from '../../shared/protocol'
import type { DelegationChild, DelegationDetail, TaskResult } from '../../shared/delegations'
import type { PendingWork, Task } from '../../shared/tasks'
import { sessionActive } from '../../shared/tasks'
import { workEntries } from './work-overview'

export interface CollaborationTarget {
  task: Task
  view: 'conversation' | 'task' | 'results' | 'request' | 'execute'
  pending?: PendingWork
}
export interface CollaborationPosition { taskId: string; top: number; childId: string; action: string }
export function resultVersion(result: TaskResult): string {
  return [result.childId, result.childRevision, result.sessionId, result.runId, result.createdAt].join(':')
}
export function currentChild(child: DelegationChild, snapshot: Snapshot): DelegationChild {
  const current = snapshot.tasks?.find(task => task.id === child.task.id)
  const task = current && current.revision >= child.task.revision ? current : child.task
  const stale = !!child.result && (child.stale || child.result.childRevision !== task.revision || task.status !== 'accepted' || child.result.sessionId !== task.currentSessionId)
  return { ...child, task, stale }
}

/** Join existing task, run, request and dependency facts; completion is never acceptance. */
export function collaborationRows(detail: DelegationDetail, snapshot: Snapshot, dependencies: Record<string, string[]>) {
  const children = detail.children.map(child => currentChild(child, snapshot)), work = workEntries(snapshot)
  return children.map(child => {
    const task = child.task, entry = work.find(entry => entry.session.id === task.currentSessionId)
    const run = entry?.run ?? (task.latestRun?.sessionId === task.currentSessionId ? task.latestRun : null)
    const active = !!entry && sessionActive(entry.session.state)
    const waiting = (dependencies[task.id] ?? []).flatMap(id => {
      const dependency = children.find(child => child.task.id === id)
      return !dependency?.result || dependency.stale ? [dependency?.task.title ?? t('前置任务')] : []
    })
    const queued = entry?.queue?.state === 'queued'
    const state = active ? entry!.state : queued ? entry!.state : child.stale ? t('结果已过期')
      : task.status === 'accepted' ? child.result ? t('已回传') : t('待回传')
      : task.status === 'review' ? t('待验收')
      : run?.status === 'failed' ? t('运行失败')
      : run?.status === 'cancelled' ? t('已停止')
      : run?.status === 'completed' ? t('待检查')
      : waiting.length ? t('等待前置任务') : t('待开始')
    const summary = entry?.activity?.label || (queued ? entry?.queue?.reason : '')
      || (child.stale ? t('子任务已变化，请重新验收并回传。') : child.result?.summary)
      || (!active && waiting.length ? t('等待 {0} 验收并回传', { 0: waiting.join('、') }) : '') || ''
    return { child, entry, run, state, summary, active, waiting, queued, pending: entry?.pending ?? [] }
  })
}
