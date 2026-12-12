import type { AgentId, ChatItem } from './protocol'
import type { ConversationAgent } from './conversation-details'
export const NATIVE_HISTORY_AGENTS: readonly AgentId[] = ['codex', 'claude', 'antigravity', 'pi', 'zcode', 'dsh', 'workbuddy', 'workbuddy-ai', 'qwen-code']

export interface NativeThread {
  id: string; agentId: AgentId; title: string; cwd: string; createdAt: number; updatedAt: number
  active: boolean; linkedSessionId: string | null
  model?: string | null
  reasoningEffort?: string | null
  goal?: NativeGoal | null
  goalUnavailable?: boolean
  activity?: NativeTurnActivity
  controllableTurnId?: string
  /** Prompt previews already available to the history reader beyond its current item page. */
  promptTrail?: import('./conversation-trail').ConversationStop[]
  /** Session-level subagents across all pages, for switching views without paging. */
  subagents?: ConversationAgent[]
}
export interface NativeListInput { projectId: string; agentId: AgentId; cursor?: string; search?: string }
export type CodexThreadState = Pick<NativeThread, 'id' | 'model' | 'reasoningEffort' | 'goal' | 'goalUnavailable'>
export interface NativeReadInput { projectId: string; agentId: AgentId; nativeId: string; sessionId?: string; cursor?: string }
export interface NativeItemInput extends Omit<NativeReadInput, 'cursor'> { turnId: string; itemId: string }
export interface NativeSubagentInput extends Omit<NativeReadInput, 'cursor'> { subagentId: string }
export interface NativeSubagentTranscript { agent: ConversationAgent; items: ChatItem[] }
export interface NativeImageInput extends NativeItemInput { index: number }
export interface NativeThreadPage { threads: NativeThread[]; nextCursor: string | null }
export interface NativeTurnActivity {
  turnId: string
  state: 'running' | 'unconfirmed' | 'completed' | 'cancelled' | 'failed'
  startedAt: number
  endedAt?: number
  updatedAt: number
  observedAt: number
  /** Cumulative completed execution duration (ms) recorded by the native agent for this session. */
  sessionExecutionMs?: number
  completedTurns?: number
}
export interface NativeCurrentWork {
  turnId: string
  observedAt: number
  coverage: 'complete' | 'partial' | 'unavailable'
  questions: ChatItem[]
  /** First of the latest public replies in this turn, in native item order. */
  outputContextStartId?: string
  latestOutput?: ChatItem
  latestActivity?: { itemId: string; kind: 'thinking' | 'tool'; text: string; active: boolean; category?: NonNullable<ChatItem['tool']>['category'] }
  outputTokens?: number
  subagents?: ConversationAgent[]
}
export interface NativeHistoryPage { activity?: NativeTurnActivity | null; currentWork?: NativeCurrentWork | null; thread: NativeThread; items: ChatItem[]; nextCursor: string | null }

export interface NativeTurnControl {
  turnId: string
  stopping: boolean
  items: ChatItem[]
}

export interface NativeGoal {
  threadId: string
  objective: string
  status: 'active' | 'paused' | 'blocked' | 'usageLimited' | 'budgetLimited' | 'complete'
  tokenBudget: number | null
  tokensUsed: number
  timeUsedSeconds: number
  createdAt: number
  updatedAt: number
}
