export type GitBranchAction = { kind: 'create'; name: string; startPoint: string } | { kind: 'switch' | 'delete'; ref: string }
export interface GitBranchDeletion {
  unmergedCount: number; commits: { oid: string; subject: string }[]
  upstreamRef: string | null; upstreamOid: string | null; upstreamUnmergedCount: number | null
  blocked: string | null
}
export interface GitBranchPlan {
  id: string; expiresAt: number; action: GitBranchAction; root: string
  fromRef: string | null; fromOid: string; targetRef: string; targetOid: string
  files: { path: string; status: string }[]
  deletion: GitBranchDeletion | null
}
export interface GitBranchResult { kind: GitBranchAction['kind']; ref: string; oid: string; message: string }
export interface GitBranchBridge {
  prepareGitBranch(sessionId: string, action: GitBranchAction, repositoryRevision: string): Promise<GitBranchPlan>
  applyGitBranch(sessionId: string, planId: string): Promise<GitBranchResult>
}
