import type { UsageDashboardBridge } from './usage-dashboard'
import type { CurrencyBridge } from './currency'
import type { LocaleBridge } from './i18n'
import type { AgentInstallBridge } from './agent-install'
import type { AgentUsageBridge } from './agent-usage'
import type { BrowserBridge } from './browser'
import type { WorkbenchShortcut } from './keyboard-shortcuts'
import type { AgentProfileBridge } from './agent-profiles'
import type { ModelProviderBridge } from './model-providers'
import type { AgentSetupBridge } from './agent-setup'
import type { RuntimeBridge } from './protocol'
import type { RuntimeStatus } from './runtime'
import type { WorkBuddyBridge } from './workbuddy'
import type { DoubaoBridge } from './doubao'
import type { WorkbuddyAccountBridge } from './workbuddy-account'
import type { AppUpdateBridge } from './app-update'
import type { StarPromptBridge } from './star-prompt'
import type { ImageCopyInput, ImageLocation } from './image-actions'
export interface GitEnvironment {
  installed: boolean
  version: string | null
  path: string | null
  custom?: boolean
  canInstallClt?: boolean
}
export interface GitInstallResult {
  ok: boolean
  message: string
}
export interface DesktopBridge extends AppUpdateBridge, CurrencyBridge, LocaleBridge, UsageDashboardBridge, AgentUsageBridge, BrowserBridge, AgentInstallBridge, AgentProfileBridge, ModelProviderBridge, AgentSetupBridge, RuntimeBridge, WorkBuddyBridge, DoubaoBridge, WorkbuddyAccountBridge, StarPromptBridge {
  windowVisible(): Promise<boolean>
  readonly isMac: boolean
  setWorkspaceTabsVisible(visible: boolean): void
  setKeepAwake?(enabled: boolean): void
  setZoomFactor?(factor: number): void
  setWindowAppearance?(themeSource: 'system' | 'light' | 'dark', backgroundColor?: string): void
  openDataDirectory?(): Promise<void>
  gitEnvironment?(): Promise<GitEnvironment>
  configureGit?(path: string | null): Promise<GitEnvironment>
  chooseGitExecutable?(): Promise<string | null>
  installGitClt?(): Promise<GitInstallResult>
  onBrowserShortcut(listener: (action: WorkbenchShortcut, tabId: string) => void): () => void
  onWindowVisibility(listener: (visible: boolean) => void): () => void
  chooseProject(): Promise<string | null>
  saveRunArtifact(sessionId: string, runId: string, path: string): Promise<boolean>
  saveTaskArtifact(taskId: string, receiptId: string, path: string): Promise<boolean>
  openImage?(input: ImageLocation): Promise<void>
  revealImage(input: ImageLocation): Promise<void>
  saveImageCopy(input: ImageCopyInput): Promise<boolean>
  revealWorkspacePath?(sessionId: string, path: string): Promise<void>
  trashWorkspaceEntry?(sessionId: string, path: string): Promise<void>
  openExternal(url: string): Promise<void>
  runtimeStatus(): Promise<RuntimeStatus>
  reconnectRuntime(): Promise<void>
  restartRuntime?(): Promise<void>
}
