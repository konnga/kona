import type { RuntimeBridge } from './protocol'
import type { RuntimeStatus } from './runtime'
import type { WorkBuddyBridge } from './workbuddy'
import type { DoubaoBridge } from './doubao'
import type { WorkbuddyAccountBridge } from './workbuddy-account'
export interface DesktopBridge extends RuntimeBridge, WorkBuddyBridge, DoubaoBridge, WorkbuddyAccountBridge {
  chooseProject(): Promise<string | null>
  saveRunArtifact(sessionId: string, runId: string, path: string): Promise<boolean>
  saveTaskArtifact(taskId: string, receiptId: string, path: string): Promise<boolean>
  openExternal(url: string): Promise<void>
  runtimeStatus(): Promise<RuntimeStatus>
  reconnectRuntime(): Promise<void>
}
