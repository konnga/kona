import type { UsageDashboardBridge } from './usage-dashboard'
import type { CurrencyBridge } from './currency'
import type { AgentInstallBridge } from './agent-install'
import type { AgentUsageBridge } from './agent-usage'
import type { BrowserBridge } from './browser'
import type { AgentProfileBridge } from './agent-profiles'
import type { AgentSetupBridge } from './agent-setup'
import type { RuntimeBridge } from './protocol'
import type { RuntimeStatus } from './runtime'
import type { WorkBuddyBridge } from './workbuddy'
import type { DoubaoBridge } from './doubao'
import type { WorkbuddyAccountBridge } from './workbuddy-account'
export interface DesktopBridge extends CurrencyBridge, UsageDashboardBridge, AgentUsageBridge, BrowserBridge, AgentInstallBridge, AgentProfileBridge, AgentSetupBridge, RuntimeBridge, WorkBuddyBridge, DoubaoBridge, WorkbuddyAccountBridge {
  windowVisible(): Promise<boolean>
  onWindowVisibility(listener: (visible: boolean) => void): () => void
  chooseProject(): Promise<string | null>
  saveRunArtifact(sessionId: string, runId: string, path: string): Promise<boolean>
  saveTaskArtifact(taskId: string, receiptId: string, path: string): Promise<boolean>
  openExternal(url: string): Promise<void>
  runtimeStatus(): Promise<RuntimeStatus>
  reconnectRuntime(): Promise<void>
}
