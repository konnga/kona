export type InboxProvider = 'github' | 'linear'
export type GitHubInboxKind = 'issues' | 'pulls'
export type InboxItemKind = 'issue' | 'pull_request'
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
  kind?: InboxItemKind | undefined
  number: string
  title: string
  body: string
  url: string
  state: string
  labels: string[]
  author: string
  updatedAt: string
  projectId: string
  draft?: boolean | undefined
  headRef?: string | undefined
  baseRef?: string | undefined
  additions?: number | undefined
  deletions?: number | undefined
  changedFiles?: number | undefined
  reviewDecision?: string | undefined
}

export interface InboxFetchResult {
  provider: InboxProvider
  kind?: GitHubInboxKind | undefined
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
