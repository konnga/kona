import type { AgentId } from './protocol'
export const PROFILE_AGENTS: readonly AgentId[] = ['codex', 'claude', 'pi', 'dsh', 'zcode', 'workbuddy', 'workbuddy-ai']
export interface AgentProfile { id: string; agentId: AgentId; name: string; kind: 'native' | 'api'; endpoint: string; model: string; createdAt: number }
export interface CreateAgentProfile { agentId: AgentId; name: string; kind: 'native' | 'api'; endpoint: string; model: string; apiKey?: string }
export interface AgentProfileView { profiles: AgentProfile[]; selectedId: string }
export interface AgentProfileBridge {
  agentProfiles(id: AgentId): Promise<AgentProfileView>
  createAgentProfile(input: CreateAgentProfile): Promise<AgentProfile>
  selectAgentProfile(id: AgentId, profileId: string): Promise<void>
  removeAgentProfile(id: AgentId, profileId: string): Promise<void>
}
