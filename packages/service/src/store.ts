import { outputSample } from './session-usage'
import { t, intlLocale } from '@kona/shared/i18n'
import type { SessionTiming } from '@kona/shared/session-metrics'
import { DatabaseSync } from 'node:sqlite'
import { mkdirSync, chmodSync } from 'node:fs'
import { join, basename } from 'node:path'
import { randomUUID } from 'node:crypto'
import type { AgentId, Attachment, ChatItem, ExecutionMode, HistoryMode, Project, Session, SessionState } from '@kona/shared/protocol'
import { compatibleAgentsForProtocol, parseProviderProfileId, providerProfileId, type ModelProvider } from '@kona/shared/model-providers'
import type { CodexModelSelection } from '@kona/shared/agent-models'
import { SCRATCH_PROJECT_ID, SCRATCH_PROJECT_NAME, isScratchProject, projectWorkspace, workspaceProjectId, type WorkspaceContext } from '@kona/shared/workspace'
import { TASK_SCHEMA, TaskStore, taskContent } from './task-store'
import type { CreateTask, Task, TaskRun } from '@kona/shared/tasks'
import { PULL_REQUEST_SCHEMA, PullRequestStore } from './pull-request-store'
import { DELEGATION_SCHEMA, DelegationStore } from './delegation-store'
import { TASK_QUEUE_SCHEMA, TaskQueueStore } from './task-queue-store'
import type { DependencyInput } from '@kona/shared/task-queue'
import { TASK_PRESET_SCHEMA, TaskPresetsStore } from './task-presets'
import { CODE_REVIEW_SCHEMA, CodeReviewStore } from './code-review-store'
import type { CodeReview } from '@kona/shared/code-reviews'
import { RUN_RESULT_SCHEMA, RunResultStore } from './run-result-store'
import { UsageStore } from './usage-store'

const EXECUTION_MODES: ReadonlySet<string> = new Set<ExecutionMode>(['default', 'plan', 'auto', 'full-access'])
function parseExecutionMode(value: unknown): ExecutionMode {
  return typeof value === 'string' && EXECUTION_MODES.has(value) ? (value as ExecutionMode) : 'default'
}

type SessionRow = Omit<Session, 'archived' | 'worktree' | 'nativeLinked' | 'profileId' | 'profileName' | 'executionMode'> & {
  archived: number
  worktree: number
  nativeLinked: number
  profileId: string
  executionMode: string
}
const sessionSelect = `SELECT s.id,s.project_id AS projectId,s.agent_id AS agentId,s.title,s.model,s.state,
  s.native_id AS nativeId,s.archived,s.created_at AS createdAt,s.updated_at AS updatedAt,s.cwd,
  s.base_commit AS baseCommit,s.worktree,s.handoff_from AS handoffFrom,
  s.native_linked AS nativeLinked,s.history_mode AS historyMode,COALESCE(profile.value,'') AS profileId,
  COALESCE(exec_mode.value,'default') AS executionMode
  FROM sessions s LEFT JOIN settings profile ON profile.key='session.' || s.id || '.profile'
  LEFT JOIN settings exec_mode ON exec_mode.key='session.' || s.id || '.execution-mode'`

function sessionFromRow(row: SessionRow, profileNames: ReadonlyMap<string, string>): Session {
  return {
    ...row,
    archived: Boolean(row.archived),
    worktree: Boolean(row.worktree),
    nativeLinked: Boolean(row.nativeLinked),
    profileName: profileNames.get(row.profileId) ?? '',
    executionMode: parseExecutionMode(row.executionMode),
  }
}

export class Store {
  private db: DatabaseSync
  private transient = new Map<string, Map<string, ChatItem>>()
  readonly tasks: TaskStore
  readonly pullRequests: PullRequestStore
  readonly delegations: DelegationStore
  readonly taskQueue: TaskQueueStore
  readonly presets: TaskPresetsStore
  readonly codeReviews: CodeReviewStore
  readonly runResults: RunResultStore
  readonly usage: UsageStore
  constructor(readonly home: string) {
    mkdirSync(home, { recursive: true, mode: 0o700 })
    const file = join(home, 'kona.sqlite')
    this.db = new DatabaseSync(file)
    chmodSync(file, 0o600)
    const version = Number(this.db.prepare('PRAGMA user_version').get()?.user_version ?? 0)
    if (version > 12) { this.db.close(); throw new Error(t('数据由更新版本 Kona 创建，请升级应用。')) }
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS projects (id TEXT PRIMARY KEY, path TEXT UNIQUE NOT NULL, name TEXT NOT NULL, created_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id), agent_id TEXT NOT NULL, title TEXT NOT NULL, model TEXT NOT NULL, state TEXT NOT NULL, native_id TEXT, archived INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS runs (id TEXT PRIMARY KEY, session_id TEXT NOT NULL REFERENCES sessions(id), status TEXT NOT NULL, started_at INTEGER NOT NULL, ended_at INTEGER, error TEXT);
      CREATE TABLE IF NOT EXISTS items (id TEXT PRIMARY KEY, session_id TEXT NOT NULL REFERENCES sessions(id), run_id TEXT NOT NULL, kind TEXT NOT NULL, data TEXT NOT NULL, created_at INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS items_session ON items(session_id, created_at);
      CREATE INDEX IF NOT EXISTS runs_session_started ON runs(session_id,started_at DESC);
      CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      `)
    const columns = this.db.prepare('PRAGMA table_info(sessions)').all().map(row => row.name)
    this.db.exec('BEGIN IMMEDIATE')
    try {
      if (!columns.includes('cwd')) this.db.exec('ALTER TABLE sessions ADD COLUMN cwd TEXT; ALTER TABLE sessions ADD COLUMN base_commit TEXT; ALTER TABLE sessions ADD COLUMN worktree INTEGER NOT NULL DEFAULT 0; ALTER TABLE sessions ADD COLUMN handoff_from TEXT; UPDATE sessions SET cwd=(SELECT path FROM projects WHERE id=project_id);')
      if (!columns.includes('native_linked')) this.db.exec('ALTER TABLE sessions ADD COLUMN native_linked INTEGER NOT NULL DEFAULT 0;')
      if (!columns.includes('history_mode')) this.db.exec("ALTER TABLE sessions ADD COLUMN history_mode TEXT NOT NULL DEFAULT 'local';")
      this.db.exec('CREATE TABLE IF NOT EXISTS attachments (id TEXT PRIMARY KEY,name TEXT NOT NULL,size INTEGER NOT NULL,path TEXT NOT NULL,session_id TEXT REFERENCES sessions(id),created_at INTEGER NOT NULL);')
      this.db.exec(TASK_SCHEMA + PULL_REQUEST_SCHEMA + DELEGATION_SCHEMA + TASK_QUEUE_SCHEMA + TASK_PRESET_SCHEMA + CODE_REVIEW_SCHEMA + RUN_RESULT_SCHEMA + "UPDATE task_queue_entries SET target=json_set(target,'$.role',json('null')) WHERE json_type(target,'$.role') IS NULL; PRAGMA user_version=12; COMMIT")
    } catch (error) { this.db.exec('ROLLBACK'); throw error }
    this.tasks = new TaskStore(this.db, id => this.isProjectHidden(id))
    this.pullRequests = new PullRequestStore(this.db)
    this.delegations = new DelegationStore(this.db, this.tasks)
    this.taskQueue = new TaskQueueStore(this.db, this.tasks, this.delegations)
    this.presets = new TaskPresetsStore(this.db)
    this.codeReviews = new CodeReviewStore(this.db)
    this.runResults = new RunResultStore(this.db)
    this.usage = new UsageStore(this.db)
  }
  private hiddenProjects(): Set<string> {
    try {
      const raw = this.setting('projects.hidden')
      if (!raw) return new Set()
      const parsed = JSON.parse(raw)
      return Array.isArray(parsed) ? new Set(parsed.filter((id): id is string => typeof id === 'string' && !!id && !isScratchProject(id))) : new Set()
    } catch {
      return new Set()
    }
  }
  private saveHiddenProjects(ids: ReadonlySet<string>): void {
    this.setSetting('projects.hidden', JSON.stringify([...ids]))
  }
  isProjectHidden(id: string): boolean {
    return !isScratchProject(id) && this.hiddenProjects().has(id)
  }
  projects(): Project[] {
    const hidden = this.hiddenProjects()
    const rows = this.db.prepare('SELECT id,path,name,created_at AS createdAt FROM projects WHERE id!=? ORDER BY created_at DESC').all(SCRATCH_PROJECT_ID) as unknown as Project[]
    return hidden.size ? rows.filter(project => !hidden.has(project.id)) : rows
  }
  ensureScratchDir(): string {
    const dir = join(this.home, 'scratch')
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    return dir
  }
  ensureScratchProject(): Project {
    const dir = this.ensureScratchDir()
    const existing = this.db.prepare('SELECT id,path,name,created_at AS createdAt FROM projects WHERE id=?').get(SCRATCH_PROJECT_ID) as unknown as Project | undefined
    if (existing) return existing
    this.db.prepare('INSERT OR IGNORE INTO projects (id,path,name,created_at) VALUES (?,?,?,?)').run(SCRATCH_PROJECT_ID, dir, SCRATCH_PROJECT_NAME, 0)
    return { id: SCRATCH_PROJECT_ID, path: dir, name: SCRATCH_PROJECT_NAME, createdAt: 0 }
  }
  latestRuns(): TaskRun[] {
    const hidden = this.hiddenProjects()
    const rows = this.db.prepare(`SELECT r.id,r.session_id AS sessionId,r.status,r.started_at AS startedAt,r.ended_at AS endedAt,s.project_id AS projectId
      FROM runs r JOIN sessions s ON s.id=r.session_id
      WHERE s.archived=0 AND r.rowid=(SELECT rowid FROM runs WHERE session_id=r.session_id ORDER BY started_at DESC,rowid DESC LIMIT 1)
      ORDER BY r.started_at DESC,r.rowid DESC`).all() as unknown as (TaskRun & { projectId: string })[]
    return rows.filter(row => !hidden.has(row.projectId)).map(({ projectId: _, ...row }) => row)
  }
  project(id: string): Project {
    if (isScratchProject(id)) return this.ensureScratchProject()
    const found = this.projects().find(p => p.id === id)
    if (!found) throw new Error(t('项目不存在'))
    return found
  }
  workspace(id: string): WorkspaceContext | Session {
    const projectId = workspaceProjectId(id)
    return projectId === null ? this.session(id) : projectWorkspace(this.project(projectId))
  }
  sessionTiming(sessionId: string): SessionTiming {
    this.session(sessionId)
    const summary = this.db.prepare(`SELECT MIN(started_at) AS startedAt, COUNT(*) AS runs,
      COALESCE(SUM(CASE WHEN ended_at IS NOT NULL THEN MAX(0,ended_at-started_at) ELSE 0 END),0) AS executionMs,
      MAX(CASE WHEN ended_at IS NULL THEN started_at END) AS activeStartedAt FROM runs WHERE session_id=?`).get(sessionId)!
    const latest = this.sessionRuns(sessionId)[0] ?? null
    const row = latest?.endedAt ? this.db.prepare(`SELECT json_extract(data,'$.turnSummary.tokens.output') AS output,
      json_extract(data,'$.turnSummary.durationMs') AS durationMs FROM run_reports WHERE run_id=?`).get(latest.id) : null
    const latestAverage = outputSample(row?.output, row?.durationMs)
    return { ...(latestAverage ? { latestAverage } : {}), startedAt: summary.startedAt === null ? null : Number(summary.startedAt), runs: Number(summary.runs), executionMs: Number(summary.executionMs), activeStartedAt: summary.activeStartedAt === null ? null : Number(summary.activeStartedAt), latest }
  }
  sessionRuns(sessionId: string, beforeRunId?: string): TaskRun[] {
    this.session(sessionId)
    if (beforeRunId) {
      this.run(sessionId, beforeRunId)
      return this.db.prepare('SELECT r.id,r.session_id AS sessionId,r.status,r.started_at AS startedAt,r.ended_at AS endedAt FROM runs r JOIN runs a ON a.id=? WHERE r.session_id=? AND (r.started_at<a.started_at OR r.started_at=a.started_at AND r.rowid<a.rowid) ORDER BY r.started_at DESC,r.rowid DESC LIMIT 50').all(beforeRunId, sessionId) as unknown as TaskRun[]
    }
    return this.db.prepare('SELECT id,session_id AS sessionId,status,started_at AS startedAt,ended_at AS endedAt FROM runs WHERE session_id=? ORDER BY started_at DESC,rowid DESC LIMIT 50').all(sessionId) as unknown as TaskRun[]
  }
  run(sessionId: string, runId: string): TaskRun {
    this.session(sessionId)
    const run = this.db.prepare('SELECT id,session_id AS sessionId,status,started_at AS startedAt,ended_at AS endedAt FROM runs WHERE id=? AND session_id=?').get(runId, sessionId)
    if (!run) throw new Error(t('此运行不属于当前会话。'))
    return run as unknown as TaskRun
  }
  addProject(path: string): Project {
    const existing = this.db.prepare('SELECT id,path,name,created_at AS createdAt FROM projects WHERE path=? AND id!=?').get(path, SCRATCH_PROJECT_ID) as unknown as Project | undefined
    if (existing) {
      const hidden = this.hiddenProjects()
      if (hidden.delete(existing.id)) this.saveHiddenProjects(hidden)
      return existing
    }
    const project = { id: randomUUID(), path, name: basename(path) || path, createdAt: Date.now() }
    this.db.prepare('INSERT INTO projects VALUES (?,?,?,?)').run(project.id, path, project.name, project.createdAt)
    return project
  }
  removeProject(id: string): string[] {
    if (isScratchProject(id)) throw new Error(t('无法移除默认临时工作区。'))
    this.project(id)
    const sessionIds = (this.db.prepare('SELECT id FROM sessions WHERE project_id=?').all(id) as { id: string }[]).map(row => String(row.id))
    const hidden = this.hiddenProjects()
    hidden.add(id)
    this.saveHiddenProjects(hidden)
    for (const sid of sessionIds) this.transient.delete(sid)
    return sessionIds
  }
  private profileNames(): Map<string, string> {
    const profiles = JSON.parse(this.setting('agent-profiles') ?? '[]') as { id: string; name: string }[]
    const map = new Map(profiles.map(profile => [profile.id, profile.name]))
    try {
      const providers = JSON.parse(this.setting('model-providers') ?? '[]') as Pick<ModelProvider, 'id' | 'name' | 'protocol'>[]
      for (const provider of providers) {
        for (const agent of compatibleAgentsForProtocol(provider.protocol)) {
          map.set(providerProfileId(provider.id, agent), provider.name)
        }
      }
    } catch { /* Ignore malformed provider setting. */ }
    return map
  }
  sessions(): Session[] {
    const hidden = this.hiddenProjects()
    const rows = this.db.prepare(`${sessionSelect} ORDER BY s.updated_at DESC`).all() as unknown as SessionRow[]
    const names = this.profileNames()
    return (hidden.size ? rows.filter(row => !hidden.has(row.projectId)) : rows).map(row => sessionFromRow(row, names))
  }
  session(id: string): Session {
    const row = this.db.prepare(`${sessionSelect} WHERE s.id=?`).get(id) as SessionRow | undefined
    if (!row) throw new Error(t('会话不存在'))
    return sessionFromRow(row, this.profileNames())
  }
  createSession(projectId: string, agentId: AgentId, model = '', workspace?: { cwd: string; baseCommit: string | null; worktree: boolean; handoffFrom?: string }, historyMode: HistoryMode = 'local'): Session {
    const project = this.project(projectId)
    const id = randomUUID(), now = Date.now()
    if (!model) {
      const selected = this.setting(`agent.${agentId}.profile`) ?? ''
      const parsedProvider = parseProviderProfileId(selected)
      if (parsedProvider && parsedProvider.agentId === agentId) {
        try {
          const providers = JSON.parse(this.setting('model-providers') ?? '[]') as Pick<ModelProvider, 'id' | 'defaultModel' | 'models'>[]
          const provider = providers.find(p => p.id === parsedProvider.providerId)
          const defaultModel = provider?.defaultModel || provider?.models?.find(m => m.enabled)?.id || ''
          if (defaultModel) model = agentId === 'pi' ? `kona/${defaultModel}` : defaultModel
        } catch { /* Ignore malformed provider setting. */ }
      } else if (selected) {
        const profile = JSON.parse(this.setting('agent-profiles') ?? '[]').find((p: { id: string }) => p.id === selected)
        if (profile?.kind === 'api') model = agentId === 'pi' ? `kona/${profile.model}` : profile.model
      }
    }
    this.db.prepare('INSERT INTO sessions (id,project_id,agent_id,title,model,state,native_id,archived,created_at,updated_at,cwd,base_commit,worktree,handoff_from,history_mode) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(id, projectId, agentId, t('新会话'), model, 'idle', null, 0, now, now, workspace?.cwd ?? project.path, workspace?.baseCommit ?? null, workspace?.worktree ? 1 : 0, workspace?.handoffFrom ?? null, historyMode)
    this.setSetting(`session.${id}.profile`, this.setting(`agent.${agentId}.profile`) ?? '')
    return this.session(id)
  }
  state(id: string, state: SessionState): void {
    this.db.prepare('UPDATE sessions SET state=?,updated_at=? WHERE id=?').run(state, Date.now(), id)
    if (state === 'idle' || state === 'error') this.trimTransient()
  }
  createTask(input: CreateTask, workspace: { cwd: string; baseCommit: string | null; worktree: boolean }, delegation?: { parentId: string; revision: number; sourceSessionId: string }): Task {
    const content = taskContent(input)
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const presets = this.presets.resolve(input.presets)
      const session = this.createSession(input.projectId, input.agentId, input.model, workspace, input.historyMode)
      this.rename(session.id, content.title)
      const task = this.tasks.insert(input.projectId, session.id, content)
      this.presets.bind(task.id, presets)
      if (delegation) {
        if (!workspace.worktree || !workspace.baseCommit) throw new Error(t('子任务必须使用独立 Git 工作副本。'))
        this.delegations.insert(task.id, delegation.parentId, delegation.revision, delegation.sourceSessionId, workspace.baseCommit)
      }
      this.db.exec('COMMIT'); return this.tasks.get(task.id)
    } catch (error) { this.db.exec('ROLLBACK'); throw error }
  }
  linkNative(projectId: string, agentId: AgentId, nativeId: string, title: string): Session {
    const existing = this.sessions().find(session => session.agentId === agentId && session.nativeId === nativeId && (session.profileId ?? '') === (this.setting(`agent.${agentId}.profile`) ?? ''))
    if (existing) {
      if (existing.projectId !== projectId) throw new Error(t('此原生会话已关联到另一个 Kona 项目，请从原关联打开。'))
      return existing
    }
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const session = this.createSession(projectId, agentId, '', undefined, 'native')
      this.db.prepare('UPDATE sessions SET native_id=?,native_linked=1,title=? WHERE id=?').run(nativeId, title.slice(0, 200), session.id)
      this.db.exec('COMMIT')
      const profileId = this.setting(`agent.${agentId}.profile`) ?? ''
      this.unhideNativeThread(`native:${JSON.stringify([projectId, agentId, profileId, nativeId])}`)
      return this.session(session.id)
    } catch (error) { this.db.exec('ROLLBACK'); throw error }
  }
  nativeId(id: string, nativeId: string): void { this.db.prepare('UPDATE sessions SET native_id=? WHERE id=?').run(nativeId, id) }
  setModel(id: string, model: string): void { this.db.prepare('UPDATE sessions SET model=?,updated_at=? WHERE id=?').run(model, Date.now(), id) }
  rename(id: string, title: string): void { this.session(id); this.db.prepare('UPDATE sessions SET title=?,updated_at=? WHERE id=?').run(title, Date.now(), id) }
  archive(id: string, archived: boolean): void { this.session(id); this.db.prepare('UPDATE sessions SET archived=?,updated_at=? WHERE id=?').run(archived ? 1 : 0, Date.now(), id) }
  hiddenNativeThreads(): string[] {
    try {
      const raw = this.setting('native-threads.hidden')
      if (!raw) return []
      const parsed = JSON.parse(raw)
      return Array.isArray(parsed) ? [...new Set(parsed.filter((item): item is string => typeof item === 'string' && !!item))] : []
    } catch { return [] }
  }
  hideNativeThread(key: string): void {
    const set = new Set(this.hiddenNativeThreads())
    if (set.has(key)) return
    set.add(key)
    this.setSetting('native-threads.hidden', JSON.stringify([...set]))
  }
  unhideNativeThread(key: string): void {
    const set = new Set(this.hiddenNativeThreads())
    if (!set.delete(key)) return
    this.setSetting('native-threads.hidden', JSON.stringify([...set]))
  }
  deleteSession(id: string): { session: Session; attachmentPaths: string[] } {
    const session = this.session(id)
    const runIds = (this.db.prepare('SELECT id FROM runs WHERE session_id=?').all(id) as { id: string }[]).map(row => String(row.id))
    const taskRows = this.db.prepare('SELECT task_id FROM task_sessions WHERE session_id=? UNION SELECT id AS task_id FROM tasks WHERE current_session_id=?').all(id, id) as { task_id: string }[]
    const taskIds = [...new Set(taskRows.map(row => String(row.task_id)))]
    const attachmentPaths = (this.db.prepare('SELECT path FROM attachments WHERE session_id=?').all(id) as { path: string }[]).map(row => String(row.path))

    this.db.exec('BEGIN IMMEDIATE')
    try {
      for (const taskId of taskIds) {
        this.db.prepare('DELETE FROM task_queue_entries WHERE task_id=?').run(taskId)
        this.db.prepare('DELETE FROM task_queue_entries WHERE batch_id IN (SELECT id FROM task_queue_batches WHERE parent_id=?)').run(taskId)
        this.db.prepare('DELETE FROM task_queue_batches WHERE parent_id=?').run(taskId)
        this.db.prepare('DELETE FROM task_dependencies WHERE task_id=? OR dependency_id=?').run(taskId, taskId)
        this.db.prepare('DELETE FROM task_dependency_inputs WHERE task_id=?').run(taskId)
        this.db.prepare('DELETE FROM task_delegations WHERE child_id=? OR parent_id=?').run(taskId, taskId)
        this.db.prepare('DELETE FROM task_results WHERE child_id=? OR parent_id=?').run(taskId, taskId)
        this.db.prepare('DELETE FROM task_result_receipts WHERE task_id=?').run(taskId)
        this.db.prepare('DELETE FROM task_preset_snapshots WHERE task_id=?').run(taskId)
        this.db.prepare('DELETE FROM task_pull_requests WHERE task_id=?').run(taskId)
        this.db.prepare('DELETE FROM task_events WHERE task_id=?').run(taskId)
        this.db.prepare('DELETE FROM task_sessions WHERE task_id=?').run(taskId)
        this.db.prepare('DELETE FROM tasks WHERE id=?').run(taskId)
      }
      this.db.prepare('DELETE FROM task_delegations WHERE source_session_id=?').run(id)
      this.db.prepare('DELETE FROM task_queue_entries WHERE session_id=?').run(id)
      this.db.prepare('DELETE FROM task_sessions WHERE session_id=?').run(id)
      this.db.prepare('DELETE FROM pull_request_attempts WHERE session_id=?').run(id)
      this.db.prepare('DELETE FROM code_reviews WHERE session_id=?').run(id)
      for (const runId of runIds) {
        this.db.prepare('DELETE FROM task_dependency_inputs WHERE run_id=?').run(runId)
        this.db.prepare('DELETE FROM task_result_receipts WHERE run_id=?').run(runId)
        this.db.prepare('DELETE FROM run_evidence WHERE run_id=?').run(runId)
        this.db.prepare('DELETE FROM run_reports WHERE run_id=?').run(runId)
      }
      this.db.prepare('DELETE FROM items WHERE session_id=?').run(id)
      this.db.prepare('DELETE FROM runs WHERE session_id=?').run(id)
      this.db.prepare('DELETE FROM attachments WHERE session_id=?').run(id)
      this.db.prepare('DELETE FROM settings WHERE key LIKE ?').run(`session.${id}.%`)
      this.db.prepare('DELETE FROM sessions WHERE id=?').run(id)
      this.db.exec('COMMIT')
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
    this.transient.delete(id)
    if (session.nativeId) {
      const nativeKey = `native:${JSON.stringify([session.projectId, session.agentId, session.profileId ?? '', session.nativeId])}`
      this.hideNativeThread(nativeKey)
    }
    return { session, attachmentPaths }
  }
  items(sessionId: string): ChatItem[] {
    const session = this.session(sessionId)
    if (session.historyMode === 'native') {
      const cached = this.transient.get(sessionId)
      if (cached) return [...cached.values()]
      const last = this.db.prepare('SELECT id,status,ended_at FROM runs WHERE session_id=? ORDER BY started_at DESC,rowid DESC LIMIT 1').get(sessionId)
      if (!last) return []
      const summary = this.runResults.report(String(last.id))?.turnSummary
      return [{ ...(summary ? { presentation: 'turn-end' as const, turn: summary } : {}), id: `runtime-summary:${last.id}`, sessionId, runId: String(last.id), kind: 'notice', title: last.status === 'completed' ? t('临时运行记录已释放') : last.status === 'cancelled' ? t('已停止') : t('运行已中断'), text: t('此会话未在 Kona 保存消息正文。历史请从 Agent 读取，旧的审批请求不可继续使用。'), state: last.status === 'failed' ? 'error' : 'done', createdAt: Number(last.ended_at ?? session.updatedAt) }]
    }
    return this.db.prepare('SELECT data FROM items WHERE session_id=? ORDER BY created_at,rowid').all(sessionId).map(row => JSON.parse(String(row.data)) as ChatItem)
  }
  put(item: ChatItem): void {
    if (this.session(item.sessionId).historyMode === 'native') {
      let transcript = this.transient.get(item.sessionId)
      if (!transcript) { transcript = new Map(); this.transient.set(item.sessionId, transcript) }
      transcript.set(item.id, item)
      return
    }
    this.db.prepare('INSERT INTO items VALUES (?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data').run(item.id, item.sessionId, item.runId, item.kind, JSON.stringify(item), item.createdAt)
  }
  addAttachment(attachment: Attachment, path: string): void { this.db.prepare('INSERT INTO attachments VALUES (?,?,?,?,NULL,?)').run(attachment.id, attachment.name, attachment.size, path, Date.now()) }
  attachment(id: string): Attachment & { path: string; sessionId: string | null } {
    const row = this.db.prepare('SELECT id,name,size,path,session_id AS sessionId FROM attachments WHERE id=?').get(id)
    if (!row) throw new Error(t('附件不存在，请重新添加'))
    return row as unknown as Attachment & { path: string; sessionId: string | null }
  }
  codexSelection(sessionId: string): CodexModelSelection | undefined {
    const value = this.setting(`session.${sessionId}.codex-model`)
    return value ? JSON.parse(value) as CodexModelSelection : undefined
  }
  executionMode(sessionId: string): ExecutionMode {
    return parseExecutionMode(this.setting(`session.${sessionId}.execution-mode`))
  }
  startRun(sessionId: string, text: string, attachments: Attachment[] = [], queue?: { inputs: DependencyInput[]; entryId?: string }, reviews: Omit<CodeReview, 'resolved'>[] = [], codexSelection?: CodexModelSelection, executionMode?: ExecutionMode): string {
    const id = randomUUID(), now = Date.now()
    const session = this.session(sessionId)
    this.tasks.assertCanRun(sessionId)
    const user: ChatItem = { id: randomUUID(), sessionId, runId: id, kind: 'user', title: '', text, state: 'done', createdAt: now, ...(attachments.length ? { attachments } : {}) }
    this.db.exec('BEGIN IMMEDIATE')
    try {
      this.db.prepare('INSERT INTO runs VALUES (?,?,?,?,NULL,NULL)').run(id, sessionId, 'running', now)
      const taskAtStart = this.tasks.forSession(sessionId)
      this.runResults.prepare(id, taskAtStart ? { id: taskAtStart.id, title: taskAtStart.title, goal: taskAtStart.goal, plan: taskAtStart.plan, revision: taskAtStart.revision } : null)
      this.codeReviews.add(sessionId, id, reviews)
      for (const attachment of attachments) {
        const bound = this.attachment(attachment.id)
        if (bound.sessionId && bound.sessionId !== sessionId) throw new Error(t('附件属于其他会话，请重新添加'))
        this.db.prepare('UPDATE attachments SET session_id=? WHERE id=?').run(sessionId, attachment.id)
      }
      if (session.historyMode === 'local') this.put(user)
      if (codexSelection) {
        if (session.agentId === 'codex') {
          this.setSetting(`session.${sessionId}.codex-model`, JSON.stringify(codexSelection))
        } else {
          this.db.prepare('UPDATE sessions SET model=?,updated_at=? WHERE id=?').run(codexSelection.model, now, sessionId)
          if (codexSelection.effort !== null || codexSelection.contextWindow) {
            this.setSetting(`session.${sessionId}.codex-model`, JSON.stringify(codexSelection))
          } else {
            this.db.prepare('DELETE FROM settings WHERE key=?').run(`session.${sessionId}.codex-model`)
          }
        }
      }
      if (executionMode !== undefined) {
        if (executionMode === 'default') this.db.prepare('DELETE FROM settings WHERE key=?').run(`session.${sessionId}.execution-mode`)
        else this.setSetting(`session.${sessionId}.execution-mode`, executionMode)
      }
      this.state(sessionId, 'starting')
      if (session.title === '新会话' || session.title === t('新会话')) this.rename(sessionId, session.historyMode === 'native' ? `${session.agentId} · ${new Date(now).toLocaleString(intlLocale())}` : text.replace(/\s+/g, ' ').slice(0, 48))
      this.tasks.runStarted(sessionId)
      if (queue) {
        const task = this.tasks.forSession(sessionId)
        if (task) this.taskQueue.recordInputs(task.id, id, queue.inputs)
        if (queue.entryId) this.taskQueue.updateEntry(queue.entryId, 'running', t('正在启动 Agent'), id)
      }
      this.db.exec('COMMIT')
    } catch (error) { this.db.exec('ROLLBACK'); throw error }
    if (session.historyMode === 'native') { this.transient.delete(sessionId); this.put(user) }
    return id
  }
  endRun(id: string, status: 'completed' | 'cancelled' | 'failed', error = '', endedAt = Date.now()): void {
    const run = this.db.prepare('SELECT session_id FROM runs WHERE id=?').get(id)
    const savedError = run && this.session(String(run.session_id)).historyMode === 'native' && error ? t('Agent 运行失败；此会话未保存错误正文。') : error
    const result = this.db.prepare('UPDATE runs SET status=?,ended_at=?,error=? WHERE id=? AND status=?').run(status, endedAt, savedError || null, id, 'running')
    if (result.changes && run) this.tasks.runEnded(String(run.session_id), status)
    this.trimTransient()
  }
  recover(): void {
    this.runResults.recover()
    const interrupted = this.db.prepare("SELECT DISTINCT session_id FROM runs WHERE status='running'").all()
    for (const session of this.sessions().filter(s => !['idle', 'error'].includes(s.state))) {
      for (const item of this.items(session.id)) {
        if (item.state === 'pending') this.put({ ...item, state: 'expired' })
        else if (item.state === 'running') this.put({ ...item, state: 'error' })
      }
      this.put({ id: randomUUID(), sessionId: session.id, runId: '', kind: 'notice', title: t('运行已中断'), text: session.historyMode === 'native' ? t('后台进程曾退出，临时显示与待审批内容已释放。可读取 Agent 原生历史；未被 Agent 保存的输出无法恢复。') : t('后台进程曾退出。历史已保留，发送消息可尝试恢复原生会话。'), state: 'error', createdAt: Date.now() })
      this.state(session.id, 'error')
    }
    this.db.prepare("UPDATE runs SET status='failed',ended_at=?,error=? WHERE status='running'").run(Date.now(), t('后台进程退出'))
    for (const run of interrupted) this.tasks.runEnded(String(run.session_id), 'failed')
  }
  setting(key: string): string | undefined { const row = this.db.prepare('SELECT value FROM settings WHERE key=?').get(key); return row ? String(row.value) : undefined }
  setSetting(key: string, value: string): void { this.db.prepare('INSERT INTO settings VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key, value) }
  searchItems(query: string, projectId?: string, agentId?: AgentId, limit = 60): { session: Session; projectName: string; item: ChatItem }[] {
    const trimmed = query.trim().toLowerCase()
    if (!trimmed) return []
    const projects = new Map<string, string>([
      ...this.projects().map(p => [p.id, p.name] as const),
      [SCRATCH_PROJECT_ID, SCRATCH_PROJECT_NAME],
    ])
    const sessionsById = new Map(this.sessions().map(s => [s.id, s]))
    const results: { session: Session; projectName: string; item: ChatItem }[] = []
    const seen = new Set<string>()
    const like = `%${trimmed.replace(/[%_]/g, '')}%`
    const rows = this.db.prepare(`SELECT session_id, data FROM items WHERE lower(data) LIKE ? ORDER BY created_at DESC LIMIT ?`).all(like, Math.max(limit * 4, 200))
    for (const row of rows) {
      const session = sessionsById.get(String(row.session_id))
      if (!session) continue
      if (projectId && session.projectId !== projectId) continue
      if (agentId && session.agentId !== agentId) continue
      let item: ChatItem
      try { item = JSON.parse(String(row.data)) as ChatItem } catch { continue }
      if (!['user', 'assistant', 'tool', 'approval', 'notice'].includes(item.kind)) continue
      const haystack = `${item.title ?? ''} ${item.text ?? ''} ${item.tool?.summary ?? ''} ${item.tool?.input ?? ''}`.toLowerCase()
      if (!haystack.includes(trimmed)) continue
      if (seen.has(item.id)) continue
      seen.add(item.id)
      results.push({ session, projectName: projects.get(session.projectId) ?? '', item })
      if (results.length >= limit) break
    }
    if (results.length < limit) {
      for (const [sessionId, map] of this.transient.entries()) {
        const session = sessionsById.get(sessionId)
        if (!session) continue
        if (projectId && session.projectId !== projectId) continue
        if (agentId && session.agentId !== agentId) continue
        for (const item of [...map.values()].reverse()) {
          if (seen.has(item.id)) continue
          const haystack = `${item.title ?? ''} ${item.text ?? ''} ${item.tool?.summary ?? ''}`.toLowerCase()
          if (!haystack.includes(trimmed)) continue
          seen.add(item.id)
          results.push({ session, projectName: projects.get(session.projectId) ?? '', item })
          if (results.length >= limit) break
        }
        if (results.length >= limit) break
      }
    }
    return results
  }
  private trimTransient(): void {
    const settled = this.sessions().filter(session => session.historyMode === 'native' && ['idle', 'error'].includes(session.state) && this.transient.has(session.id))
    for (const session of settled.slice(20)) this.transient.delete(session.id)
  }
  close(): void { this.transient.clear(); this.db.close() }
}
