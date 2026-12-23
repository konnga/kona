export type GitSide = 'unstaged' | 'staged'
export interface GitLineTotals { additions: number; deletions: number }
export interface GitLineStats extends GitLineTotals { binary: boolean }
export interface GitFile { path: string; index: string; worktree: string; untracked: boolean; conflict: boolean; submodule: boolean; stats?: Partial<Record<GitSide, GitLineStats>> }
export interface GitState {
  isGit: boolean; root: string; branch: string; head: string | null; revision: string
  files: GitFile[]; operation: string | null; blocked: string | null
}
export interface GitHunk { id: string; headerLine: number; endLine: number }
export interface GitChangeLine { id: string; patchLine: number }
export interface GitPreview { revision: string; patch: string; truncated: boolean; hunks: GitHunk[]; lines: GitChangeLine[]; hunkUnavailable: string | null; originalText?: string | null }
export interface GitCommitResult { oid: string; verified: boolean; message: string }
export interface GitInitResult { root: string; branch: string; alreadyInitialized: boolean }
export interface GitBridge {
  gitInit?(sessionId: string): Promise<GitInitResult>
  gitState(sessionId: string): Promise<GitState>
  gitPreview(sessionId: string, path: string, side: GitSide, revision: string): Promise<GitPreview>
  gitStage(sessionId: string, path: string, revision: string): Promise<void>
  gitUnstage(sessionId: string, path: string, revision: string): Promise<void>
  gitStageAll(sessionId: string, side: GitSide, revision: string): Promise<void>
  gitRestoreUnstaged(sessionId: string, revision: string): Promise<string>
  gitRestoreFile(sessionId: string, path: string, revision: string): Promise<void>
  gitApplyHunk(sessionId: string, path: string, side: GitSide, revision: string, hunkId: string): Promise<void>
  gitApplyLines(sessionId: string, path: string, side: GitSide, revision: string, lineIds: string[]): Promise<void>
  gitCommit(sessionId: string, message: string, revision: string): Promise<GitCommitResult>
}
