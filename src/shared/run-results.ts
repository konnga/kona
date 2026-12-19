import type { TaskRun } from './tasks'
import type { FilePreview } from './files'
import type { ChatItem } from './protocol'

export interface FileVersion { path: string; hash: string; size: number; mode?: number }
export interface WorkspaceSample {
  files: FileVersion[]; sampledAt: number; complete: boolean; notices: string[]
}
export type RunArtifactChange = 'added' | 'modified' | 'deleted' | 'reported'
export interface RunArtifact {
  path: string; change: RunArtifactChange
  before: FileVersion | null; after: FileVersion | null; snapshot: boolean
  source: 'observed' | 'agent'; current: 'same' | 'changed' | 'missing' | 'unchecked'
}
export interface RunFileChangeSummary {
  total: number; added: number; modified: number; deleted: number; reported: number
  files: { path: string; change: RunArtifact['change'] }[]
}
export function runFileChangeSummary(artifacts: readonly Pick<RunArtifact, 'path' | 'change'>[]): RunFileChangeSummary | undefined {
  if (!artifacts.length) return undefined
  const counts = { added: 0, modified: 0, deleted: 0, reported: 0 }
  for (const artifact of artifacts) counts[artifact.change]++
  return { total: artifacts.length, ...counts, files: artifacts.slice(0, 20).map(({ path, change }) => ({ path, change })) }
}
/** Durable execution facts. Native command text and output remain in the original history. */
export interface RunEvidence {
  key: string; kind: 'command' | 'file' | 'tool'; tool: string
  state: 'running' | 'completed' | 'failed' | 'cancelled' | 'unknown'
  exitCode: number | null; durationMs: number | null; paths: string[]
  itemId: string; nativeTurnId: string | null; nativeItemId: string | null; contentHash: string | null
  command?: string; output?: string
  truncated?: boolean
}
export interface RunReport {
  runId: string; state: 'preparing' | 'captured' | 'interrupted' | 'unavailable'
  before: WorkspaceSample | null; after: WorkspaceSample | null
  artifacts: RunArtifact[]; nativeTurnId: string | null; notices: string[]
  replies: { hash: string; itemId: string }[]
  task: { id: string; title: string; goal: string; plan: string; revision: number } | null
  turnSummary?: NonNullable<ChatItem['turn']>
  turnEndItemId?: string
  privateInteraction?: boolean
}
export interface TaskResultReceipt {
  id: string; taskId: string; runId: string; state: 'review' | 'accepted'; revision: string | null
  goal: string; plan: string; capturedAt: number; files: RunArtifact[]; notices: string[]
}
export type ArtifactFilePreview = FilePreview & { origin?: 'snapshot' | 'current' }
export interface RunResults { run: TaskRun; report: RunReport | null; evidence: RunEvidence[] }
export interface RunResultTarget { sessionId: string; runId: string }
export interface RunResultsBridge {
  sessionRuns(sessionId: string, beforeRunId?: string): Promise<TaskRun[]>
  runResults(sessionId: string, runId: string): Promise<RunResults>
  runArtifact(sessionId: string, runId: string, path: string): Promise<FilePreview>
  runEvidence(sessionId: string, runId: string, key: string): Promise<RunEvidence>
  runAnswer(sessionId: string, runId: string): Promise<ChatItem[]>
  taskResultReceipt(taskId: string, runId: string): Promise<TaskResultReceipt | null>
  taskArtifact(taskId: string, receiptId: string, path: string): Promise<ArtifactFilePreview>
}
