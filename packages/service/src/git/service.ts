import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { t } from '@kona/shared/i18n'
import type { GitInitResult, GitSide } from '@kona/shared/git'
import { isScratchProject } from '@kona/shared/workspace'
import type { GitSyncMode } from '@kona/shared/git-remotes'
import type { GitLogInput } from '@kona/shared/git-history'
import type { GitPushInput, GitPushPlan } from '@kona/shared/git-push'
import type { GitBranchAction, GitBranchPlan } from '@kona/shared/git-branches'
import type { GitOperationAction, GitOperationPlan } from '@kona/shared/git-operations'
import type { AgentId, ServiceNotice, Session } from '@kona/shared/protocol'
import type { Store } from '../store'
import { SessionGitReader } from '../session-git'
import { gitEnvironment, initializeGit } from './executable'
import * as gitConflicts from './conflicts'
import * as gitWorkspace from './workspace'
import * as gitHistory from './history'
import * as gitRemotes from './remotes'
import { syncGitRemote } from './sync'
import { preparePush, applyPush, type PushPlan } from './push'
import { prepareBranch, applyBranch, type BranchPlan } from './branches'
import { prepareOperation, applyOperation, type OperationPlan } from './operations'

/** Runtime state the Git facade borrows from the owning Manager. */
export interface GitServiceHost {
  readonly store: Store
  /** True once the owning runtime began closing. */
  isClosing(): boolean
  /** File saves and result jobs still in flight; Git writes wait until both settle. */
  fileWriteCount(): number
  resultJobCount(): number
  /** Sessions with an execution in flight. */
  runningSessionIds(): Iterable<string>
  /** Throws while the agent account of a session is installing or signing in. */
  guardAccount(agentId: AgentId): void
  /** Rejects when an accepted project task forbids workspace writes. */
  checkProjectTasks(id: string, cwd: string, root: string | null): Promise<void>
  /** Drops cached agent processes after their worktree changed underneath them. */
  releaseDrivers(sessionIds: readonly string[]): Promise<void>
  changed(notice: ServiceNotice): void
}

/**
 * Git facade over the `git/` domain modules: session summaries, staging writes,
 * conflicts, and the two-phase operation, push and branch plans.
 */
export class GitService {
  private readonly reader = new SessionGitReader()
  /** Workspace mutations in flight. Delegation, task and pull request writes share this gate. */
  private readonly writes = new Set<Promise<unknown>>()
  private readonly branchPlans = new Map<string, { sessionId: string; plan: BranchPlan }>()
  private readonly operationPlans = new Map<string, { sessionId: string; plan: OperationPlan }>()
  private readonly pushPlans = new Map<string, { sessionId: string; abort: AbortController; plan: PushPlan | undefined }>()

  constructor(private readonly host: GitServiceHost) { initializeGit(host.store) }

  async environment(path?: string | null) {
    const result = await gitEnvironment(this.host.store, path, () => {
      if (this.writeCount) throw new Error(t('请等待 Git 操作完成。'))
    })
    if (path !== undefined) {
      this.reader.clear()
      this.forget(() => true)
      this.host.changed({})
    }
    return result
  }

  get writeCount(): number { return this.writes.size }
  /** Registers an external mutation under the shared Git write gate until it settles. */
  trackWrite<T>(work: Promise<T>, onFinally?: () => void): Promise<T> {
    const job = work.finally(() => {
      this.writes.delete(job)
      onFinally?.()
    })
    this.writes.add(job)
    return job
  }

  sessionGit(id: string, refresh = false) { return this.reader.read(this.host.store.workspace(id).cwd, refresh) }
  /** Drops the cached summary of a working directory after a run touched it. */
  invalidate(cwd: string) { this.reader.invalidate(cwd) }
  /** Cancels pending push checks; called when the runtime starts closing. */
  abortPending(): void {
    for (const value of this.pushPlans.values()) value.abort.abort()
    this.pushPlans.clear()
  }
  /** Waits for every in-flight workspace mutation. */
  drain(): Promise<PromiseSettledResult<unknown>[]> { return Promise.allSettled(this.writes) }
  async close(): Promise<void> { await this.reader.close() }
  /** Drops the pending plans of every session accepted by `match`. */
  forget(match: (sessionId: string) => boolean): void {
    for (const [key, value] of this.branchPlans) if (match(value.sessionId)) this.branchPlans.delete(key)
    for (const [key, value] of this.operationPlans) if (match(value.sessionId)) this.operationPlans.delete(key)
    for (const [key, value] of this.pushPlans) if (match(value.sessionId)) { value.abort.abort(); this.pushPlans.delete(key) }
  }
  gitConflict(id: string, path: string, revision: string) { return gitConflicts.gitConflict(this.host.store.workspace(id).cwd, path, revision) }
  private conflictWrite(id: string, path: string, action: (cwd: string) => Promise<void>) {
    this.host.store.tasks.assertCanRun(id)
    return this.write(id, async cwd => {
      const root = await gitWorkspace.gitRoot(cwd)
      try { await action(cwd) }
      finally {
        // A file may have been saved even when the final verification fails.
        // Invalidate acceptance conservatively without changing task baselines.
        const affected = new Set<string>()
        for (const session of this.host.store.sessions()) if (await gitWorkspace.gitRoot(session.cwd) === root) affected.add(session.id)
        for (const task of this.host.store.tasks.list()) if (task.status === 'review' && task.sessionIds.some(key => affected.has(key))) this.host.store.tasks.fileSaved(task.id, id, path)
      }
    })
  }
  saveGitConflict(id: string, path: string, revision: string, version: string, text: string) { return this.conflictWrite(id, path, cwd => gitConflicts.saveGitConflict(cwd, path, revision, version, text)) }
  resolveGitConflict(id: string, path: string, revision: string, version: string) { return this.conflictWrite(id, path, cwd => gitConflicts.resolveGitConflict(cwd, path, revision, version)) }
  gitState(id: string) { return gitWorkspace.gitState(this.host.store.workspace(id).cwd) }
  prepareGitOperation(id: string, action: GitOperationAction, revision: string): Promise<GitOperationPlan> {
    this.host.store.tasks.assertCanRun(id)
    return this.write(id, async cwd => {
      const plan = await prepareOperation(cwd, action, revision)
      for (const [key, value] of this.operationPlans) if (value.sessionId === id || value.plan.expiresAt < Date.now()) this.operationPlans.delete(key)
      if (this.operationPlans.size >= 16) this.operationPlans.delete(this.operationPlans.keys().next().value!)
      this.operationPlans.set(plan.id, { sessionId: id, plan })
      const { snapshotRevision: _snapshot, indexSignature: _index, ...publicPlan } = plan
      return publicPlan
    })
  }
  discardGitOperation(id: string, planId: string): void {
    if (this.operationPlans.get(planId)?.sessionId === id) this.operationPlans.delete(planId)
  }
  applyGitOperation(id: string, planId: string) {
    const pending = this.operationPlans.get(planId)
    if (!pending || pending.sessionId !== id) return Promise.reject(new Error(t('Git 操作检查已失效，请重新检查。')))
    this.host.store.tasks.assertCanRun(id); this.operationPlans.delete(planId)
    return this.write(id, async cwd => {
      const affected = [] as Session[]
      for (const session of this.host.store.sessions()) if (await gitWorkspace.gitRoot(session.cwd) === pending.plan.root) affected.push(session)
      await this.host.releaseDrivers(affected.map(session => session.id))
      const result = await applyOperation(cwd, pending.plan, join(this.host.store.home, 'git-recovery'))
      const ids = new Set(affected.map(session => session.id))
      for (const task of this.host.store.tasks.list()) if (task.sessionIds.some(key => ids.has(key))) this.host.store.tasks.gitOperationChanged(task.id, id, `${pending.plan.action} ${pending.plan.kind} · ${result.status}`)
      return result
    })
  }
  gitRepository(id: string) { return gitHistory.gitRepository(this.host.store.workspace(id).cwd) }
  gitRemotes(id: string) { return gitRemotes.gitRemotes(this.host.store.workspace(id).cwd) }
  gitSync(id: string, mode: GitSyncMode = 'pull') {
    return this.write(id, async cwd => {
      const result = await syncGitRemote(cwd, mode)
      if (result.workspaceChanged) this.host.changed({})
      return result
    })
  }
  prepareGitPush(id: string, requestId: string, input: GitPushInput): Promise<GitPushPlan> {
    this.host.store.workspace(id)
    if (this.pushPlans.has(requestId)) return Promise.reject(new Error(t('推送检查标识已使用，请重新检查。')))
    for (const [key, value] of this.pushPlans) if (value.sessionId === id || value.plan && value.plan.view.expiresAt <= Date.now()) { value.abort.abort(); this.pushPlans.delete(key) }
    if (this.pushPlans.size >= 16) return Promise.reject(new Error(t('待确认推送过多，请先关闭已有检查。')))
    const pending = { sessionId: id, abort: new AbortController(), plan: undefined as PushPlan | undefined }
    this.pushPlans.set(requestId, pending)
    return this.write(id, async cwd => {
      const plan = await preparePush(cwd, randomUUID(), input, pending.abort.signal)
      if (pending.abort.signal.aborted || this.pushPlans.get(requestId) !== pending) throw new Error(t('推送检查已取消。'))
      pending.plan = plan
      return plan.view
    }).catch(error => { if (this.pushPlans.get(requestId) === pending) this.pushPlans.delete(requestId); throw error })
  }
  discardGitPush(id: string, requestId: string): void {
    const entry = [...this.pushPlans].find(([key, value]) => value.sessionId === id && (key === requestId || value.plan?.view.id === requestId))
    if (entry) { entry[1].abort.abort(); this.pushPlans.delete(entry[0]) }
  }
  applyGitPush(id: string, planId: string) {
    const entry = [...this.pushPlans].find(([, value]) => value.sessionId === id && value.plan?.view.id === planId), pending = entry?.[1]
    if (!entry || !pending?.plan) return Promise.reject(new Error(t('推送检查已失效，请重新检查。')))
    this.pushPlans.delete(entry[0])
    const plan = pending.plan
    return this.write(id, async cwd => {
      const result = await applyPush(cwd, plan)
      if (result.localChanged) {
        const affected = new Set<string>()
        for (const session of this.host.store.sessions()) if (await gitWorkspace.gitRoot(session.cwd) === plan.view.root) affected.add(session.id)
        for (const task of this.host.store.tasks.list()) if (task.sessionIds.some(key => affected.has(key))) this.host.store.tasks.gitPushChanged(task.id, id)
      }
      return result
    })
  }
  prepareGitBranch(id: string, action: GitBranchAction, revision: string): Promise<GitBranchPlan> {
    this.host.store.tasks.assertCanRun(id)
    return this.write(id, async cwd => {
      const plan = await prepareBranch(cwd, action, revision)
      for (const [key, value] of this.branchPlans) if (value.plan.expiresAt < Date.now() || value.sessionId === id) this.branchPlans.delete(key)
      if (this.branchPlans.size >= 32) this.branchPlans.delete(this.branchPlans.keys().next().value!)
      this.branchPlans.set(plan.id, { sessionId: id, plan })
      const { repositoryRevision: _refs, workspaceRevision: _files, ...publicPlan } = plan
      return publicPlan
    })
  }
  applyGitBranch(id: string, planId: string) {
    const pending = this.branchPlans.get(planId)
    if (!pending || pending.sessionId !== id) return Promise.reject(new Error(t('分支操作检查已失效，请重新检查。')))
    this.host.store.tasks.assertCanRun(id)
    this.branchPlans.delete(planId)
    return this.write(id, async cwd => {
      const affected = [] as Session[]
      if (pending.plan.action.kind === 'switch') {
        for (const session of this.host.store.sessions()) if (await gitWorkspace.gitRoot(session.cwd) === pending.plan.root) affected.push(session)
        // Idle adapters may cache directory state. Reconnect the same native
        // sessions on the next send rather than reuse an old process after switch.
        await this.host.releaseDrivers(affected.map(session => session.id))
      }
      try { return await applyBranch(cwd, pending.plan) }
      finally {
        if (pending.plan.action.kind === 'switch') {
          const current = await gitHistory.gitRepository(cwd).catch(() => null)
          if (!current || current.head !== pending.plan.fromOid || current.currentRef !== pending.plan.fromRef) {
            const ids = new Set(affected.map(session => session.id))
            for (const task of this.host.store.tasks.list()) if (task.status === 'review' && task.sessionIds.some(key => ids.has(key))) this.host.store.tasks.branchChanged(task.id, id, current?.currentRef ?? t('分离 HEAD／状态待核对'))
          }
        }
      }
    })
  }
  gitLog(id: string, input: GitLogInput) { return gitHistory.gitLog(this.host.store.workspace(id).cwd, input) }
  gitComparison(id: string, from: string | null, to: string) { return gitHistory.gitComparison(this.host.store.workspace(id).cwd, from, to, true) }
  gitBranchComparison(id: string, base: string, tip: string) { return gitHistory.gitBranchComparison(this.host.store.workspace(id).cwd, base, tip) }
  gitHistoryPatch(id: string, from: string | null, to: string, path: string) { return gitHistory.gitHistoryPatch(this.host.store.workspace(id).cwd, from, to, path) }
  gitHistoryFile(id: string, oid: string, path: string) { return gitHistory.gitHistoryFile(this.host.store.workspace(id).cwd, oid, path) }
  gitPreview(id: string, path: string, side: GitSide, revision: string) { return gitWorkspace.gitPreview(this.host.store.workspace(id).cwd, path, side, revision) }
  /**
   * Serializes workspace mutations of one session: rejects while the runtime is
   * closing or another write, file save or result job is pending, then keeps the
   * agent account, project task and running-agent guards before `action` runs.
   */
  write<T>(id: string, action: (cwd: string) => Promise<T>): Promise<T> {
    if (this.host.isClosing() || this.host.resultJobCount() || this.writes.size || this.host.fileWriteCount()) return Promise.reject(new Error(t('后台正在退出或已有 Git／文件保存操作，请稍后重试。')))
    const session = this.host.store.workspace(id)
    if ('agentId' in session) this.host.guardAccount(session.agentId)
    if (this.host.resultJobCount()) throw new Error(t('结果仍在处理，请完成后再操作。'))
    if (session.archived) return Promise.reject(new Error(t('请先恢复归档会话。')))
    const job = (async () => {
      const root = await gitWorkspace.gitRoot(session.cwd)
      await this.host.checkProjectTasks(id, session.cwd, root)
      if (!root) throw new Error(t('当前工作目录不属于 Git 仓库。'))
      for (const key of this.host.runningSessionIds()) if (await gitWorkspace.gitRoot(this.host.store.session(key).cwd) === root) throw new Error(t('此工作副本仍有 Agent 任务运行，请先结束或停止任务。'))
      if (this.host.isClosing()) throw new Error(t('后台正在退出'))
      return action(session.cwd)
    })().finally(() => { this.writes.delete(job); this.host.changed('agentId' in session ? { sessionId: id } : {}) })
    this.writes.add(job); return job
  }
  gitInit(id: string): Promise<GitInitResult> {
    if (this.host.isClosing() || this.host.resultJobCount() || this.writes.size || this.host.fileWriteCount()) {
      return Promise.reject(new Error(t('后台正在退出或已有 Git／文件保存操作，请稍后重试。')))
    }
    const session = this.host.store.workspace(id)
    if ('agentId' in session) this.host.guardAccount(session.agentId)
    if ('projectId' in session && isScratchProject(session.projectId)) {
      return Promise.reject(new Error(t('无项目会话不支持初始化 Git 仓库。')))
    }
    if (session.archived) return Promise.reject(new Error(t('请先恢复归档会话。')))
    const job = (async () => {
      await this.host.checkProjectTasks(id, session.cwd, null)
      for (const key of this.host.runningSessionIds()) {
        if (this.host.store.session(key).cwd === session.cwd) {
          throw new Error(t('此工作副本仍有 Agent 任务运行，请先结束或停止任务。'))
        }
      }
      if (this.host.isClosing()) throw new Error(t('后台正在退出'))
      const result = await gitWorkspace.gitInit(session.cwd)
      this.reader.invalidate(session.cwd)
      for (const item of this.host.store.sessions()) {
        if (item.cwd === session.cwd || item.cwd === result.root) this.reader.invalidate(item.cwd)
      }
      return result
    })().finally(() => {
      this.writes.delete(job)
      this.host.changed('agentId' in session ? { sessionId: id } : {})
    })
    this.writes.add(job)
    return job
  }
  gitStage(id: string, path: string, revision: string, unstage = false) { return this.write(id, cwd => gitWorkspace.gitStage(cwd, path, revision, unstage)) }
  gitStageAll(id: string, side: GitSide, revision: string) { return this.write(id, cwd => gitWorkspace.gitStageAll(cwd, side, revision)) }
  gitRestoreUnstaged(id: string, revision: string) { return this.write(id, cwd => gitWorkspace.gitRestoreUnstaged(cwd, revision)) }
  gitRestoreFile(id: string, path: string, revision: string) { return this.write(id, cwd => gitWorkspace.gitRestoreFile(cwd, path, revision)) }
  gitApplyHunk(id: string, path: string, side: GitSide, revision: string, hunkId: string) { return this.write(id, cwd => gitWorkspace.gitApplyHunk(cwd, path, side, revision, hunkId)) }
  gitApplyLines(id: string, path: string, side: GitSide, revision: string, lineIds: string[]) { return this.write(id, cwd => gitWorkspace.gitApplyLines(cwd, path, side, revision, lineIds)) }
  gitCommit(id: string, message: string, revision: string) { return this.write(id, cwd => gitWorkspace.gitCommit(cwd, message, revision)) }
}
