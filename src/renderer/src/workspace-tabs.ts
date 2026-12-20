import { t, liveI18n } from './i18n'
import type { Session } from '../../shared/protocol'
import type { ViewerImage } from './image-viewer'
import type { ChangeScope } from './change-workspace'

export interface WorkspaceTabBase { id: string; scope: string; title: string; session: Session | null }
export interface WorkspaceFileTarget { path: string; line?: number; source?: 'results' | 'changes' | undefined }
export type WorkspaceTab = WorkspaceTabBase & (
  | { kind: 'new' }
  | { kind: 'terminal' }
  | { kind: 'browser'; browserId: string | null }
  | { kind: 'image'; image: ViewerImage }
  | { kind: 'files'; storageKey: string; fileTarget: WorkspaceFileTarget | null; targetProjectId?: string | null }
  | { kind: 'changes'; mode: ChangeScope; treeOpen: boolean; changeTarget: { path: string } | null; targetProjectId?: string | null }
  | { kind: 'skills' | 'mcp' }
  | { kind: 'results' | 'task' }
)
export type WorkspaceTabKind = WorkspaceTab['kind']
export const workspaceTabLabels: Record<WorkspaceTabKind, string> = liveI18n(() => ({
  new: t('新标签页'), files: t('文件'), changes: t('变更'),
  results: t('结果'), task: t('任务'), terminal: t('终端'), browser: t('浏览器'), image: t('图片'), skills: 'Skills', mcp: 'MCP',
}))
export function workspaceTabKind(value: string): value is WorkspaceTabKind { return Object.hasOwn(workspaceTabLabels, value) }

export function workspaceFolderName(cwd: string): string {
  return cwd.split(/[\\/]/).filter(Boolean).at(-1) ?? (cwd || workspaceTabLabels.files)
}
