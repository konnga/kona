import { t } from '@kona/shared/i18n'
import type { DatabaseSync } from 'node:sqlite'
import type { Task } from '@kona/shared/tasks'
import type { DelegationDetail, TaskResult } from '@kona/shared/delegations'
import type { TaskStore } from './task-store'
export const DELEGATION_SCHEMA = `
CREATE TABLE IF NOT EXISTS task_delegations (child_id TEXT PRIMARY KEY REFERENCES tasks(id),parent_id TEXT NOT NULL REFERENCES tasks(id),source_session_id TEXT NOT NULL REFERENCES sessions(id),base_commit TEXT NOT NULL,created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS task_delegations_parent ON task_delegations(parent_id);
CREATE TABLE IF NOT EXISTS task_results (child_id TEXT PRIMARY KEY REFERENCES tasks(id),parent_id TEXT NOT NULL REFERENCES tasks(id),data TEXT NOT NULL);
CREATE TRIGGER IF NOT EXISTS delegated_task_changed AFTER UPDATE OF revision ON tasks
WHEN NEW.revision<>OLD.revision AND EXISTS(SELECT 1 FROM task_delegations WHERE child_id=NEW.id)
BEGIN
 INSERT INTO task_events(task_id,kind,session_id,note,created_at) SELECT parent_id,'child_changed',NEW.current_session_id,NEW.title,NEW.updated_at FROM task_delegations WHERE child_id=NEW.id AND EXISTS(SELECT 1 FROM tasks p WHERE p.id=parent_id AND p.status IN ('review','accepted'));
 UPDATE tasks SET revision=revision+1,updated_at=NEW.updated_at,status=CASE WHEN status IN ('review','accepted') THEN 'in_progress' ELSE status END,review_run_id=NULL,review_revision=NULL,accepted_at=NULL WHERE id=(SELECT parent_id FROM task_delegations WHERE child_id=NEW.id);
END;`
export class DelegationStore {
  constructor(private db: DatabaseSync, private tasks: TaskStore) {}
  parentId(childId: string): string | null { const row = this.db.prepare('SELECT parent_id FROM task_delegations WHERE child_id=?').get(childId); return row ? String(row.parent_id) : null }
  result(childId: string): TaskResult | null { const row = this.db.prepare('SELECT data FROM task_results WHERE child_id=?').get(childId); return row ? JSON.parse(String(row.data)) : null }
  detail(id: string): DelegationDetail {
    const parent = this.parentId(id)
    const children = this.db.prepare('SELECT child_id,base_commit,source_session_id FROM task_delegations WHERE parent_id=? ORDER BY created_at,rowid').all(id).map(row => {
      const task = this.tasks.get(String(row.child_id)), result = this.result(task.id)
      return { task, baseCommit: String(row.base_commit), sourceSessionId: String(row.source_session_id), result, stale: !!result && (result.childRevision !== task.revision || task.status !== 'accepted') }
    })
    return { parent: parent ? this.tasks.get(parent) : null, children, result: this.result(id) }
  }
  assertParent(id: string, revision: number): Task {
    const parent = this.tasks.get(id); this.tasks.assertRevision(parent, revision); this.tasks.assertIdle(parent)
    if (parent.status === 'accepted') throw new Error(t('父任务已接受，请先选择继续修改。'))
    if (this.parentId(id)) throw new Error(t('首版只支持一层子任务，请从父任务继续分派。'))
    if (this.detail(id).children.length >= 16) throw new Error(t('每个父任务最多分派 16 个子任务。'))
    return parent
  }
  // Called within Store.createTask's transaction.
  insert(childId: string, parentId: string, revision: number, sourceSessionId: string, baseCommit: string) {
    const parent = this.assertParent(parentId, revision), child = this.tasks.get(childId)
    if (parent.currentSessionId !== sourceSessionId || child.projectId !== parent.projectId) throw new Error(t('父任务来源会话或项目已变化。'))
    this.db.prepare('INSERT INTO task_delegations VALUES (?,?,?,?,?)').run(childId, parentId, sourceSessionId, baseCommit, Date.now())
    this.db.prepare("UPDATE tasks SET revision=revision+1,updated_at=?,status=CASE WHEN status='review' THEN 'in_progress' ELSE status END,review_run_id=NULL,review_revision=NULL WHERE id=?").run(Date.now(), parentId)
    this.event(parentId, 'delegated', child.currentSessionId, child.title)
  }
  publish(result: TaskResult, parentRevision: number) {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const parent = this.tasks.get(result.parentId), child = this.tasks.get(result.childId)
      this.tasks.assertRevision(parent, parentRevision); this.tasks.assertIdle(parent); this.tasks.assertIdle(child)
      if (parent.status === 'accepted') throw new Error(t('父任务已接受，请先选择继续修改。'))
      if (this.parentId(child.id) !== parent.id || child.revision !== result.childRevision || child.status !== 'accepted' || child.currentSessionId !== result.sessionId || child.reviewRunId !== result.runId || child.reviewRevision !== result.workspaceRevision) throw new Error(t('子任务验收或版本已变化，请重新检查结果。'))
      this.db.prepare('INSERT INTO task_results VALUES (?,?,?) ON CONFLICT(child_id) DO UPDATE SET data=excluded.data').run(child.id, parent.id, JSON.stringify(result))
      this.db.prepare("UPDATE tasks SET revision=revision+1,updated_at=?,status=CASE WHEN status='review' THEN 'in_progress' ELSE status END,review_run_id=NULL,review_revision=NULL WHERE id=?").run(Date.now(), parent.id)
      this.event(parent.id, 'result_returned', result.sessionId, result.summary)
      this.db.exec('COMMIT')
    } catch (error) { this.db.exec('ROLLBACK'); throw error }
  }
  assertReturned(parentId: string) {
    for (const child of this.detail(parentId).children) if (child.task.status !== 'accepted' || !child.result || child.stale) throw new Error(t('子任务「{0}」尚未验收并回传最新结果。', { 0: child.task.title }))
  }
  private event(id: string, kind: string, sessionId: string, note: string) { this.db.prepare('INSERT INTO task_events(task_id,kind,session_id,note,created_at) VALUES (?,?,?,?,?)').run(id, kind, sessionId, note, Date.now()) }
}
