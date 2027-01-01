import { t } from './i18n'
import type { Project, Session } from './protocol'

export type WorkspaceContext = Pick<Session, 'id' | 'cwd' | 'state' | 'archived' | 'baseCommit' | 'worktree'>

export const SCRATCH_PROJECT_ID = 'scratch'
export const SCRATCH_PROJECT_NAME = t('无项目会话')

export function isScratchProject(projectId: string | null | undefined): boolean {
  return projectId === SCRATCH_PROJECT_ID
}

const projectPrefix = 'project:'
const worktreePrefix = 'worktree:'

export function workspaceProjectId(id: string): string | null {
  return id.startsWith(projectPrefix) ? id.slice(projectPrefix.length) : null
}

export function projectWorkspace(project: Project): WorkspaceContext {
  return { id: projectPrefix + project.id, cwd: project.path, state: 'idle', archived: false, baseCommit: null, worktree: false }
}

export function worktreeWorkspaceId(projectId: string, normalizedPath: string): string {
  const clean = normalizedPath.replace(/\\/g, '/').replace(/\/+$/, '')
  let h1 = 0x811c9dc5
  let h2 = 0x811c9dc5
  for (let i = 0; i < clean.length; i++) {
    const code = clean.charCodeAt(i)
    h1 = Math.imul(h1 ^ code, 0x01000193) >>> 0
    h2 = Math.imul(h2 ^ ((code >>> 8) ^ i), 0x01000193) >>> 0
  }
  return `${worktreePrefix}${projectId}:${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`
}

export function parseWorktreeWorkspaceId(id: string): { projectId: string; key: string } | null {
  if (!id.startsWith(worktreePrefix)) return null
  const rest = id.slice(worktreePrefix.length)
  const sep = rest.lastIndexOf(':')
  if (sep <= 0 || sep === rest.length - 1) return null
  return { projectId: rest.slice(0, sep), key: rest.slice(sep + 1) }
}

export function worktreeWorkspace(projectId: string, cwd: string): WorkspaceContext {
  return { id: worktreeWorkspaceId(projectId, cwd), cwd, state: 'idle', archived: false, baseCommit: null, worktree: true }
}
