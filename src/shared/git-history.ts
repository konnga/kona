export interface GitBranch {
  ref: string; name: string; remote: boolean; oid: string; upstream: string | null
  upstreamOid: string | null; worktrees: string[]
}
export interface GitTag {
  ref: string; name: string; oid: string; annotated: boolean
  taggedAt: number | null; message: string
}
export interface GitRepository {
  isGit: boolean; root: string; head: string | null; currentRef: string | null
  revision: string; branches: GitBranch[]; tags: GitTag[]; shallow: boolean
}
export interface GitCommit {
  oid: string; parents: string[]; author: string; email: string; authoredAt: number
  subject: string; body: string
}
export interface GitLogInput { ref: string; tip: string | null; revision: string; offset: number; search: string; path: string }
export interface GitLogPage {
  commits: GitCommit[]; nextOffset: number | null; capped: boolean; tip: string | null
  tracking: { upstream: string; ahead: number; behind: number } | null
}
export interface GitComparison { from: string | null; to: string; files: { path: string; status: string }[]; totals?: import('./git').GitLineTotals }
export interface GitHistoryPatch { from: string | null; to: string; path: string; patch: string; truncated: boolean }
export interface GitHistoryFile { oid: string; path: string; text: string; binary: boolean; truncated: boolean }
export interface GitHistoryBridge {
  gitRepository(sessionId: string): Promise<GitRepository>
  gitLog(sessionId: string, input: GitLogInput): Promise<GitLogPage>
  gitCommitDetail(sessionId: string, oid: string): Promise<GitCommit>
  gitComparison(sessionId: string, from: string | null, to: string): Promise<GitComparison>
  gitBranchComparison(sessionId: string, base: string, tip: string): Promise<GitComparison>
  gitHistoryPatch(sessionId: string, from: string | null, to: string, path: string): Promise<GitHistoryPatch>
  gitHistoryFile(sessionId: string, oid: string, path: string): Promise<GitHistoryFile>
}
