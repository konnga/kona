export type SkillBuddyAgentId = string
export type McpConfigFormat = 'json' | 'jsonc' | 'toml'

export type McpScope = 'user' | 'project' | 'local'

export type McpSourceOrigin =
  | 'user'
  | 'project'
  | 'local'
  | 'plugin'
  | 'connector'
  | 'marketplace'
  | 'admin'
  | 'system'
  | 'cloud'

export type McpTransportKind = 'stdio' | 'streamable-http' | 'sse' | 'websocket'

export type McpSecretState = 'configured' | 'missing' | 'unknown'

export type McpValueRef =
  | { kind: 'literal'; value: string }
  | { kind: 'env'; name: string }
  | { kind: 'secret'; key: string; state: McpSecretState }

export interface McpStdioTransport {
  kind: 'stdio'
  command: string
  args: string[]
  cwd?: string | undefined
  env: Record<string, McpValueRef>
}

export interface McpRemoteTransport {
  kind: 'streamable-http' | 'sse' | 'websocket'
  url: string
  headers: Record<string, McpValueRef>
}

export interface McpServerDefinition {
  name: string
  description?: string | undefined
  transport: McpStdioTransport | McpRemoteTransport
  requiredSecrets: string[]
  metadata?: Record<string, unknown> | undefined
}

export interface McpConfigSource {
  id: string
  agent: SkillBuddyAgentId
  surface: string
  scope: McpScope
  projectRoot?: string | undefined
  configPath: string
  format: McpConfigFormat
  nodePath: string[]
  origin: McpSourceOrigin
  readOnly: boolean
  exists: boolean
}

export type McpAuthState = 'ready' | 'missing-secrets' | 'requires-oauth' | 'unknown'

export interface McpInstallation {
  id: string
  definition: McpServerDefinition
  source: McpConfigSource
  enabled: boolean | null
  authState: McpAuthState
  /** 尚未取到值的引用名称；`authState` 是聚合结果，无法区分具体是哪几个缺失。 */
  missingSecrets: string[]
  definitionHash: string
  sourceHash: string
  modifiedAt?: number
  platformMetadata?: Record<string, unknown>
}

export interface McpProtocolFeatures {
  tools: boolean
  prompts: boolean
  resources: boolean
  roots: boolean
  elicitation: boolean
  apps: boolean
}

export interface McpPlatformCapabilities {
  management: 'read-write' | 'read-only'
  scopes: McpScope[]
  transports: McpTransportKind[]
  configFormats: McpConfigFormat[]
  supportsOAuth: boolean
  supportsEnvReferences: boolean
  supportsHeaderReferences: boolean
  toggle: 'native' | 'unsupported'
  protocolFeatures: McpProtocolFeatures
}

export interface McpPlatformStatus {
  agent: SkillBuddyAgentId
  surface: string
  displayName: string
  detected: boolean
  capabilities: McpPlatformCapabilities
}

export type McpConflictKind =
  | 'transport'
  | 'endpoint'
  | 'command'
  | 'credentials'
  | 'unknown'

export interface AggregatedMcpServer {
  name: string
  installations: McpInstallation[]
  hasDefinitionDrift: boolean
  hasStateDrift: boolean
  conflictKind?: McpConflictKind
}

export interface McpScanError {
  agent: SkillBuddyAgentId
  surface: string
  sourceId?: string
  code: string
  message: string
}

export interface McpScanResult {
  servers: AggregatedMcpServer[]
  installations: McpInstallation[]
  platforms: McpPlatformStatus[]
  errors: McpScanError[]
}
