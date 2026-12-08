import type { AgentId, ChatItem } from './protocol'
export const NATIVE_HISTORY_AGENTS: readonly AgentId[] = ['codex', 'claude', 'antigravity', 'pi', 'zcode', 'dsh', 'workbuddy', 'workbuddy-ai']

export interface NativeThread {
  id: string; agentId: AgentId; title: string; cwd: string; createdAt: number; updatedAt: number
  active: boolean; linkedSessionId: string | null
  activity?: NativeTurnActivity
}
export interface NativeListInput { projectId: string; agentId: AgentId; cursor?: string; search?: string }
export interface NativeReadInput { projectId: string; agentId: AgentId; nativeId: string; sessionId?: string; cursor?: string }
export interface NativeItemInput extends Omit<NativeReadInput, 'cursor'> { turnId: string; itemId: string }
export interface NativeImageInput extends NativeItemInput { index: number }
export interface NativeThreadPage { threads: NativeThread[]; nextCursor: string | null }
export interface NativeTurnActivity {
  turnId: string
  state: 'running' | 'unconfirmed' | 'completed' | 'cancelled' | 'failed'
  startedAt: number
  endedAt?: number
  updatedAt: number
  observedAt: number
}
export interface NativeCurrentWork {
  turnId: string
  observedAt: number
  coverage: 'complete' | 'partial' | 'unavailable'
  questions: ChatItem[]
  latestOutput?: ChatItem
  latestActivity?: { itemId: string; kind: 'thinking' | 'tool'; text: string; active: boolean; category?: NonNullable<ChatItem['tool']>['category'] }
}
export interface NativeHistoryPage { activity?: NativeTurnActivity | null; currentWork?: NativeCurrentWork | null; thread: NativeThread; items: ChatItem[]; nextCursor: string | null }
