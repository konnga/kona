import { reactive } from 'vue'
import type { GitLineStats, GitLineTotals, GitSide } from '../../shared/git'

export type ChangeScope = GitSide | 'session' | 'conflict' | 'branch' | 'history' | 'turn'
export interface ChangeFile { path: string; status: string; stats?: GitLineStats | undefined }

export const changeDiffDisplay = reactive({ wrap: false, hideContext: false, split: false })

export function changeFileTotals(files: readonly ChangeFile[]): GitLineTotals | undefined {
  let additions = 0, deletions = 0
  for (const file of files) {
    if (!file.stats) return
    if (file.stats.binary) continue
    additions += file.stats.additions
    deletions += file.stats.deletions
  }
  return { additions, deletions }
}

export const changeScopes: readonly { value: ChangeScope; label: string }[] = [
  { value: 'unstaged', label: '未暂存' },
  { value: 'staged', label: '已暂存' },
  { value: 'session', label: '会话变更' },
  { value: 'branch', label: '分支对比' },
  { value: 'history', label: '提交历史' },
  { value: 'turn', label: '最近一轮' },
]

const conflictScopeOption = { value: 'conflict', label: '冲突' } as const

export function changeScopeOptions(
  scope: ChangeScope,
  options?: { turnAvailable?: boolean | undefined; conflicts?: boolean | undefined },
): { value: ChangeScope; label: string }[] {
  return [
    ...changeScopes.filter(item => item.value !== 'turn' || options?.turnAvailable || scope === 'turn'),
    ...(options?.conflicts || scope === 'conflict' ? [conflictScopeOption] : []),
  ]
}

export function gitChangeScope(scope: ChangeScope): scope is GitSide | 'conflict' { return scope === 'unstaged' || scope === 'staged' || scope === 'conflict' }
