export interface PullRequest {
  repo: string; number: number; url: string; title: string; state: 'open' | 'closed' | 'merged'; draft: boolean
  baseRepo: string; baseBranch: string; baseOid: string; headRepo: string; headBranch: string; headOid: string; checkedAt: number
}
export type GitHubAuthSource = 'gh' | 'token' | 'env' | 'git' | 'none'
export interface PullRequestAuth {
  ready: boolean
  source: GitHubAuthSource
  account: string | null
  ghInstalled: boolean
  hasSavedToken: boolean
  explicitCli: boolean
}
export interface PullRequestContext {
  revision: string; root: string; currentRef: string | null; branches: { ref: string; oid: string; name: string }[]
  remotes: { name: string; fetch: string | null; push: string | null }[]
  command: string; installed: boolean; auth: PullRequestAuth; task: { id: string; revision: number; title: string } | null; linked: PullRequest[]
}
export type PullRequestInput = { kind: 'link'; revision: string; url: string } | {
  kind: 'create'; revision: string; ref: string; tip: string; headRemote: string; baseRemote: string
  headBranch: string; baseBranch: string; title: string; body: string; draft: boolean
}
export interface PullRequestPlan {
  id: string; kind: 'create' | 'link'; actor: string; expiresAt: number; taskTitle: string | null
  baseRepo: string; headRepo: string; baseBranch: string; headBranch: string; baseOid: string; headOid: string
  title: string; body: string; draft: boolean; ahead: number | null; existing: PullRequest[]
  blocked: string | null; attemptId: string | null; pullRequest: PullRequest | null
}
export interface PullRequestResult { status: 'created' | 'linked' | 'uncertain'; pullRequest: PullRequest | null; linked: boolean; message: string }
export interface PullRequestBridge {
  pullRequestContext(sessionId: string): Promise<PullRequestContext>
  configureGitHub(command: string): Promise<string>
  preparePullRequest(sessionId: string, requestId: string, input: PullRequestInput): Promise<PullRequestPlan>
  discardPullRequest(sessionId: string, requestId: string): Promise<void>
  applyPullRequest(sessionId: string, planId: string): Promise<PullRequestResult>
  acknowledgePullRequestAttempt(sessionId: string, attemptId: string): Promise<void>
}
