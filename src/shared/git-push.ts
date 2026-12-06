import type { GitCommit } from './git-history'
export interface GitPushInput { revision: string; ref: string; tip: string; remote: string; remoteRef: string }
export interface GitPushPlan {
  id: string; root: string; ref: string; tip: string; remote: string; remoteRef: string; address: string
  remoteOid: string | null; checkedAt: number; expiresAt: number
  kind: 'new' | 'fast-forward' | 'equal' | 'behind' | 'diverged' | 'unknown'
  ahead: number | null; behind: number | null; commits: GitCommit[]; capped: boolean
  blocked: string | null; prePushHook: boolean
}
export interface GitPushResult {
  status: 'pushed' | 'rejected' | 'uncertain'; message: string; remoteOid: string | null
  commandAccepted: boolean; localChanged: boolean
}
export interface GitPushBridge {
  prepareGitPush(sessionId: string, requestId: string, input: GitPushInput): Promise<GitPushPlan>
  discardGitPush(sessionId: string, requestId: string): Promise<void>
  applyGitPush(sessionId: string, planId: string): Promise<GitPushResult>
}
