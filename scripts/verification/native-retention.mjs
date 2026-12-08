// Shared live-runtime verification helper. Configuration overrides affect only
// this disposable verifier process and are restored after all children close.
import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { Manager } from '../../src/service/manager.ts'
import { Store } from '../../src/service/store.ts'

export async function verifyNativeRetention({ command, cwd, home, agentId, model, env, turns, timeoutMs = 30000, onFailure }) {
  const previous = Object.fromEntries(Object.keys(env).map(key => [key, process.env[key]]))
  Object.assign(process.env, env)
  let manager
  const report = { firstHistoryAtIdle: false, secondHistoryAtIdle: false, sameNativeId: false, zeroPersistedItems: false, historyAfterRestart: false }
  const expected = []
  async function settled(id) {
    const deadline = Date.now() + timeoutMs
    while (Date.now() < deadline) {
      const detail = manager.detail(id)
      if (detail.session.state === 'error') { onFailure?.(detail); throw new Error(`${agentId} execution failed before history verification`) }
      if (detail.session.state === 'idle') return detail
      await new Promise(resolve => setTimeout(resolve, 10))
    }
    throw new Error(`${agentId} did not settle within the test deadline`)
  }
  async function read(input) {
    let page = await manager.nativeHistory(input), items = [...page.items]
    const cursors = new Set()
    while (page.nextCursor) {
      assert(!cursors.has(page.nextCursor)); cursors.add(page.nextCursor)
      page = await manager.nativeHistory({ ...input, cursor: page.nextCursor }); items.unshift(...page.items)
    }
    return items
  }
  try {
    manager = new Manager(new Store(home), () => {})
    await manager.configureAgent(agentId, command)
    const project = await manager.addProject(cwd), session = await manager.createSession({ projectId: project.id, agentId, model, historyMode: 'native' })
    let nativeId
    for (const [index, turn] of turns.entries()) {
      turn.prepare()
      manager.send(session.id, turn.prompt)
      const detail = await settled(session.id)
      assert(detail.session.nativeId)
      if (nativeId) { assert.equal(detail.session.nativeId, nativeId); report.sameNativeId = true }
      nativeId = detail.session.nativeId
      for (const value of turn.expected) assert(detail.items.some(item => item.kind === 'assistant' && item.text.includes(value)), `${agentId} missing current runtime output`)
      expected.push(...turn.expected)
      // Deliberately read while Manager retains the live idle driver. Do not
      // close it to force a flush before exercising the actual UI read path.
      const history = await read({ projectId: project.id, agentId, nativeId })
      for (const value of expected) assert(history.some(item => item.kind === 'assistant' && item.text.includes(value)), `${agentId} missing native history at idle`)
      if (index === 0) report.firstHistoryAtIdle = true
      if (index === 1) report.secondHistoryAtIdle = true
    }
    const db = new DatabaseSync(join(home, 'kona.sqlite'), { readOnly: true })
    try { assert.equal(db.prepare('SELECT count(*) AS n FROM items WHERE session_id=?').get(session.id).n, 0); report.zeroPersistedItems = true } finally { db.close() }
    await manager.close(); manager = new Manager(new Store(home), () => {}); await manager.refreshAgents()
    const history = await read({ projectId: project.id, agentId, nativeId })
    for (const value of expected) assert(history.some(item => item.kind === 'assistant' && item.text.includes(value)), `${agentId} missing native history after restart`)
    report.historyAfterRestart = true
    return report
  } finally {
    try { await manager?.close() }
    finally { for (const [key, value] of Object.entries(previous)) { if (value === undefined) delete process.env[key]; else process.env[key] = value } }
  }
}
