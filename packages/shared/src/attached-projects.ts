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
