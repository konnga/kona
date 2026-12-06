import type { QueueEntryState, QueueBatch } from './task-queue'

/** Ephemeral, bounded summaries of current runtime events; never a permission grant. */
export interface WorkActivity {
  sessionId: string
  runId: string
  kind: 'tool' | 'request' | 'retry' | 'response' | 'failure'
  label: string
  itemId?: string
  requestId?: string
}

/** Queue metadata for the workbench, without prompts, native IDs or executable paths. */
export interface QueueWork {
  sessionId: string
  taskId: string
  parentId: string
  state: QueueEntryState
  batchState: QueueBatch['status']
  reason: string
  runId: string | null
}
