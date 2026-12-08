import type { GitFile, GitSide } from '../../shared/git'

export type GitStatusCode = 'A' | 'M' | 'D' | 'T' | 'U' | '?'
export const gitStatusLabels: Record<GitStatusCode, string> = { A: '新增', M: '修改', D: '删除', T: '类型变化', U: '冲突', '?': '未跟踪' }

export function gitFileStatus(file: GitFile, side?: GitSide | 'conflict'): GitStatusCode {
  if (file.conflict || side === 'conflict') return 'U'
  if (file.untracked) return '?'
  const code = side ? (side === 'staged' ? file.index : file.worktree) : file.index !== ' ' ? file.index : file.worktree
  return code in gitStatusLabels ? code as GitStatusCode : 'M'
}

export function gitChangeSummary(files: GitFile[]) {
  const counts: Record<GitStatusCode, number> = { A: 0, M: 0, D: 0, T: 0, U: 0, '?': 0 }
  for (const file of files) counts[gitFileStatus(file)]++
  return (['M', 'A', 'D', '?', 'T', 'U'] as const).filter(code => counts[code]).map(code => ({ code, label: gitStatusLabels[code], count: counts[code] }))
}

export function gitGroupStats(files: GitFile[], side: GitSide | 'conflict') {
  let additions = 0, deletions = 0
  if (side !== 'conflict') for (const file of files) {
    const stats = file.stats?.[side]
    if (stats && !stats.binary) { additions += stats.additions; deletions += stats.deletions }
  }
  return { additions, deletions }
}
