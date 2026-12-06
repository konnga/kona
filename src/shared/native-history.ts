import type { AgentId, ChatItem } from './protocol'
export const NATIVE_HISTORY_AGENTS: readonly AgentId[] = ['codex', 'claude', 'antigravity', 'pi', 'zcode', 'dsh', 'workbuddy', 'workbuddy-ai']

export interface NativeThread {
  id: string; agentId: AgentId; title: string; cwd: string; createdAt: number; updatedAt: number
  active: boolean; linkedSessionId: string | null
}
export interface NativeListInput { projectId: string; agentId: AgentId; cursor?: string; search?: string }
export interface NativeReadInput { projectId: string; agentId: AgentId; nativeId: string; cursor?: string }
export interface NativeThreadPage { threads: NativeThread[]; nextCursor: string | null }
export interface NativeHistoryPage { thread: NativeThread; items: ChatItem[]; nextCursor: string | null }
