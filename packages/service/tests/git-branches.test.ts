import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { prepareBranch, applyBranch } from '@kona/service/git/branches'
import { gitRepository } from '@kona/service/git/history'
import { Store } from '@kona/service/store'
import { Manager } from '@kona/service/manager'
function fixture() {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'kona-branches-'))), cwd = join(home, 'repo'), hooks = join(home, 'hooks'); mkdirSync(cwd); mkdirSync(hooks)
  const git = (args: string[], directory = cwd) => execFileSync('git', ['--literal-pathspecs', '-c', `core.hooksPath=${hooks}`, '-c', 'user.name=Kona Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd: directory, stdio: 'pipe', encoding: 'utf8', env: { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null' } })
  git(['init', '-qb', 'main']); git(['config', 'core.hooksPath', hooks]); writeFileSync(join(cwd, 'main.txt'), 'main\n'); git(['add', '.']); git(['commit', '-qm', 'main'])
  const base = git(['rev-parse', 'HEAD']).trim()
  git(['checkout', '-qb', 'feature']); writeFileSync(join(cwd, 'main.txt'), 'feature\n'); writeFileSync(join(cwd, 'feature.txt'), 'feature file\n'); git(['add', '.']); git(['commit', '-qm', 'feature'])
  const target = git(['rev-parse', 'HEAD']).trim(); git(['checkout', '-q', 'main'])
  return { home, cwd, hooks, git, base, target, clean: () => rmSync(home, { recursive: true, force: true }) }
}
async function switchPlan(cwd: string, ref = 'refs/heads/feature') { return prepareBranch(cwd, { kind: 'switch', ref }, (await gitRepository(cwd)).revision) }
async function until(check: () => boolean) { for (let i = 0; i < 250; i++) { if (check()) return; await new Promise(resolve => setTimeout(resolve, 20)) }; assert.fail('branch test timed out') }

test('branch create pins selected commit without moving HEAD or altering partial staging; clean switch applies reviewed files', async () => {
  const f = fixture()
  try {
    writeFileSync(join(f.cwd, 'main.txt'), 'staged\n'); f.git(['add', 'main.txt']); writeFileSync(join(f.cwd, 'main.txt'), 'unstaged\n')
    const index = readFileSync(join(f.cwd, '.git/index')), before = f.git(['status', '--porcelain=v1', '-z']), repo = await gitRepository(f.cwd)
    const plan = await prepareBranch(f.cwd, { kind: 'create', name: 'topic/中文', startPoint: f.base }, repo.revision)
    const result = await applyBranch(f.cwd, plan); assert.equal(result.kind, 'create'); assert.equal(f.git(['rev-parse', 'topic/中文']).trim(), f.base)
    assert.equal(f.git(['symbolic-ref', 'HEAD']).trim(), 'refs/heads/main'); assert(index.equals(readFileSync(join(f.cwd, '.git/index')))); assert.equal(f.git(['status', '--porcelain=v1', '-z']), before)
    f.git(['restore', '--staged', '--worktree', 'main.txt'])
    const change = await switchPlan(f.cwd); assert(change.files.some(file => file.path === 'feature.txt' && file.status === 'A'))
    await applyBranch(f.cwd, change); assert.equal(f.git(['symbolic-ref', 'HEAD']).trim(), 'refs/heads/feature'); assert.equal(readFileSync(join(f.cwd, 'main.txt'), 'utf8'), 'feature\n')
    assert.equal(f.git(['status', '--porcelain=v1']), ''); assert(!existsSync(join(f.cwd, '.git/kona-branch.lock')))
  } finally { f.clean() }
})
test('invalid names, duplicates, remote checkout and occupied worktrees are rejected without changes', async () => {
  const f = fixture()
  try {
    const repo = await gitRepository(f.cwd)
    for (const name of ['main', 'MAIN', 'feature/child', '-force', '@{-1}', 'a b', '../outside', 'foo.lock', 'refs/heads/nested', 'HEAD']) await assert.rejects(() => prepareBranch(f.cwd, { kind: 'create', name, startPoint: f.base }, repo.revision))
    await assert.rejects(() => switchPlan(f.cwd, 'refs/remotes/origin/main'), /只能切换/)
    await assert.rejects(() => switchPlan(f.cwd, 'refs/heads/main'), /已经在/)
    const other = join(f.home, 'other'); f.git(['worktree', 'add', other, 'feature'])
    await assert.rejects(() => switchPlan(f.cwd), /其他工作副本/)
    assert.equal(f.git(['rev-parse', 'HEAD']).trim(), f.base); assert.equal(f.git(['status', '--porcelain=v1']), '')
    // Creation from a remote commit remains an explicitly local, non-tracking ref.
    f.git(['update-ref', 'refs/remotes/origin/feature', f.target])
    const plan = await prepareBranch(f.cwd, { kind: 'create', name: 'local-copy', startPoint: f.target }, (await gitRepository(f.cwd)).revision)
    await applyBranch(f.cwd, plan); assert.equal(f.git(['rev-parse', 'local-copy']).trim(), f.target)
    assert.throws(() => f.git(['config', '--get', 'branch.local-copy.remote']))
  } finally { f.clean() }
})
test('dirty, ignored, stale and locked states preserve user work; no automatic stash or forced checkout', async () => {
  const f = fixture()
  try {
    writeFileSync(join(f.cwd, 'untracked.txt'), 'keep'); await assert.rejects(() => switchPlan(f.cwd), /未提交改动/); rmSync(join(f.cwd, 'untracked.txt'))
    writeFileSync(join(f.cwd, 'main.txt'), 'keep'); await assert.rejects(() => switchPlan(f.cwd), /未提交改动/); f.git(['restore', 'main.txt'])
    const plan = await switchPlan(f.cwd); writeFileSync(join(f.cwd, 'main.txt'), 'later\n'); await assert.rejects(() => applyBranch(f.cwd, plan), /已变化/); assert.equal(readFileSync(join(f.cwd, 'main.txt'), 'utf8'), 'later\n'); f.git(['restore', 'main.txt'])
    let next = await switchPlan(f.cwd); f.git(['branch', 'external']); await assert.rejects(() => applyBranch(f.cwd, next), /已变化/)
    next = await switchPlan(f.cwd); writeFileSync(join(f.cwd, '.git/index.lock'), 'foreign'); await assert.rejects(() => applyBranch(f.cwd, next), /锁定/); assert.equal(readFileSync(join(f.cwd, '.git/index.lock'), 'utf8'), 'foreign'); rmSync(join(f.cwd, '.git/index.lock'))
    next = await switchPlan(f.cwd); writeFileSync(join(f.cwd, '.git/kona-branch.lock'), 'foreign'); await assert.rejects(() => applyBranch(f.cwd, next), /检查锁/); assert.equal(readFileSync(join(f.cwd, '.git/kona-branch.lock'), 'utf8'), 'foreign'); rmSync(join(f.cwd, '.git/kona-branch.lock'))
    writeFileSync(join(f.cwd, '.git/info/exclude'), 'feature.txt\n'); writeFileSync(join(f.cwd, 'feature.txt'), 'ignored private data\n')
    next = await switchPlan(f.cwd); await assert.rejects(() => applyBranch(f.cwd, next), /overwritten|覆盖/)
    assert.equal(readFileSync(join(f.cwd, 'feature.txt'), 'utf8'), 'ignored private data\n'); assert.equal(f.git(['symbolic-ref', 'HEAD']).trim(), 'refs/heads/main')
    assert.equal(f.git(['stash', 'list']), '')
    await assert.rejects(() => applyBranch(f.cwd, { ...next, expiresAt: 1 }), /过期/)
  } finally { f.clean() }
})
test('sparse/assume-unchanged/submodule/sequence boundaries and disappearing current directory are explicit', async () => {
  const f = fixture()
  try {
    f.git(['update-index', '--assume-unchanged', 'main.txt']); await assert.rejects(() => switchPlan(f.cwd), /标记/); f.git(['update-index', '--no-assume-unchanged', 'main.txt'])
    f.git(['update-index', '--skip-worktree', 'main.txt']); await assert.rejects(() => switchPlan(f.cwd), /标记/); f.git(['update-index', '--no-skip-worktree', 'main.txt'])
    f.git(['config', 'core.sparseCheckout', 'true']); await assert.rejects(() => switchPlan(f.cwd), /稀疏/); f.git(['config', '--unset', 'core.sparseCheckout'])
    writeFileSync(join(f.cwd, '.git/MERGE_HEAD'), f.target); await assert.rejects(() => switchPlan(f.cwd), /合并/); rmSync(join(f.cwd, '.git/MERGE_HEAD'))
    f.git(['checkout', '-q', 'feature']); f.git(['update-index', '--add', '--cacheinfo', `160000,${f.base},sub`]); f.git(['commit', '-qm', 'submodule']); f.git(['checkout', '-q', 'main'])
    await assert.rejects(() => switchPlan(f.cwd), /子模块/)
    f.git(['branch', '-f', 'feature', f.target]); mkdirSync(join(f.cwd, 'nested')); writeFileSync(join(f.cwd, 'nested/file'), 'nested'); f.git(['add', '.']); f.git(['commit', '-qm', 'nested'])
    await assert.rejects(() => switchPlan(join(f.cwd, 'nested')), /子目录/)
  } finally { f.clean() }
})
test('worktree switching is isolated and failing post-checkout hook reports completed switch instead of replay', async () => {
  const f = fixture()
  try {
    const other = join(f.home, 'other'); f.git(['worktree', 'add', '-b', 'isolated', other])
    writeFileSync(join(f.hooks, 'post-checkout'), '#!/bin/sh\necho POST_CHECKOUT_FAILED >&2\nexit 1\n'); chmodSync(join(f.hooks, 'post-checkout'), 0o755)
    const result = await applyBranch(other, await switchPlan(other))
    assert.equal(result.kind, 'switch'); assert.match(result.message, /未正常结束/); assert.equal(f.git(['rev-parse', 'HEAD'], other).trim(), f.target)
    assert.equal(f.git(['rev-parse', 'HEAD']).trim(), f.base); assert.equal(readFileSync(join(f.cwd, 'main.txt'), 'utf8'), 'main\n')
  } finally { f.clean() }
})
test('Manager plans are session-bound/single-use, reserve admission, invalidate task review and preserve native identity/baseline', async () => {
  const f = fixture(), store = new Store(join(f.home, 'data')), manager = new Manager(store, () => {}), command = join(f.home, 'claude')
  copyFileSync(new URL('../../../tests/fixtures/claude-agent.mjs', import.meta.url), command); chmodSync(command, 0o755)
  writeFileSync(command, readFileSync(command, 'utf8').replace("let waiting = false", `writeFileSync(${JSON.stringify(join(f.home, 'driver.pid'))}, String(process.pid));\nlet waiting = false`))
  try {
    await manager.configureAgent('claude', command); const project = await manager.addProject(f.cwd)
    const task = await manager.createTask({ projectId: project.id, agentId: 'claude', title: 'switch', goal: 'verify', plan: '', historyMode: 'local' }), id = task.currentSessionId
    const other = await manager.createSession({ projectId: project.id, agentId: 'claude', historyMode: 'local' })
    manager.send(id, 'complete fixture task'); await until(() => store.session(id).state === 'awaiting')
    const request = store.items(id).find(item => item.state === 'pending')!
    manager.answer({ sessionId: id, requestId: request.requestId!, allowed: false }); await until(() => store.session(id).state === 'idle')
    const driverPid = Number(readFileSync(join(f.home, 'driver.pid'), 'utf8')); assert(driverPid > 0)
    process.kill(driverPid, 0)
    await manager.transitionTask(task.id, store.tasks.get(task.id).revision, 'review')
    const plan = await manager.prepareGitBranch(id, { kind: 'switch', ref: 'refs/heads/feature' }, (await manager.gitRepository(id)).revision)
    await assert.rejects(() => manager.applyGitBranch(other.id, plan.id), /失效/)
    const pending = manager.applyGitBranch(id, plan.id); assert(manager.activeCount() > 0); assert.throws(() => manager.send(other.id, 'race'), /Git 操作/); await pending
    await assert.rejects(() => manager.applyGitBranch(id, plan.id), /失效/)
    assert.equal(store.tasks.get(task.id).status, 'in_progress'); assert.equal(store.tasks.detail(task.id).events.at(-1)?.kind, 'branch_switched')
    assert.equal(store.session(id).nativeId, 'fixture-native'); assert.equal(store.session(id).baseCommit, f.base)
    assert.throws(() => process.kill(driverPid, 0), /ESRCH/)
    manager.send(other.id, 'approval'); await until(() => store.session(other.id).state === 'awaiting')
    await assert.rejects(async () => manager.prepareGitBranch(id, { kind: 'switch', ref: 'refs/heads/main' }, (await manager.gitRepository(id)).revision), /Agent 任务运行/)
    await manager.stop(other.id); await until(() => store.session(other.id).state === 'idle')
    const terminal = await manager.openTerminal(id, crypto.randomUUID(), 80, 24)
    // Global terminals no longer exclude Git writes: the plan is prepared against the live revision.
    assert.ok((await manager.prepareGitBranch(id, { kind: 'switch', ref: 'refs/heads/main' }, (await manager.gitRepository(id)).revision)).id)
    await manager.closeTerminal(id, terminal.id)
  } finally { await manager.close(); f.clean() }
})
