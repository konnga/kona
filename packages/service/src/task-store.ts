import { t } from '@kona/shared/i18n'
import { workspaceProjectId } from '@kona/shared/workspace'
import type { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import type { Task, TaskAction, TaskContent, TaskDetail, TaskEvent, TaskRun } from '@kona/shared/tasks'

export const TASK_SCHEMA = `
  CREATE TABLE IF NOT EXISTS tasks (
    id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id), title TEXT NOT NULL,
    goal TEXT NOT NULL, plan TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('todo','in_progress','review','accepted')),
    revision INTEGER NOT NULL DEFAULT 1, current_session_id TEXT NOT NULL REFERENCES sessions(id),
    created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, accepted_at INTEGER, review_run_id TEXT, review_revision TEXT
  );
  CREATE TABLE IF NOT EXISTS task_sessions (session_id TEXT PRIMARY KEY REFERENCES sessions(id), task_id TEXT NOT NULL REFERENCES tasks(id));
  CREATE INDEX IF NOT EXISTS task_sessions_task ON task_sessions(task_id);
  CREATE TABLE IF NOT EXISTS task_events (id INTEGER PRIMARY KEY AUTOINCREMENT,task_id TEXT NOT NULL REFERENCES tasks(id),kind TEXT NOT NULL,session_id TEXT,note TEXT NOT NULL,created_at INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS task_events_task ON task_events(task_id,id);`

export function taskContent(input: TaskContent): TaskContent {
  const result = { title: input.title.trim(), goal: input.goal.trim(), plan: input.plan.trim() }
  if (!result.title || result.title.length > 200 || !result.goal || result.goal.length > 20000 || result.plan.length > 20000 || Object.values(result).some(value => value.includes('\0'))) throw new Error(t('任务需要名称和目标，名称最多 200 字，目标与计划各最多 20000 字。'))
  return result
}
export class TaskStore {
  constructor(private db: DatabaseSync, private isProjectHidden: (projectId: string) => boolean = () => false) {}
  list(): Task[] {
    return this.db.prepare('SELECT id,project_id FROM tasks ORDER BY updated_at DESC,rowid DESC').all()
      .filter(row => !this.isProjectHidden(String(row.project_id)))
      .map(row => this.get(String(row.id)))
  }
  get(id: string): Task {
    const task = this.db.prepare(`SELECT id,project_id AS projectId,title,goal,plan,status,revision,current_session_id AS currentSessionId,created_at AS createdAt,updated_at AS updatedAt,accepted_at AS acceptedAt,review_run_id AS reviewRunId,review_revision AS reviewRevision FROM tasks WHERE id=?`).get(id)
    if (!task) throw new Error(t('任务不存在。'))
    const sessionIds = this.db.prepare('SELECT session_id FROM task_sessions WHERE task_id=? ORDER BY rowid').all(id).map(row => String(row.session_id))
    const latestRun = this.db.prepare(`SELECT r.id,r.session_id AS sessionId,r.status,r.started_at AS startedAt,r.ended_at AS endedAt FROM runs r JOIN task_sessions t ON t.session_id=r.session_id WHERE t.task_id=? ORDER BY r.started_at DESC,r.rowid DESC LIMIT 1`).get(id) as unknown as TaskRun | undefined
    const preset = this.db.prepare('SELECT data FROM task_preset_snapshots WHERE task_id=?').get(id)
    return { ...task, sessionIds, latestRun: latestRun ?? null, ...(preset ? { presets: JSON.parse(String(preset.data)) } : {}) } as unknown as Task
  }
  forSession(id: string): Task | null {
    const row = this.db.prepare('SELECT task_id FROM task_sessions WHERE session_id=?').get(id)
    return row ? this.get(String(row.task_id)) : null
  }
  detail(id: string): TaskDetail {
    const task = this.get(id)
    const events = this.db.prepare('SELECT id,kind,session_id AS sessionId,note,created_at AS createdAt FROM task_events WHERE task_id=? ORDER BY id DESC LIMIT 101').all(id) as unknown as TaskEvent[]
    return { task, events: events.slice(0, 100).reverse(), hasEarlierEvents: events.length > 100 }
  }
  assertRevision(task: Task, revision: number): void { if (task.revision !== revision) throw new Error(t('任务已变化，请刷新后重新检查。')) }
  assertIdle(task: Task): void {
    const busy = this.db.prepare(`SELECT s.id FROM sessions s JOIN task_sessions t ON t.session_id=s.id WHERE t.task_id=? AND s.state NOT IN ('idle','error') LIMIT 1`).get(task.id)
    if (busy) throw new Error(t('任务仍有 Agent 运行，请结束后再操作。'))
  }
  assertCanRun(sessionId: string): void { if (this.forSession(sessionId)?.status === 'accepted') throw new Error(t('任务已接受，请先选择继续修改。')) }
  // Called inside Store's transaction alongside session creation.
  insert(projectId: string, sessionId: string, content: TaskContent): Task {
    const value = taskContent(content), id = randomUUID(), now = Date.now()
    this.db.prepare(`INSERT INTO tasks VALUES (?,?,?,?,?,'todo',1,?,?,?,NULL,NULL,NULL)`).run(id, projectId, value.title, value.goal, value.plan, sessionId, now, now)
    this.db.prepare('INSERT INTO task_sessions VALUES (?,?)').run(sessionId, id)
    this.event(id, 'created', sessionId)
    return this.get(id)
  }
  private event(id: string, kind: TaskEvent['kind'], sessionId: string | null = null, note = ''): void {
    this.db.prepare('INSERT INTO task_events (task_id,kind,session_id,note,created_at) VALUES (?,?,?,?,?)').run(id, kind, sessionId, note, Date.now())
  }
  private mutate(id: string, revision: number, fn: (task: Task) => void): Task {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const task = this.get(id); this.assertRevision(task, revision); this.assertIdle(task)
      fn(task)
      this.db.prepare('UPDATE tasks SET revision=revision+1,updated_at=? WHERE id=?').run(Date.now(), id)
      this.db.exec('COMMIT'); return this.get(id)
    } catch (error) { this.db.exec('ROLLBACK'); throw error }
  }
  edit(id: string, revision: number, input: TaskContent): Task {
    const value = taskContent(input)
    return this.mutate(id, revision, task => {
      if (task.status === 'accepted') throw new Error(t('任务已接受，请先选择继续修改。'))
      this.db.prepare(`UPDATE tasks SET title=?,goal=?,plan=?,status=?,review_run_id=NULL,review_revision=NULL WHERE id=?`).run(value.title, value.goal, value.plan, task.status === 'todo' ? 'todo' : 'in_progress', id)
      this.event(id, 'edited')
    })
  }
  link(id: string, revision: number, sessionId: string): Task {
    return this.mutate(id, revision, task => {
      if (task.status === 'accepted') throw new Error(t('任务已接受，请先选择继续修改。'))
      const session = this.db.prepare('SELECT project_id,cwd,state,archived FROM sessions WHERE id=?').get(sessionId)
      const current = this.db.prepare('SELECT cwd FROM sessions WHERE id=?').get(task.currentSessionId)
      if (!session || session.project_id !== task.projectId || session.cwd !== current?.cwd) throw new Error(t('只能关联同项目、同工作目录的会话。'))
      if (session.archived || !['idle', 'error'].includes(String(session.state))) throw new Error(t('请先结束运行并恢复会话归档。'))
      const existing = this.forSession(sessionId)
      if (existing && existing.id !== id) throw new Error(t('该会话已经属于另一个任务。'))
      if (!existing) this.db.prepare('INSERT INTO task_sessions VALUES (?,?)').run(sessionId, id)
      this.db.prepare(`UPDATE tasks SET current_session_id=?,status='in_progress',review_run_id=NULL,review_revision=NULL WHERE id=?`).run(sessionId, id)
      this.event(id, 'linked', sessionId)
    })
  }
  transition(id: string, revision: number, action: TaskAction, note: string, reviewRevision: string | null, applyResult?: (task: Task) => void): Task {
    if (note.length > 4000 || note.includes('\0')) throw new Error(t('验收备注最多 4000 字。'))
    return this.mutate(id, revision, task => {
      if (action !== 'reopen') {
        const pending = this.db.prepare(`SELECT c.title FROM task_delegations d JOIN tasks c ON c.id=d.child_id LEFT JOIN task_results r ON r.child_id=c.id WHERE d.parent_id=? AND (c.status<>'accepted' OR r.data IS NULL OR json_extract(r.data,'$.childRevision')<>c.revision) LIMIT 1`).get(id)
        if (pending) throw new Error(t('子任务「{0}」尚未验收并回传最新结果。', { 0: pending.title }))
      }
      if (action === 'review') {
        if (task.status === 'accepted') throw new Error(t('任务已接受，请先选择继续修改。'))
        if (!task.latestRun || task.latestRun.status !== 'completed' || task.latestRun.sessionId !== task.currentSessionId) throw new Error(t('请先在当前会话完成一轮执行；停止或失败的运行不能提交验收。'))
        this.db.prepare(`UPDATE tasks SET status='review',review_run_id=?,review_revision=?,accepted_at=NULL WHERE id=?`).run(task.latestRun.id, reviewRevision, id)
      } else if (action === 'accept') {
        if (task.status !== 'review' || !task.reviewRunId || task.latestRun?.id !== task.reviewRunId || task.latestRun.status !== 'completed') throw new Error(t('请先提交当前结果验收。'))
        if (task.reviewRevision !== reviewRevision) throw new Error(task.reviewRevision?.startsWith('run-files:') ? t('验收期间结果文件已变化，请重新审阅并提交验收。') : t('验收期间工作目录、暂存区或 HEAD 已变化，请重新审阅并提交验收。'))
        this.db.prepare(`UPDATE tasks SET status='accepted',accepted_at=? WHERE id=?`).run(Date.now(), id)
      } else {
        if (!['review', 'accepted'].includes(task.status)) throw new Error(t('只有待验收或已接受的任务可以继续修改。'))
        this.db.prepare(`UPDATE tasks SET status='in_progress',accepted_at=NULL,review_run_id=NULL,review_revision=NULL WHERE id=?`).run(id)
      }
      this.event(id, action, task.currentSessionId, note.trim())
      applyResult?.(this.get(id))
    })
  }
  runStarted(sessionId: string): void {
    const task = this.forSession(sessionId); if (!task) return
    this.assertCanRun(sessionId)
    this.db.prepare(`UPDATE tasks SET status='in_progress',current_session_id=?,review_run_id=NULL,review_revision=NULL,accepted_at=NULL,revision=revision+1,updated_at=? WHERE id=?`).run(sessionId, Date.now(), task.id)
    this.event(task.id, 'started', sessionId)
  }
  runEnded(sessionId: string, status: 'completed' | 'cancelled' | 'failed'): void {
    const task = this.forSession(sessionId); if (!task) return
    this.db.prepare('UPDATE tasks SET revision=revision+1,updated_at=? WHERE id=?').run(Date.now(), task.id)
    this.event(task.id, status, sessionId)
  }
  private workspaceEvent(id: string, kind: TaskEvent['kind'], workspaceId: string, note: string) {
    this.event(id, kind, workspaceProjectId(workspaceId) === null ? workspaceId : null, note)
  }
  fileSaved(id: string, sessionId: string, path: string): void {
    const result = this.db.prepare("UPDATE tasks SET status='in_progress',review_run_id=NULL,review_revision=NULL,revision=revision+1,updated_at=? WHERE id=? AND status='review'").run(Date.now(), id)
    if (result.changes) this.workspaceEvent(id, 'file_saved', sessionId, path)
  }
  branchChanged(id: string, sessionId: string, ref: string): void {
    const result = this.db.prepare("UPDATE tasks SET status='in_progress',review_run_id=NULL,review_revision=NULL,revision=revision+1,updated_at=? WHERE id=? AND status='review'").run(Date.now(), id)
    if (result.changes) this.workspaceEvent(id, 'branch_switched', sessionId, ref)
  }
  gitOperationChanged(id: string, sessionId: string, note: string): void {
    const result = this.db.prepare("UPDATE tasks SET status=CASE WHEN status='review' THEN 'in_progress' ELSE status END,review_run_id=NULL,review_revision=NULL,revision=revision+1,updated_at=? WHERE id=? AND status<>'accepted'").run(Date.now(), id)
    if (result.changes) this.workspaceEvent(id, 'git_operation', sessionId, note)
  }
  gitPushChanged(id: string, sessionId: string): void {
    const result = this.db.prepare("UPDATE tasks SET status='in_progress',review_run_id=NULL,review_revision=NULL,accepted_at=NULL,revision=revision+1,updated_at=? WHERE id=? AND status IN ('review','accepted')").run(Date.now(), id)
    if (result.changes) this.workspaceEvent(id, 'git_operation', sessionId, t('推送期间本地文件、暂存区或 HEAD 发生变化，请重新验收。'))
  }
}
