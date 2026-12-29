import { t } from '@kona/shared/i18n'
import type { SessionGit, SessionGitCounts } from '@kona/shared/session-metrics'
import { git, GitCommandError } from './git/command'
export function parseSessionGit(bytes: Buffer, now = Date.now()): SessionGit {
  const counts: SessionGitCounts = { modified: 0, added: 0, deleted: 0, renamed: 0, copied: 0, typeChanged: 0, untracked: 0, conflicted: 0 }
  const result: SessionGit = { state: 'ready', branch: '', changed: 0, staged: 0, unstaged: 0, untracked: 0, conflicts: 0, counts, ahead: 0, behind: 0, updatedAt: now, error: null }
  const entries = bytes.toString('utf8').split('\0')
  for (let i = 0; i < entries.length; i++) {
    const line = entries[i]!
    if (line.startsWith('# branch.head ')) result.branch = line.slice(14) === '(detached)' ? t('分离 HEAD') : line.slice(14)
    else if (line.startsWith('# branch.ab ')) { const match = /^# branch.ab \+(\d+) -(\d+)$/.exec(line); if (match) { result.ahead = Number(match[1]); result.behind = Number(match[2]) } }
    else if (line.startsWith('? ')) { result.changed++; result.untracked++; counts.untracked++ }
    else if (/^[12u] /.test(line)) {
      const xy = line.slice(2, 4)
      result.changed++; if (xy[0] !== '.') result.staged++; if (xy[1] !== '.') result.unstaged++
      if (line[0] === 'u') { result.conflicts++; counts.conflicted++ }
      else {
        // One category per path: index status takes precedence over worktree status.
        // Thus AM is added, MM is modified once, and RM remains renamed.
        const status = xy[0] === '.' ? xy[1] : xy[0]
        const key = ({ A: 'added', D: 'deleted', R: 'renamed', C: 'copied', T: 'typeChanged' } as const)[status as 'A' | 'D' | 'R' | 'C' | 'T'] ?? 'modified'
        counts[key]++
      }
      if (line[0] === '2') i++ // Rename's old name is the next NUL entry, even if it resembles a status record.
    }
  }
  return result
}
export class SessionGitReader {
  private cache = new Map<string, { at: number; value?: SessionGit; pending?: Promise<SessionGit> }>()
  private jobs = new Map<AbortController, Promise<SessionGit>>()
  private closed = false
  clear() { this.cache.clear() }
  invalidate(cwd: string) { this.cache.delete(cwd) }
  async close() { this.closed = true; for (const abort of this.jobs.keys()) abort.abort(); await Promise.allSettled(this.jobs.values()); this.cache.clear() }
  read(cwd: string, refresh = false): Promise<SessionGit> {
    if (this.closed) return Promise.reject(new Error(t('Git 状态读取暂不可用。')))
    const previous = this.cache.get(cwd)
    if (previous?.pending) return previous.pending
    if (!refresh && previous?.value && Date.now() - previous.at < 5000) return Promise.resolve(previous.value)
    if (this.jobs.size >= 6) return Promise.reject(new Error(t('Git 状态读取暂不可用。')))
    const entry: { at: number; value?: SessionGit; pending?: Promise<SessionGit> } = { at: Date.now(), ...(previous?.value ? { value: previous.value } : {}) }
    if (this.cache.size >= 100) for (const [key, value] of this.cache) if (!value.pending) { this.cache.delete(key); break }
    const abort = new AbortController()
    entry.pending = git(cwd, ['status', '--porcelain=v2', '--branch', '-z', '--untracked-files=normal', '--ignore-submodules=dirty'], undefined, 5000, undefined, false, { signal: abort.signal }).then(bytes => parseSessionGit(bytes)).catch(error => {
      const missingGit = error instanceof GitCommandError && error.missingGit
      const notGit = !missingGit && error instanceof GitCommandError && /not a git repository/i.test(error.message)
      return {
        ...(previous?.value ?? parseSessionGit(Buffer.alloc(0))),
        state: missingGit ? 'no-git' as const : notGit ? 'not-git' as const : 'unavailable' as const,
        updatedAt: previous?.value?.updatedAt ?? Date.now(),
        error: missingGit || notGit ? null : t('Git 状态暂时无法读取。'),
      }
    }).then(value => { entry.at = Date.now(); entry.value = value; delete entry.pending; return value }).finally(() => { this.jobs.delete(abort) })
    this.jobs.set(abort, entry.pending)
    this.cache.set(cwd, entry); return entry.pending
  }
}
