import { nextTick, onScopeDispose, shallowRef, watch, type Ref } from 'vue'
import type { Session } from '../../shared/protocol'
import type { PendingWork, Task } from '../../shared/tasks'
import type { RunResultTarget } from '../../shared/run-results'
import type { CollaborationPosition, CollaborationTarget } from './task-collaboration'
import type { ConversationReadingSnapshot } from './use-conversation-reading'

interface CollaborationReturn {
  sessionId: string
  parentId: string
  childId: string
  reading: ConversationReadingSnapshot
  workspace: { open: boolean; view: string; result: RunResultTarget | null }
  overview: string
  position: CollaborationPosition | null
}
interface NavigationOptions {
  activeId: Readonly<Ref<string>>
  session: Readonly<Ref<Session | null>>
  sessionTask: Readonly<Ref<Task | undefined>>
  tasks(): Task[]
  active(): boolean
  select(id: string, follow?: boolean, reload?: boolean): Promise<void>
  execute(task: Task): Promise<void>
  revealConversation(): void
  openWorkspace(view: string): void
  openResults(runId?: string): void
  openRequest(item: PendingWork, runId?: string): Promise<void>
  workspace: { open: Ref<boolean>; view: Ref<string>; result: Ref<RunResultTarget | null> }
  overviewReturn: Ref<string>
  reading: {
    capture(): ConversationReadingSnapshot
    clearSearch(): void
    restore(saved: ConversationReadingSnapshot, isCurrent: () => boolean): Promise<boolean>
  }
  capturePosition(): CollaborationPosition | null
  restorePosition(position: CollaborationPosition | null, isCurrent: () => boolean): Promise<void>
}

/** A return snapshot belongs to one parent/child visit and never outlives a newer navigation. */
export function useCollaborationNavigation(options: NavigationOptions) {
  const collaborationReturn = shallowRef<CollaborationReturn | null>(null)
  let generation = 0, disposed = false
  function clear() { generation++; collaborationReturn.value = null }
  function beforeSelect(id: string) {
    generation++
    const origin = collaborationReturn.value
    if (origin && !options.tasks().find(task => task.id === origin.childId)?.sessionIds.includes(id)) collaborationReturn.value = null
  }
  watch(options.activeId, beforeSelect, { flush: 'sync' })
  function current(revision: number, id: string) {
    return !disposed && generation === revision && options.active() && options.activeId.value === id && options.session.value?.id === id
  }
  async function openCollaboration(target: CollaborationTarget) {
    const parent = options.sessionTask.value, sourceId = options.activeId.value
    if (!parent || !sourceId) return
    const latest = options.tasks().find(task => task.id === target.task.id)
    const child = latest && latest.revision >= target.task.revision ? latest : target.task
    const origin: CollaborationReturn = {
      sessionId: sourceId, parentId: parent.id, childId: child.id, reading: options.reading.capture(),
      workspace: { open: options.workspace.open.value, view: options.workspace.view.value, result: options.workspace.result.value },
      overview: options.overviewReturn.value, position: options.capturePosition(),
    }
    const id = target.pending?.sessionId ?? child.currentSessionId
    options.revealConversation()
    options.reading.clearSearch()
    const selection = target.view === 'execute' ? options.execute(child) : options.select(id, target.view !== 'request', target.view === 'request')
    const revision = generation
    collaborationReturn.value = origin
    await selection
    if (!current(revision, id) || collaborationReturn.value !== origin) return
    const runId = child.latestRun?.sessionId === id ? child.latestRun.id : undefined
    if (target.view === 'results') options.openResults(runId)
    else if (target.view === 'task') options.openWorkspace('task')
    else if (target.view === 'request' && target.pending) await options.openRequest(target.pending, runId)
  }
  async function returnToParent(parent?: Task) {
    const origin = collaborationReturn.value
    if (!origin || parent && parent.id !== origin.parentId) {
      if (parent) await options.select(parent.currentSessionId, false)
      return
    }
    const selection = options.select(origin.sessionId, false), revision = generation
    const valid = () => current(revision, origin.sessionId)
    await selection
    if (!valid()) return
    options.workspace.open.value = origin.workspace.open
    options.workspace.view.value = origin.workspace.view
    options.workspace.result.value = origin.workspace.result
    options.overviewReturn.value = origin.overview
    if (!await options.reading.restore(origin.reading, valid)) return
    await nextTick()
    if (valid()) await options.restorePosition(origin.position, valid)
  }
  async function openRelatedSession(id: string) {
    const origin = collaborationReturn.value
    if (origin && options.tasks().find(task => task.id === origin.parentId)?.sessionIds.includes(id)) await returnToParent()
    else await options.select(id)
  }
  onScopeDispose(() => { disposed = true; clear() })
  return { collaborationReturn, beforeSelect, clear, openCollaboration, returnToParent, openRelatedSession }
}
