import type { AgentId } from './protocol'
export interface AgentInstallPlan { id: string; agentId: AgentId; packageName: string; version: string; source: string; expiresAt: number }
export interface AgentInstallStatus { state: 'installing' | 'completed' | 'failed' | 'cancelled'; detail: string; version: string }
export interface AgentInstallBridge {
  prepareAgentInstall(id: AgentId): Promise<AgentInstallPlan>
  installAgent(id: AgentId, planId: string): Promise<void>
  cancelAgentInstall(id: AgentId): Promise<void>
}
export const INSTALLABLE_AGENTS: readonly AgentId[] = ['codex', 'claude', 'pi', 'workbuddy', 'workbuddy-ai', 'gemini', 'codebuddy', 'qwen-code', 'copilot', 'auggie']
