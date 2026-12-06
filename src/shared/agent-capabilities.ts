import type { CapabilityTarget } from './capability-management'
import type { AgentId } from './protocol'
export type CapabilityPolicy = 'native' | 'disabled' | 'isolated' | 'unknown'
export interface CapabilitySkill {
  targetId: string | null
  id: string; name: string; description: string; path: string; target: string | null; scope: string; origin: string
  ownershipReadOnly: boolean; enabled: boolean; problem: string | null; hash: string | null; drift: boolean; policy: CapabilityPolicy
}
export interface CapabilityMcp {
  targetId: string | null
  id: string; name: string; path: string; scope: string; origin: string; surface: string; transport: string
  enabled: boolean | null; prerequisites: 'present' | 'missing' | 'oauth' | 'unknown'; missing: string[]
  sourceHash: string; toggleSupported: boolean
  referenceNames: string[]; ownershipReadOnly: boolean; policy: CapabilityPolicy; drift: boolean
}
export interface CapabilitySource { path: string; kind: 'skill' | 'mcp'; scope: string; origin: string; status: 'scanned' | 'missing' | 'error'; problem: string | null }
export interface CapabilityReport {
  sessionId: string; agentId: AgentId; cwd: string; root: string; revision: string; scannedAt: number
  policy: { skills: CapabilityPolicy; mcp: CapabilityPolicy; details: string[] }
  process: 'not-started' | 'alive' | 'unavailable'; processNote: string
  targets: CapabilityTarget[]
  skills: CapabilitySkill[]; mcp: CapabilityMcp[]; sources: CapabilitySource[]; warnings: string[]; truncated: boolean
  runtimeVerified: false; provider: { branch: string; revision: string; sourceHash: string; version: string }
}
export interface AgentCapabilitiesBridge {
  inspectAgentCapabilities(sessionId: string): Promise<CapabilityReport>
  readCapabilitySkill(sessionId: string, revision: string, skillId: string): Promise<{ path: string; text: string }>
  cancelCapabilityInspection(sessionId: string): Promise<void>
}
