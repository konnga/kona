// Read-only discovery against installed native runtimes and this repository's exact cwd.
// Reports counts/capability failures only. Never reads message bodies, links threads or prompts models.
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { Manager } from '../src/service/manager.ts'
import { Store } from '../src/service/store.ts'
import { NATIVE_HISTORY_AGENTS } from '../src/shared/native-history.ts'
const home = await mkdtemp(join(tmpdir(), 'kona-discovery-live-')), manager = new Manager(new Store(home), () => {})
const report = { date: new Date().toISOString(), evidence: 'real installed native runtimes; metadata listing only; no message body, imports or model calls', results: [], passed: false }
try {
 await manager.refreshAgents(); const project = await manager.addProject(process.cwd())
 for (const agent of manager.snapshot().agents.filter(agent => agent.installed && NATIVE_HISTORY_AGENTS.includes(agent.id))) {
  const start = Date.now(), result = { agent: agent.id, status: 'failed', count: 0, more: false, elapsedMs: 0 }
  try { const page = await manager.nativeSessions({ projectId: project.id, agentId: agent.id }); assert(page.threads.every(thread => thread.agentId === agent.id)); result.count = page.threads.length; result.more = !!page.nextCursor; result.status = 'passed' }
  catch (error) { const text = String(error); result.reason = /profile|配置|登录|account|auth|credential/i.test(text) ? 'configuration' : /接口|兼容|SDK|sdk|插件|npm|loadSession|capabilit/i.test(text) ? 'unsupported-runtime' : /timeout|超时/i.test(text) ? 'timeout' : 'reader-failed' }
  result.elapsedMs = Date.now() - start; report.results.push(result); console.log(`${result.agent}: ${result.status}, ${result.count} sessions, ${result.elapsedMs} ms`)
 }
 assert.equal(manager.snapshot().sessions.length, 0); report.passed = report.results.length > 0 && report.results.every(result => result.status === 'passed')
} finally { await manager.close(); await mkdir('.verification', { recursive: true }); await writeFile('.verification/native-discovery-live.json', JSON.stringify(report, null, 2)); await rm(home, { recursive: true, force: true }) }
