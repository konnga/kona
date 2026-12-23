import { t } from '@kona/shared/i18n'
import { open, readFile, realpath, unlink } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { relative, resolve, sep } from 'node:path'
import { git as command } from './command'
import { gitState } from './workspace'
import { gitRepository, gitCommitDetail, gitComparison } from './history'
import type { GitRepository } from '@kona/shared/git-history'
import type { GitState } from '@kona/shared/git'
import type { GitBranchAction, GitBranchDeletion, GitBranchPlan, GitBranchResult } from '@kona/shared/git-branches'

const git = (cwd: string, args: string[]) => command(cwd, ['--no-replace-objects', '-c', 'core.fsmonitor=false', ...args])
export interface BranchPlan extends GitBranchPlan { repositoryRevision: string; workspaceRevision: string }
async function branchName(cwd: string, name: string) {
  if (!name || name.length > 240 || name.startsWith('-') || name === 'HEAD' || name.startsWith('refs/') || /[\0\r\n]/.test(name)) throw new Error(t('分支名无效，请填写普通本地分支名称。'))
  try { await git(cwd, ['check-ref-format', `refs/heads/${name}`]) } catch { throw new Error(t('分支名无效，请避免空格、特殊 Git 表达式或 .lock 后缀。')) }
}
async function validateSwitch(repo: GitRepository, state: GitState, targetRef: string, targetOid: string) {
  if (state.files.length) throw new Error(t('工作目录或暂存区有未提交改动，请先提交或在原 Git 工具中处理，再切换分支。'))
  if (repo.currentRef === targetRef) throw new Error(t('当前已经在此分支。'))
  const target = repo.branches.find(branch => branch.ref === targetRef && !branch.remote)
  if (!target || target.oid !== targetOid) throw new Error(t('目标本地分支已变化，请重新检查。'))
  if (target.worktrees.length) throw new Error(t('目标分支已被其他工作副本使用：{0}', { 0: target.worktrees.join('、') }))
  const entries = (await git(repo.root, ['ls-files', '-v', '-z'])).toString().split('\0').filter(Boolean)
  if (entries.some(entry => entry[0] !== 'H')) throw new Error(t('暂存区含 skip-worktree／assume-unchanged 等标记，请在原 Git 工具中处理后再切换。'))
  const config = (await git(repo.root, ['config', '--list', '-z'])).toString().split('\0')
  if (config.some(entry => /^core\.sparsecheckout\n/i.test(entry) && !/\n(false|no|off|0)$/i.test(entry))) throw new Error(t('稀疏工作副本暂不支持切换，请在原 Git 工具中操作。'))
  for (const id of [state.head!, targetOid]) {
    const tree = (await git(repo.root, ['ls-tree', '-r', '-z', id])).toString()
    if (tree.split('\0').some(entry => entry.startsWith('160000 '))) throw new Error(t('当前或目标版本包含子模块，请在原 Git 工具中切换。'))
  }
}
async function snapshot(cwd: string) {
  const repository = await gitRepository(cwd)
  if (!repository.isGit || !repository.head) throw new Error(t('分支操作需要已有提交的 Git 工作副本。'))
  const workspace = await gitState(repository.root)
  if (workspace.blocked) throw new Error(workspace.blocked)
  if (workspace.head !== repository.head) throw new Error(t('HEAD 正在变化，请重新检查。'))
  return { repository, workspace }
}
async function validateDirectory(cwd: string, root: string, targetOid: string) {
  const path = relative(root, await realpath(cwd)).split(sep).join('/')
  if (!path) return
  try { if ((await git(root, ['cat-file', '-t', `${targetOid}:${path}`])).toString().trim() === 'tree') return } catch {}
  throw new Error(t('目标分支不包含当前会话所在的子目录，请从仓库根目录会话切换。'))
}
async function deletionReview(repo: GitRepository, targetRef: string, targetOid: string): Promise<GitBranchDeletion> {
  if (!repo.currentRef?.startsWith('refs/heads/')) throw new Error(t('请先切换到需要保留提交的本地分支，再检查删除。'))
  if (repo.currentRef === targetRef) throw new Error(t('不能删除当前分支。'))
  if (repo.shallow) throw new Error(t('浅克隆无法完整核对合并关系，请在原 Git 工具中处理分支删除。'))
  const target = repo.branches.find(branch => branch.ref === targetRef && !branch.remote)
  if (!target || target.oid !== targetOid) throw new Error(t('目标本地分支已变化，请重新检查。'))
  if (target.worktrees.length) throw new Error(t('目标分支已被其他工作副本使用：{0}', { 0: target.worktrees.join('、') }))
  const count = async (base: string) => {
    const text = (await git(repo.root, ['rev-list', '--count', `${base}..${targetOid}`, '--'])).toString().trim(), value = Number(text)
    if (!/^\d+$/.test(text) || !Number.isSafeInteger(value)) throw new Error(t('无法完整核对尚未合入的提交。'))
    return value
  }
  const unmergedCount = await count(repo.head!)
  const upstreamUnmergedCount = target.upstreamOid ? await count(target.upstreamOid) : null
  const ids = unmergedCount ? (await git(repo.root, ['rev-list', '--max-count=20', `${repo.head}..${targetOid}`, '--'])).toString().trim().split('\n') : []
  const commits: GitBranchDeletion['commits'] = []
  for (const id of ids) { const commit = await gitCommitDetail(repo.root, id); commits.push({ oid: commit.oid, subject: commit.subject.length > 200 ? commit.subject.slice(0, 200) + '…' : commit.subject }) }
  const blocked = unmergedCount ? t('有 {0} 个提交尚未合入当前分支，不能安全删除。', { 0: unmergedCount })
    : target.upstream && !target.upstreamOid ? t('本机上游引用不存在，无法核对合并关系，请先在原 Git 工具中处理。')
    : upstreamUnmergedCount ? t('有 {0} 个提交尚未合入本机上游引用，不能安全删除。', { 0: upstreamUnmergedCount }) : null
  return { unmergedCount, commits, upstreamRef: target.upstream, upstreamOid: target.upstreamOid, upstreamUnmergedCount, blocked }
}
export async function prepareBranch(cwd: string, action: GitBranchAction, repositoryRevision: string): Promise<BranchPlan> {
  const { repository, workspace } = await snapshot(cwd)
  if (repository.revision !== repositoryRevision) throw new Error(t('分支或历史已变化，请刷新后重新检查。'))
  let targetRef: string, targetOid: string, files: GitBranchPlan['files'] = [], deletion: GitBranchDeletion | null = null
  if (action.kind === 'create') {
    await branchName(repository.root, action.name)
    targetRef = `refs/heads/${action.name}`
    const lower = targetRef.toLowerCase()
    if (repository.branches.some(branch => branch.ref.toLowerCase() === lower)) throw new Error(t('同名分支已存在，请使用另一个名称。'))
    if (repository.branches.some(branch => !branch.remote && (branch.ref.toLowerCase().startsWith(lower + '/') || lower.startsWith(branch.ref.toLowerCase() + '/')))) throw new Error(t('分支名称与已有分支的目录层级冲突，请使用另一个名称。'))
    targetOid = (await gitCommitDetail(cwd, action.startPoint)).oid
  } else {
    if (!action.ref.startsWith('refs/heads/')) throw new Error(action.kind === 'delete' ? t('只能删除本地分支，不支持删除远程引用。') : t('只能切换已有本地分支；远程分支请先创建本地分支。'))
    await branchName(repository.root, action.ref.slice(11))
    targetRef = action.ref; targetOid = repository.branches.find(branch => branch.ref === action.ref && !branch.remote)?.oid ?? ''
    if (action.kind === 'delete') deletion = await deletionReview(repository, targetRef, targetOid)
    else {
      await validateSwitch(repository, workspace, targetRef, targetOid)
      await validateDirectory(cwd, repository.root, targetOid)
      files = (await gitComparison(repository.root, repository.head, targetOid)).files
    }
  }
  const latest = await snapshot(cwd)
  if (latest.repository.revision !== repository.revision || latest.workspace.revision !== workspace.revision) throw new Error(t('检查期间仓库发生变化，请重试。'))
  return { id: randomUUID(), expiresAt: Date.now() + 5 * 60000, action, root: repository.root, fromRef: repository.currentRef, fromOid: repository.head!, targetRef, targetOid, files, deletion, repositoryRevision, workspaceRevision: workspace.revision }
}
export async function applyBranch(cwd: string, plan: BranchPlan): Promise<GitBranchResult> {
  if (plan.expiresAt < Date.now()) throw new Error(t('分支操作检查已过期，请重新检查。'))
  const directory = (await git(cwd, ['rev-parse', '--absolute-git-dir'])).toString().replace(/\n$/, '')
  const lockPath = resolve(directory, 'kona-branch.lock')
  let lock
  try { lock = await open(lockPath, 'wx', 0o600) } catch { throw new Error(t('已有 Kona 分支操作或遗留检查锁，请先核对仓库状态。')) }
  try {
    await lock.writeFile(JSON.stringify({ pid: process.pid, plan: plan.id, createdAt: Date.now() }))
    const { repository, workspace } = await snapshot(cwd)
    if (repository.root !== plan.root || repository.revision !== plan.repositoryRevision || workspace.revision !== plan.workspaceRevision) throw new Error(t('分支、HEAD、暂存区或工作文件已变化，请重新检查后执行。'))
    if (plan.action.kind === 'create') {
      await branchName(plan.root, plan.action.name)
      // No force, no tracking inference, immutable starting commit. Existing refs
      // are never reset, even if they were created by another client meanwhile.
      await git(plan.root, ['branch', '--no-track', '--', plan.action.name, plan.targetOid])
      const after = await gitRepository(plan.root)
      const branch = after.branches.find(value => value.ref === plan.targetRef)
      if (branch?.oid !== plan.targetOid || after.currentRef !== plan.fromRef || after.head !== plan.fromOid) throw new Error(t('分支创建可能已生效，但检查结果与预期不同。请刷新核对，不要重复创建。'))
      return { kind: 'create', ref: plan.targetRef, oid: plan.targetOid, message: t('分支已创建，仍在原分支。') }
    }
    if (plan.action.kind === 'delete') {
      const review = await deletionReview(repository, plan.targetRef, plan.targetOid)
      if (review.blocked) throw new Error(review.blocked)
      const latest = await snapshot(cwd)
      if (latest.repository.revision !== plan.repositoryRevision || latest.workspace.revision !== plan.workspaceRevision) throw new Error(t('删除检查期间仓库已变化，请重新检查。'))
      // Native -d also checks worktree/rebase ownership and its upstream merge
      // rule, removes branch config/reflog and takes Git's own reference locks.
      // Never upgrade to -D. This is not an atomic lease against external Git.
      let failure: unknown
      try { await git(plan.root, ['branch', '--delete', '--', plan.targetRef.slice(11)]) } catch (error) { failure = error }
      const after = await gitRepository(plan.root), remaining = after.branches.find(branch => branch.ref === plan.targetRef)
      if (remaining) {
        if (remaining.oid !== plan.targetOid) throw new Error(t('目标分支仍存在且引用已变化，请刷新核对，不要重复删除。'))
        if (failure) throw failure
        throw new Error(t('未确认分支删除结果，请刷新核对。'))
      }
      const state = await gitState(plan.root)
      const changed = after.currentRef !== plan.fromRef || after.head !== plan.fromOid || state.revision !== plan.workspaceRevision
      return { kind: 'delete', ref: plan.targetRef, oid: plan.targetOid, message: failure ? t('已确认本地分支不存在，但 Git 命令未正常结束，请核对引用和配置。') : changed ? t('本地分支已删除；仓库还有其他变化，请检查钩子或外部操作。') : t('本地分支已删除。') }
    }
    await validateSwitch(repository, workspace, plan.targetRef, plan.targetOid)
    await validateDirectory(cwd, plan.root, plan.targetOid)
    // Let native Git own index/HEAD/ref locks. Its refusal to overwrite local and
    // ignored changes is required; do not use force, stash or rollback here.
    let failure: unknown
    try { await git(plan.root, ['switch', '--no-guess', '--no-overwrite-ignore', '--no-recurse-submodules', '--', plan.targetRef.slice(11)]) }
    catch (error) { failure = error }
    const after = await gitRepository(plan.root)
    if (after.currentRef !== plan.targetRef || after.head !== plan.targetOid) {
      if (after.currentRef !== plan.fromRef || after.head !== plan.fromOid) throw new Error(t('HEAD 已变化，但未落在检查过的目标版本。请核对钩子及外部 Git 操作，不要重复切换。'))
      if (failure) throw failure
      throw new Error(t('未确认分支切换结果，请刷新核对。'))
    }
    const final = await gitState(plan.root)
    return { kind: 'switch', ref: plan.targetRef, oid: plan.targetOid, message: failure ? t('已确认切换到目标分支，但 Git 命令未正常结束，请检查钩子和文件状态。') : final.files.length ? t('已切换到目标分支；工作目录还有新变化，请检查钩子或外部修改。') : t('已切换到目标分支。') }
  } finally {
    await lock.close()
    // Only remove the lock created by this operation, never an external replacement.
    try { const value = JSON.parse(await readFile(lockPath, 'utf8')); if (value.plan === plan.id) await unlink(lockPath) } catch {}
  }
}
