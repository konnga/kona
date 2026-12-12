import type { AgentId } from './protocol'

export type WorkerMode = 'readonly' | 'worktree'
export type WorkerStatus =
  | 'queued'
  | 'running'
  | 'awaiting_caller'
  | 'awaiting_approval'
  | 'completed'
  | 'failed'
  | 'cancelled'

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
}

export interface DispatchWorkerInput {
  parentSessionId: string
  agentId: AgentId
  title: string
  goal: string
  mode: WorkerMode
  model?: string | undefined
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
  blindReviews(): Promise<BlindReviewSession[]>
  blindReviewCreate(input: CreateBlindReviewInput): Promise<BlindReviewSession>
  blindReviewContinue(id: string, note?: string): Promise<BlindReviewSession>
  blindReviewDelete(id: string): Promise<void>
}
