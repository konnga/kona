import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { DatabaseSync } from 'node:sqlite'
import { Store } from '../src/service/store.ts'
import { Manager } from '../src/service/manager.ts'
import { ServiceLifecycle } from '../src/service/lifecycle.ts'
import type { Task } from '../src/shared/tasks.ts'

async function fixture(count = 3) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'kona-queue-'))), cwd = join(home, 'repo'), data = join(home, 'data'), cli = join(home, 'claude'); mkdirSync(cwd)
  const git = (args: string[]) => execFileSync('git', ['-c', 'core.hooksPath=/dev/null', '-c', 'user.name=Kona Queue', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8', stdio: 'pipe', env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' } })
  git(['init', '-qb', 'main']); writeFileSync(join(cwd, 'base.txt'), 'base\n'); git(['add', '.']); git(['commit', '-qm', 'base']); copyFileSync('tests/fixtures/claude-agent.mjs', cli); chmodSync(cli, 0o755)
  let store = new Store(data), manager = new Manager(store, () => {}); await manager.configureAgent('claude', cli); const project = await manager.addProject(cwd), parent = await manager.createTask({ projectId: project.id, agentId: 'claude', title: 'Queue parent', goal: 'Goal', plan: '', historyMode: 'local' }), children: Task[] = []
  for (let at = 0; at < count; at++) { const plan = await manager.prepareDelegation(parent.id, store.tasks.get(parent.id).revision, { title: 'Child ' + at, goal: 'Write approved.txt', plan: '', model: '', agentId: 'claude', historyMode: 'local' }); children.push(await manager.applyDelegation(parent.id, plan.id)) }
  const state = (index: number) => store.session(children[index]!.currentSessionId).state
  const batch = () => manager.taskQueueView(parent.id).batch!
  const prepare = (indices = children.map((_, at) => at), concurrency = 1) => manager.prepareTaskQueue(parent.id, store.tasks.get(parent.id).revision, indices.map(at => children[at]!.id), concurrency)
  const start = async (indices = children.map((_, at) => at), concurrency = 1) => { const plan = await prepare(indices, concurrency); await manager.applyTaskQueue(parent.id, plan.id); return plan }
  const deps = (child: number, dependencies: number[]) => manager.setTaskDependencies(children[child]!.id, store.tasks.get(children[child]!.id).revision, dependencies.map(i => children[i]!.id))
  const answer = async (index: number) => { const id = children[index]!.currentSessionId; await until(() => store.session(id).state === 'awaiting'); const approval = manager.detail(id).items.find(item => item.state === 'pending')!; manager.answer({ sessionId: id, requestId: approval.requestId!, allowed: true }); await until(() => store.session(id).state === 'idle') }
  const accept = async (index: number) => { const id = children[index]!.id; let task = await manager.transitionTask(id, store.tasks.get(id).revision, 'review'); task = await manager.transitionTask(id, task.revision, 'accept'); return task }
  const returned = async (index: number) => { const id = children[index]!.id; const plan = await manager.prepareTaskResult(id, store.tasks.get(id).revision, `Verified child ${index}`); await manager.applyTaskResult(id, plan.id) }
  return { home, cwd, data, cli, parent, children, get store() { return store }, get manager() { return manager }, state, batch, prepare, start, deps, answer, accept, returned,
    restart: async () => { await manager.close(); store = new Store(data); manager = new Manager(store, () => {}); await manager.configureAgent('claude', cli) },
    clean: async () => { await manager.close(); rmSync(home, { recursive: true, force: true }) } }
}
async function until(check: () => boolean, timeout = 12000) { const end = Date.now() + timeout; while (!check()) { if (Date.now() > end) throw new Error('queue fixture timed out'); await new Promise(resolve => setTimeout(resolve, 30)) } }
const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

test('dependency graph is sibling-only, acyclic and revision-bound; metadata blocks manual send before any run starts', async () => {
  const f = await fixture()
  try {
    f.deps(1, [0]); f.deps(2, [1]); assert.throws(() => f.deps(0, [2]), /循环/); assert.throws(() => f.deps(1, [1]), /自己/); assert.throws(() => f.deps(1, [0, 0]), /重复/)
    assert.throws(() => f.manager.setTaskDependencies(f.children[0]!.id, f.store.tasks.get(f.children[0]!.id).revision, [f.parent.id]), /同一父任务/)
    assert.throws(() => f.manager.setTaskDependencies(f.children[1]!.id, 1, []), /变化/)
    assert.throws(() => f.manager.send(f.children[1]!.currentSessionId, 'must wait'), /等待/); assert.equal(f.store.tasks.get(f.children[1]!.id).latestRun, null)
    assert.deepEqual(f.manager.taskQueueView(f.parent.id).dependencies[f.children[2]!.id], [f.children[1]!.id])
  } finally { await f.clean() }
})

test('preview/cancel never starts; sequential dependency queue requires acceptance AND return and carries exact input references without auto merge', async () => {
  const f = await fixture(2)
  try {
    f.deps(1, [0]); const preview = await f.prepare([1, 0]); assert.equal(preview.entries[0]!.dependencies[0], f.children[0]!.id); assert.equal(f.state(0), 'idle'); f.manager.discardTaskQueue(f.parent.id, preview.id); await assert.rejects(() => f.manager.applyTaskQueue(f.parent.id, preview.id), /失效/)
    await f.start([1, 0]); await until(() => f.state(0) === 'awaiting'); assert.equal(f.state(1), 'idle'); assert.throws(() => f.manager.send(f.children[1]!.currentSessionId, 'bypass'), /队列/)
    await f.answer(0); await delay(1200); assert.equal(f.state(1), 'idle'); await f.accept(0); await delay(1200); assert.equal(f.state(1), 'idle'); await f.returned(0); await until(() => f.state(1) === 'awaiting')
    const prompt = f.manager.detail(f.children[1]!.currentSessionId).items.find(i => i.kind === 'user')!.text; assert.match(prompt, /Verified child 0/); assert(prompt.includes(f.store.session(f.children[0]!.currentSessionId).cwd)); assert(!existsSync(join(f.store.session(f.children[1]!.currentSessionId).cwd, 'approved.txt')))
    await f.answer(1); await until(() => f.batch().status === 'finished'); assert(f.batch().entries.every(e => e.state === 'completed')); assert.equal(f.store.tasks.get(f.children[1]!.id).status, 'in_progress'); assert(!existsSync(join(f.cwd, 'approved.txt')))
    const inputs = f.store.taskQueue.inputs(f.children[1]!.id)!; assert.equal(inputs.values[0]!.revision, f.store.tasks.get(f.children[0]!.id).revision)
  } finally { await f.clean() }
})

test('concurrency counts pending approvals, pause does not interrupt, cancel pending never runs, and queued entries cannot be manually duplicated', async () => {
  const f = await fixture(3)
  try {
    await f.start([0, 1, 2], 2); await until(() => f.state(0) === 'awaiting' && f.state(1) === 'awaiting'); assert.equal(f.state(2), 'idle'); assert.equal(f.batch().entries.filter(e => e.state === 'running').length, 2)
    assert.throws(() => f.manager.send(f.parent.currentSessionId, 'manual must respect cap'), /并发上限/); assert.equal(f.store.tasks.get(f.parent.id).latestRun, null)
    const before = f.batch(); f.manager.controlTaskQueue(f.parent.id, before.id, before.revision, 'pause'); await f.answer(0); await delay(1200); assert.equal(f.state(1), 'awaiting'); assert.equal(f.state(2), 'idle')
    const overview = f.manager.snapshot().queueWork!
    assert.equal(overview.find(entry => entry.sessionId === f.children[2]!.currentSessionId)?.state, 'queued')
    assert.equal(overview.find(entry => entry.sessionId === f.children[2]!.currentSessionId)?.batchState, 'paused')
    assert(!JSON.stringify(overview).includes('commandIdentity'))
    assert(!JSON.stringify(overview).includes('nativeId'))
    const paused = f.batch(); f.manager.controlTaskQueue(f.parent.id, paused.id, paused.revision, 'cancel'); await f.answer(1); await until(() => f.batch().status === 'finished'); assert.equal(f.batch().entries[2]!.state, 'cancelled'); assert.equal(f.store.tasks.get(f.children[2]!.id).latestRun, null)
    await f.start([2]); await until(() => f.state(2) === 'awaiting'); await f.manager.cancelQueuedTask(f.parent.id, f.batch().entries[0]!.id); await until(() => f.batch().entries[0]!.state === 'cancelled'); assert.equal(f.store.tasks.get(f.children[2]!.id).latestRun?.status, 'cancelled')
  } finally { await f.clean() }
})

test('task/file/CLI changes after enqueue block execution and pause remaining work; failed jobs never replay', async () => {
  const f = await fixture(3)
  try {
    await f.start([0, 1, 2]); await until(() => f.state(0) === 'awaiting'); writeFileSync(join(f.store.session(f.children[1]!.currentSessionId).cwd, 'base.txt'), 'changed while queued'); await f.answer(0)
    await until(() => f.batch().entries[1]!.state === 'blocked'); assert.equal(f.batch().status, 'paused'); assert.equal(f.state(2), 'idle'); assert.equal(f.store.tasks.get(f.children[1]!.id).latestRun, null)
    const b = f.batch(); f.manager.controlTaskQueue(f.parent.id, b.id, b.revision, 'resume'); await until(() => f.state(2) === 'awaiting'); await f.answer(2); assert.equal(f.batch().entries[1]!.state, 'blocked')
    const plan = await f.prepare([1]); f.store.tasks.edit(f.children[1]!.id, f.store.tasks.get(f.children[1]!.id).revision, { title: 'Edited', goal: 'new goal', plan: '' }); await assert.rejects(() => f.manager.applyTaskQueue(f.parent.id, plan.id), /变化/)
  } finally { await f.clean() }
})

test('accepted but externally changed prerequisite cannot unblock queue or manual execution; changed transitive inputs invalidate old accepted results', async () => {
  const f = await fixture(3)
  try {
    f.deps(1, [0]); f.deps(2, [1]); f.manager.send(f.children[0]!.currentSessionId, 'first'); await f.answer(0); await f.accept(0); await f.returned(0)
    f.manager.send(f.children[1]!.currentSessionId, 'second'); await f.answer(1); await f.accept(1); await f.returned(1)
    await f.manager.transitionTask(f.children[0]!.id, f.store.tasks.get(f.children[0]!.id).revision, 'reopen'); f.manager.send(f.children[0]!.currentSessionId, 'rerun first'); await f.answer(0); await f.accept(0); await f.returned(0)
    assert.throws(() => f.manager.send(f.children[2]!.currentSessionId, 'stale intermediate'), /依赖已变化/); await assert.rejects(() => f.manager.taskResultFeedback(f.parent.id, f.children[1]!.id), /依赖已变化/)
    await f.manager.transitionTask(f.children[1]!.id, f.store.tasks.get(f.children[1]!.id).revision, 'reopen'); const path = join(f.store.session(f.children[0]!.currentSessionId).cwd, 'approved.txt'); writeFileSync(path, 'external')
    await f.start([1]); await until(() => /依赖文件/.test(f.batch().entries[0]!.reason)); assert.equal(f.state(1), 'idle'); const b = f.batch(); f.manager.controlTaskQueue(f.parent.id, b.id, b.revision, 'cancel')
    f.manager.send(f.children[1]!.currentSessionId, 'manual also checks disk'); await until(() => f.state(1) === 'error'); assert.equal(f.store.tasks.get(f.children[1]!.id).latestRun?.status, 'failed')
  } finally { await f.clean() }
})

test('pending jobs resume only after explicit control following restart; claimed running jobs become interrupted and cannot be replayed', async () => {
  const f = await fixture(2)
  try {
    f.deps(1, [0]); await f.start([1]); await until(() => /等待/.test(f.batch().entries[0]!.reason)); await until(() => f.manager.activeCount() === 0); assert(new ServiceLifecycle(() => f.manager.activeCount()).requestIdleShutdown(), 'waiting queue allows safe idle upgrade'); const id = f.batch().id; await f.restart(); assert.equal(f.batch().id, id); assert.equal(f.batch().status, 'paused'); await delay(1100); assert.equal(f.state(1), 'idle')
    let batch = f.batch(); f.manager.controlTaskQueue(f.parent.id, batch.id, batch.revision, 'cancel'); await f.start([0, 1]); await until(() => f.state(0) === 'awaiting'); const entry = f.batch().entries[0]!, runId = entry.runId!; await f.manager.close()
    // Simulate a durable running claim at a crash boundary in the test database.
    const db = new DatabaseSync(join(f.data, 'kona.sqlite')); db.prepare("UPDATE task_queue_entries SET state='running' WHERE id=?").run(entry.id); db.prepare("UPDATE task_queue_batches SET status='active' WHERE id=?").run(entry.batchId); db.close()
    const store = new Store(f.data), manager = new Manager(store, () => {})
    try { const recovered = manager.taskQueueView(f.parent.id).batch!; assert.equal(recovered.status, 'paused'); assert.equal(recovered.entries[0]!.state, 'interrupted'); assert.equal(recovered.entries[0]!.runId, runId); assert.equal(recovered.entries[1]!.state, 'queued') } finally { await manager.close() }
  } finally { rmSync(f.home, { recursive: true, force: true }) }
})

test('queue limits, cross-parent control, single-use confirmations, live terminal admission and schema v8 migration are explicit', async () => {
  const f = await fixture(2)
  try {
    for (const limit of [0, 5, 1.5]) await assert.rejects(() => f.prepare([0], limit), /上限/)
    await assert.rejects(() => f.manager.prepareTaskQueue(f.parent.id, f.store.tasks.get(f.parent.id).revision, [f.parent.id], 1), /当前父任务/)
    const plan = await f.prepare([0]); plan.expiresAt = 0; await assert.rejects(() => f.manager.applyTaskQueue(f.parent.id, plan.id), /过期/)
    const terminal = await f.manager.openTerminal(f.children[0]!.currentSessionId, crypto.randomUUID(), 80, 24); await f.start([0]); await until(() => /终端/.test(f.batch().entries[0]!.reason)); assert.equal(f.state(0), 'idle'); const b = f.batch(); assert.throws(() => f.manager.controlTaskQueue(f.children[1]!.id, b.id, b.revision, 'cancel'), /变化/); await f.manager.closeTerminal(f.children[0]!.currentSessionId, terminal.id); await until(() => f.state(0) === 'awaiting'); await f.answer(0)
    await f.manager.close(); const db = new DatabaseSync(join(f.data, 'kona.sqlite')); db.exec('DROP TABLE task_queue_entries; DROP TABLE task_queue_batches; DROP TABLE task_dependency_inputs; DROP TABLE task_dependencies; PRAGMA user_version=8'); db.close(); const migrated = new Store(f.data)
    try { assert.equal(migrated.delegations.detail(f.parent.id).children.length, 2); assert.equal(migrated.taskQueue.view(f.parent.id).batch, null); assert.equal(migrated.session(f.children[0]!.currentSessionId).nativeId, 'fixture-native') } finally { migrated.close() }
  } finally { rmSync(f.home, { recursive: true, force: true }) }
})

test('actual Agent process failure pauses the queue without retry and a changed executable cannot receive a queued prompt', async () => {
  const f = await fixture(3)
  try {
    writeFileSync(f.cli, readFileSync(f.cli, 'utf8').replace("if (frame.type === 'user') {", "if (frame.type === 'user') { if (JSON.stringify(frame).includes('FAIL_QUEUE_TEST')) process.exit(3);"))
    f.store.tasks.edit(f.children[0]!.id, f.store.tasks.get(f.children[0]!.id).revision, { title: 'Failing child', goal: 'FAIL_QUEUE_TEST', plan: '' })
    await f.start([0, 1, 2]); await until(() => f.batch().entries[0]!.state === 'failed'); assert.equal(f.batch().status, 'paused'); assert.equal(f.state(1), 'idle'); await delay(1200); assert.equal(f.batch().entries[0]!.state, 'failed'); assert.equal(f.store.tasks.get(f.children[1]!.id).latestRun, null)
    writeFileSync(f.cli, readFileSync(f.cli, 'utf8') + '\n// executable replaced after consent\n'); const batch = f.batch(); f.manager.controlTaskQueue(f.parent.id, batch.id, batch.revision, 'resume'); await until(() => f.batch().entries[1]!.state === 'blocked'); assert.equal(f.store.tasks.get(f.children[1]!.id).latestRun, null); assert.equal(f.batch().status, 'paused')
  } finally { await f.clean() }
})

test('cancelling while dependency disk validation is pending wins over both late success and late failure', async () => {
  const f = await fixture(2)
  try {
    f.deps(1, [0]); f.manager.send(f.children[0]!.currentSessionId, 'prerequisite'); await f.answer(0); await f.accept(0); await f.returned(0)
    const service = (f.manager as unknown as { delegations: { feedback(parentId: string, childId: string): Promise<{ sessionId: string; text: string }> } }).delegations, original = service.feedback.bind(service)
    for (const reject of [false, true]) {
      let entered = false, release!: () => void; const gate = new Promise<void>(resolve => { release = resolve })
      service.feedback = async (parentId, childId) => { entered = true; await gate; if (reject) throw new Error('synthetic late disk validation failure'); return original(parentId, childId) }
      await f.start([1]); await until(() => entered); const entry = f.batch().entries[0]!; await f.manager.cancelQueuedTask(f.parent.id, entry.id); release(); await delay(200)
      assert.equal(f.batch().entries[0]!.state, 'cancelled'); assert.equal(f.batch().status, 'finished'); assert.equal(f.store.tasks.get(f.children[1]!.id).latestRun, null)
    }
    service.feedback = original
  } finally { await f.clean() }
})

test('parent goal changes during a real Agent initialization prevent the queued prompt from being sent', async () => {
  const f = await fixture(1)
  try {
    const marker = join(f.home, 'initializing')
    writeFileSync(f.cli, readFileSync(f.cli, 'utf8').replace(".on('line', line => {", ".on('line', async line => {").replace("if (frame.type === 'control_request') {", `if (frame.type === 'control_request') { if (frame.request.subtype === 'initialize') { writeFileSync(${JSON.stringify(marker)}, 'yes'); await new Promise(resolve => setTimeout(resolve, 800)); }`))
    await f.start([0]); await until(() => existsSync(marker)); f.store.tasks.edit(f.parent.id, f.store.tasks.get(f.parent.id).revision, { title: 'Changed parent goal', goal: 'Different instruction', plan: '' })
    await until(() => f.batch().entries[0]!.state === 'failed'); assert.equal(f.store.session(f.children[0]!.currentSessionId).nativeId, null); assert(!f.manager.detail(f.children[0]!.currentSessionId).items.some(item => item.kind === 'approval')); assert(!existsSync(join(f.store.session(f.children[0]!.currentSessionId).cwd, 'approved.txt')))
  } finally { await f.clean() }
})
