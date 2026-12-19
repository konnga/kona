import type { AgentId, Session } from './protocol'

export type WorkerMode = 'readonly' | 'worktree'
export type WorkerDeliveryMode = 'auto' | 'silent'
export type WorkerContextMode = 'compact' | 'full'
export type WorkerStatus =
  | 'queued'
  | 'running'
  | 'awaiting_caller'
  | 'awaiting_approval'
  | 'completed'
  | 'failed'
  | 'cancelled'

export type WorktreeMergeMode = 'merge' | 'squash'

export interface WorkerQuestion {
  id: string
  question: string
  options: string[]
  askedAt: number
  answer: string | null
  answeredBy: 'caller' | 'user' | null
  answeredAt: number | null
}

export interface OrchestrationWorker {
  id: string
  parentSessionId: string
  childSessionId: string
  projectId: string
  agentId: AgentId
  model: string
  title: string
  goal: string
  mode: WorkerMode
  status: WorkerStatus
  createdAt: number
  endedAt: number | null
  summary: string
  worktreeBranch: string | null
  commitCount: number | null
  dirtyCount: number | null
  questions: WorkerQuestion[]
  delivered: boolean
  attempts: number
  deliveryMode?: WorkerDeliveryMode | undefined
  contextMode?: WorkerContextMode | undefined
  mergedAt?: number | null | undefined
  mergeMode?: WorktreeMergeMode | null | undefined
  mergedCommits?: number | null | undefined
  worktreeCleaned?: boolean | undefined
}

export interface DispatchWorkerInput {
  parentSessionId: string
  agentId: AgentId
  title: string
  goal: string
  mode: WorkerMode
  model?: string | undefined
  deliveryMode?: WorkerDeliveryMode | undefined
  contextMode?: WorkerContextMode | undefined
}

export type TokenSavingsKind = 'silent_delivery' | 'batched_delivery' | 'compact_context' | 'model_tiering'

export interface TokenSavingsEvent {
  id: string
  kind: TokenSavingsKind
  parentSessionId: string
  workerId?: string | undefined
  tokensSaved: number
  costSavedUsd: number
  detail: string
  createdAt: number
}

export interface TokenSavingsBucket {
  kind: TokenSavingsKind
  count: number
  tokensSaved: number
  costSavedUsd: number
}

export interface TokenSavingsSummary {
  totalTokensSaved: number
  totalCostSavedUsd: number
  eventCount: number
  buckets: TokenSavingsBucket[]
  recent: TokenSavingsEvent[]
}

export interface WorktreeMergeTarget {
  workerId?: string | undefined
  sessionId?: string | undefined
}

export interface WorktreeMergeFile {
  path: string
  status: string
}

export interface WorktreeMergePreview {
  sourcePath: string
  targetPath: string
  sourceBranch: string
  targetBranch: string
  commitCount: number
  dirtyCount: number
  parentDirtyCount: number
  files: WorktreeMergeFile[]
  canMerge: boolean
  reason?: string | undefined
  alreadyMerged: boolean
}

export interface MergeWorktreeInput {
  workerId?: string | undefined
  sessionId?: string | undefined
  mode: WorktreeMergeMode
  autoCommitDirty?: boolean | undefined
  cleanupWorktree?: boolean | undefined
  commitMessage?: string | undefined
}

export interface MergeWorktreeResult {
  status: 'merged' | 'conflicts' | 'noop'
  commitsApplied: number
  autoCommitted: boolean
  worktreeCleaned: boolean
  branchDeleted: boolean
  conflictFiles?: string[] | undefined
  message: string
}

export type CollaborationRole = 'planner' | 'implementer' | 'reviewer' | 'researcher'

export interface CollaborationPresetMember {
  role: CollaborationRole
  label: string
  agentId: AgentId
  model?: string | undefined
  mode: WorkerMode
  instruction: string
}

export interface CollaborationPreset {
  id: string
  name: string
  description: string
  builtin: boolean
  leadAgentId: AgentId
  leadModel?: string | undefined
  autoOrchestrationMcp: boolean
  deliveryMode?: WorkerDeliveryMode | undefined
  contextMode?: WorkerContextMode | undefined
  leadPrompt: string
  members: CollaborationPresetMember[]
  createdAt: number
  updatedAt: number
}

export interface SaveCollaborationPresetInput {
  id?: string | undefined
  name: string
  description: string
  leadAgentId: AgentId
  leadModel?: string | undefined
  autoOrchestrationMcp: boolean
  deliveryMode?: WorkerDeliveryMode | undefined
  contextMode?: WorkerContextMode | undefined
  leadPrompt: string
  members: CollaborationPresetMember[]
}

export interface LaunchCollaborationPresetInput {
  projectId: string
  presetId: string
  goal: string
  title?: string | undefined
}

export interface LaunchCollaborationPresetResult {
  session: Session
  preset: CollaborationPreset
}

export interface ChildPendingApproval {
  source: 'worker' | 'delegation'
  workerId: string | null
  childSessionId: string
  childTitle: string
  agentId: AgentId
  requestId: string
  itemId: string
  kind: 'approval' | 'question'
  title: string
  target: string
}

export type BlindReviewMode = 'roundtable' | 'review'
export type BlindReviewStatus = 'running' | 'paused' | 'completed' | 'failed'
export type BlindReviewRole = 'chair' | 'author' | 'reviewer' | 'participant'
export type BlindReviewStage = 'blind' | 'critique' | 'summary' | 'draft' | 'review' | 'revise'

export interface BlindReviewMember {
  id: string
  agentId: AgentId
  model: string
  label: string
  anonymousLabel: string
  role: BlindReviewRole
  sessionId: string | null
}

export interface BlindReviewPost {
  id: string
  round: number
  stage: BlindReviewStage
  memberId: string
  label: string
  anonymousLabel: string
  content: string
  verdict?: 'approve' | 'changes' | null | undefined
  createdAt: number
}

export interface BlindReviewSession {
  id: string
  projectId: string
  title: string
  topic: string
  mode: BlindReviewMode
  anonymous: boolean
  status: BlindReviewStatus
  round: number
  maxRounds: number
  members: BlindReviewMember[]
  posts: BlindReviewPost[]
  conclusion: string
  createdAt: number
  updatedAt: number
}

export interface CreateBlindReviewInput {
  projectId: string
  title: string
  topic: string
  mode: BlindReviewMode
  anonymous: boolean
  members: { agentId: AgentId; model?: string | undefined; role: BlindReviewRole }[]
}

export function parseReviewVerdict(text: string): 'approve' | 'changes' {
  const tail = text.slice(-400)
  if (/结论\s*[：:]\s*(通过|同意|approve|lgtm)/i.test(tail)) return 'approve'
  if (/结论\s*[：:]\s*(需修改|修改|拒绝|changes|reject)/i.test(tail)) return 'changes'
  return 'changes'
}

export interface OrchestrationBridge {
  orchestrationWorkers(parentSessionId?: string): Promise<OrchestrationWorker[]>
  orchestrationDispatch(input: DispatchWorkerInput): Promise<OrchestrationWorker>
  orchestrationStopWorker(workerId: string): Promise<OrchestrationWorker>
  orchestrationRedirectWorker(workerId: string, note: string): Promise<OrchestrationWorker>
  orchestrationAskCaller(childSessionId: string, question: string, options?: string[]): Promise<WorkerQuestion>
  orchestrationReplyQuestion(workerId: string, questionId: string, answer: string, by: 'caller' | 'user'): Promise<OrchestrationWorker>
  orchestrationForwardQuestionToParent(workerId: string, questionId: string): Promise<void>
  orchestrationChildApprovals(parentSessionId: string): Promise<ChildPendingApproval[]>
  orchestrationMcpConfig(): Promise<{ command: string; args: string[]; env: Record<string, string> }>
  orchestrationPreviewWorktreeMerge(target: WorktreeMergeTarget): Promise<WorktreeMergePreview>
  orchestrationMergeWorktree(input: MergeWorktreeInput): Promise<MergeWorktreeResult>
  orchestrationPresets(): Promise<CollaborationPreset[]>
  orchestrationSavePreset(input: SaveCollaborationPresetInput): Promise<CollaborationPreset>
  orchestrationDeletePreset(presetId: string): Promise<void>
  orchestrationLaunchPreset(input: LaunchCollaborationPresetInput): Promise<LaunchCollaborationPresetResult>
  orchestrationSessionPreset(sessionId: string): Promise<CollaborationPreset | null>
  orchestrationDeliverWorker(workerId: string): Promise<OrchestrationWorker>
  orchestrationTokenSavings(parentSessionId?: string, days?: number): Promise<TokenSavingsSummary>
  blindReviews(): Promise<BlindReviewSession[]>
  blindReviewCreate(input: CreateBlindReviewInput): Promise<BlindReviewSession>
  blindReviewContinue(id: string, note?: string): Promise<BlindReviewSession>
  blindReviewDelete(id: string): Promise<void>
}
