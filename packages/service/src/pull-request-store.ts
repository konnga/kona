import { t } from '@kona/shared/i18n'
import type { DatabaseSync } from 'node:sqlite'
import type { PullRequest } from '@kona/shared/pull-requests'
export const PULL_REQUEST_SCHEMA = `
CREATE TABLE IF NOT EXISTS task_pull_requests (task_id TEXT NOT NULL REFERENCES tasks(id),repo TEXT NOT NULL,number INTEGER NOT NULL,data TEXT NOT NULL,PRIMARY KEY(task_id,repo,number));
CREATE TABLE IF NOT EXISTS pull_request_attempts (id TEXT PRIMARY KEY,session_id TEXT NOT NULL REFERENCES sessions(id),target TEXT NOT NULL,state TEXT NOT NULL,created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS pull_request_attempts_target ON pull_request_attempts(target,state);`
export class PullRequestStore {
  constructor(private db: DatabaseSync) {}
  list(taskId: string): PullRequest[] { return this.db.prepare('SELECT data FROM task_pull_requests WHERE task_id=? ORDER BY rowid DESC LIMIT 20').all(taskId).map(row => JSON.parse(String(row.data))) }
  pending(target: string): string | null { const row = this.db.prepare("SELECT id FROM pull_request_attempts WHERE target=? AND state='pending' ORDER BY created_at DESC LIMIT 1").get(target); return row ? String(row.id) : null }
  start(id: string, sessionId: string, target: string) {
    this.db.exec('BEGIN IMMEDIATE')
    try { if (this.pending(target)) throw new Error(t('这个目标有未确认的创建请求，请先核对。')); this.db.prepare("INSERT INTO pull_request_attempts VALUES (?,?,?,'pending',?)").run(id, sessionId, target, Date.now()); this.db.exec('COMMIT') }
    catch (error) { this.db.exec('ROLLBACK'); throw error }
  }
  resolve(target: string) { this.db.prepare("UPDATE pull_request_attempts SET state='resolved' WHERE target=? AND state='pending'").run(target) }
  acknowledge(id: string, sessionId: string) {
    const result = this.db.prepare("UPDATE pull_request_attempts SET state='acknowledged' WHERE id=? AND session_id=? AND state='pending'").run(id, sessionId)
    if (!result.changes) throw new Error(t('待核对记录不属于这个会话或已处理。'))
  }
  link(taskId: string, revision: number, sessionId: string, value: PullRequest) {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const task = this.db.prepare('SELECT revision FROM tasks WHERE id=?').get(taskId), session = this.db.prepare('SELECT task_id FROM task_sessions WHERE session_id=?').get(sessionId)
      if (!task || task.revision !== revision || session?.task_id !== taskId) throw new Error(t('任务或会话关联已变化，请重新检查 PR。'))
      const old = this.db.prepare('SELECT 1 FROM task_pull_requests WHERE task_id=? AND repo=? AND number=?').get(taskId, value.repo.toLowerCase(), value.number)
      if (!old && this.list(taskId).length >= 20) throw new Error(t('任务最多关联 20 个 PR。'))
      this.db.prepare('INSERT INTO task_pull_requests VALUES (?,?,?,?) ON CONFLICT(task_id,repo,number) DO UPDATE SET data=excluded.data').run(taskId, value.repo.toLowerCase(), value.number, JSON.stringify(value))
      this.db.prepare('UPDATE tasks SET revision=revision+1,updated_at=? WHERE id=?').run(Date.now(), taskId)
      this.db.prepare('INSERT INTO task_events (task_id,kind,session_id,note,created_at) VALUES (?,?,?,?,?)').run(taskId, 'pull_request', sessionId, value.url, Date.now())
      this.db.exec('COMMIT')
    } catch (error) { this.db.exec('ROLLBACK'); throw error }
  }
}
