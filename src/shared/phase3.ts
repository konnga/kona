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
export type LocalIdeaStatus = 'open' | 'promoted' | 'archived'

export interface LocalIdea {
  id: string
  title: string
  body: string
  projectId: string | null
  tags: string[]
  status: LocalIdeaStatus
  taskId: string | null
  createdAt: number
  updatedAt: number
}

export interface SaveLocalIdeaInput {
  id?: string | undefined
  title: string
  body?: string | undefined
  projectId?: string | null | undefined
  tags?: string[] | undefined
}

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

export interface InboxComment {
  id: string
  author: string
  body: string
  createdAt: string
  url: string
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

  // Inbound issue inbox (Local ideas + GitHub via gh or REST API / Linear via GraphQL)
  inboxList(projectId: string, provider: InboxProvider): Promise<InboxFetchResult>
  inboxGitHubComments(projectId: string, issueNumber: string): Promise<{ comments: InboxComment[]; note: string }>
  inboxIssueImage(projectId: string, url: string): Promise<{ dataUrl: string } | null>
  inboxCommentGitHub(projectId: string, issueNumber: string, body: string): Promise<{ ok: boolean; message: string }>
  inboxSaveGitHubToken(token: string): Promise<{ configured: boolean }>
  inboxGitHubStatus(): Promise<{ configured: boolean }>
  inboxSaveLinearKey(apiKey: string): Promise<{ configured: boolean }>
  inboxLinearStatus(): Promise<{ configured: boolean }>
  inboxIdeasList(): Promise<LocalIdea[]>
  inboxIdeaSave(input: SaveLocalIdeaInput): Promise<LocalIdea>
  inboxIdeaStatus(id: string, status: LocalIdeaStatus, taskId?: string | null): Promise<LocalIdea>
  inboxIdeaDelete(id: string): Promise<{ ok: boolean }>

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
