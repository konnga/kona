export type GitOperationAction = 'continue' | 'abort'
export type GitOperationKind = 'merge' | 'rebase' | 'cherry-pick' | 'revert'
export interface GitOperationPlan {
  id: string; expiresAt: number; action: GitOperationAction; kind: GitOperationKind; label: string; root: string
  fromOid: string; fromRef: string | null; targetOid: string; targetRef: string | null
  files: { path: string; index: string; worktree: string; conflict: boolean }[]
  conflicts: string[]; commits: { oid: string; subject: string }[]; message: string; blocked: string | null
}
export interface GitOperationResult {
  action: GitOperationAction; kind: GitOperationKind; root: string
  status: 'completed' | 'conflicts' | 'stopped' | 'failed' | 'uncertain'
  head: string | null; branch: string; operation: string | null; conflicts: string[]
  message: string; recoveryPath: string
}
export interface GitOperationBridge {
  prepareGitOperation(sessionId: string, action: GitOperationAction, revision: string): Promise<GitOperationPlan>
  applyGitOperation(sessionId: string, planId: string): Promise<GitOperationResult>
  discardGitOperation(sessionId: string, planId: string): Promise<void>
}
