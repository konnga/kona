// One real configured Codex task, in an isolated test-owned worktree.
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { DatabaseSync } from 'node:sqlite'
import assert from 'node:assert/strict'
import { Store } from '../src/service/store.ts'
import { Manager } from '../src/service/manager.ts'
import { findExecutable } from '../src/service/agents/catalog.ts'
import { taskPrompt } from '../src/shared/tasks.ts'
const command = await findExecutable('codex'); if (!command) throw new Error('Installed Codex required')
const home = mkdtempSync(join(tmpdir(), 'kona-task-live-')), project = join(home, 'project'), data = join(home, 'data')
mkdirSync(project)
const git = args => execFileSync('git', ['-c', 'core.hooksPath=/dev/null', '-c', 'user.name=Kona Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd: project, stdio: 'pipe' })
git(['init', '-q']); writeFileSync(join(project, 'result.txt'), 'before\n'); git(['add', '.']); git(['commit', '-qm', 'test baseline'])
let store = new Store(data), manager = new Manager(store, () => {}), closed = false
const report = { date: new Date().toISOString(), evidence: 'real configured Codex cloud model through Manager, native history, real isolated worktree', passed: false, checks: [] }
try {
  await manager.configureAgent('codex', command)
  const p = await manager.addProject(project)
  let task = await manager.createTask({ projectId: p.id, agentId: 'codex', title: 'Kona task acceptance integration test', goal: 'In this isolated test directory, change result.txt from before to TASK_FLOW_OK followed by one newline. Do not alter any other files, use network, install dependencies or commit. Reply only DONE after checking the result.', plan: 'Read result.txt, change it, verify exact content.', isolated: true, historyMode: 'native' })
  const sessionId = task.currentSessionId, cwd = store.session(sessionId).cwd
  manager.send(sessionId, taskPrompt(task))
  const handled = new Set(), deadline = Date.now() + 90000
  while (Date.now() < deadline) {
    const detail = manager.detail(sessionId)
    for (const item of detail.items) if (item.state === 'pending' && item.requestId && !handled.has(item.requestId)) {
      handled.add(item.requestId)
      // Only ordinary tool approvals in this explicitly authorized temporary task.
      manager.answer({ sessionId, requestId: item.requestId, allowed: item.kind === 'approval' && !item.approval })
    }
    if (['idle', 'error'].includes(detail.session.state)) break
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  const session = store.session(sessionId)
  if (!['idle', 'error'].includes(session.state)) { await manager.stop(sessionId); throw new Error('Real model task timed out') }
  task = store.tasks.get(task.id)
  assert.equal(task.latestRun?.status, 'completed'); assert.equal(task.status, 'in_progress')
  assert.equal(readFileSync(join(cwd, 'result.txt'), 'utf8'), 'TASK_FLOW_OK\n'); assert.equal(readFileSync(join(project, 'result.txt'), 'utf8'), 'before\n')
  assert.deepEqual((await manager.changes(sessionId)).files.map(file => file.path), ['result.txt'])
  const runResult = await manager.runResults(sessionId, task.latestRun.id)
  assert.equal(runResult.report?.artifacts.find(file => file.path === 'result.txt')?.snapshot, true)
  assert(runResult.evidence.some(item => item.kind === 'command' && item.exitCode === 0))
  const recorded = manager.runArtifact(sessionId, task.latestRun.id, 'result.txt'); assert(recorded.kind === 'text'); assert.equal(recorded.text, 'TASK_FLOW_OK\n')
  assert(session.nativeId)
  const history = await manager.nativeHistory({ projectId: p.id, agentId: 'codex', nativeId: session.nativeId })
  assert(history.items.some(item => item.kind === 'assistant' && item.text.includes('DONE')))
  task = await manager.transitionTask(task.id, task.revision, 'review')
  task = await manager.transitionTask(task.id, task.revision, 'accept', 'Harness verified exact file content and unchanged source checkout')
  assert.equal(task.status, 'accepted')
  const acceptedReceipt = await manager.taskResultReceipt(task.id, task.latestRun.id); assert.equal(acceptedReceipt?.state, 'accepted')
  const acceptedFile = await manager.taskArtifact(task.id, acceptedReceipt.id, 'result.txt'); assert(acceptedFile.kind === 'text'); assert.equal(acceptedFile.text, 'TASK_FLOW_OK\n')
  await manager.close(); closed = true
  store = new Store(data); manager = new Manager(store, () => {}); closed = false
  await manager.refreshAgents()
  assert((await manager.runAnswer(sessionId, task.latestRun.id)).some(item => item.text.includes('DONE')))
  const restoredReceipt = await manager.taskResultReceipt(task.id, task.latestRun.id); assert(restoredReceipt)
  const restoredFile = await manager.taskArtifact(task.id, restoredReceipt.id, 'result.txt'); assert(restoredFile.kind === 'text'); assert.equal(restoredFile.text, 'TASK_FLOW_OK\n')
  assert.equal(store.tasks.get(task.id).status, 'accepted'); assert.equal(store.session(sessionId).nativeId, session.nativeId)
  const db = new DatabaseSync(join(data, 'kona.sqlite'), { readOnly: true })
  assert.equal(db.prepare('SELECT count(*) AS n FROM items WHERE session_id=?').get(sessionId).n, 0); db.close()
  report.checks = ['real task executed in isolated worktree', 'source checkout unchanged', 'run completed without automatic acceptance', 'native history readable', 'explicit review and acceptance', 'restart preserves task and native identity', 'Kona stores no native transcript rows', 'per-run file snapshots and structured command exit codes', 'accepted file version survives restart', 'native run reply resolves by its recorded version']
  report.passed = true
  console.log('PASS: real Codex task flow, isolated file edit, native transcript retention and explicit reviewed acceptance.')
} finally {
  if (!closed) await manager.close()
  mkdirSync('.verification', { recursive: true }); writeFileSync('.verification/tasks-live.json', JSON.stringify(report, null, 2))
  rmSync(home, { recursive: true, force: true })
}
