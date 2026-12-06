// Two real configured Agent sessions, each edits only its own test worktree. No production repo writes.
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { DatabaseSync } from 'node:sqlite'
import assert from 'node:assert/strict'
import { Store } from '../src/service/store.ts'
import { Manager } from '../src/service/manager.ts'
import { findExecutable } from '../src/service/agents/catalog.ts'
import { taskPrompt } from '../src/shared/tasks.ts'
const home = realpathSync(mkdtempSync(join(tmpdir(), 'kona-delegation-live-'))), project = join(home, 'project'), data = join(home, 'data'); mkdirSync(project)
const git = args => execFileSync('git', ['-c', 'core.hooksPath=/dev/null', '-c', 'user.name=Kona Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd: project, stdio: 'pipe', encoding: 'utf8' })
git(['init', '-qb', 'main']); writeFileSync(join(project, 'result.txt'), 'before\n'); git(['add', '.']); git(['commit', '-qm', 'baseline']); const base = git(['rev-parse', 'HEAD']).trim()
let store = new Store(data), manager = new Manager(store, () => {}), closed = false
const requested = (process.env.KONA_DELEGATION_LIVE_AGENTS || 'codex,antigravity').split(','); assert(requested.length >= 1 && requested.length <= 2); assert(requested.every(id => ['codex', 'antigravity'].includes(id)))
const report = { date: new Date().toISOString(), evidence: `real configured ${requested.join(' + ')} sessions through Manager; ${requested.length} isolated test worktree(s); actual model execution and local file results`, passed: false, agents: [], checks: [] }
try {
  for (const id of new Set(requested)) { const command = await findExecutable(id === 'codex' ? 'codex' : 'agy'); if (!command) throw new Error(id + ' not installed'); await manager.configureAgent(id, command) }
  const p = await manager.addProject(project), parent = await manager.createTask({ projectId: p.id, agentId: 'codex', title: 'Delegation verification parent', goal: 'Verify independent child results', plan: '', historyMode: 'native' }), children = []
  for (const [index, agentId] of requested.entries()) {
    const marker = `${agentId.toUpperCase()}_CHILD_${index + 1}_OK`, plan = await manager.prepareDelegation(parent.id, store.tasks.get(parent.id).revision, { title: agentId + ' child verification', goal: `In your current isolated test worktree, replace result.txt with exactly ${marker} followed by one newline. Do not change any other files, commit, install packages, or access network. Verify the content and reply only DONE.`, plan: 'Read result.txt, replace it, verify the exact content.', agentId, model: '', historyMode: 'native' })
    const child = await manager.applyDelegation(parent.id, plan.id); assert.equal(child.latestRun, null); children.push({ child, agentId, marker, cwd: store.session(child.currentSessionId).cwd })
  }
  if (children.length === 2) assert.notEqual(children[0].cwd, children[1].cwd); for (const { child } of children) manager.send(child.currentSessionId, taskPrompt(child))
  const handled = new Set(), deadline = Date.now() + 90000
  while (Date.now() < deadline) {
    for (const { child } of children) {
      const detail = manager.detail(child.currentSessionId)
      for (const item of detail.items) if (item.state === 'pending' && item.requestId && !handled.has(child.id + item.requestId)) {
        handled.add(child.id + item.requestId); manager.answer({ sessionId: child.currentSessionId, requestId: item.requestId, allowed: item.kind === 'approval' && !item.approval })
      }
    }
    if (children.every(({ child }) => ['idle', 'error'].includes(store.session(child.currentSessionId).state))) break
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  for (const { child, agentId, marker, cwd } of children) {
    const session = store.session(child.currentSessionId), task = store.tasks.get(child.id)
    if (!['idle', 'error'].includes(session.state)) { await manager.stop(session.id); throw new Error(agentId + ' timed out') }
    report.agents.push({ agentId, status: task.latestRun?.status, nativeId: !!session.nativeId, isolated: cwd !== project, observedFile: readFileSync(join(cwd, 'result.txt'), 'utf8'), items: manager.detail(session.id).items.filter(item => ['assistant', 'tool', 'notice'].includes(item.kind)).map(item => ({ kind: item.kind, title: item.title, state: item.state, text: item.text.slice(0, 3000) })) })
    assert.equal(task.latestRun?.status, 'completed', agentId); assert.equal(readFileSync(join(cwd, 'result.txt'), 'utf8'), marker + '\n'); assert.equal(readFileSync(join(project, 'result.txt'), 'utf8'), 'before\n'); assert.equal(session.baseCommit, base); assert(session.nativeId)
    const runReport = await manager.runResults(session.id, task.latestRun.id); assert(runReport.report?.artifacts.some(file => file.path === 'result.txt' && file.snapshot))
    const frozen = manager.runArtifact(session.id, task.latestRun.id, 'result.txt'); assert(frozen.kind === 'text'); assert.equal(frozen.text, marker + '\n')
    const history = await manager.nativeHistory({ projectId: p.id, agentId, nativeId: session.nativeId }); assert(history.items.some(item => item.kind === 'assistant' && item.text.includes('DONE')))
    let accepted = await manager.transitionTask(child.id, task.revision, 'review'); accepted = await manager.transitionTask(child.id, accepted.revision, 'accept', 'Test harness verified exact result and untouched parent directory')
    const result = await manager.prepareTaskResult(child.id, accepted.revision, `${agentId} verified ${marker} in the isolated result.txt`); assert.equal(result.result.files[0]?.path, 'result.txt'); await manager.applyTaskResult(child.id, result.id)
    const receipt = await manager.taskResultReceipt(child.id, accepted.latestRun.id); assert.equal(receipt?.state, 'accepted')
    const feedback = await manager.taskResultFeedback(parent.id, child.id); assert(feedback.text.includes(marker)); assert.equal(feedback.sessionId, parent.currentSessionId)
  }
  assert.equal(store.tasks.get(parent.id).latestRun, null); assert.equal(manager.task(parent.id).delegation.children.filter(c => c.result && !c.stale).length, children.length)
  await manager.close(); closed = true; store = new Store(data); manager = new Manager(store, () => {}); closed = false
  assert.equal(manager.task(parent.id).delegation.children.filter(c => c.result).length, children.length)
  for (const { child } of children) assert((await manager.taskResultFeedback(parent.id, child.id)).text.includes('verified'))
  const db = new DatabaseSync(join(data, 'kona.sqlite'), { readOnly: true }); assert.equal(db.prepare('SELECT COUNT(*) AS n FROM items').get().n, 0); db.close()
  report.checks = [`${children.length} real Agent session(s) execute in independent worktrees`, 'actual exact file results and unchanged parent', 'native histories readable', 'explicit reviewed acceptance and result return', 'parent not automatically run or accepted', 'result references survive backend restart', 'Kona native transcript table remains empty', 'both agents retain versioned file results and accepted receipts']; report.passed = true
  console.log(`PASS: real ${requested.join(' + ')} delegation, isolated edits, explicit return and restart; no automatic merge.`)
} catch (error) { report.error = String(error); report.observed = manager.snapshot().sessions.map(session => ({ agentId: session.agentId, title: session.title, state: session.state, items: manager.detail(session.id).items.filter(item => ['assistant', 'tool', 'notice'].includes(item.kind)).map(item => ({ kind: item.kind, title: item.title, text: item.text.slice(0, 2000) })) })); throw error }
finally { if (!closed) await manager.close(); mkdirSync('.verification', { recursive: true }); writeFileSync('.verification/delegations-live.json', JSON.stringify(report, null, 2)); rmSync(home, { recursive: true, force: true }) }
