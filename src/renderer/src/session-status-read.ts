import { t } from './i18n'
import type { RuntimeStatus } from '../../shared/runtime'
import { RuntimeUpdateRequiredError, runtimeUpdateRequired } from '../../shared/runtime'
import type { GitState } from '../../shared/git'
import type { SessionGit, SessionGitCounts } from '../../shared/session-metrics'
import type { DesktopBridge } from '../../shared/desktop'
import { workspaceProjectId } from '../../shared/workspace'

export function sessionStatusReadable(connected: boolean, state: RuntimeStatus['state']) {
  return connected && (state === 'connected' || state === 'update-pending' || state === 'legacy')
}

/** Older Git state uses index/worktree letters. Keep its actual working-tree scope, never substitute session-baseline diffs. */
export function sessionGitFromState(value: GitState, now = Date.now()): SessionGit {
  const counts: SessionGitCounts = { modified: 0, added: 0, deleted: 0, renamed: 0, copied: 0, typeChanged: 0, untracked: 0, conflicted: 0 }
  let staged = 0, unstaged = 0
  for (const file of value.files) {
    if (file.untracked) { counts.untracked++; continue }
    if (file.index && ![' ', '.'].includes(file.index)) staged++
    if (file.worktree && ![' ', '.'].includes(file.worktree)) unstaged++
    if (file.conflict) { counts.conflicted++; continue }
    const letter = file.index && ![' ', '.'].includes(file.index) ? file.index : file.worktree
    const key = ({ A: 'added', D: 'deleted', R: 'renamed', C: 'copied', T: 'typeChanged' } as const)[letter as 'A' | 'D' | 'R' | 'C' | 'T'] ?? 'modified'
    counts[key]++
  }
  return { state: value.isGit ? 'ready' : 'not-git', branch: value.branch, changed: value.files.length, staged, unstaged, untracked: counts.untracked, conflicts: counts.conflicted, counts, ahead: 0, behind: 0, updatedAt: now, error: null }
}
export async function readSessionGit(bridge: Pick<DesktopBridge, 'sessionGit' | 'gitState'>, id: string, refresh: boolean, compatibility = false): Promise<{ value: SessionGit; compatibility: boolean }> {
  if (!compatibility && typeof bridge.sessionGit === 'function') {
    try { return { value: await bridge.sessionGit(id, refresh), compatibility: false } }
    catch (error) {
      const projectFallback = workspaceProjectId(id) !== null && typeof bridge.gitState === 'function'
      if (!runtimeUpdateRequired(error) && !projectFallback) throw error
    }
  }
  if (typeof bridge.gitState !== 'function') throw new RuntimeUpdateRequiredError(t('旧后台尚不支持 Git 状态读取，更新后自动恢复。'))
  return { value: sessionGitFromState(await bridge.gitState(id)), compatibility: true }
}
