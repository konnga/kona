import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'
import { applyBranch, prepareBranch } from '@kona/service/git/branches'
import { gitRepository } from '@kona/service/git/history'
import { Store } from '@kona/service/store'
import { Manager } from '@kona/service/manager'
function fixture() {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'kona-delete-'))), cwd = join(home, 'repo'), hooks = join(home, 'hooks'); mkdirSync(cwd); mkdirSync(hooks)
  const git = (args: string[], directory = cwd) => execFileSync('git', ['--literal-pathspecs', '-c', 'user.name=Kona Delete Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd: directory, stdio: 'pipe', encoding: 'utf8', env: { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null' } })
  git(['init', '-qb', 'main']); git(['config', 'core.hooksPath', hooks]); writeFileSync(join(cwd, 'file.txt'), 'base\n'); git(['add', '.']); git(['commit', '-qm', 'base']); const base = git(['rev-parse', 'HEAD']).trim()
  git(['checkout', '-qb', 'feature']); writeFileSync(join(cwd, 'file.txt'), 'feature\n'); git(['add', '.']); git(['commit', '-qm', 'feature work']); const tip = git(['rev-parse', 'HEAD']).trim(); git(['checkout', '-q', 'main'])
  return { home, cwd, hooks, git, base, tip, clean: () => rmSync(home, { recursive: true, force: true }) }
}
async function prepare(cwd: string, ref = 'refs/heads/feature') { return prepareBranch(cwd, { kind: 'delete', ref }, (await gitRepository(cwd)).revision) }
async function until(check: () => boolean) { for (let i = 0; i < 250; i++) { if (check()) return; await new Promise(resolve => setTimeout(resolve, 20)) }; assert.fail('delete test timed out') }
test('merged local deletion removes branch config/reflog while preserving index, working files, HEAD and remote references', async () => {
  const f = fixture()
  try {
    f.git(['merge', '--ff-only', 'feature']); f.git(['remote', 'add', 'origin', 'https://example.invalid/no-network']); f.git(['update-ref', 'refs/remotes/origin/feature', f.tip]); f.git(['branch', '--set-upstream-to=origin/feature', 'feature'])
    writeFileSync(join(f.cwd, 'file.txt'), 'staged\n'); f.git(['add', '.']); writeFileSync(join(f.cwd, 'file.txt'), 'working\n'); writeFileSync(join(f.cwd, 'untracked'), 'keep')
    const index = readFileSync(join(f.cwd, '.git/index')), status = f.git(['status', '--porcelain=v1', '-z']), plan = await prepare(f.cwd)
    assert.equal(plan.deletion?.blocked, null); assert.equal(plan.deletion?.unmergedCount, 0); assert.equal(plan.deletion?.upstreamUnmergedCount, 0)
    assert.equal(f.git(['rev-parse', 'feature']).trim(), f.tip)
    const result = await applyBranch(f.cwd, plan); assert.equal(result.kind, 'delete'); assert.match(result.message, /已删除/)
    assert.throws(() => f.git(['rev-parse', '--verify', 'refs/heads/feature'])); assert.throws(() => f.git(['config', '--get', 'branch.feature.remote']))
    assert(!existsSync(join(f.cwd, '.git/logs/refs/heads/feature'))); assert.equal(f.git(['rev-parse', 'refs/remotes/origin/feature']).trim(), f.tip)
    assert.equal(f.git(['symbolic-ref', 'HEAD']).trim(), 'refs/heads/main'); assert.equal(f.git(['rev-parse', 'HEAD']).trim(), f.tip); assert(index.equals(readFileSync(join(f.cwd, '.git/index')))); assert.equal(f.git(['status', '--porcelain=v1', '-z']), status); assert.equal(readFileSync(join(f.cwd, 'file.txt'), 'utf8'), 'working\n')
  } finally { f.clean() }
})
test('unmerged commits are reviewable and blocked even if already merged upstream; upstream missing or behind also blocks', async () => {
  const f = fixture()
  try {
    f.git(['remote', 'add', 'origin', 'https://example.invalid/no-network']); f.git(['update-ref', 'refs/remotes/origin/feature', f.tip]); f.git(['branch', '--set-upstream-to=origin/feature', 'feature'])
    let plan = await prepare(f.cwd); assert.equal(plan.deletion?.unmergedCount, 1); assert.deepEqual(plan.deletion?.commits, [{ oid: f.tip, subject: 'feature work' }]); assert.equal(plan.deletion?.upstreamUnmergedCount, 0)
    await assert.rejects(() => applyBranch(f.cwd, plan), /尚未合入当前分支/); assert.equal(f.git(['rev-parse', 'feature']).trim(), f.tip)
    f.git(['merge', '--ff-only', 'feature']); f.git(['update-ref', 'refs/remotes/origin/feature', f.base]); plan = await prepare(f.cwd)
    assert.equal(plan.deletion?.unmergedCount, 0); assert.equal(plan.deletion?.upstreamUnmergedCount, 1); await assert.rejects(() => applyBranch(f.cwd, plan), /本机上游/)
    f.git(['update-ref', '-d', 'refs/remotes/origin/feature']); plan = await prepare(f.cwd); assert.match(plan.deletion!.blocked!, /上游引用不存在/); await assert.rejects(() => applyBranch(f.cwd, plan), /上游引用不存在/)
    f.git(['branch', '--unset-upstream', 'feature']); plan = await prepare(f.cwd); assert.equal(plan.deletion?.blocked, null); await applyBranch(f.cwd, plan)
  } finally { f.clean() }
})
test('current, occupied, remote, detached HEAD and shallow deletion are rejected; unmerged list is bounded', async () => {
  const f = fixture()
  try {
    await assert.rejects(() => prepare(f.cwd, 'refs/heads/main'), /当前分支/); await assert.rejects(() => prepare(f.cwd, 'refs/remotes/origin/main'), /本地分支/)
    const other = join(f.home, 'other'); f.git(['worktree', 'add', other, 'feature']); await assert.rejects(() => prepare(f.cwd), /其他工作副本/); f.git(['worktree', 'remove', other])
    f.git(['checkout', '--detach', '-q']); await assert.rejects(() => prepare(f.cwd), /先切换/); f.git(['checkout', '-q', 'main'])
    const shallow = join(f.home, 'shallow'); f.git(['clone', '--depth=1', pathToFileURL(f.cwd).href, shallow]); f.git(['branch', 'duplicate'], shallow); await assert.rejects(() => prepare(shallow, 'refs/heads/duplicate'), /浅克隆/)
    f.git(['checkout', '-q', 'feature']); for (let i = 0; i < 21; i++) f.git(['commit', '--allow-empty', '-qm', i === 20 ? 'x'.repeat(300) : `extra ${i}`]); f.git(['checkout', '-q', 'main'])
    const plan = await prepare(f.cwd); assert.equal(plan.deletion?.unmergedCount, 22); assert.equal(plan.deletion?.commits.length, 20); assert.equal(plan.deletion?.commits[0]?.subject, 'x'.repeat(200) + '…'); await assert.rejects(() => applyBranch(f.cwd, plan), /22 个提交/)
  } finally { f.clean() }
})
test('stale target, upstream, HEAD, worktree and working-file changes invalidate deletion; native locks and hooks refuse without forcing', async () => {
  const f = fixture()
  try {
    f.git(['merge', '--ff-only', 'feature']); let plan = await prepare(f.cwd)
    f.git(['branch', '-f', 'feature', f.base]); await assert.rejects(() => applyBranch(f.cwd, plan), /已变化/); assert.equal(f.git(['rev-parse', 'feature']).trim(), f.base)
    plan = await prepare(f.cwd); f.git(['commit', '--allow-empty', '-qm', 'new HEAD']); await assert.rejects(() => applyBranch(f.cwd, plan), /已变化/)
    plan = await prepare(f.cwd); writeFileSync(join(f.cwd, 'file.txt'), 'external'); await assert.rejects(() => applyBranch(f.cwd, plan), /已变化/); f.git(['restore', 'file.txt'])
    plan = await prepare(f.cwd); const other = join(f.home, 'other'); f.git(['worktree', 'add', other, 'feature']); await assert.rejects(() => applyBranch(f.cwd, plan), /已变化/); f.git(['worktree', 'remove', other])
    plan = await prepare(f.cwd); const lock = join(f.cwd, '.git/refs/heads/feature.lock'); writeFileSync(lock, 'external-lock'); await assert.rejects(() => applyBranch(f.cwd, plan), /lock|锁/); assert.equal(readFileSync(lock, 'utf8'), 'external-lock'); rmSync(lock)
    plan = await prepare(f.cwd); const hook = join(f.hooks, 'reference-transaction'); writeFileSync(hook, '#!/bin/sh\nif [ "$1" = prepared ]; then echo DELETE_REF_REJECTED >&2; exit 1; fi\n'); chmodSync(hook, 0o755)
    await assert.rejects(() => applyBranch(f.cwd, plan), /DELETE_REF_REJECTED|hook/); assert.equal(f.git(['rev-parse', 'feature']).trim(), f.base); rmSync(hook)
    f.git(['remote', 'add', 'origin', 'https://example.invalid/no-network']); f.git(['update-ref', 'refs/remotes/origin/feature', f.tip]); f.git(['branch', '--set-upstream-to=origin/feature', 'feature']); plan = await prepare(f.cwd)
    f.git(['update-ref', 'refs/remotes/origin/feature', f.base]); await assert.rejects(() => applyBranch(f.cwd, plan), /已变化/)
    plan = await prepare(f.cwd); await assert.rejects(() => applyBranch(f.cwd, { ...plan, expiresAt: 1 }), /过期/)
  } finally { f.clean() }
})
test('Manager delete plans are bound to one session and single use; metadata and task baseline survive', async () => {
  const f = fixture(), store = new Store(join(f.home, 'data')), manager = new Manager(store, () => {})
  try {
    const command = join(f.home, 'claude'); copyFileSync(new URL('../../../tests/fixtures/claude-agent.mjs', import.meta.url), command); chmodSync(command, 0o755); await manager.configureAgent('claude', command)
    f.git(['merge', '--ff-only', 'feature']); const project = await manager.addProject(f.cwd), task = await manager.createTask({ projectId: project.id, agentId: 'claude', title: 'delete', goal: 'verify', plan: '', historyMode: 'local' }), one = store.session(task.currentSessionId), two = await manager.createSession({ projectId: project.id, agentId: 'claude', historyMode: 'local' })
    manager.send(one.id, 'complete fixture task'); await until(() => store.session(one.id).state === 'awaiting'); const request = store.items(one.id).find(item => item.state === 'pending')!
    manager.answer({ sessionId: one.id, requestId: request.requestId!, allowed: false }); await until(() => store.session(one.id).state === 'idle')
    await manager.transitionTask(task.id, store.tasks.get(task.id).revision, 'review'); const originalTask = store.tasks.get(task.id), original = store.session(one.id)
    const plan = await manager.prepareGitBranch(one.id, { kind: 'delete', ref: 'refs/heads/feature' }, (await manager.gitRepository(one.id)).revision)
    await assert.rejects(() => manager.applyGitBranch(two.id, plan.id), /失效/)
    const pending = manager.applyGitBranch(one.id, plan.id); assert(manager.activeCount() > 0); assert.throws(() => manager.send(two.id, 'race'), /Git 操作/); await pending
    await assert.rejects(() => manager.applyGitBranch(one.id, plan.id), /失效/)
    assert.equal(store.session(one.id).baseCommit, original.baseCommit); assert.equal(store.session(one.id).nativeId, original.nativeId); assert.equal(store.session(one.id).cwd, original.cwd)
    assert.equal(original.nativeId, 'fixture-native'); assert.equal(store.tasks.get(task.id).status, 'review'); assert.equal(store.tasks.get(task.id).revision, originalTask.revision)
  } finally { await manager.close(); f.clean() }
})
test('native deletion refuses a branch undergoing real rebase in a detached linked worktree', async () => {
  const f = fixture()
  try {
    f.git(['merge', '--ff-only', 'feature']); f.git(['checkout', '-qb', 'divergent', f.base]); writeFileSync(join(f.cwd, 'file.txt'), 'conflicting change\n'); f.git(['add', '.']); f.git(['commit', '-qm', 'divergent']); f.git(['checkout', '-q', 'main'])
    const other = join(f.home, 'rebasing'); f.git(['worktree', 'add', other, 'feature']); assert.throws(() => f.git(['rebase', 'divergent'], other), /CONFLICT|conflict|could not apply/)
    assert.throws(() => f.git(['symbolic-ref', '-q', 'HEAD'], other)); const plan = await prepare(f.cwd); assert.equal(plan.deletion?.blocked, null)
    await assert.rejects(() => applyBranch(f.cwd, plan), /rebased|rebase|checked out|used by worktree/); assert.equal(f.git(['rev-parse', 'feature']).trim(), f.tip)
    f.git(['rebase', '--abort'], other)
  } finally { f.clean() }
})
