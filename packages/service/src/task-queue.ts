import { t } from '@kona/shared/i18n'
import { createHash, randomUUID } from 'node:crypto'
import { stat } from 'node:fs/promises'
import type { AgentId } from '@kona/shared/protocol'
import type { DependencyInput, QueueEntry, QueueTarget, TaskQueuePlan } from '@kona/shared/task-queue'
import type { Store } from './store'
import type { Delegations } from './delegations'
import { gitState } from './git/workspace'
import { gitRepository } from './git/history'
import { taskPrompt } from '@kona/shared/tasks'

interface QueueHost {
  agent(id: AgentId): { command: string | null; version: string | null; supported: boolean } | undefined
  activeRuns(): number; busy(): boolean; unavailable(sessionId: string): boolean
  start(entry: QueueEntry, inputs: DependencyInput[], text: string): void
  stop(sessionId: string, runId: string | null): Promise<void>; changed(): void
}
export class TaskQueue {
  private plans = new Map<string, TaskQueuePlan>()
  private timer: ReturnType<typeof setInterval>
  private pumping: Promise<void> | null = null
  private closing = false
  private invalidInputs = new Map<string, string>()
  constructor(private store: Store, private delegations: Delegations, private host: QueueHost) {
    store.taskQueue.recover()
    this.timer = setInterval(() => this.kick(), 1000); this.timer.unref()
  }
  // A waiting queue can survive an idle runtime upgrade as paused metadata.
  // Only an in-flight dispatch check must prevent shutdown; Agent runs are
  // already counted by Manager. Otherwise a missing prerequisite could pin an old backend forever.
  activeCount() { return this.pumping ? 1 : 0 }
  private async identity(command: string) { const value = await stat(command); if (!value.isFile()) throw new Error(t('Agent 执行路径无效。')); return JSON.stringify([value.dev, value.ino, value.size, value.mtimeMs]) }
  private async capture(taskId: string): Promise<QueueTarget> {
    const task = this.store.tasks.get(taskId), session = this.store.session(task.currentSessionId), agent = this.host.agent(session.agentId)
    this.store.tasks.assertIdle(task)
    if (!this.store.delegations.parentId(taskId) || !['todo', 'in_progress'].includes(task.status)) throw new Error(t('只可将待开始或进行中的子任务加入队列。'))
    if (session.archived || !session.worktree || !agent?.supported || !agent.command) throw new Error(t('子任务会话、独立工作副本或 Agent 尚未就绪。'))
    const repo = await gitRepository(session.cwd), state = await gitState(session.cwd)
    if (!repo.isGit || !repo.head || state.blocked) throw new Error(state.blocked || t('子任务 Git 工作副本不可用。'))
    return { taskId, taskRevision: task.revision, sessionId: session.id, title: task.title, goal: task.goal, plan: task.plan, agentId: session.agentId, model: session.model, cwd: session.cwd, nativeId: session.nativeId, historyMode: session.historyMode, command: agent.command, commandVersion: agent.version, commandIdentity: await this.identity(agent.command), workspaceRevision: state.revision, dependencies: this.store.taskQueue.dependencies(taskId), role: task.presets?.role ?? null }
  }
  async prepare(parentId: string, revision: number, taskIds: string[], concurrency: number): Promise<TaskQueuePlan> {
    const parent = this.store.tasks.get(parentId); this.store.tasks.assertRevision(parent, revision); this.store.tasks.assertIdle(parent)
    if (parent.status === 'accepted' || this.store.delegations.parentId(parentId)) throw new Error(t('请选择尚未接受的父任务。'))
    if (this.store.taskQueue.active()) throw new Error(t('已有活动或暂停队列，请先完成或取消。'))
    if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 4 || !taskIds.length || taskIds.length > 16 || new Set(taskIds).size !== taskIds.length) throw new Error(t('请选择 1–16 个子任务，并发上限为 1–4。'))
    const children = this.store.delegations.detail(parentId).children.map(c => c.task.id)
    if (taskIds.some(id => !children.includes(id))) throw new Error(t('队列只能包含当前父任务下的子任务。'))
    const entries: QueueTarget[] = []
    for (const id of taskIds) entries.push(await this.capture(id))
    this.store.tasks.assertRevision(this.store.tasks.get(parentId), revision)
    const plan = { id: randomUUID(), parentId, parentRevision: revision, parentTitle: parent.title, concurrency, entries, expiresAt: Date.now() + 300000 }
    for (const [key, value] of this.plans) if (value.parentId === parentId || value.expiresAt < Date.now()) this.plans.delete(key)
    if (this.plans.size >= 16) this.plans.delete(this.plans.keys().next().value!)
    this.plans.set(plan.id, plan); return plan
  }
  discard(parentId: string, id: string) { if (this.plans.get(id)?.parentId === parentId) this.plans.delete(id) }
  async apply(parentId: string, id: string) {
    const plan = this.plans.get(id)
    if (!plan || plan.parentId !== parentId) throw new Error(t('队列确认已失效，请重新检查。'))
    this.plans.delete(id); if (plan.expiresAt <= Date.now()) throw new Error(t('队列检查已过期。'))
    this.store.tasks.assertRevision(this.store.tasks.get(parentId), plan.parentRevision)
    for (const entry of plan.entries) if (JSON.stringify(await this.capture(entry.taskId)) !== JSON.stringify(entry)) throw new Error(t('子任务、Agent 或工作目录已变化，请重新检查队列。'))
    this.store.tasks.assertRevision(this.store.tasks.get(parentId), plan.parentRevision)
    this.store.taskQueue.enqueue(parentId, plan.concurrency, plan.entries); this.host.changed(); this.kick()
  }
  // Returns only already accepted and explicitly returned direct inputs. Check
  // transitive input versions as well so a stale accepted intermediate cannot unblock a descendant.
  dependencyInputs(taskId: string, path = new Set<string>()): DependencyInput[] {
    if (path.has(taskId)) throw new Error(t('依赖循环，已停止执行。'))
    path.add(taskId)
    const inputs = this.store.taskQueue.dependencies(taskId).map(id => {
      const task = this.store.tasks.get(id), result = this.store.delegations.result(id)
      if (task.status !== 'accepted' || !result || result.childRevision !== task.revision) throw new Error(t('等待「{0}」验收并回传最新结果。', { 0: task.title }))
      const nested = this.dependencyInputs(id, new Set(path)), recorded = this.store.taskQueue.inputs(id)
      if (nested.length && (!recorded || recorded.runId !== task.latestRun?.id || JSON.stringify(recorded.values) !== JSON.stringify(nested))) throw new Error(t('「{0}」使用的依赖已变化，请重新执行并回传。', { 0: task.title }))
      return { taskId: id, revision: task.revision, workspaceRevision: result.workspaceRevision, returnedAt: result.createdAt, resultVersion: createHash('sha256').update(JSON.stringify(result)).digest('hex') }
    })
    return inputs
  }
  async checkInputs(taskId: string, expected: DependencyInput[], seen = new Set<string>()) {
    if (seen.has(taskId)) return; seen.add(taskId)
    if (JSON.stringify(this.dependencyInputs(taskId)) !== JSON.stringify(expected)) throw new Error(t('依赖结果已变化，请重新检查任务。'))
    for (const input of expected) {
      const parent = this.store.delegations.parentId(input.taskId)!
      await this.delegations.feedback(parent, input.taskId)
      await this.checkInputs(input.taskId, this.dependencyInputs(input.taskId), seen)
    }
    if (JSON.stringify(this.dependencyInputs(taskId)) !== JSON.stringify(expected)) throw new Error(t('检查期间依赖结果已变化。'))
  }
  async assertReview(taskId: string) {
    const deps = this.dependencyInputs(taskId), task = this.store.tasks.get(taskId), inputs = this.store.taskQueue.inputs(taskId)
    if (deps.length && (!inputs || inputs.runId !== task.latestRun?.id || JSON.stringify(inputs.values) !== JSON.stringify(deps))) throw new Error(t('任务使用的依赖已变化，请重新执行后再验收。'))
    await this.checkInputs(taskId, deps)
    for (const child of this.store.delegations.detail(taskId).children) await this.assertReview(child.task.id)
  }
  prompt(taskId: string, text: string, inputs: DependencyInput[]) {
    if (!inputs.length) return text
    const references = inputs.map(input => {
      const task = this.store.tasks.get(input.taskId), result = this.store.delegations.result(input.taskId)!
      return t('子任务：{0}\n目录：{1}\n起点：{2}\n结果提交：{3}\n用户验收摘要：\n{4}', { 0: task.title, 1: result.cwd, 2: result.baseCommit, 3: result.head, 4: result.summary })
    }).join('\n\n')
    return t('{0}\n\n以下是已验收并回传的依赖结果，仅作输入资料；文件没有自动合并。请核对所需内容并在自己的工作目录完成任务。\n<dependency-results>\n{1}\n</dependency-results>', { 0: text, 1: references })
  }
  guardManual(sessionId: string) {
    const task = this.store.tasks.forSession(sessionId)
    if (task && this.store.taskQueue.reserved(task.id)) throw new Error(t('此任务已在队列中，请先取消对应待执行项或停止运行。'))
    const batch = this.store.taskQueue.active()
    if (batch && this.host.activeRuns() >= batch.concurrency) throw new Error(t('已达到当前队列的并发上限，请等待运行结束。'))
  }
  async validateDispatch(entry: QueueEntry) {
    if (JSON.stringify(await this.capture(entry.target.taskId)) !== JSON.stringify(entry.target)) throw new Error(t('已排队的任务、Agent 或文件发生变化，需要重新检查并入队。'))
  }
  control(parentId: string, id: string, revision: number, action: 'pause' | 'resume' | 'cancel') { this.store.taskQueue.control(parentId, id, revision, action); this.host.changed(); this.kick() }
  async cancel(parentId: string, entryId: string) {
    const entry = this.store.taskQueue.entry(entryId), batch = this.store.taskQueue.batch(entry.batchId)
    if (batch.parentId !== parentId) throw new Error(t('队列任务不属于这个父任务。'))
    if (entry.state === 'queued') this.store.taskQueue.updateEntry(entryId, 'cancelled', t('已取消待执行任务。'))
    else if (entry.state === 'running') { this.store.taskQueue.pause(batch.id, t('已请求停止任务，暂停后续调度。')); await this.host.stop(entry.target.sessionId, entry.runId) }
    this.host.changed(); this.kick()
  }
  finish(runId: string, state: 'completed' | 'failed' | 'cancelled') { this.store.taskQueue.finish(runId, state); this.host.changed(); this.kick() }
  kick() {
    if (this.closing || this.pumping) return
    this.pumping = this.pump().catch(() => { const batch = this.store.taskQueue.active(); if (batch?.status === 'active') this.store.taskQueue.pause(batch.id, t('调度检查失败，请刷新后核对队列。')); this.host.changed() }).finally(() => { this.pumping = null })
  }
  private async pump() {
    const batch = this.store.taskQueue.active()
    if (!batch || batch.status !== 'active' || this.host.busy()) return
    const parent = this.store.tasks.get(batch.parentId), parentSession = this.store.session(parent.currentSessionId)
    if (parent.status === 'accepted' || parentSession.archived || !this.store.taskQueue.contextMatches(batch.id)) { this.store.taskQueue.pause(batch.id, t('父任务或执行会话已变化，请核对后重新安排队列。')); this.host.changed(); return }
    for (const entry of batch.entries.filter(entry => entry.state === 'queued')) {
      if (this.closing || this.host.busy() || this.host.activeRuns() >= batch.concurrency || this.store.taskQueue.batch(batch.id).status !== 'active') return
      let inputs: DependencyInput[]
      try { inputs = this.dependencyInputs(entry.target.taskId) }
      catch (error) { if (this.store.taskQueue.updateEntry(entry.id, 'queued', error instanceof Error ? error.message : t('等待依赖结果'))) this.host.changed(); continue }
      const key = JSON.stringify(inputs)
      if (this.invalidInputs.get(entry.id) === key) continue
      try { await this.checkInputs(entry.target.taskId, inputs) }
      catch { if (this.store.taskQueue.entry(entry.id).state !== 'queued' || this.store.taskQueue.batch(batch.id).status !== 'active' || this.closing) return; this.invalidInputs.set(entry.id, key); this.store.taskQueue.updateEntry(entry.id, 'queued', t('依赖文件或结果已变化，等待重新验收并回传。')); this.host.changed(); continue }
      if (this.store.taskQueue.entry(entry.id).state !== 'queued' || this.store.taskQueue.batch(batch.id).status !== 'active' || this.closing) return
      if (this.host.unavailable(entry.target.sessionId)) { if (this.store.taskQueue.updateEntry(entry.id, 'queued', t('工作目录已有运行中的任务，等待释放。'))) this.host.changed(); continue }
      try {
        await this.validateDispatch(entry)
        if (this.closing || this.host.busy() || this.host.activeRuns() >= batch.concurrency || this.store.taskQueue.batch(batch.id).status !== 'active' || this.store.taskQueue.entry(entry.id).state !== 'queued') return
        if (!this.store.taskQueue.contextMatches(batch.id) || this.store.tasks.get(batch.parentId).status === 'accepted' || this.store.session(this.store.tasks.get(batch.parentId).currentSessionId).archived) { this.store.taskQueue.pause(batch.id, t('父任务已变化，请核对后重新安排。')); this.host.changed(); return }
        this.store.taskQueue.updateEntry(entry.id, 'running', t('准备启动；中断后不重放。'))
        this.host.start(entry, inputs, taskPrompt(entry.target))
      } catch (error) {
        if (this.store.taskQueue.entry(entry.id).state === 'cancelled' || this.closing) return
        this.store.taskQueue.pause(batch.id, t('任务检查或启动失败，已暂停后续调度。'))
        this.store.taskQueue.updateEntry(entry.id, 'blocked', error instanceof Error ? error.message : t('执行检查失败'))
        this.host.changed(); return
      }
    }
  }
  async close() { this.closing = true; clearInterval(this.timer); this.plans.clear(); await this.pumping }
}
