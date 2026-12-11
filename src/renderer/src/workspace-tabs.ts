import type { Session } from '../../shared/protocol'
import type { ViewerImage } from './image-viewer'

export interface WorkspaceTabBase { id: string; scope: string; title: string; session: Session | null }
export interface WorkspaceFileTarget { path: string; line?: number; source?: 'results' | 'changes' | undefined }
export type WorkspaceTab = WorkspaceTabBase & (
  | { kind: 'new' }
  | { kind: 'terminal' }
  | { kind: 'browser'; browserId: string | null }
  | { kind: 'image'; image: ViewerImage }
  | { kind: 'files'; storageKey: string; fileTarget: WorkspaceFileTarget | null }
  | { kind: 'changes'; mode: 'changes' | 'commit'; changeTarget: { path: string } | null }
  | { kind: 'skills' | 'mcp' }
  | { kind: 'history' | 'results' | 'task' }
)
export type WorkspaceTabKind = WorkspaceTab['kind']
export const workspaceTabLabels: Record<WorkspaceTabKind, string> = {
  new: '新标签页', files: '文件', changes: '改动', history: '历史',
  results: '结果', task: '任务', terminal: '终端', browser: '浏览器', image: '图片', skills: 'Skills', mcp: 'MCP',
}
export function workspaceTabKind(value: string): value is WorkspaceTabKind { return Object.hasOwn(workspaceTabLabels, value) }

export function workspaceFolderName(cwd: string): string {
  return cwd.split(/[\\/]/).filter(Boolean).at(-1) ?? (cwd || workspaceTabLabels.files)
}
