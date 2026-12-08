// Actual native provider reads. No model turn is sent; no raw account or credential data is saved.
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
import { Store } from '../src/service/store.ts'
import { Manager } from '../src/service/manager.ts'
const root = fileURLToPath(new URL('..', import.meta.url)), home = mkdtempSync(join(tmpdir(), 'kona-native-usage-'))
const manager = new Manager(new Store(home), () => {}), report = { date: new Date().toISOString(), evidence: 'actual installed native CLIs and quota endpoints; no model turn', passed: false, agents: [] }
try {
  await manager.refreshAgents()
  for (const id of ['antigravity', 'codex', 'claude']) {
    const agent = manager.snapshot().agents.find(agent => agent.id === id), usage = await manager.agentUsage(id)
    report.agents.push({ id, version: agent?.version, state: usage.state, detail: usage.detail, checkedAt: usage.checkedAt, updatedAt: usage.updatedAt, windows: usage.windows })
    assert(!JSON.stringify(usage).match(/accessToken|refreshToken|authorization|@/i))
    if (id === 'antigravity') { assert.equal(usage.state, 'ready'); assert(usage.windows.some(window => window.durationMinutes === 300)); assert(usage.windows.some(window => window.durationMinutes === 10080)) }
  }
  assert.equal(manager.activeCount(), 0); report.passed = true
} catch (error) { report.error = String(error); throw error }
finally { await manager.close(); mkdirSync(join(root, '.verification'), { recursive: true }); writeFileSync(join(root, '.verification/agent-usage-native.json'), JSON.stringify(report, null, 2)); rmSync(home, { recursive: true, force: true }) }
console.log(JSON.stringify(report, null, 2))
