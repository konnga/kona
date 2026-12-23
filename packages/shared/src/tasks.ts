import { t, liveI18n } from './i18n'
import type { CreateSession, Session, SessionState } from './protocol'
import type { PendingCodeReview } from './code-reviews'

export type TaskStatus = 'todo' | 'in_progress' | 'review' | 'accepted'
export type TaskAction = 'review' | 'accept' | 'reopen'
export interface TaskRun { id: string; sessionId: string; status: 'running' | 'completed' | 'cancelled' | 'failed'; startedAt: number; endedAt: number | null }
export interface Task {
  id: string; projectId: string; title: string; goal: string; plan: string
  status: TaskStatus; revision: number; sessionIds: string[]; currentSessionId: string
  createdAt: number; updatedAt: number; acceptedAt: number | null
  reviewRunId: string | null; reviewRevision: string | null; latestRun: TaskRun | null
  presets?: import('./task-presets').TaskPresetSnapshot
}
export interface TaskEvent { id: number; kind: 'created' | 'edited' | 'file_saved' | 'branch_switched' | 'git_operation' | 'pull_request' | 'delegated' | 'result_returned' | 'child_changed' | 'dependencies_changed' | 'linked' | 'started' | 'completed' | 'cancelled' | 'failed' | TaskAction; sessionId: string | null; note: string; createdAt: number }
export interface TaskDetail { task: Task; events: TaskEvent[]; hasEarlierEvents: boolean; pullRequests?: import('./pull-requests').PullRequest[]; delegation?: import('./delegations').DelegationDetail }
export interface TaskContent { title: string; goal: string; plan: string }
export interface CreateTask extends TaskContent, CreateSession { presets?: import('./task-presets').PresetSelection }
export interface TaskBridge {
  createTask(input: CreateTask): Promise<Task>
  task(id: string): Promise<TaskDetail>
  editTask(id: string, revision: number, content: TaskContent): Promise<Task>
  linkTaskSession(id: string, revision: number, sessionId: string): Promise<Task>
  transitionTask(id: string, revision: number, action: TaskAction, note?: string): Promise<Task>
}
export const TASK_LABELS: Record<TaskStatus, string> = liveI18n(() => ({ todo: t('待开始'), in_progress: t('进行中'), review: t('待验收'), accepted: t('已接受') }))
export const TASK_STATUSES: TaskStatus[] = ['todo', 'in_progress', 'review', 'accepted']
export function sessionActive(state: SessionState): boolean { return ['starting', 'running', 'awaiting', 'stopping'].includes(state) }
export function taskPrompt(task: Pick<Task, 'title' | 'goal' | 'plan'>): string {
  return t('任务：{0}\n\n目标与验收要求：\n{1}{2}', { 0: task.title, 1: task.goal, 2: task.plan.trim() ? t('\n\n计划：\n{0}', { 0: task.plan }) : '' })
}
export interface PendingRequest {
  itemId: string
  requestId: string
  kind: 'approval' | 'question'
  title: string
  target?: string
  occurrence?: number
}
interface PendingContext { key: string; title: string; projectId: string; sessionId: string; taskId: string | null }
export type PendingWork = PendingContext & (
  | { kind: 'approval'; request: PendingRequest | null }
  | { kind: 'failure' | 'review' }
  | { kind: 'code-review'; review: PendingCodeReview }
)

export function pendingWork(
  tasks: Task[], sessions: Session[], requests?: ReadonlyMap<string, PendingRequest[]>, reviews: PendingCodeReview[] = [],
): PendingWork[] {
  const activeSessions = new Map(sessions.filter(session => !session.archived).map(session => [session.id, session]))
  const bySession = new Map(tasks.flatMap(task => task.sessionIds.map(id => [id, task] as const)))
  const results: PendingWork[] = []
  function context(session: Session) {
    const task = bySession.get(session.id)
    return { title: task?.title ?? session.title, projectId: session.projectId, sessionId: session.id, taskId: task?.id ?? null }
  }
  for (const session of activeSessions.values()) {
    if (session.state !== 'awaiting' && !(session.state === 'running' && requests?.get(session.id)?.length)) continue
    if (!requests) {
      results.push({ ...context(session), key: `session:${session.id}`, kind: 'approval', request: null })
      continue
    }
    for (const request of requests.get(session.id) ?? []) {
      results.push({ ...context(session), key: `request:${request.itemId}`, kind: 'approval', request })
    }
  }
  for (const review of reviews) {
    const session = activeSessions.get(review.sessionId)
    if (session) results.push({ ...context(session), key: `review:${session.id}:${review.id}`, kind: 'code-review', review })
  }
  for (const session of activeSessions.values()) {
    const task = bySession.get(session.id)
    if (session.state !== 'error' || task?.status === 'accepted' || (task?.latestRun && task.latestRun.sessionId !== session.id)) continue
    results.push({ ...context(session), key: `session:${session.id}`, kind: 'failure' })
  }
  for (const task of tasks) if (task.status === 'review') results.push({ key: `task:${task.id}`, kind: 'review', title: task.title, projectId: task.projectId, sessionId: task.currentSessionId, taskId: task.id })
  return results
}
