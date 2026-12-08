import type { Session } from '../../shared/protocol'

export interface WorkspaceTabBase { id: string; scope: string; title: string; session: Session | null }
export interface WorkspaceFileTarget { path: string; line?: number; source?: 'results' | 'changes' | undefined }
export type WorkspaceTab = WorkspaceTabBase & (
  | { kind: 'new' }
  | { kind: 'terminal' }
  | { kind: 'browser'; browserId: string | null }
  | { kind: 'files'; storageKey: string; namedFile: boolean; fileTarget: WorkspaceFileTarget | null }
  | { kind: 'changes'; changeTarget: { path: string } | null }
  | { kind: 'commit' | 'history' | 'results' | 'task' }
)
export type WorkspaceTabKind = WorkspaceTab['kind']
export const workspaceTabLabels: Record<WorkspaceTabKind, string> = {
  new: '新标签页', files: '文件', changes: '改动', commit: '提交', history: '历史',
  results: '结果', task: '任务', terminal: '终端', browser: '浏览器',
}
export function workspaceTabKind(value: string): value is WorkspaceTabKind { return Object.hasOwn(workspaceTabLabels, value) }
