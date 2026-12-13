import type { CapabilityTarget } from './capability-management'
import type { McpMarketBridge, SkillMarketBridge } from './capability-market'
import type { AgentId, Session } from './protocol'
export type CapabilityContext = Pick<Session, 'id' | 'agentId' | 'projectId' | 'cwd' | 'archived' | 'state'>
export type CapabilityPolicy = 'native' | 'disabled' | 'isolated' | 'unknown'
export interface CapabilitySkill {
  modifiedAt?: number; projectRoot?: string
  targetId: string | null
  id: string; name: string; description: string; path: string; target: string | null; scope: string; origin: string
  ownershipReadOnly: boolean; enabled: boolean; problem: string | null; hash: string | null; contentHash?: string | null; drift: boolean; policy: CapabilityPolicy
}
export interface CapabilityMcp {
  modifiedAt?: number; projectRoot?: string
  targetId: string | null
  id: string; name: string; path: string; scope: string; origin: string; surface: string; transport: string
  command?: string; args?: string[]; cwd?: string; url?: string
  enabled: boolean | null; prerequisites: 'present' | 'missing' | 'oauth' | 'unknown'; missing: string[]
  sourceHash: string; definitionHash?: string; sourceId?: string; toggleSupported: boolean
  referenceNames: string[]; ownershipReadOnly: boolean; policy: CapabilityPolicy; drift: boolean
}
export interface CapabilitySource { path: string; kind: 'skill' | 'mcp'; scope: string; origin: string; status: 'scanned' | 'missing' | 'error'; problem: string | null }
export interface CapabilityReport {
  sessionId: string; agentId: AgentId; cwd: string; root: string; revision: string; scannedAt: number
  policy: { skills: CapabilityPolicy; mcp: CapabilityPolicy; details: string[] }
  process: 'not-started' | 'alive' | 'unavailable'; processNote: string
  targets: CapabilityTarget[]; mcpLocations?: CapabilityTarget[]
  skills: CapabilitySkill[]; mcp: CapabilityMcp[]; sources: CapabilitySource[]; warnings: string[]; truncated: boolean
  runtimeVerified: false; provider: { branch: string; revision: string; sourceHash: string; version: string }
}
export interface SkillGroup { name: string; skills: string[]; description?: string | undefined }
export interface SkillGroups { revision: number; groups: SkillGroup[] }
export interface SkillGroupsSyncResult extends SkillGroups { added: number; updated: number; found: number }
export interface AgentCapabilitiesBridge extends SkillMarketBridge, McpMarketBridge {
  skillGroups(): Promise<SkillGroups>
  saveSkillGroups(revision: number, groups: SkillGroup[]): Promise<SkillGroups>
  syncSkillBuddyGroups(): Promise<SkillGroupsSyncResult>
  capabilityContext(agentId: AgentId, projectId: string | null): Promise<CapabilityContext>
  inspectAgentCapabilities(sessionId: string, includeResources?: boolean): Promise<CapabilityReport>
  readCapabilitySkillBundle(sessionId: string, revision: string, skillId: string): Promise<import('./capability-market').SkillMarketBundle>
  readCapabilitySkill(sessionId: string, revision: string, skillId: string): Promise<{ path: string; text: string }>
  cancelCapabilityInspection(sessionId: string): Promise<void>
}
