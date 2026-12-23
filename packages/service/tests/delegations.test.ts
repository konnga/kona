import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { DatabaseSync } from 'node:sqlite'
import { Store } from '@kona/service/store'
import { Manager } from '@kona/service/manager'
import type { DelegateInput } from '@kona/shared/delegations'
import type { Task } from '@kona/shared/tasks'
import { taskPrompt } from '@kona/shared/tasks'

async function fixture() {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'kona-delegate-'))), cwd = join(home, 'project'), data = join(home, 'data'); mkdirSync(cwd)
  const git = (args: string[], directory = cwd) => execFileSync('git', ['-c', 'core.hooksPath=/dev/null', '-c', 'user.name=Kona Delegate', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd: directory, encoding: 'utf8', stdio: 'pipe', env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' } })
  git(['init', '-qb', 'main']); writeFileSync(join(cwd, 'base.txt'), 'base\n'); git(['add', '.']); git(['commit', '-qm', 'base']); const base = git(['rev-parse', 'HEAD']).trim()
  const cli = join(home, 'claude'); copyFileSync(new URL('../../../tests/fixtures/claude-agent.mjs', import.meta.url), cli); chmodSync(cli, 0o755)
  let store = new Store(data), manager = new Manager(store, () => {}); await manager.configureAgent('claude', cli); const project = await manager.addProject(cwd), parent = await manager.createTask({ projectId: project.id, agentId: 'claude', title: 'Parent', goal: 'deliver', plan: '', historyMode: 'local' })
  const input: DelegateInput = { title: 'Child', goal: 'write approved.txt', plan: 'verify result', agentId: 'claude', model: '', historyMode: 'local' }
  const prepare = (title = 'Child', task = parent) => manager.prepareDelegation(task.id, store.tasks.get(task.id).revision, { ...input, title })
  const create = async (title = 'Child', task = parent) => { const plan = await prepare(title, task); return manager.applyDelegation(task.id, plan.id) }
  const accept = async (task: Task) => { let current = store.tasks.get(task.id); current = await manager.transitionTask(task.id, current.revision, 'review'); return manager.transitionTask(task.id, current.revision, 'accept') }
  const complete = (task: Task) => { const run = store.startRun(task.currentSessionId, 'test-only completed run'); store.endRun(run, 'completed'); store.state(task.currentSessionId, 'idle') }
  return { home, cwd, data, base, git, cli, parent, input, get store() { return store }, get manager() { return manager }, prepare, create, accept, complete,
    restart: async () => { await manager.close(); store = new Store(data); manager = new Manager(store, () => {}); await manager.configureAgent('claude', cli) },
    clean: async () => { await manager.close(); rmSync(home, { recursive: true, force: true }) } }
}
async function until(check: () => boolean) { const until = Date.now() + 10000; while (!check()) { if (Date.now() > until) throw new Error('fixture timed out'); await new Promise(resolve => setTimeout(resolve, 20)) } }
async function run(f: Awaited<ReturnType<typeof fixture>>, task: Task) {
  f.manager.send(task.currentSessionId, taskPrompt(task)); await until(() => f.store.session(task.currentSessionId).state === 'awaiting')
  const item = f.manager.detail(task.currentSessionId).items.find(item => item.state === 'pending')!
  f.manager.answer({ sessionId: task.currentSessionId, requestId: item.requestId!, allowed: true }); await until(() => f.store.session(task.currentSessionId).state === 'idle')
}

test('delegation preview/cancel never creates or starts; explicit confirmation pins parent worktree commit, excludes dirty state and preserves parent native identity', async () => {
  const f = await fixture()
  try {
    f.store.nativeId(f.parent.currentSessionId, 'parent-native'); writeFileSync(join(f.cwd, 'base.txt'), 'staged'); f.git(['add', '.']); writeFileSync(join(f.cwd, 'base.txt'), 'unstaged'); const index = readFileSync(join(f.cwd, '.git/index')), refs = f.git(['show-ref'])
    let plan = await f.prepare(); assert.equal(plan.baseCommit, f.base); assert.equal(plan.excludedFiles, 1); assert(!existsSync(plan.destination)); assert.equal(f.store.tasks.list().length, 1); f.manager.discardDelegation(f.parent.id, plan.id); await assert.rejects(() => f.manager.applyDelegation(f.parent.id, plan.id), /失效/)
    plan = await f.prepare(); const child = await f.manager.applyDelegation(f.parent.id, plan.id), session = f.store.session(child.currentSessionId)
    assert.equal(child.status, 'todo'); assert.equal(child.latestRun, null); assert.equal(session.cwd, plan.destination); assert.equal(session.baseCommit, f.base); assert.equal(session.worktree, true); assert.equal(readFileSync(join(session.cwd, 'base.txt'), 'utf8'), 'base\n'); assert.equal(f.git(['symbolic-ref', 'HEAD'], session.cwd).trim(), 'refs/heads/' + plan.branch)
    assert.equal(f.manager.task(child.id).delegation.parent?.id, f.parent.id); assert.equal(f.manager.task(f.parent.id).delegation.children.length, 1); assert.equal(f.store.session(f.parent.currentSessionId).nativeId, 'parent-native'); assert.deepEqual(readFileSync(join(f.cwd, '.git/index')), index); assert.equal(readFileSync(join(f.cwd, 'base.txt'), 'utf8'), 'unstaged'); assert(f.git(['show-ref']).includes(refs.trim()))
    await assert.rejects(() => f.manager.applyDelegation(f.parent.id, plan.id), /失效/); await assert.rejects(() => f.prepare('grandchild', child), /一层/)
  } finally { await f.clean() }
})

test('delegations start from the actual parent isolated cwd, not project default HEAD, and disable checkout hooks during provisioning', async () => {
  const f = await fixture()
  try {
    const parent = await f.manager.createTask({ projectId: f.parent.projectId, agentId: 'claude', title: 'Isolated parent', goal: 'goal', plan: '', isolated: true, historyMode: 'local' }), cwd = f.store.session(parent.currentSessionId).cwd
    writeFileSync(join(cwd, 'parent.txt'), 'parent commit'); f.git(['add', '.'], cwd); f.git(['commit', '-qm', 'parent'], cwd); const head = f.git(['rev-parse', 'HEAD'], cwd).trim(), marker = join(f.home, 'hook-called'), hook = join(f.cwd, '.git/hooks/post-checkout'); writeFileSync(hook, '#!/bin/sh\ntouch "' + marker + '"\n'); chmodSync(hook, 0o755)
    const plan = await f.prepare('Own starting point', parent), child = await f.manager.applyDelegation(parent.id, plan.id); assert.equal(plan.baseCommit, head); assert.notEqual(head, f.base); assert.equal(readFileSync(join(f.store.session(child.currentSessionId).cwd, 'parent.txt'), 'utf8'), 'parent commit'); assert(!existsSync(marker)); assert(!existsSync(join(f.cwd, 'parent.txt')))
  } finally { await f.clean() }
})

test('file/config/HEAD/task changes, expiry, foreign locks and unready agents refuse stale creation without losing existing files', async () => {
  const f = await fixture()
  try {
    for (const mutate of [() => writeFileSync(join(f.cwd, 'untracked.txt'), 'new'), () => f.git(['config', 'user.name', 'Changed']), () => f.git(['commit', '--allow-empty', '-qm', 'moved']), () => f.store.tasks.edit(f.parent.id, f.store.tasks.get(f.parent.id).revision, { title: 'Changed', goal: 'goal', plan: '' })]) {
      const plan = await f.prepare(); mutate(); await assert.rejects(() => f.manager.applyDelegation(f.parent.id, plan.id), /变化/); assert(!existsSync(plan.destination))
    }
    let plan = await f.prepare(); plan.expiresAt = 0; await assert.rejects(() => f.manager.applyDelegation(f.parent.id, plan.id), /过期/)
    plan = await f.prepare(); const lock = join(f.cwd, '.git/kona-delegation.lock'); writeFileSync(lock, 'foreign'); await assert.rejects(() => f.manager.applyDelegation(f.parent.id, plan.id), /锁/); assert.equal(readFileSync(lock, 'utf8'), 'foreign'); rmSync(lock)
    await assert.rejects(async () => f.manager.prepareDelegation(f.parent.id, f.store.tasks.get(f.parent.id).revision, { ...f.input, agentId: 'chatgpt' }), /尚未就绪/)
    assert.equal(f.store.tasks.list().length, 1)
  } finally { await f.clean() }
})

test('two protocol-fixture children run concurrently in separate real worktrees, retain separate approvals, return accepted results and persist across restart', async () => {
  const f = await fixture()
  try {
    const a = await f.create('A'), b = await f.create('B'), aId = a.currentSessionId, bId = b.currentSessionId
    f.manager.send(aId, taskPrompt(a)); f.manager.send(bId, taskPrompt(b)); await until(() => [aId, bId].every(id => f.store.session(id).state === 'awaiting'))
    const aApproval = f.manager.detail(aId).items.find(item => item.state === 'pending')!, bApproval = f.manager.detail(bId).items.find(item => item.state === 'pending')!
    f.manager.answer({ sessionId: aId, requestId: aApproval.requestId!, allowed: true }); await until(() => f.store.session(aId).state === 'idle'); assert.equal(f.store.session(bId).state, 'awaiting'); assert(!existsSync(join(f.store.session(bId).cwd, 'approved.txt')))
    f.manager.answer({ sessionId: bId, requestId: bApproval.requestId!, allowed: true }); await until(() => f.store.session(bId).state === 'idle')
    for (const child of [a, b]) { const current = await f.accept(child), plan = await f.manager.prepareTaskResult(child.id, current.revision, `${child.title}: verified approved.txt`); assert.equal(plan.result.files[0]?.path, 'approved.txt'); assert.equal(plan.result.committedCount, 0); await f.manager.applyTaskResult(child.id, plan.id); await assert.rejects(() => f.manager.applyTaskResult(child.id, plan.id), /失效/) }
    const detail = f.manager.task(f.parent.id); assert.equal(detail.delegation.children.filter(c => c.result).length, 2); assert(!existsSync(join(f.cwd, 'approved.txt'))); const feedback = await f.manager.taskResultFeedback(f.parent.id, a.id); assert.equal(feedback.sessionId, f.parent.currentSessionId); assert.match(feedback.text, /A: verified/); assert.equal(f.store.tasks.get(f.parent.id).latestRun, null)
    await f.restart(); assert.equal(f.manager.task(f.parent.id).delegation.children.length, 2); assert.equal(f.manager.task(a.id).delegation.parent?.id, f.parent.id); assert.match((await f.manager.taskResultFeedback(f.parent.id, a.id)).text, /verified/); assert.equal(f.store.session(aId).nativeId, 'fixture-native')
  } finally { await f.clean() }
})

test('failed/stopped/unaccepted children cannot return; stale result snapshots cannot be published or included in parent acceptance', async () => {
  const f = await fixture()
  try {
    const child = await f.create(), cwd = f.store.session(child.currentSessionId).cwd
    await assert.rejects(() => f.manager.prepareTaskResult(child.id, child.revision, 'not completed'), /先完成/)
    f.manager.send(child.currentSessionId, 'fixture'); await until(() => f.store.session(child.currentSessionId).state === 'awaiting'); await f.manager.stop(child.currentSessionId); await until(() => f.store.session(child.currentSessionId).state === 'idle'); await assert.rejects(() => f.manager.prepareTaskResult(child.id, f.store.tasks.get(child.id).revision, 'stopped'), /先完成/)
    await run(f, child); const accepted = await f.accept(child); let plan = await f.manager.prepareTaskResult(child.id, accepted.revision, 'summary'); writeFileSync(join(cwd, 'approved.txt'), 'external'); await assert.rejects(() => f.manager.applyTaskResult(child.id, plan.id), /变化/)
    f.complete(f.parent); await assert.rejects(() => f.manager.transitionTask(f.parent.id, f.store.tasks.get(f.parent.id).revision, 'review'), /尚未验收/)
    let reopened = await f.manager.transitionTask(child.id, f.store.tasks.get(child.id).revision, 'reopen'); await f.accept(reopened); plan = await f.manager.prepareTaskResult(child.id, f.store.tasks.get(child.id).revision, 'updated summary'); await f.manager.applyTaskResult(child.id, plan.id)
    await f.accept(f.parent); assert.equal(f.store.tasks.get(f.parent.id).status, 'accepted')
    reopened = await f.manager.transitionTask(child.id, f.store.tasks.get(child.id).revision, 'reopen'); assert.equal(f.store.tasks.get(f.parent.id).status, 'in_progress'); assert(f.manager.task(f.parent.id).delegation.children[0]?.stale); await assert.rejects(() => f.manager.taskResultFeedback(f.parent.id, child.id), /变化|先完成/)
    assert.equal(f.store.tasks.get(child.id).status, reopened.status)
  } finally { await f.clean() }
})

test('external changes after return reject result reuse and parent acceptance; parent revision, cancellation and result ownership are checked', async () => {
  const f = await fixture()
  try {
    const child = await f.create(), other = await f.create('Other'); await run(f, child); await f.accept(child)
    let plan = await f.manager.prepareTaskResult(child.id, f.store.tasks.get(child.id).revision, 'summary'); f.manager.discardTaskResult(child.id, plan.id); await assert.rejects(() => f.manager.applyTaskResult(child.id, plan.id), /失效/)
    plan = await f.manager.prepareTaskResult(child.id, f.store.tasks.get(child.id).revision, 'summary'); await assert.rejects(() => f.manager.applyTaskResult(other.id, plan.id), /失效/); f.store.tasks.edit(f.parent.id, f.store.tasks.get(f.parent.id).revision, { title: 'Parent changed', goal: 'goal', plan: '' }); await assert.rejects(() => f.manager.applyTaskResult(child.id, plan.id), /变化/)
    plan = await f.manager.prepareTaskResult(child.id, f.store.tasks.get(child.id).revision, 'summary'); await f.manager.applyTaskResult(child.id, plan.id); writeFileSync(join(f.store.session(child.currentSessionId).cwd, 'approved.txt'), 'changed'); await assert.rejects(() => f.manager.taskResultFeedback(f.parent.id, child.id), /重新验收/)
    await assert.rejects(() => f.manager.taskResultFeedback(other.id, child.id), /不属于/)
  } finally { await f.clean() }
})

test('failed database publication retains created worktree for recovery, without auto-running or deleting user work', async () => {
  const f = await fixture()
  try {
    const plan = await f.prepare(), original = f.store.createTask.bind(f.store); f.store.createTask = () => { throw new Error('synthetic database failure') }
    await assert.rejects(() => f.manager.applyDelegation(f.parent.id, plan.id), /保留的工作目录/); f.store.createTask = original
    assert(existsSync(plan.destination)); assert.equal(readFileSync(join(plan.destination, 'base.txt'), 'utf8'), 'base\n'); assert.equal(f.store.tasks.list().length, 1); assert.equal(f.git(['rev-parse', 'HEAD']).trim(), f.base); await assert.rejects(() => f.manager.applyDelegation(f.parent.id, plan.id), /失效/)
  } finally { await f.clean() }
})

test('schema v7 migration preserves PR metadata, task/native identity and adds empty delegation state', async () => {
  const f = await fixture()
  try {
    f.store.pullRequests.link(f.parent.id, f.store.tasks.get(f.parent.id).revision, f.parent.currentSessionId, { repo: 'test/repo', number: 1, url: 'https://github.com/test/repo/pull/1', title: 'Preserved PR', state: 'open', draft: true, baseRepo: 'test/repo', headRepo: 'test/repo', baseBranch: 'main', headBranch: 'feature', baseOid: f.base, headOid: f.base, checkedAt: Date.now() })
    f.store.nativeId(f.parent.currentSessionId, 'kept-native'); await f.manager.close(); const db = new DatabaseSync(join(f.data, 'kona.sqlite')); db.exec('DROP TRIGGER delegated_task_changed; DROP TABLE task_results; DROP TABLE task_delegations; PRAGMA user_version=7'); db.close()
    const migrated = new Store(f.data); try { assert.equal(migrated.tasks.get(f.parent.id).title, f.parent.title); assert.equal(migrated.session(f.parent.currentSessionId).nativeId, 'kept-native'); assert.deepEqual(migrated.delegations.detail(f.parent.id), { parent: null, children: [], result: null }); assert.equal(migrated.pullRequests.list(f.parent.id)[0]?.title, 'Preserved PR') } finally { migrated.close() }
  } finally { rmSync(f.home, { recursive: true, force: true }) }
})

test('returned results include committed and uncommitted files, recheck external edits before parent acceptance and enforce the child limit', async () => {
  const f = await fixture()
  try {
    const child = await f.create(), cwd = f.store.session(child.currentSessionId).cwd
    writeFileSync(join(cwd, 'committed.txt'), 'committed'); f.git(['add', '.'], cwd); f.git(['commit', '-qm', 'child commit'], cwd); writeFileSync(join(cwd, 'extra.txt'), 'untracked')
    f.complete(child); let current = await f.accept(child); const result = await f.manager.prepareTaskResult(child.id, current.revision, 'committed plus untracked'); assert.equal(result.result.committedCount, 1); assert.deepEqual(result.result.files.map(file => file.path).sort(), ['committed.txt', 'extra.txt']); await f.manager.applyTaskResult(child.id, result.id)
    f.complete(f.parent); current = await f.manager.transitionTask(f.parent.id, f.store.tasks.get(f.parent.id).revision, 'review'); writeFileSync(join(cwd, 'extra.txt'), 'changed externally'); await assert.rejects(() => f.manager.transitionTask(f.parent.id, current.revision, 'accept'), /重新验收/)
    // The count boundary is storage-level metadata; only the first child needs
    // a real worktree to verify its Git behavior above.
    for (let at = 1; at < 16; at++) f.store.createTask({ ...f.input, title: `Bounded ${at}`, projectId: f.parent.projectId }, { cwd: join(f.home, `unopened-${at}`), baseCommit: f.base, worktree: true }, { parentId: f.parent.id, revision: f.store.tasks.get(f.parent.id).revision, sourceSessionId: f.parent.currentSessionId })
    await assert.rejects(() => f.prepare(), /16 个/); assert.equal(f.store.delegations.detail(f.parent.id).children.length, 16)
  } finally { await f.clean() }
})
