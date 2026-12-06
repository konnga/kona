import type { AgentId, HistoryMode } from './protocol'
import type { Task, TaskContent } from './tasks'
export interface DelegateInput extends TaskContent { agentId: AgentId; model: string; historyMode: HistoryMode; presets?: import('./task-presets').PresetSelection }
export interface DelegatePlan {
  id: string; parentId: string; parentRevision: number; parentTitle: string; sourceSessionId: string
  source: string; baseCommit: string; destination: string; branch: string; excludedFiles: number
  input: DelegateInput; expiresAt: number
  presets: import('./task-presets').TaskPresetSnapshot
}
export interface TaskResult {
  childId: string; parentId: string; childRevision: number; sessionId: string; runId: string
  summary: string; cwd: string; baseCommit: string; head: string; workspaceRevision: string
  files: { path: string; status: string }[]; committedCount: number; createdAt: number
}
export interface DelegationChild { task: Task; baseCommit: string; sourceSessionId: string; result: TaskResult | null; stale: boolean }
export interface DelegationDetail { parent: Task | null; children: DelegationChild[]; result: TaskResult | null }
export interface TaskResultPlan { id: string; parentRevision: number; parentTitle: string; result: TaskResult; expiresAt: number }
export interface DelegationBridge {
  prepareDelegation(parentId: string, revision: number, input: DelegateInput): Promise<DelegatePlan>
  applyDelegation(parentId: string, planId: string): Promise<Task>
  discardDelegation(parentId: string, planId: string): Promise<void>
  prepareTaskResult(childId: string, revision: number, summary: string): Promise<TaskResultPlan>
  applyTaskResult(childId: string, planId: string): Promise<void>
  discardTaskResult(childId: string, planId: string): Promise<void>
  taskResultFeedback(parentId: string, childId: string): Promise<{ sessionId: string; text: string }>
}
