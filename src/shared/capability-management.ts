export const SKILL_IMPORT_LIMITS = { bytes: 8 * 1024 * 1024, filesPerSkill: 128 } as const

export interface CapabilityTarget {
  id: string; kind: 'skill' | 'mcp'; path: string; scope: 'user' | 'project'; label: string
  format: 'json' | 'jsonc' | 'toml' | 'skill'; nodePath: string[]; schema: string; platform: string; surface: string; toggle: boolean; transports?: string[]
}
export interface McpDefinitionInput {
  name: string; transport: 'stdio' | 'streamable-http' | 'sse' | 'websocket'; cwd?: string | undefined; command: string; args: string[]; url: string
  references: Record<string, string>; enabled: boolean
  preserveCredentials: boolean
}
export interface SkillFileInput { path: string; data: string }
export type CapabilityMutation =
  | { kind: 'mcp'; action: 'create' | 'edit' | 'remove' | 'toggle'; targetId: string; itemId: string | null; definition?: McpDefinitionInput | undefined; enabled?: boolean | undefined }
  | { kind: 'skill'; action: 'create' | 'edit' | 'remove' | 'toggle'; targetId: string; itemId: string | null; name: string; text?: string | undefined; files?: SkillFileInput[] | undefined; enabled?: boolean | undefined }
export interface CapabilitySelection { contextId: string; revision: string; itemId: string }
export type CapabilityBatchAction = 'copy' | 'sync' | 'enable' | 'disable' | 'remove'
export interface CapabilityBatchInput {
  kind: 'skill' | 'mcp'
  action: CapabilityBatchAction
  sources: CapabilitySelection[]
  // Transfer destinations come only from the destination context's scanned, writable targets.
  targetIds: string[]
}
export interface CapabilityPlanEntry { name: string; path: string; summary: string; changed: boolean }
export interface CapabilityEdit {
  target: CapabilityTarget; itemId: string; name: string; revision: string; skillText?: string; mcp?: McpDefinitionInput
  protectedFields: string[]; editable: boolean; detail: string
}
export interface CapabilityChangePlan { id: string; sessionId: string; kind: 'skill' | 'mcp'; action: string; name: string; paths: string[]; scope: string; summary: string[]; entries?: CapabilityPlanEntry[]; expiresAt: number }
export interface CapabilityRecovery { id: string; kind: 'skill' | 'mcp'; action: string; name: string; paths: string[]; createdAt: number; status: 'prepared' | 'applied' | 'restored' | 'uncertain' }
export interface CapabilityChangeResult { status: 'applied' | 'restored' | 'uncertain'; recoveryId: string; message: string }
export interface CapabilityRuntimeReport {
  sessionId: string; checkedAt: number; source: 'codex'; process: 'existing'; skills: { name: string; path: string; enabled: boolean }[]
  servers: { name: string; status: string; auth: string; tools: string[] }[]; detail: string
}
export interface CapabilityManagementBridge {
  prepareSkillImport(id:string, requestId:string, revision:string, targetId:string, drafts:import('./capability-market').SkillMarketBundle[]):Promise<CapabilityChangePlan>
  prepareCapabilityBatch(id: string, requestId: string, revision: string, input: CapabilityBatchInput): Promise<CapabilityChangePlan>
  capabilityEdit(id: string, revision: string, kind: 'skill' | 'mcp', itemId: string): Promise<CapabilityEdit>
  prepareCapabilityChange(id: string, requestId: string, revision: string, mutation: CapabilityMutation): Promise<CapabilityChangePlan>
  applyCapabilityChange(id: string, planId: string): Promise<CapabilityChangeResult>
  discardCapabilityChange(id: string, planId: string): Promise<void>
  capabilityRecoveries(id: string): Promise<CapabilityRecovery[]>
  prepareCapabilityRecovery(id: string, requestId: string, recoveryId: string): Promise<CapabilityChangePlan>
  inspectCapabilityRuntime(id: string): Promise<CapabilityRuntimeReport>
}
