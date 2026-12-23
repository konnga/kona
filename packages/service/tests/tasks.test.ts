import test from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { DatabaseSync } from 'node:sqlite'
import { Store } from '@kona/service/store'
import { Manager } from '@kona/service/manager'

function fixture() {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'kona-tasks-'))), cwd = join(home, 'repo'); mkdirSync(cwd)
  const git = (args: string[]) => execFileSync('git', ['-c', 'core.hooksPath=/dev/null', '-c', 'user.name=Kona Task Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd, stdio: 'pipe', encoding: 'utf8' })
  git(['init', '-q']); writeFileSync(join(cwd, 'result.txt'), 'baseline\n'); git(['add', '.']); git(['commit', '-qm', 'baseline'])
  const store = new Store(join(home, 'data')), project = store.addProject(cwd)
  const create = () => store.createTask({ projectId: project.id, agentId: 'codex', title: '任务', goal: '完成并检查', plan: '先检查，再修改', historyMode: 'native' }, { cwd, worktree: false, baseCommit: git(['rev-parse', 'HEAD']).trim() })
  return { home, cwd, git, store, project, create, clean: () => { store.close(); rmSync(home, { recursive: true, force: true }) } }
}
function complete(store: Store, sessionId: string, status: 'completed' | 'cancelled' | 'failed' = 'completed') {
  const run = store.startRun(sessionId, 'PRIVATE_MODEL_TRANSCRIPT_87')
  store.endRun(run, status); store.state(sessionId, status === 'failed' ? 'error' : 'idle')
  return run
}
async function until(check: () => boolean) { for (let i = 0; i < 300; i++) { if (check()) return; await new Promise(resolve => setTimeout(resolve, 20)) }; assert.fail('task test timed out') }

test('task acceptance is explicit, revision-bound, revocable and survives restart without native transcripts', () => {
  const f = fixture()
  try {
    const task = f.create(), id = task.id, sessionId = task.currentSessionId
    assert.equal(task.status, 'todo'); assert.equal(f.store.session(sessionId).historyMode, 'native'); assert.equal(task.latestRun, null)
    assert.throws(() => f.store.tasks.transition(id, task.revision, 'accept', '', null), /提交当前结果验收/)
    const run = complete(f.store, sessionId)
    let current = f.store.tasks.get(id); assert.equal(current.status, 'in_progress'); assert.equal(current.latestRun?.id, run)
    assert.throws(() => f.store.tasks.edit(id, task.revision, task), /任务已变化/)
    current = f.store.tasks.transition(id, current.revision, 'review', '已核对测试', 'reviewed-files')
    assert.equal(current.status, 'review'); assert.equal(current.acceptedAt, null)
    assert.throws(() => f.store.tasks.transition(id, current.revision, 'accept', '', 'different-files'), /验收期间/)
    current = f.store.tasks.transition(id, current.revision, 'accept', '符合要求', 'reviewed-files')
    assert(current.acceptedAt); assert.throws(() => f.store.startRun(sessionId, 'must not run'), /已接受/)
    assert.throws(() => f.store.tasks.edit(id, current.revision, task), /已接受/)
    assert(f.store.items(sessionId).length > 0, 'accepted task history remains readable')
    f.store.close()
    const restarted = new Store(join(f.home, 'data'))
    try {
      restarted.recover(); assert.equal(restarted.tasks.get(id).status, 'accepted')
      assert.equal(restarted.tasks.detail(id).events.at(-1)?.note, '符合要求')
      current = restarted.tasks.transition(id, current.revision, 'reopen', '补充边界情况', null)
      assert.equal(current.acceptedAt, null); assert.equal(current.reviewRunId, null)
      complete(restarted, sessionId); current = restarted.tasks.get(id)
      assert.equal(current.status, 'in_progress')
      assert.equal(restarted.tasks.detail(id).events.filter(event => event.kind === 'accept').length, 1)
    } finally { restarted.close() }
    const db = new DatabaseSync(join(f.home, 'data/kona.sqlite'), { readOnly: true })
    assert.equal(db.prepare('SELECT count(*) AS n FROM items').get()?.n, 0); db.close()
    assert(!readFileSync(join(f.home, 'data/kona.sqlite')).includes(Buffer.from('PRIVATE_MODEL_TRANSCRIPT_87')))
  } finally { rmSync(f.home, { recursive: true, force: true }) }
})

test('failed, stopped and interrupted execution cannot become reviewed success; new runs invalidate old reviews', () => {
  const f = fixture()
  try {
    const initial = f.create(), id = initial.id, sessionId = initial.currentSessionId
    for (const outcome of ['failed', 'cancelled'] as const) {
      complete(f.store, sessionId, outcome)
      const task = f.store.tasks.get(id)
      assert.equal(task.status, 'in_progress')
      assert.throws(() => f.store.tasks.transition(id, task.revision, 'review', '', null), /停止或失败/)
    }
    complete(f.store, sessionId); let task = f.store.tasks.get(id)
    task = f.store.tasks.transition(id, task.revision, 'review', '', null)
    const run = f.store.startRun(sessionId, 'new revision')
    assert.equal(f.store.tasks.get(id).status, 'in_progress')
    assert.throws(() => f.store.tasks.transition(id, task.revision, 'accept', '', null), /已变化/)
    assert.throws(() => f.store.tasks.edit(id, f.store.tasks.get(id).revision, initial), /仍有 Agent/)
    f.store.recover(); assert.equal(f.store.tasks.get(id).latestRun?.status, 'failed')
    assert.equal(f.store.session(sessionId).state, 'error'); assert.equal(f.store.tasks.detail(id).events.at(-1)?.kind, 'failed')
    const revision = f.store.tasks.get(id).revision; f.store.endRun(run, 'completed')
    assert.equal(f.store.tasks.get(id).revision, revision, 'late terminal event cannot revive interrupted execution')
  } finally { f.clean() }
})

test('linking keeps session identity and workspace, rejects foreign ownership, and clears previous review', () => {
  const f = fixture()
  try {
    let task = f.create(); const otherTask = f.create()
    const extra = f.store.createSession(f.project.id, 'claude', '', undefined, 'native')
    f.store.nativeId(extra.id, 'existing-native-session')
    const foreignProject = f.store.addProject(f.home), foreign = f.store.createSession(foreignProject.id, 'claude')
    const separate = f.store.createSession(f.project.id, 'claude', '', { cwd: f.home, baseCommit: null, worktree: false })
    for (const sessionId of [foreign.id, separate.id, otherTask.currentSessionId]) assert.throws(() => f.store.tasks.link(task.id, task.revision, sessionId), /同项目|另一个任务/)
    complete(f.store, task.currentSessionId); task = f.store.tasks.get(task.id)
    task = f.store.tasks.transition(task.id, task.revision, 'review', '', null)
    task = f.store.tasks.link(task.id, task.revision, extra.id)
    assert.equal(task.status, 'in_progress'); assert.equal(task.reviewRunId, null); assert.equal(task.currentSessionId, extra.id)
    assert.equal(f.store.session(extra.id).nativeId, 'existing-native-session'); assert.equal(f.store.session(extra.id).historyMode, 'native')
    assert.equal(task.sessionIds.length, 2)
    assert.throws(() => f.store.tasks.transition(task.id, task.revision, 'review', '', null), /当前会话完成/)
    f.store.archive(extra.id, true)
    assert.throws(() => f.store.tasks.link(task.id, task.revision, extra.id), /恢复会话归档/)
  } finally { f.clean() }
})

test('schema v5 migration preserves native references and local history, future schemas fail closed', () => {
  const f = fixture()
  try {
    const local = f.store.createSession(f.project.id, 'claude'), native = f.store.linkNative(f.project.id, 'codex', 'native-id', 'Native')
    const run = f.store.startRun(local.id, 'existing transcript'); f.store.endRun(run, 'completed'); f.store.state(local.id, 'idle'); f.store.close()
    const file = join(f.home, 'data/kona.sqlite'), db = new DatabaseSync(file)
    db.exec('DROP TABLE task_events; DROP TABLE task_sessions; DROP TABLE tasks; PRAGMA user_version=5'); db.close()
    const migrated = new Store(join(f.home, 'data'))
    try { assert.deepEqual(migrated.tasks.list(), []); assert.equal(migrated.items(local.id)[0]?.text, 'existing transcript'); assert.equal(migrated.session(native.id).nativeId, 'native-id') } finally { migrated.close() }
    const future = new DatabaseSync(file); future.exec('PRAGMA user_version=999'); future.close()
    assert.throws(() => new Store(join(f.home, 'data')), /更新版本/)
  } finally { rmSync(f.home, { recursive: true, force: true }) }
})

test('Manager task flow respects real Git review fingerprints and Agent approval, without automatic acceptance', async () => {
  const f = fixture(), manager = new Manager(f.store, () => {}), command = join(f.home, 'fixture-claude')
  copyFileSync(new URL('../../../tests/fixtures/claude-agent.mjs', import.meta.url), command); chmodSync(command, 0o755)
  try {
    await manager.configureAgent('claude', command)
    let task = await manager.createTask({ projectId: f.project.id, agentId: 'claude', title: 'Git task', goal: 'write approved.txt', plan: '', historyMode: 'local' })
    assert.equal(task.latestRun, null)
    manager.send(task.currentSessionId, task.goal)
    await until(() => f.store.session(task.currentSessionId).state === 'awaiting')
    const request = manager.detail(task.currentSessionId).items.find(item => item.state === 'pending')!
    const pending = manager.snapshot().pending?.find(item => item.kind === 'approval' && item.taskId === task.id)
    assert.deepEqual(pending?.kind === 'approval' && pending.request, { itemId: request.id, requestId: request.requestId, title: 'Write', kind: 'approval', target: 'approved.txt' })
    await assert.rejects(() => manager.transitionTask(task.id, f.store.tasks.get(task.id).revision, 'review'), /仍有 Agent/)
    manager.answer({ sessionId: task.currentSessionId, requestId: request.requestId!, allowed: true })
    await until(() => f.store.session(task.currentSessionId).state === 'idle')
    task = f.store.tasks.get(task.id); assert.equal(task.status, 'in_progress'); assert.equal(readFileSync(join(f.cwd, 'approved.txt'), 'utf8'), 'approved')
    task = await manager.transitionTask(task.id, task.revision, 'review')
    assert(task.reviewRevision); writeFileSync(join(f.cwd, 'result.txt'), 'external edit\n')
    await assert.rejects(() => manager.transitionTask(task.id, task.revision, 'accept'), /验收期间/)
    task = await manager.transitionTask(task.id, task.revision, 'review')
    task = await manager.transitionTask(task.id, task.revision, 'accept', 'reviewed changed files')
    assert.equal(task.status, 'accepted'); assert.throws(() => manager.send(task.currentSessionId, 'cannot continue'), /已接受/)
    await assert.rejects(() => manager.handoff(task.currentSessionId, 'codex', ''), /已接受/)
    assert.equal(manager.snapshot().pending?.length, 0)
  } finally { await manager.close(); rmSync(f.home, { recursive: true, force: true }) }
})

test('cross-Agent handoff retains task ownership and invalidates pending acceptance before the new run', async () => {
  const f = fixture(), manager = new Manager(f.store, () => {}), claude = join(f.home, 'claude'), pi = join(f.home, 'pi')
  copyFileSync(new URL('../../../tests/fixtures/claude-agent.mjs', import.meta.url), claude); chmodSync(claude, 0o755)
  copyFileSync(new URL('../../../tests/fixtures/pi-agent.mjs', import.meta.url), pi); chmodSync(pi, 0o755)
  try {
    await manager.configureAgent('claude', claude); await manager.configureAgent('pi', pi)
    let task = await manager.createTask({ projectId: f.project.id, agentId: 'claude', title: 'handoff', goal: 'continue task', plan: '', historyMode: 'local' })
    const source = task.currentSessionId
    complete(f.store, source); task = f.store.tasks.get(task.id)
    task = await manager.transitionTask(task.id, task.revision, 'review')
    const next = await manager.handoff(source, 'pi', 'continue in the same directory')
    const current = f.store.tasks.get(task.id)
    assert.equal(current.currentSessionId, next.id); assert.deepEqual(current.sessionIds, [source, next.id]); assert.equal(current.status, 'in_progress'); assert.equal(current.reviewRunId, null)
    assert.equal(next.cwd, f.cwd); assert.equal(next.handoffFrom, source)
    await assert.rejects(() => manager.transitionTask(task.id, task.revision, 'accept'), /已变化/)
    await until(() => f.store.session(next.id).state === 'idle')
    assert.equal(f.store.tasks.get(task.id).latestRun?.status, 'completed'); assert.equal(f.store.tasks.get(task.id).status, 'in_progress')
    assert.equal(f.store.tasks.detail(task.id).events.filter(event => event.kind === 'linked').length, 1)
  } finally { await manager.close(); rmSync(f.home, { recursive: true, force: true }) }
})
