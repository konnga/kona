export interface McpConfigurationPlan {
  id: string; sessionId: string; action: 'toggle' | 'restore'; name: string; path: string; cwd: string
  before: boolean | null; after: boolean | null; expiresAt: number; recoveryId: string | null
}
export interface McpConfigurationRecovery {
  id: string; name: string; path: string; createdAt: number; status: 'prepared' | 'applied' | 'restored' | 'failed'
}
export interface McpConfigurationResult {
  status: 'applied' | 'restored' | 'uncertain'; path: string; recoveryId: string; recoveryPath: string; message: string
}
export interface McpConfigurationBridge {
  prepareMcpToggle(id: string, requestId: string, revision: string, mcpId: string, enabled: boolean): Promise<McpConfigurationPlan>
  prepareMcpRestore(id: string, requestId: string, recoveryId: string): Promise<McpConfigurationPlan>
  applyMcpConfiguration(id: string, planId: string): Promise<McpConfigurationResult>
  discardMcpConfiguration(id: string, planId: string): Promise<void>
  mcpConfigurationRecoveries(id: string): Promise<McpConfigurationRecovery[]>
}
