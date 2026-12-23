import { t } from '@kona/shared/i18n'
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, open, readFile, realpath, unlink } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import type { DelegateInput, DelegatePlan, TaskResult, TaskResultPlan } from '@kona/shared/delegations'
import { git as command } from './git/command'
import { gitRepository, gitComparison } from './git/history'
import { gitState } from './git/workspace'
import { taskContent } from './task-store'
import type { Store } from './store'

const git = (cwd: string, args: string[]) => command(cwd, ['--no-replace-objects', '-c', 'core.fsmonitor=false', ...args])
const digest = (value: Buffer) => createHash('sha256').update(value).digest('hex')
interface InternalPlan { view: DelegatePlan; workspaceRevision: string; config: string; common: string }
export class Delegations {
  private creates = new Map<string, InternalPlan>()
  private returns = new Map<string, TaskResultPlan>()
  constructor(private store: Store) {}
  private async source(parentId: string, revision: number) {
    const parent = this.store.delegations.assertParent(parentId, revision), session = this.store.session(parent.currentSessionId)
    if (session.archived) throw new Error(t('请先恢复父任务会话。'))
    const repo = await gitRepository(session.cwd)
    if (!repo.isGit || !repo.head) throw new Error(t('子任务分派需要已有提交的 Git 仓库。'))
    if (await realpath(session.cwd) !== repo.root) throw new Error(t('请从仓库根目录的父任务分派子任务。'))
    if (repo.shallow) throw new Error(t('浅克隆暂不支持子任务分派。'))
    const state = await gitState(repo.root); if (state.blocked) throw new Error(state.blocked)
    if (state.head !== repo.head) throw new Error(t('父任务提交正在变化，请重新检查。'))
    const config = await git(repo.root, ['config', '--list', '-z'])
    if (config.toString().split('\0').some(line => /^core\.sparsecheckout\n/i.test(line) && !/\n(false|no|off|0)$/i.test(line))) throw new Error(t('稀疏工作副本暂不支持分派。'))
    if ((await git(repo.root, ['ls-tree', '-r', repo.head])).toString().split('\n').some(line => line.startsWith('160000 '))) throw new Error(t('含子模块的提交请先在原工具准备独立工作目录。'))
    const common = await realpath(resolve(repo.root, (await git(repo.root, ['rev-parse', '--git-common-dir'])).toString().trimEnd()))
    return { parent, session, repo, state, config: digest(config), common }
  }
  async prepare(parentId: string, revision: number, input: DelegateInput): Promise<DelegatePlan> {
    const content = taskContent(input)
    const presets = this.store.presets.resolve(input.presets)
    if (input.model.length > 4096 || input.model.includes('\0')) throw new Error(t('模型设置无效。'))
    const source = await this.source(parentId, revision), id = randomUUID()
    const view: DelegatePlan = { id, parentId, parentRevision: revision, parentTitle: source.parent.title, sourceSessionId: source.session.id, source: source.repo.root, baseCommit: source.repo.head!, destination: join(this.store.home, 'delegations', id), branch: `kona/task-${id}`, excludedFiles: source.state.files.length, input: { ...input, ...content }, presets, expiresAt: Date.now() + 300000 }
    for (const [key, plan] of this.creates) if (plan.view.parentId === parentId || plan.view.expiresAt < Date.now()) this.creates.delete(key)
    if (this.creates.size >= 16) this.creates.delete(this.creates.keys().next().value!)
    this.creates.set(id, { view, workspaceRevision: source.state.revision, config: source.config, common: source.common })
    return view
  }
  discard(parentId: string, id: string) { if (this.creates.get(id)?.view.parentId === parentId) this.creates.delete(id) }
  input(parentId: string, id: string): DelegateInput {
    const plan = this.creates.get(id)
    if (!plan || plan.view.parentId !== parentId) throw new Error(t('分派检查已失效，请重新检查。'))
    return plan.view.input
  }
  async apply(parentId: string, id: string) {
    const plan = this.creates.get(id)
    if (!plan || plan.view.parentId !== parentId) throw new Error(t('分派检查已失效，请重新检查。'))
    this.creates.delete(id)
    const v = plan.view
    this.store.presets.resolve(v.input.presets)
    if (v.expiresAt <= Date.now()) throw new Error(t('分派检查已过期。'))
    const source = await this.source(parentId, v.parentRevision)
    if (source.session.id !== v.sourceSessionId || source.repo.root !== v.source || source.repo.head !== v.baseCommit || source.state.revision !== plan.workspaceRevision || source.config !== plan.config || source.common !== plan.common) throw new Error(t('来源工作副本或配置已变化，请重新检查分派。'))
    const lockPath = join(plan.common, 'kona-delegation.lock')
    let lock
    try { lock = await open(lockPath, 'wx', 0o600) } catch { throw new Error(t('已有分派操作或遗留锁，请先核对仓库。')) }
    let started = false
    try {
      await lock.writeFile(JSON.stringify({ id }))
      await mkdir(join(this.store.home, 'delegations'), { recursive: true, mode: 0o700 })
      if ((await gitState(v.source)).revision !== plan.workspaceRevision) throw new Error(t('来源工作副本已变化，请重新检查。'))
      started = true
      await git(v.source, ['-c', 'core.hooksPath=/dev/null', '-c', 'submodule.recurse=false', 'worktree', 'add', '--no-track', '-b', v.branch, v.destination, v.baseCommit])
      const child = await gitState(v.destination), after = await gitState(v.source)
      if (child.head !== v.baseCommit || child.files.length || child.blocked || after.revision !== plan.workspaceRevision || digest(await git(v.source, ['config', '--list', '-z'])) !== plan.config) throw new Error(t('创建后的文件状态与检查不一致。'))
      this.store.delegations.assertParent(parentId, v.parentRevision)
      return this.store.createTask({ ...v.input, projectId: source.parent.projectId, isolated: true }, { cwd: v.destination, baseCommit: v.baseCommit, worktree: true }, { parentId, revision: v.parentRevision, sourceSessionId: v.sourceSessionId })
    } catch (error) {
      if (started) throw new Error(t('分派未完整保存。请核对保留的工作目录 {0} 和分支 {1}；不会自动重试或删除。', { 0: v.destination, 1: v.branch }))
      throw error
    } finally { await lock.close(); try { if (JSON.parse(await readFile(lockPath, 'utf8')).id === id) await unlink(lockPath) } catch {} }
  }
  private async result(childId: string, revision: number, summary: string): Promise<TaskResult> {
    const child = this.store.tasks.get(childId), parentId = this.store.delegations.parentId(childId)
    this.store.tasks.assertRevision(child, revision); this.store.tasks.assertIdle(child)
    if (!parentId) throw new Error(t('此任务没有父任务。'))
    if (child.status !== 'accepted' || !child.reviewRunId || child.latestRun?.status !== 'completed') throw new Error(t('请先完成并验收子任务，再回传结果。'))
    const session = this.store.session(child.currentSessionId)
    if (!session.worktree || !session.baseCommit || session.archived) throw new Error(t('子任务工作副本不可用或会话已归档。'))
    const repo = await gitRepository(session.cwd), state = await gitState(session.cwd)
    if (!repo.head || state.blocked || state.revision !== child.reviewRevision) throw new Error(t('子任务文件或提交已变化，请重新验收。'))
    const relation = this.store.delegations.detail(parentId).children.find(value => value.task.id === childId)!
    if (relation.baseCommit !== session.baseCommit) throw new Error(t('子任务基线已变化。'))
    const comparison = await gitComparison(session.cwd, session.baseCommit, repo.head), files = new Map(comparison.files.map(file => [file.path, file]))
    for (const file of state.files) files.set(file.path, { path: file.path, status: file.untracked ? '??' : `${file.index}${file.worktree}` })
    if (files.size > 2000) throw new Error(t('结果涉及文件超过 2000 个，请先缩小子任务。'))
    const count = (await git(session.cwd, ['rev-list', '--count', `${session.baseCommit}..${repo.head}`, '--'])).toString().trim()
    if (!/^\d+$/.test(count) || !Number.isSafeInteger(Number(count))) throw new Error(t('无法核对提交数量。'))
    if ((await gitState(session.cwd)).revision !== state.revision) throw new Error(t('读取期间子任务文件已变化。'))
    this.store.tasks.assertRevision(this.store.tasks.get(childId), revision)
    return { childId, parentId, childRevision: revision, sessionId: session.id, runId: child.reviewRunId, summary, cwd: repo.root, baseCommit: session.baseCommit, head: repo.head, workspaceRevision: state.revision, files: [...files.values()], committedCount: Number(count), createdAt: Date.now() }
  }
  async prepareResult(childId: string, revision: number, summary: string): Promise<TaskResultPlan> {
    if (!summary.trim() || summary.length > 4000 || summary.includes('\0')) throw new Error(t('请填写 1–4000 字的结果摘要。'))
    const result = await this.result(childId, revision, summary.trim()), parent = this.store.tasks.get(result.parentId)
    this.store.tasks.assertIdle(parent); if (parent.status === 'accepted') throw new Error(t('父任务已接受，请先继续修改。'))
    const plan: TaskResultPlan = { id: randomUUID(), parentRevision: parent.revision, parentTitle: parent.title, result, expiresAt: Date.now() + 300000 }
    for (const [key, value] of this.returns) if (value.result.childId === childId || value.expiresAt <= Date.now()) this.returns.delete(key)
    if (this.returns.size >= 16) this.returns.delete(this.returns.keys().next().value!)
    this.returns.set(plan.id, plan); return plan
  }
  discardResult(childId: string, id: string) { if (this.returns.get(id)?.result.childId === childId) this.returns.delete(id) }
  async applyResult(childId: string, id: string) {
    const plan = this.returns.get(id)
    if (!plan || plan.result.childId !== childId) throw new Error(t('结果检查已失效。'))
    this.returns.delete(id); if (plan.expiresAt <= Date.now()) throw new Error(t('结果检查已过期。'))
    const current = await this.result(childId, plan.result.childRevision, plan.result.summary)
    if (current.workspaceRevision !== plan.result.workspaceRevision || current.sessionId !== plan.result.sessionId || current.head !== plan.result.head) throw new Error(t('子任务结果已变化。'))
    this.store.delegations.publish(current, plan.parentRevision)
  }
  async checkReturned(parentId: string) {
    this.store.delegations.assertReturned(parentId)
    for (const child of this.store.delegations.detail(parentId).children) await this.result(child.task.id, child.result!.childRevision, child.result!.summary)
  }
  async feedback(parentId: string, childId: string) {
    const parent = this.store.tasks.get(parentId), result = this.store.delegations.result(childId)
    if (!result || result.parentId !== parentId || this.store.delegations.parentId(childId) !== parentId) throw new Error(t('结果不属于这个父任务。'))
    if (parent.status === 'accepted') throw new Error(t('父任务已接受，请先继续修改。'))
    await this.result(childId, result.childRevision, result.summary)
    const session = this.store.session(parent.currentSessionId); if (session.archived) throw new Error(t('请先恢复父任务会话。'))
    const child = this.store.tasks.get(childId)
    return { sessionId: session.id, text: t('子任务结果：{0}\n子任务 ID：{1}\n工作目录：{2}\n起点提交：{3}\n结果提交：{4}\n新增提交：{5}，涉及文件：{6}\n\n用户确认的结果摘要：\n{7}\n\n文件（最多列出 50 项）：\n{8}\n\n请先核对这个独立工作副本的结果。尚未自动合并到父任务，也没有接受父任务结果。\n', { 0: child.title, 1: childId, 2: result.cwd, 3: result.baseCommit, 4: result.head, 5: result.committedCount, 6: result.files.length, 7: result.summary, 8: result.files.slice(0, 50).map(file => JSON.stringify(file.path)).join('\n') }) }
  }
  close() { this.creates.clear(); this.returns.clear() }
}
