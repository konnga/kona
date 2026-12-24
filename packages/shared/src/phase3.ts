import type { AttachedProject, AttachProjectInput } from './attached-projects'
import type { GitHubInboxKind, InboxComment, InboxFetchResult, InboxItemKind, InboxProvider, LocalIdea, LocalIdeaStatus, SaveLocalIdeaInput } from './issue-inbox'
import type { CompanionStatus, RemoteHost, RemoteHostInput, RemoteRepoInfo } from './remote-hosts'

export type { AttachedProject, AttachedProjectMode, AttachProjectInput } from './attached-projects'
export type { GitHubInboxKind, InboxComment, InboxFetchResult, InboxIssue, InboxItemKind, InboxProvider, LocalIdea, LocalIdeaStatus, SaveLocalIdeaInput } from './issue-inbox'
export type { CompanionStatus, RemoteHost, RemoteHostInput, RemoteRepoInfo } from './remote-hosts'

export interface Phase3Bridge {
  // Multi-repo attached workspaces & read-only references
  sessionAttachedProjects(sessionId: string): Promise<AttachedProject[]>
  attachSessionProject(input: AttachProjectInput): Promise<AttachedProject[]>
  detachSessionProject(sessionId: string, projectId: string): Promise<AttachedProject[]>

  // Inbound issue inbox (Local ideas + GitHub via gh or REST API / Linear via GraphQL)
  inboxList(projectId: string, provider: InboxProvider, kind?: GitHubInboxKind): Promise<InboxFetchResult>
  inboxGitHubComments(projectId: string, issueNumber: string, kind?: InboxItemKind): Promise<{ comments: InboxComment[]; note: string }>
  inboxIssueImage(projectId: string, url: string): Promise<{ dataUrl: string } | null>
  inboxCommentGitHub(projectId: string, issueNumber: string, body: string, kind?: InboxItemKind): Promise<{ ok: boolean; message: string }>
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
