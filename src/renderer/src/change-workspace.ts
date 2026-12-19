import { t, liveI18n } from './i18n'
import { reactive } from 'vue'
import type { GitLineStats, GitLineTotals } from '../../shared/git'

export type ChangeScope = 'working' | 'session' | 'conflict' | 'branch' | 'history' | 'turn'
export interface ChangeFile { path: string; status: string; stats?: GitLineStats | undefined }
export interface ChangeFileGroup { id: string; label: string; files: readonly ChangeFile[] }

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

export const changeScopes: readonly { value: ChangeScope; label: string }[] = liveI18n(() => ([
  { value: 'working', label: t('更改') },
  { value: 'session', label: t('会话变更') },
  { value: 'branch', label: t('分支对比') },
  { value: 'history', label: t('提交历史') },
  { value: 'turn', label: t('最近一轮') },
]))

const conflictScopeOption = liveI18n(() => ({ value: 'conflict', label: t('冲突') } as const))

export function changeScopeOptions(
  scope: ChangeScope,
  options?: { turnAvailable?: boolean | undefined; conflicts?: boolean | undefined },
): { value: ChangeScope; label: string }[] {
  return [
    ...changeScopes.filter(item => item.value !== 'turn' || options?.turnAvailable || scope === 'turn'),
    ...(options?.conflicts || scope === 'conflict' ? [conflictScopeOption] : []),
  ]
}

export function gitChangeScope(scope: ChangeScope): scope is 'working' | 'conflict' { return scope === 'working' || scope === 'conflict' }
