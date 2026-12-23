import { t } from '@kona/shared/i18n'
import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { DependencyInput, QueueBatch, QueueEntry, QueueEntryState, QueueTarget, TaskQueueView } from '@kona/shared/task-queue'
import type { TaskStore } from './task-store'
import type { DelegationStore } from './delegation-store'
import type { QueueWork } from '@kona/shared/work-overview'
export const TASK_QUEUE_SCHEMA = `
CREATE TABLE IF NOT EXISTS task_dependencies (task_id TEXT NOT NULL REFERENCES tasks(id),dependency_id TEXT NOT NULL REFERENCES tasks(id),PRIMARY KEY(task_id,dependency_id));
CREATE TABLE IF NOT EXISTS task_dependency_inputs (task_id TEXT PRIMARY KEY REFERENCES tasks(id),run_id TEXT NOT NULL REFERENCES runs(id),data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS task_queue_batches (id TEXT PRIMARY KEY,parent_id TEXT NOT NULL REFERENCES tasks(id),revision INTEGER NOT NULL,status TEXT NOT NULL,concurrency INTEGER NOT NULL,note TEXT NOT NULL,context TEXT NOT NULL,created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS task_queue_entries (id TEXT PRIMARY KEY,batch_id TEXT NOT NULL REFERENCES task_queue_batches(id),position INTEGER NOT NULL,task_id TEXT NOT NULL REFERENCES tasks(id),session_id TEXT NOT NULL REFERENCES sessions(id),state TEXT NOT NULL,reason TEXT NOT NULL,run_id TEXT,target TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS task_queue_entries_batch ON task_queue_entries(batch_id,position);`
export class TaskQueueStore {
  constructor(private db: DatabaseSync, private tasks: TaskStore, private delegations: DelegationStore) {}
  overview(): QueueWork[] {
    return this.db.prepare(`SELECT e.session_id AS sessionId,e.task_id AS taskId,b.parent_id AS parentId,
      e.state,b.status AS batchState,e.reason,e.run_id AS runId
      FROM task_queue_entries e JOIN task_queue_batches b ON b.id=e.batch_id
      JOIN sessions s ON s.id=e.session_id
      WHERE s.archived=0 AND e.state IN ('queued','running','blocked','failed','interrupted')
      AND b.rowid=(SELECT rowid FROM task_queue_batches WHERE parent_id=b.parent_id ORDER BY created_at DESC,rowid DESC LIMIT 1)
      ORDER BY b.created_at DESC,e.position`).all().map(row => ({ ...row })) as unknown as QueueWork[]
  }
  dependencies(taskId: string): string[] { return this.db.prepare('SELECT dependency_id FROM task_dependencies WHERE task_id=? ORDER BY dependency_id').all(taskId).map(r => String(r.dependency_id)) }
  view(parentId: string): TaskQueueView {
    this.tasks.get(parentId)
    const row = this.db.prepare('SELECT id FROM task_queue_batches WHERE parent_id=? ORDER BY created_at DESC,rowid DESC LIMIT 1').get(parentId)
    return { parentId, dependencies: Object.fromEntries(this.delegations.detail(parentId).children.map(child => [child.task.id, this.dependencies(child.task.id)])), batch: row ? this.batch(String(row.id)) : null }
  }
  batch(id: string): QueueBatch {
    const row = this.db.prepare('SELECT id,parent_id AS parentId,revision,status,concurrency,note FROM task_queue_batches WHERE id=?').get(id)
    if (!row) throw new Error(t('执行队列不存在。'))
    const entries = this.db.prepare('SELECT id,batch_id AS batchId,state,reason,run_id AS runId,target FROM task_queue_entries WHERE batch_id=? ORDER BY position').all(id).map(r => ({ ...r, target: JSON.parse(String(r.target)) }))
    return { ...row, entries } as unknown as QueueBatch
  }
  active(): QueueBatch | null { const row = this.db.prepare("SELECT id FROM task_queue_batches WHERE status IN ('active','paused') ORDER BY created_at,rowid LIMIT 1").get(); return row ? this.batch(String(row.id)) : null }
  entry(id: string): QueueEntry { const row = this.db.prepare('SELECT batch_id FROM task_queue_entries WHERE id=?').get(id); if (!row) throw new Error(t('队列任务不存在。')); return this.batch(String(row.batch_id)).entries.find(e => e.id === id)! }
  reserved(taskId: string): boolean { return !!this.db.prepare("SELECT 1 FROM task_queue_entries WHERE task_id=? AND state IN ('queued','running') LIMIT 1").get(taskId) }
  context(parentId: string) { const task = this.tasks.get(parentId); return JSON.stringify([task.id, task.title, task.goal, task.plan, task.currentSessionId]) }
  contextMatches(batchId: string): boolean { const row = this.db.prepare('SELECT parent_id,context FROM task_queue_batches WHERE id=?').get(batchId); return !!row && row.context === this.context(String(row.parent_id)) }
  setDependencies(childId: string, revision: number, dependencies: string[]) {
    const parentId = this.delegations.parentId(childId)
    if (!parentId) throw new Error(t('只有已分派的子任务可以设置同级依赖。'))
    const task = this.tasks.get(childId), parent = this.tasks.get(parentId); this.tasks.assertRevision(task, revision); this.tasks.assertIdle(task)
    if (['review', 'accepted'].includes(task.status) || parent.status === 'accepted') throw new Error(t('请先继续修改相关任务，再设置依赖。'))
    if (this.active()?.parentId === parentId) throw new Error(t('请先取消此父任务队列中的待执行项，再修改依赖。'))
    if (dependencies.length > 15 || new Set(dependencies).size !== dependencies.length || dependencies.includes(childId)) throw new Error(t('依赖不能重复或指向自己，最多 15 项。'))
    const children = this.delegations.detail(parentId).children.map(child => child.task.id)
    if (dependencies.some(id => !children.includes(id))) throw new Error(t('依赖只能选择同一父任务下的子任务。'))
    const graph = new Map(children.map(id => [id, id === childId ? dependencies : this.dependencies(id)])), visited = new Set<string>(), path = new Set<string>()
    const visit = (id: string) => { if (path.has(id)) throw new Error(t('依赖形成循环，请调整顺序。')); if (visited.has(id)) return; path.add(id); for (const dep of graph.get(id) ?? []) visit(dep); path.delete(id); visited.add(id) }
    children.forEach(visit)
    this.db.exec('BEGIN IMMEDIATE')
    try {
      this.db.prepare('DELETE FROM task_dependencies WHERE task_id=?').run(childId)
      for (const dep of dependencies) this.db.prepare('INSERT INTO task_dependencies VALUES (?,?)').run(childId, dep)
      this.db.prepare("UPDATE tasks SET revision=revision+1,updated_at=?,review_run_id=NULL,review_revision=NULL,status=CASE WHEN status='todo' THEN 'todo' ELSE 'in_progress' END WHERE id=?").run(Date.now(), childId)
      this.db.prepare('DELETE FROM task_dependency_inputs WHERE task_id=?').run(childId)
      this.db.prepare('INSERT INTO task_events(task_id,kind,session_id,note,created_at) VALUES (?,\'dependencies_changed\',NULL,?,?)').run(childId, dependencies.map(id => this.tasks.get(id).title).join('、'), Date.now())
      this.db.exec('COMMIT')
    } catch (error) { this.db.exec('ROLLBACK'); throw error }
  }
  inputs(taskId: string): { runId: string; values: DependencyInput[] } | null { const row = this.db.prepare('SELECT run_id,data FROM task_dependency_inputs WHERE task_id=?').get(taskId); return row ? { runId: String(row.run_id), values: JSON.parse(String(row.data)) } : null }
  recordInputs(taskId: string, runId: string, inputs: DependencyInput[]) { this.db.prepare('INSERT INTO task_dependency_inputs VALUES (?,?,?) ON CONFLICT(task_id) DO UPDATE SET run_id=excluded.run_id,data=excluded.data').run(taskId, runId, JSON.stringify(inputs)) }
  enqueue(parentId: string, concurrency: number, targets: QueueTarget[]) {
    if (this.active()) throw new Error(t('已有活动或暂停的队列，请先完成或取消。'))
    const id = randomUUID(); this.db.exec('BEGIN IMMEDIATE')
    try {
      this.db.prepare("INSERT INTO task_queue_batches VALUES (?,?,1,'active',?,'',?,?)").run(id, parentId, concurrency, this.context(parentId), Date.now())
      targets.forEach((target, position) => this.db.prepare("INSERT INTO task_queue_entries VALUES (?,?,?,?,?,'queued',?,NULL,?)").run(randomUUID(), id, position, target.taskId, target.sessionId, t('等待调度'), JSON.stringify(target)))
      this.db.exec('COMMIT'); return id
    } catch (error) { this.db.exec('ROLLBACK'); throw error }
  }
  updateEntry(id: string, state: QueueEntryState, reason = '', runId?: string) {
    const current = this.entry(id); if (current.state === state && current.reason === reason && (runId === undefined || current.runId === runId)) return false
    this.db.prepare('UPDATE task_queue_entries SET state=?,reason=?,run_id=coalesce(?,run_id) WHERE id=?').run(state, reason, runId ?? null, id)
    this.touch(current.batchId); this.finishIfDone(current.batchId); return true
  }
  touch(id: string) { this.db.prepare('UPDATE task_queue_batches SET revision=revision+1 WHERE id=?').run(id) }
  pause(id: string, note: string) { this.db.prepare("UPDATE task_queue_batches SET status='paused',note=?,revision=revision+1 WHERE id=? AND status<>'finished'").run(note, id); this.finishIfDone(id) }
  control(parentId: string, id: string, revision: number, action: 'pause' | 'resume' | 'cancel') {
    const batch = this.batch(id)
    if (batch.parentId !== parentId || batch.revision !== revision || batch.status === 'finished') throw new Error(t('队列已变化，请刷新。'))
    if (action === 'pause') this.pause(id, t('已暂停启动新任务；运行中的任务继续。'))
    if (action === 'resume') this.db.prepare("UPDATE task_queue_batches SET status='active',note='',revision=revision+1 WHERE id=?").run(id)
    if (action === 'cancel') {
      this.db.prepare("UPDATE task_queue_entries SET state='cancelled',reason=? WHERE batch_id=? AND state='queued'").run(t('已取消待执行任务'), id)
      this.pause(id, t('待执行项已取消；运行中的任务继续，可单独停止。'))
    }
  }
  private finishIfDone(id: string) { if (!this.db.prepare("SELECT 1 FROM task_queue_entries WHERE batch_id=? AND state IN ('queued','running') LIMIT 1").get(id)) this.db.prepare("UPDATE task_queue_batches SET status='finished' WHERE id=?").run(id) }
  finish(runId: string, status: 'completed' | 'failed' | 'cancelled') {
    const row = this.db.prepare("SELECT id,batch_id FROM task_queue_entries WHERE run_id=? AND state='running'").get(runId); if (!row) return
    if (status !== 'completed') this.pause(String(row.batch_id), t('任务失败或停止，已暂停后续调度。重新运行需要新检查。'))
    this.updateEntry(String(row.id), status, status === 'completed' ? t('本轮运行结束，仍需验收和回传。') : t('运行未成功结束，不自动重试。'))
  }
  recover() {
    this.db.prepare("UPDATE task_queue_batches SET status='paused',revision=revision+1,note=? WHERE status IN ('active','paused')").run(t('后台已重启，请核对任务后继续调度。'))
    this.db.prepare("UPDATE task_queue_entries SET state='interrupted',reason=? WHERE state='running'").run(t('后台退出，执行结果需人工核对，不自动重放。'))
    for (const row of this.db.prepare("SELECT id FROM task_queue_batches WHERE status='paused'").all()) this.finishIfDone(String(row.id))
  }
}
