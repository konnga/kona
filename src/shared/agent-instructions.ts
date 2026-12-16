export interface InstructionSurfaceRef {
  vendorId: string
  productId: string
  surfaceId: string
}

export function instructionSurfaceKey(ref: InstructionSurfaceRef): string {
  return `${ref.vendorId}/${ref.productId}/${ref.surfaceId}`
}

export type InstructionScope = 'user' | 'project'
export type InstructionKind = 'agents' | 'claude' | 'gemini' | 'custom'
export type InstructionStatus =
  | 'ok'
  | 'missing'
  | 'bridged'
  | 'drifted'
  | 'conflict'
  | 'link-broken'
  | 'externally-changed'
  | 'read-only'

export interface InstructionBinding {
  surface: InstructionSurfaceRef
  role: 'primary' | 'fallback' | 'shadowed' | 'requires-config' | 'unsupported'
  status: InstructionStatus
  shadowedBy?: string
}

export interface InstructionImportRef {
  raw: string
  target: string
  exists: boolean
  escapesRoot: boolean
}

export interface InstructionDocument {
  id: string
  kind: InstructionKind
  fileName: string
  path: string
  scope: InstructionScope
  projectRoot?: string
  relativeDirectory?: string
  bindings: InstructionBinding[]
  contentHash: string
  modifiedAt: number
  size: number
  readOnly: boolean
  linked: boolean
  linkTarget?: string
  linkBroken?: boolean
  contentTruncated?: boolean
  encodingInvalid?: boolean
  imports?: InstructionImportRef[]
}

export type InstructionBridgeStrategy = 'markdown-import' | 'symlink' | 'copy'

export interface InstructionRuleProfile {
  key: InstructionSurfaceRef
  displayName: string
  versionRange?: string
  platformId: string | null
  globalPaths: string[]
  projectFileCandidates: string[]
  localOverlayCandidates: string[]
  overrideCandidates?: string[]
  rulesDirCandidates?: string[]
  supportsNested: boolean | 'unknown'
  traversal: 'merge-root-to-leaf' | 'nearest-match' | 'dynamic-root-to-target' | 'tool-defined'
  sameDirectoryPrecedence: string[]
  projectFallbacks: string[]
  bridgeStrategies: InstructionBridgeStrategy[]
  evidence: 'official' | 'verified' | 'community' | 'unknown'
  verifiedVersion?: string
  verifiedAt?: string
}

export interface InstructionDiagnostic {
  code: string
  severity: 'info' | 'warning' | 'error'
  message: string
  paths: string[]
  fixable: boolean
}

export interface InstructionDirectory {
  projectRoot: string
  path: string
  relativeDirectory: string
}

export interface InstructionScanReport {
  documents: InstructionDocument[]
  warnings: InstructionDiagnostic[]
  diagnostics: InstructionDiagnostic[]
  scannedRoots: string[]
  directories: InstructionDirectory[]
  profiles: InstructionRuleProfile[]
  scannedAt: number
}

export interface EffectiveInstructionChain {
  surface: InstructionSurfaceRef
  projectRoot: string
  targetDirectory: string
  documents: InstructionDocument[]
  warnings: InstructionDiagnostic[]
  includesGlobal: boolean
}

export interface InstructionReadResult {
  path: string
  content: string
  truncated: boolean
  document: InstructionDocument
}

export interface InstructionPlanIssue {
  code: string
  message: string
}

export interface InstructionPlanImpact {
  tool: string
  chainPaths: string[]
}

export interface InstructionOperationPlan {
  planId: string
  intent: 'write' | 'delete' | 'bridge'
  path: string
  beforeText: string
  afterText: string
  created: boolean
  linked: boolean
  canApply: boolean
  expiresAt: number
  blockers: InstructionPlanIssue[]
  warnings: InstructionPlanIssue[]
  impacts?: InstructionPlanImpact[]
}

export interface InstructionOperationResult {
  operationId: string
  path: string
  ok: boolean
  error?: string
}

export interface InstructionRestoreItem {
  path: string
  ok: boolean
  error?: string
}

export interface AgentInstructionsBridge {
  scanInstructions(): Promise<InstructionScanReport>
  readInstruction(path: string): Promise<InstructionReadResult>
  effectiveInstructionChain(
    surface: InstructionSurfaceRef,
    projectRoot: string,
    targetDirectory: string,
    includeGlobal?: boolean,
  ): Promise<EffectiveInstructionChain>
  prepareInstructionWrite(path: string, content: string, expectedHash: string | null): Promise<InstructionOperationPlan>
  prepareInstructionDelete(path: string, expectedHash: string): Promise<InstructionOperationPlan>
  prepareInstructionBridge(sourcePath: string, expectedHash: string): Promise<InstructionOperationPlan>
  applyInstructionPlan(planId: string): Promise<InstructionOperationResult>
  discardInstructionPlan(planId: string): Promise<void>
  restoreInstruction(operationId: string): Promise<InstructionRestoreItem[]>
}
