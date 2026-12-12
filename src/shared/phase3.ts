export type AttachedProjectMode = 'readonly' | 'worktree'

export interface AttachedProject {
  projectId: string
  name: string
  sourcePath: string
  effectivePath: string
  mode: AttachedProjectMode
  branch: string | null
  attachedAt: number
}

export interface AttachProjectInput {
  sessionId: string
  projectId: string
  mode: AttachedProjectMode
}

export type InboxProvider = 'github' | 'linear'

export interface InboxIssue {
  id: string
  provider: InboxProvider
  number: string
  title: string
  body: string
  url: string
  state: string
  labels: string[]
  author: string
  updatedAt: string
  projectId: string
}

export interface InboxFetchResult {
  provider: InboxProvider
  issues: InboxIssue[]
  note: string
}

export interface CompanionStatus {
  enabled: boolean
  port: number | null
  token: string
  urls: string[]
  startedAt: number | null
}

export interface RemoteHost {
  id: string
  name: string
  host: string
  user: string
  port: number
  defaultPath: string
  lastProbe: { ok: boolean; detail: string; checkedAt: number } | null
}

export interface RemoteHostInput {
  id?: string | undefined
  name: string
  host: string
  user: string
  port: number
  defaultPath: string
}

export interface RemoteRepoInfo {
  hostId: string
  path: string
  branch: string
  commit: string
  dirtyCount: number
  worktrees: { path: string; branch: string; commit: string }[]
}

export interface Phase3Bridge {
  // Multi-repo attached workspaces & read-only references
  sessionAttachedProjects(sessionId: string): Promise<AttachedProject[]>
  attachSessionProject(input: AttachProjectInput): Promise<AttachedProject[]>
  detachSessionProject(sessionId: string, projectId: string): Promise<AttachedProject[]>

  // Inbound issue inbox (GitHub via gh / Linear via GraphQL)
  inboxList(projectId: string, provider: InboxProvider): Promise<InboxFetchResult>
  inboxCommentGitHub(projectId: string, issueNumber: string, body: string): Promise<{ ok: boolean; message: string }>
  inboxSaveLinearKey(apiKey: string): Promise<{ configured: boolean }>
  inboxLinearStatus(): Promise<{ configured: boolean }>

  // Mobile / Web Companion approval server
  companionStatus(): Promise<CompanionStatus>
  companionConfigure(enabled: boolean, rotateToken?: boolean): Promise<CompanionStatus>

  // Remote SSH hosts
  remoteHosts(): Promise<RemoteHost[]>
  saveRemoteHost(input: RemoteHostInput): Promise<RemoteHost[]>
  removeRemoteHost(id: string): Promise<RemoteHost[]>
  probeRemoteHost(id: string): Promise<RemoteHost>
  remoteInspectRepo(hostId: string, remotePath?: string): Promise<RemoteRepoInfo>
  remoteCreateWorktree(hostId: string, remotePath: string, name: string): Promise<{ path: string; branch: string }>
}
