import { t } from './i18n'
import type { Project, Session } from './protocol'

export type WorkspaceContext = Pick<Session, 'id' | 'cwd' | 'state' | 'archived' | 'baseCommit' | 'worktree'>

export const SCRATCH_PROJECT_ID = 'scratch'
export const SCRATCH_PROJECT_NAME = t('无项目会话')

export function isScratchProject(projectId: string | null | undefined): boolean {
  return projectId === SCRATCH_PROJECT_ID
}

const projectPrefix = 'project:'

export function workspaceProjectId(id: string): string | null {
  return id.startsWith(projectPrefix) ? id.slice(projectPrefix.length) : null
}

export function projectWorkspace(project: Project): WorkspaceContext {
  return { id: projectPrefix + project.id, cwd: project.path, state: 'idle', archived: false, baseCommit: null, worktree: false }
}
