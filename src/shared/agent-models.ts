import { ACP_ALIGNED_AGENTS, type AgentId } from './protocol'

export interface AgentModel {
  id: string
  name: string
  isDefault?: boolean | undefined
  reasoning?: { levels: string[]; defaultLevel: string } | undefined
}

export interface CodexModelSelection { model: string; effort: string | null }

export const REASONING_EFFORT_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/
export const MODEL_CATALOG_AGENTS: readonly AgentId[] = ['claude', 'codex', 'pi', 'dsh', 'antigravity', 'zcode', 'workbuddy', 'workbuddy-ai', ...ACP_ALIGNED_AGENTS]
export const SESSION_MODEL_AGENTS: readonly AgentId[] = ['codex', 'dsh', 'antigravity', 'workbuddy', 'workbuddy-ai', ...ACP_ALIGNED_AGENTS]
