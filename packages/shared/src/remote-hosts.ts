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
