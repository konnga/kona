export const ACP_ALIGNED_AGENTS = [
  'cursor', 'opencode', 'gemini', 'kimi', 'codebuddy', 'trae', 'qoder', 'qoder-cn', 'kiro', 'omp', 'hermes', 'mcode',
  'qwen-code', 'copilot', 'goose', 'kilo', 'cline', 'auggie',
] as const
export const AGENT_IDS = [
  'claude', 'codex', 'pi', 'dsh', 'zcode', 'antigravity', 'chatgpt', 'workbuddy', 'workbuddy-ai', 'doubao',
  ...ACP_ALIGNED_AGENTS,
] as const
export type AgentId = typeof AGENT_IDS[number]
export type SessionState = 'idle' | 'starting' | 'running' | 'awaiting' | 'stopping' | 'error'
export type ExecutionMode = 'default' | 'plan' | 'auto' | 'full-access'
export type ItemKind = 'user' | 'assistant' | 'thinking' | 'tool' | 'approval' | 'question' | 'notice'
export type ItemState = 'running' | 'done' | 'error' | 'pending' | 'approved' | 'denied' | 'expired'
export type HistoryMode = 'native' | 'local'

export interface AgentInfo {
  id: AgentId
  name: string
  command: string | null
  version: string | null
  installed: boolean
  supported: boolean
  detail: string
  probe: AgentProbe | null
  modelCheck?: AgentModelCheck | null
  modelCheckRunning?: boolean
  accountConnected?: boolean
  nativeAccount?: import('./agent-setup').NativeAccountStatus | undefined
  accountRevision?: string | undefined
  selectedProfile?: import('./agent-profiles').AgentProfile | undefined
  installation?: import('./agent-install').AgentInstallStatus | undefined
  transport: 'claude' | 'codex' | 'pi' | 'acp' | 'zcode' | 'application'
}
export interface AgentProbe { status: 'connected' | 'failed'; checkedAt: number; detail: string }
export interface AgentModelCheck { status: 'passed' | 'failed' | 'cancelled'; checkedAt: number; detail: string }
export interface Project { id: string; path: string; name: string; createdAt: number }
export interface Session {
  profileId?: string
  profileName?: string

  id: string; projectId: string; agentId: AgentId; title: string; model: string
  state: SessionState; nativeId: string | null; archived: boolean; createdAt: number; updatedAt: number
  cwd: string; baseCommit: string | null; worktree: boolean; handoffFrom: string | null
  nativeLinked: boolean
  historyMode: HistoryMode
  executionMode?: ExecutionMode
}
export interface Question { id: string; text: string; options: string[]; secret?: boolean }
export interface ChatImage { index: number; name: string }
export interface ChatItem {
  id: string; sessionId: string; runId: string; kind: ItemKind; title: string; text: string
  state: ItemState; createdAt: number; requestId?: string; questions?: Question[]
  turnId?: string
  nativeItemId?: string
  nativeType?: string
  messagePhase?: 'commentary' | 'final_answer'
  timing?: import('./conversation-details').ConversationTiming
  details?: import('./conversation-details').ConversationDetails
  memoryCitations?: { path: string; lineStart: number; lineEnd: number; note: string }[]
  historicalQuestions?: { title: string; options: string[] }[]
  questionSet?: import('./conversation-questions').ConversationQuestionSet
  questionReplies?: import('./conversation-questions').ConversationQuestionReply[]
  nonBlocking?: boolean
  turn?: { partial?: boolean; status: 'completed' | 'failed' | 'cancelled' | 'unknown'; codexResumeBlock?: import('./codex-resume').CodexResumeBlock; durationMs?: number; endedAt?: number; tokens?: import('./session-metrics').SessionTokens; decode?: import('./session-metrics').OutputSample; tokenScope?: 'all' | 'main'; fileChanges?: import('./run-results').RunFileChangeSummary; fileChangesUnavailable?: boolean }
  presentation?: 'context' | 'unsupported' | 'turn-end' | 'image'
  images?: ChatImage[]
  tool?: { summary?: string; commandActions?: ('read' | 'listFiles' | 'search' | 'unknown')[]; category?: 'command' | 'file' | 'search' | 'web' | 'mcp' | 'function' | 'wait'; durationMs?: number; cwd?: string; outputDeferred?: boolean; links?: import('./conversation-details').ConversationLink[]; diffs?: import('./conversation-details').ConversationDiff[]; id?: string; phase: 'call' | 'result' | 'complete'; input?: string; output?: string; status?: 'running' | 'done' | 'error' | 'cancelled' | 'denied' | 'unknown'; exitCode?: number; files?: { path: string; change?: 'add' | 'update' | 'delete' }[] }
  approval?: { duration: 'turn'; permissions: string[] }
  form?: import('./input-form').InputForm
  attachments?: Attachment[]
}
export interface Attachment { id: string; name: string; size: number }
export interface AttachmentInput { name: string; data: string }
export interface Snapshot {
  projects: Project[]; sessions: Session[]; agents: AgentInfo[]
  hiddenNativeThreads?: string[]
  tasks?: import('./tasks').Task[]; pending?: import('./tasks').PendingWork[]
  latestRuns?: import('./tasks').TaskRun[]
  queueWork?: import('./work-overview').QueueWork[]
  workActivities?: import('./work-overview').WorkActivity[]
}
export interface SessionDetail { session: Session; items: ChatItem[]; codexThread?: import('./native-history').CodexThreadState; nativeTurnControl?: import('./native-history').NativeTurnControl; codexSelection?: import('./agent-models').CodexModelSelection }
export interface CreateSession { projectId: string; agentId: AgentId; model?: string; isolated?: boolean; historyMode?: HistoryMode }
export interface WorkspaceChanges { isGit: boolean; cwd: string; branch: string; files: { path: string; status: string }[]; note: string; totals?: import('./git').GitLineTotals }
export interface PermissionAnswer { sessionId: string; requestId: string; allowed: boolean; answers?: Record<string, string>; formValues?: Record<string, import('./input-form').FormValue> }
export interface ServiceNotice { sessionId?: string; reason?: string }
export interface ServiceDescriptor { port: number; token: string; pid: number; version: 1 }

import type { CapabilityManagementBridge } from './capability-management'
import type { AgentInstructionsBridge } from './agent-instructions'
import type { RunResultsBridge } from './run-results'
import type { SessionMetricsBridge } from './session-metrics'
import type { PlatformBridge } from './platform-governance'
import type { PortManagerBridge } from './ports'
import type { OrchestrationBridge } from './orchestration'
import type { Phase3Bridge } from './phase3'
export interface RuntimeBridge extends Phase3Bridge, OrchestrationBridge, PlatformBridge, PortManagerBridge, SessionMetricsBridge, RunResultsBridge, CapabilityManagementBridge, AgentInstructionsBridge, McpConfigurationBridge, AgentCapabilitiesBridge, TaskPresetBridge, TaskQueueBridge, DelegationBridge, PullRequestBridge, GitPushBridge, GitRemoteBridge, GitOperationBridge, GitConflictBridge, GitBridge, GitHistoryBridge, GitBranchBridge, TaskBridge, FileBridge, TerminalBridge {
  nativeSessions(input: NativeListInput): Promise<NativeThreadPage>
  nativeHistory(input: NativeReadInput): Promise<NativeHistoryPage>
  nativeItem(input: import('./native-history').NativeItemInput): Promise<ChatItem>
  nativeSubagent(input: import('./native-history').NativeSubagentInput): Promise<import('./native-history').NativeSubagentTranscript>
  nativeImage(input: import('./native-history').NativeImageInput): Promise<import('./image-actions').NativeImagePreview>
  linkNativeSession(input: Omit<NativeReadInput, 'cursor'>): Promise<Session>
  takeOverNativeTurn(sessionId: string, turnId: string): Promise<void>
  stopNativeTurn(sessionId: string, turnId: string): Promise<void>
  snapshot(): Promise<Snapshot>
  refreshAgents(): Promise<AgentInfo[]>
  configureAgent(id: AgentId, command: string): Promise<AgentInfo[]>
  probeAgent(id: AgentId): Promise<AgentProbe>
  checkAgentModel(id: AgentId): Promise<void>
  cancelAgentModelCheck(id: AgentId): Promise<void>
  agentModels(projectId: string, agentId: AgentId, profileId?: string): Promise<import('./agent-models').AgentModel[]>
  sessionModels(id: string): Promise<import('./agent-models').AgentModel[]>
  addProject(path: string): Promise<Project>
  removeProject(id: string): Promise<void>
  createSession(input: CreateSession): Promise<Session>
  session(id: string): Promise<SessionDetail>
  send(id: string, text: string, attachmentIds?: string[], reviews?: CodeReviewInput[], codexSelection?: import('./agent-models').CodexModelSelection, executionMode?: ExecutionMode): Promise<string | void>
  codeReviews(id: string, before?: number): Promise<CodeReviewPage>
  codeReview(id: string, reviewId: string): Promise<CodeReview | null>
  resolveCodeReview(id: string, reviewId: string, resolved: boolean): Promise<void>
  readAttachment(sessionId: string, attachmentId: string): Promise<import('./files').FilePreview>
  importAttachment(input: AttachmentInput): Promise<Attachment>
  stop(id: string): Promise<void>
  answer(input: PermissionAnswer): Promise<void>
  rename(id: string, title: string): Promise<void>
  archive(id: string, archived: boolean): Promise<void>
  deleteSession(id: string): Promise<void>
  hideNativeThread(projectId: string, agentId: AgentId, profileId: string, nativeId: string): Promise<void>
  changes(id: string): Promise<WorkspaceChanges>
  diff(id: string, path: string): Promise<string>
  handoff(id: string, agentId: AgentId, instruction: string): Promise<Session>
  steer(id: string, text: string): Promise<void>
  forkSession(id: string, beforeItemId: string, editedText: string): Promise<Session>
  onChange(listener: (notice: ServiceNotice) => void): () => void
}
import type { NativeHistoryPage, NativeListInput, NativeReadInput, NativeThreadPage } from './native-history'
import type { CodeReview, CodeReviewInput, CodeReviewPage } from './code-reviews'
import type { GitBridge } from './git'
import type { GitHistoryBridge } from './git-history'
import type { GitBranchBridge } from './git-branches'
import type { TaskBridge } from './tasks'
import type { FileBridge } from './files'
import type { TerminalBridge } from './terminal'

import type { GitConflictBridge } from './git-conflicts'
import type { GitOperationBridge } from './git-operations'
import type { GitRemoteBridge } from './git-remotes'
import type { GitPushBridge } from './git-push'
import type { PullRequestBridge } from './pull-requests'
import type { DelegationBridge } from './delegations'
import type { TaskQueueBridge } from './task-queue'
import type { TaskPresetBridge } from './task-presets'
import type { McpConfigurationBridge } from './mcp-configuration'
import type { AgentCapabilitiesBridge } from './agent-capabilities'
