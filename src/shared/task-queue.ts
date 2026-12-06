import type { AgentId } from './protocol'
export type QueueEntryState = 'queued' | 'running' | 'completed' | 'failed' | 'cancelled' | 'interrupted' | 'blocked'
export interface QueueTarget {
  taskId: string; taskRevision: number; sessionId: string; title: string; goal: string; plan: string
  agentId: AgentId; model: string; cwd: string; nativeId: string | null; historyMode: string
  command: string; commandVersion: string | null; commandIdentity: string; workspaceRevision: string; dependencies: string[]
  role: import('./task-presets').TaskRoleSnapshot | null
}
export interface QueueEntry { id: string; batchId: string; target: QueueTarget; state: QueueEntryState; reason: string; runId: string | null }
export interface QueueBatch { id: string; parentId: string; revision: number; status: 'active' | 'paused' | 'finished'; concurrency: number; note: string; entries: QueueEntry[] }
export interface TaskQueueView { parentId: string; dependencies: Record<string, string[]>; batch: QueueBatch | null }
export interface TaskQueuePlan { id: string; parentId: string; parentRevision: number; parentTitle: string; concurrency: number; entries: QueueTarget[]; expiresAt: number }
export interface DependencyInput { taskId: string; revision: number; workspaceRevision: string; returnedAt: number; resultVersion: string }
export interface TaskQueueBridge {
  taskQueue(parentId: string): Promise<TaskQueueView>
  setTaskDependencies(childId: string, revision: number, dependencies: string[]): Promise<void>
  prepareTaskQueue(parentId: string, revision: number, taskIds: string[], concurrency: number): Promise<TaskQueuePlan>
  applyTaskQueue(parentId: string, planId: string): Promise<void>
  discardTaskQueue(parentId: string, planId: string): Promise<void>
  controlTaskQueue(parentId: string, batchId: string, revision: number, action: 'pause' | 'resume' | 'cancel'): Promise<void>
  cancelQueuedTask(parentId: string, entryId: string): Promise<void>
}
