import type { GitCommit, GitRepository } from './git-history'
export interface GitRemoteAddress { label: string; redacted: boolean }
export interface GitRemote {
  name: string; fetch: GitRemoteAddress[]; push: GitRemoteAddress[]; sameAddresses: boolean
  fetchProblem: string | null; pushProblem: string | null
}
export interface GitRemoteState extends GitRepository { remotes: GitRemote[] }
export interface GitRemoteTarget { remote: string; remoteRef: string; trackingRef: string | null; oid: string | null }
export interface GitOutgoingInput { ref: string; tip: string; revision: string; offset: number }
export interface GitOutgoingPage {
  revision: string; ref: string; tip: string
  mode: 'simple' | 'current' | 'upstream' | 'matching' | 'nothing' | 'custom' | 'unknown'
  pushRemote: string | null
  upstream: GitRemoteTarget | null; upstreamProblem: string | null; target: GitRemoteTarget | null
  status: 'ahead' | 'behind' | 'diverged' | 'equal' | 'unknown'
  ahead: number | null; behind: number | null; reason: string | null
  commits: GitCommit[]; nextOffset: number | null; capped: boolean
}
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
  gitOutgoing(sessionId: string, input: GitOutgoingInput): Promise<GitOutgoingPage>
  gitSync(sessionId: string, mode?: GitSyncMode): Promise<GitSyncResult>
}
