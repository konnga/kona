import type { GitRepository } from './git-history'
export interface GitRemoteAddress { label: string; redacted: boolean }
export interface GitRemote {
  name: string; fetch: GitRemoteAddress[]; push: GitRemoteAddress[]; sameAddresses: boolean
  fetchProblem: string | null; pushProblem: string | null
}
export interface GitRemoteState extends GitRepository { remotes: GitRemote[] }
export type GitSyncMode = 'fetch' | 'pull'
export interface GitSyncResult {
  root: string
  remote: string
  branch: string | null
  upstream: string | null
  status: 'updated' | 'up-to-date' | 'fetched' | 'diverged' | 'blocked'
  ahead: number
  behind: number
  updatedCount: number
  beforeOid: string | null
  afterOid: string | null
  workspaceChanged: boolean
  message: string
}
export interface GitRemoteBridge {
  gitRemotes(sessionId: string): Promise<GitRemoteState>
  gitSync(sessionId: string, mode?: GitSyncMode): Promise<GitSyncResult>
}
