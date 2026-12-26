import { ACP_ALIGNED_AGENTS, type AgentId } from './protocol'

export interface AgentModelOption {
  value: string
  label: string
}

export interface AgentModel {
  id: string
  name: string
  description?: string | undefined
  credits?: string | undefined
  disabled?: boolean | undefined
  isDefault?: boolean | undefined
  reasoning?: { levels: string[]; defaultLevel: string } | undefined
  contextWindow?: { options: AgentModelOption[]; defaultValue: string } | undefined
}

export interface CodexModelSelection {
  model: string
  effort: string | null
  contextWindow?: string | null | undefined
}

export const REASONING_EFFORT_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/
export const CONTEXT_WINDOW_PATTERN = /^[1-9][0-9]{2,11}$/
export const MODEL_CATALOG_AGENTS: readonly AgentId[] = ['claude', 'codex', 'pi', 'dsh', 'antigravity', 'zcode', 'workbuddy', 'workbuddy-ai', ...ACP_ALIGNED_AGENTS]
export const SESSION_MODEL_AGENTS: readonly AgentId[] = ['codex', 'dsh', 'antigravity', 'zcode', 'workbuddy', 'workbuddy-ai', ...ACP_ALIGNED_AGENTS]
