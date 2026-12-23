import test from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { DatabaseSync } from 'node:sqlite'
import { Store } from '@kona/service/store'
import { Manager } from '@kona/service/manager'
import { sampleWorkspace, resultArtifacts } from '@kona/service/run-results'
import type { WorkspaceSample } from '@kona/shared/run-results'
import { runFileChangeSummary } from '@kona/shared/run-results'

test('turn file summary caps displayed paths while preserving all category totals', () => {
  const files = Array.from({ length: 24 }, (_, index) => ({ path: String(index), change: ['added', 'modified', 'deleted', 'reported'][index % 4] as 'added' | 'modified' | 'deleted' | 'reported' }))
  const summary = runFileChangeSummary(files)!
  assert.equal(summary.total, 24); assert.equal(summary.files.length, 20)
  for (const kind of ['added', 'modified', 'deleted', 'reported'] as const) assert.equal(summary[kind], 6)
  assert.equal(runFileChangeSummary([]), undefined)
})

test('DSH native completion restores only its uniquely associated Kona file summary', async () => {
  const home = mkdtempSync(join(tmpdir(), 'kona-dsh-result-')), cwd = join(home, 'project'), command = join(home, 'dsh')
  mkdirSync(cwd); copyFileSync(new URL('../../../tests/fixtures/dsh-history-agent.mjs', import.meta.url), command); chmodSync(command, 0o755)
  const metadata = { header: { id: 'native-dsh', cwd, createdAt: 1 }, title: 'DSH result', persisted: true, live: false, sizeBytes: 100 }
  writeFileSync(join(cwd, '.dsh-history-fixture.json'), JSON.stringify({ sessions: [metadata], events: { 'native-dsh': [
    { seq: 0, time: 1, type: 'turn/start', data: { turn: 1 } },
    { seq: 1, time: 2, type: 'assistant/message', data: { message: { content: [{ type: 'text', text: 'DSH reply' }] } } },
    { seq: 2, time: 3, type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } },
    { seq: 3, time: 4, type: 'workspace/changes', data: { turn: 1 } },
  ] } }))
  const store = new Store(join(home, 'data')), manager = new Manager(store, () => {})
  try {
    await manager.configureAgent('dsh', command)
    const project = await manager.addProject(cwd), session = await manager.linkNativeSession({ projectId: project.id, agentId: 'dsh', nativeId: 'native-dsh' })
    const runId = store.startRun(session.id, 'local run'), fileChanges = runFileChangeSummary([{ path: 'one.txt', change: 'added' }])!
    store.runResults.nativeTurn(runId, 'native:turn:0')
    store.runResults.turnSummary(runId, { status: 'completed', fileChanges })
    store.endRun(runId, 'completed'); store.state(session.id, 'idle')
    const page = await manager.nativeHistory({ projectId: project.id, agentId: 'dsh', nativeId: 'native-dsh' }), end = page.items.at(-1)!
    assert.deepEqual(end.turn?.fileChanges, fileChanges); assert.equal(end.turn?.fileChangesUnavailable, false)
    assert.equal(end.turn?.status, 'completed'); assert.equal(end.turn?.endedAt, 3)
    const duplicate = store.startRun(session.id, 'ambiguous mapping')
    store.runResults.nativeTurn(duplicate, 'native:turn:0'); store.runResults.turnSummary(duplicate, { status: 'completed', fileChanges }); store.endRun(duplicate, 'completed'); store.state(session.id, 'idle')
    const ambiguous = await manager.nativeHistory({ projectId: project.id, agentId: 'dsh', nativeId: 'native-dsh' })
    assert.equal(ambiguous.items.at(-1)?.turn?.fileChanges, undefined); assert.equal(ambiguous.items.at(-1)?.turn?.fileChangesUnavailable, true)
  } finally { await manager.close(); rmSync(home, { recursive: true, force: true }) }
})

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))
async function settled(manager: Manager, id: string) {
  for (let i = 0; i < 150; i++) { if (['idle', 'error'].includes(manager.detail(id).session.state)) return; await sleep(50) }
  throw new Error('Fixture run did not settle')
}
test('run reports preserve exact files, real command exit facts, native body references and non-Git acceptance across restart', async () => {
  const home = mkdtempSync(join(tmpdir(), 'kona-run-results-')), project = join(home, 'project'), data = join(home, 'data'), history = join(home, 'history'), command = join(home, 'codex')
  mkdirSync(project); copyFileSync(new URL('../../../tests/fixtures/run-result-agent.mjs', import.meta.url), command); chmodSync(command, 0o755)
  const previous = process.env.KONA_RUN_FIXTURE_HOME; process.env.KONA_RUN_FIXTURE_HOME = history
  let store = new Store(data), manager = new Manager(store, () => {})
  try {
    await manager.configureAgent('codex', command)
    const p = await manager.addProject(project)
    let task = await manager.createTask({ projectId: p.id, agentId: 'codex', title: 'Original goal', goal: 'Inspect the first report', plan: '', historyMode: 'native' })
    const id = task.currentSessionId
    manager.send(id, 'first'); await settled(manager, id)
    const first = manager.sessionRuns(id)[0]!, result = await manager.runResults(id, first.id)
    assert.equal(result.report?.state, 'captured'); assert.equal(result.report?.artifacts.length, 1)
    assert.equal(result.report?.artifacts[0]?.path, 'report.md'); assert.equal(result.report?.artifacts[0]?.change, 'added')
    assert.equal(result.report?.task?.goal, 'Inspect the first report')
    assert.equal(result.report?.turnSummary?.fileChanges?.files[0]?.path, 'report.md')
    assert.equal(result.report?.turnSummary?.fileChanges?.added, 1)
    const nativePage = await manager.nativeHistory({ projectId: p.id, agentId: 'codex', nativeId: manager.detail(id).session.nativeId! })
    assert.equal(nativePage.items.find(item => item.presentation === 'turn-end')?.turn?.fileChanges?.total, 1)
    const evidence = result.evidence.find(item => item.key === 'check')!
    assert.equal(evidence.exitCode, 0); assert.equal(evidence.state, 'completed')
    assert((await manager.runEvidence(id, first.id, evidence.key)).output?.includes('VERIFIED'))
    assert.equal(manager.runArtifact(id, first.id, 'report.md').kind, 'text')
    task = await manager.transitionTask(task.id, store.tasks.get(task.id).revision, 'review')
    writeFileSync(join(project, 'report.md'), 'external change\n')
    await assert.rejects(manager.transitionTask(task.id, task.revision, 'accept'), /已变化/)
    assert.equal((await manager.runResults(id, first.id)).report?.artifacts[0]?.current, 'changed')
    const original = manager.runArtifact(id, first.id, 'report.md'); assert(original.kind === 'text'); assert(original.text.includes('version-one'))
    const receipt = await manager.taskResultReceipt(task.id, first.id); assert(receipt)
    const reviewed = await manager.taskArtifact(task.id, receipt.id, 'report.md'); assert(reviewed.kind === 'text'); assert(reviewed.text.includes('version-one'))
    await assert.rejects(manager.runResults('wrong-session', first.id))
    assert.throws(() => manager.runArtifact(id, first.id, '../report.md'))
    manager.send(id, 'second'); await settled(manager, id)
    const second = manager.sessionRuns(id)[0]!
    const newest = manager.runArtifact(id, second.id, 'report.md'); assert(newest.kind === 'text'); assert(newest.text.includes('version-two'))
    const old = manager.runArtifact(id, first.id, 'report.md'); assert(old.kind === 'text'); assert(old.text.includes('version-one'))
    writeFileSync(join(project, 'report.md'), '# Report\n\nHUMAN_REVIEWED\n')
    task = await manager.transitionTask(task.id, store.tasks.get(task.id).revision, 'review')
    task = await manager.transitionTask(task.id, task.revision, 'accept')
    const accepted = await manager.taskResultReceipt(task.id, second.id); assert(accepted?.state === 'accepted')
    const delivered = await manager.taskArtifact(task.id, accepted.id, 'report.md'); assert(delivered.kind === 'text'); assert(delivered.text.includes('HUMAN_REVIEWED'))
    const agentOriginal = manager.runArtifact(id, second.id, 'report.md'); assert(agentOriginal.kind === 'text'); assert(agentOriginal.text.includes('version-two'))
    await manager.transitionTask(task.id, task.revision, 'reopen')
    manager.send(id, 'fail'); await settled(manager, id)
    const failedCheck = await manager.runResults(id, manager.sessionRuns(id)[0]!.id)
    assert.equal(failedCheck.run.status, 'completed'); assert.equal(failedCheck.evidence[0]?.exitCode, 7); assert.equal(failedCheck.evidence[0]?.state, 'failed')
    await manager.close(); store = new Store(data); manager = new Manager(store, () => {}); await manager.configureAgent('codex', command)
    assert.equal((await manager.runAnswer(id, first.id))[0]?.text, 'PRIVATE_REPLY_first')
    assert((await manager.runEvidence(id, first.id, 'check')).output?.includes('VERIFIED'))
    assert((await manager.runResults(id, first.id)).report?.artifacts[0]?.snapshot)
    const db = new DatabaseSync(join(data, 'kona.sqlite'), { readOnly: true })
    try {
      assert.equal(db.prepare('SELECT count(*) AS n FROM items').get()?.n, 0)
      const stored = JSON.stringify(db.prepare('SELECT data FROM run_reports UNION ALL SELECT data FROM run_evidence').all())
      assert(!stored.includes('PRIVATE_REPLY')); assert(!stored.includes('VERIFIED')); assert(!stored.includes('writeFileSync'))
      assert.equal(Number(db.prepare('PRAGMA user_version').get()?.user_version), 12)
    } finally { db.close() }
  } finally { await manager.close(); if (previous === undefined) delete process.env.KONA_RUN_FIXTURE_HOME; else process.env.KONA_RUN_FIXTURE_HOME = previous; rmSync(home, { recursive: true, force: true }) }
})

test('workspace samples exclude runtime/dependency/state directories and incomplete samples do not invent additions or deletions', async () => {
  const home = mkdtempSync(join(tmpdir(), 'kona-run-sample-'))
  try {
    for (const dir of ['.codex', 'node_modules', 'data']) { mkdirSync(join(home, dir)); writeFileSync(join(home, dir, 'private.txt'), 'PRIVATE') }
    writeFileSync(join(home, 'report.md'), 'visible'); symlinkSync(join(home, 'data/private.txt'), join(home, 'linked.txt'))
    const sample = await sampleWorkspace(home, undefined, join(home, 'data'))
    assert.deepEqual(sample.sample.files.map(file => file.path), ['report.md']); assert.equal(sample.sample.complete, false)
    const incomplete: WorkspaceSample = { files: [], sampledAt: 1, complete: false, notices: ['limit'] }
    assert.deepEqual(resultArtifacts(incomplete, sample.sample, []), [])
    assert.deepEqual(resultArtifacts(sample.sample, incomplete, []), [])
    assert.equal(resultArtifacts(incomplete, sample.sample, ['report.md'])[0]?.change, 'reported')
    assert.equal(resultArtifacts({ ...incomplete, complete: true }, { ...incomplete, complete: true }, ['missing.txt'])[0]?.change, 'reported')
  } finally { rmSync(home, { recursive: true, force: true }) }
})

test('interrupted collection preserves its baseline and known command outcome, without fabricated end files or approvals', () => {
  const home = mkdtempSync(join(tmpdir(), 'kona-run-recover-'))
  let store = new Store(home)
  try {
    const project = store.addProject(home), session = store.createSession(project.id, 'codex', '', undefined, 'native'), runId = store.startRun(session.id, 'PRIVATE_PROMPT')
    store.runResults.baseline(runId, { files: [], sampledAt: 1, complete: true, notices: [] })
    store.runResults.record(runId, { key: 'tool', kind: 'command', tool: 'command', state: 'running', exitCode: null, durationMs: null, paths: [], itemId: `${runId}:tool`, nativeTurnId: 'native-turn', nativeItemId: 'tool', contentHash: null })
    store.close(); store = new Store(home); store.recover()
    const report = store.runResults.report(runId)!
    assert.equal(report.state, 'interrupted'); assert.equal(report.after, null); assert.deepEqual(report.artifacts, [])
    assert.equal(store.runResults.evidence(runId)[0]?.state, 'unknown'); assert.equal(store.run(session.id, runId).status, 'failed')
    assert(!JSON.stringify(report).includes('PRIVATE_PROMPT'))
  } finally { store.close(); rmSync(home, { recursive: true, force: true }) }
})

test('review receipt and task transition commit together, and private runs do not persist file bodies', async () => {
  const home = mkdtempSync(join(tmpdir(), 'kona-receipt-atomic-')), project = join(home, 'project'), data = join(home, 'data')
  mkdirSync(project); writeFileSync(join(project, 'file.txt'), 'PRIVATE_FILE_VALUE')
  const store = new Store(data), manager = new Manager(store, () => {})
  try {
    const p = store.addProject(project), task = store.createTask({ projectId: p.id, agentId: 'codex', title: 'Review', goal: 'Verify', plan: '', historyMode: 'native' })
    const runId = store.startRun(task.currentSessionId, 'PRIVATE_PROMPT')
    const before = await sampleWorkspace(project)
    store.runResults.baseline(runId, { ...before.sample, files: [] })
    store.runResults.privateInteraction(runId)
    store.runResults.finish(runId, before.sample, before.bytes)
    store.endRun(runId, 'completed'); store.state(task.currentSessionId, 'idle')
    assert.equal(store.runResults.report(runId)?.artifacts[0]?.snapshot, false)
    const db = new DatabaseSync(join(data, 'kona.sqlite'))
    db.exec("CREATE TRIGGER fail_receipt BEFORE INSERT ON task_result_receipts BEGIN SELECT RAISE(ABORT,'receipt storage failed'); END")
    await assert.rejects(manager.transitionTask(task.id, store.tasks.get(task.id).revision, 'review'), /receipt storage failed/)
    assert.equal(store.tasks.get(task.id).status, 'in_progress'); assert.equal(store.runResults.receipt(task.id, runId), null)
    db.exec('DROP TRIGGER fail_receipt'); db.close()
    const reviewed = await manager.transitionTask(task.id, store.tasks.get(task.id).revision, 'review')
    const receipt = await manager.taskResultReceipt(task.id, runId); assert(receipt); assert.equal(receipt.files[0]?.snapshot, false)
    const current = await manager.taskArtifact(task.id, receipt.id, 'file.txt'); assert(current.kind === 'text'); assert.equal(current.text, 'PRIVATE_FILE_VALUE')
    await manager.transitionTask(task.id, reviewed.revision, 'accept')
    const check = new DatabaseSync(join(data, 'kona.sqlite'), { readOnly: true })
    assert.equal(check.prepare('SELECT count(*) AS n FROM run_artifact_blobs').get()?.n, 0); check.close()
    const other = store.createSession(p.id, 'codex', '', undefined, 'native'), next = store.startRun(other.id, 'FOLLOW_UP')
    assert.equal(store.runResults.report(next)?.privateInteraction, true)
    store.endRun(next, 'cancelled'); store.state(other.id, 'idle')
  } finally { await manager.close(); rmSync(home, { recursive: true, force: true }) }
})

test('review rejects changes after capture, excludes conflicting starts, and shutdown drains pending review', async () => {
  const home = mkdtempSync(join(tmpdir(), 'kona-result-races-')), project = join(home, 'project')
  mkdirSync(project); writeFileSync(join(project, 'report.md'), 'first')
  const store = new Store(join(home, 'data')), manager = new Manager(store, () => {})
  let closed = false
  try {
    const p = store.addProject(project), task = store.createTask({ projectId: p.id, agentId: 'codex', title: 'Review', goal: 'Check', plan: '', historyMode: 'native' })
    const runId = store.startRun(task.currentSessionId, 'start'), sample = await sampleWorkspace(project)
    store.runResults.baseline(runId, { ...sample.sample, files: [] }); store.runResults.finish(runId, sample.sample, sample.bytes)
    store.endRun(runId, 'completed'); store.state(task.currentSessionId, 'idle')
    const capture = manager['currentTaskResult'].bind(manager)
    manager['currentTaskResult'] = async id => { const value = await capture(id); writeFileSync(join(project, 'report.md'), 'changed during capture'); return value }
    await assert.rejects(manager.transitionTask(task.id, store.tasks.get(task.id).revision, 'review'), /已变化/)
    assert.equal(store.runResults.receipt(task.id, runId), null)
    let release!: () => void, captured!: () => void
    const gate = new Promise<void>(resolve => { release = resolve }), ready = new Promise<void>(resolve => { captured = resolve })
    manager['currentTaskResult'] = async id => { const value = await capture(id); captured(); await gate; return value }
    const pending = manager.transitionTask(task.id, store.tasks.get(task.id).revision, 'review')
    const rejected = assert.rejects(pending, /中断|退出/)
    await ready
    assert.throws(() => manager.send(task.currentSessionId, 'conflict'), /结果仍在处理/)
    await assert.rejects(manager.openTerminal(task.currentSessionId, 'conflict', 80, 24))
    const file = await manager.readWorkspaceFile(task.currentSessionId, 'report.md'); assert(file.kind === 'text')
    await assert.rejects(manager.saveWorkspaceFile(task.currentSessionId, 'report.md', file.revision, 'conflict'))
    const closing = manager.close(); release(); await rejected; await closing; closed = true
  } finally { if (!closed) await manager.close(); rmSync(home, { recursive: true, force: true }) }
})

test('stop during final capture remains cancelled, and run pagination rejects foreign cursors', async () => {
  const home = mkdtempSync(join(tmpdir(), 'kona-result-stop-')), project = join(home, 'project'), command = join(home, 'codex')
  mkdirSync(project); copyFileSync(new URL('../../../tests/fixtures/run-result-agent.mjs', import.meta.url), command); chmodSync(command, 0o755)
  const previous = process.env.KONA_RUN_FIXTURE_HOME; process.env.KONA_RUN_FIXTURE_HOME = join(home, 'history')
  const store = new Store(join(home, 'data')), manager = new Manager(store, () => {})
  try {
    await manager.configureAgent('codex', command)
    const p = await manager.addProject(project), session = store.createSession(p.id, 'codex', '', undefined, 'native')
    const finish = store.runResults.finish.bind(store.runResults)
    store.runResults.finish = (...args) => { void manager.stop(session.id); finish(...args) }
    manager.send(session.id, 'first'); await settled(manager, session.id)
    assert.equal(manager.sessionRuns(session.id)[0]?.status, 'cancelled')
    const other = store.createSession(p.id, 'codex', '', undefined, 'native')
    for (let i = 0; i < 52; i++) { const id = store.startRun(other.id, 'pagination'); store.endRun(id, 'completed') }
    const page = manager.sessionRuns(other.id); assert.equal(page.length, 50)
    const earlier = manager.sessionRuns(other.id, page.at(-1)!.id); assert.equal(earlier.length, 2)
    assert.equal(new Set([...page, ...earlier].map(run => run.id)).size, 52)
    assert.throws(() => manager.sessionRuns(session.id, page[0]!.id))
  } finally { await manager.close(); if (previous === undefined) delete process.env.KONA_RUN_FIXTURE_HOME; else process.env.KONA_RUN_FIXTURE_HOME = previous; rmSync(home, { recursive: true, force: true }) }
})
