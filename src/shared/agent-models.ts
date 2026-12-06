import type { AgentId } from './protocol'
export interface AgentModel { id: string; name: string }
export const MODEL_CATALOG_AGENTS: readonly AgentId[] = ['claude', 'codex', 'pi', 'dsh', 'antigravity', 'zcode', 'workbuddy', 'workbuddy-ai']
