import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { runInNewContext } from 'node:vm'
import { Driver, type DriverEvent } from '../src/agents/driver'
import type { AgentConnection } from '../src/agents/json-process'
import { outputUnits } from '../src/agents/output-estimate'
import { DSH_STREAM_PLUGIN } from '../src/agents/dsh-stream-plugin'
import { AcpDriver } from '../src/agents/acp'
import { SessionMetricsService } from '../src/session-metrics'
import { Store } from '../src/store'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

class Probe extends Driver {
  constructor(events: DriverEvent[] = []) {
    const connection = Object.assign(new EventEmitter(), { alive: true, closed: Promise.resolve(), stderr: '', kill() {}, send() {}, request: async () => ({}) }) as AgentConnection
    super('', [], '', event => events.push(event), {}, connection)
  }
  async ready() {}
  prompt() { return this.begin(() => {}) }
  async stop() { this.finish() }
  protected frame() {}
  push(text: string, at: number) { this.startDecode(text, at) }
  boundary() { this.resetDecode() }
  settle(output: number, at: number) { this.finishDecode(output, at) }
  reject() { this.finish(new Error('failed')) }
  approve() { this.ask({ key: '', kind: 'approval', title: '', text: '', state: 'pending' }, () => {}) }
}

test('live estimates are independent of chunk boundaries and separate from settled usage', async () => {
  assert.equal(outputUnits('abcd你好🙂'), 16)
  assert.equal(outputUnits('ab') + outputUnits('cd你好') + outputUnits('🙂'), outputUnits('abcd你好🙂'))
  const events: DriverEvent[] = [], driver = new Probe(events)
  const start = Date.now()
  driver.push('idle', start)
  assert.equal(driver.outputProgress(start + 1000), undefined)
  const done = driver.prompt()
  driver.push('abcd', start)
  assert.equal(driver.outputProgress(start + 200), undefined)
  assert.deepEqual(driver.outputProgress(start + 300), { output: 1, startedAt: start, updatedAt: start })
  driver.push('你好', start + 600)
  assert.deepEqual(driver.outputProgress(start + 600), { output: 3, startedAt: start, updatedAt: start + 600 })
  assert.deepEqual(events, [], 'stream estimates must never emit persistent usage or decode samples')
  driver.settle(9, start + 800)
  assert.equal(driver.outputProgress(start + 900), undefined)
  assert.deepEqual(events, [{ type: 'decode', sample: { output: 9, durationMs: 800 } }])
  await driver.stop(); await done
})

test('tools, approvals, failure, dispose and the next run clear the current call estimate', async () => {
  for (const action of ['boundary', 'approve', 'reject', 'dispose', 'stop'] as const) {
    const driver = new Probe(), at = Date.now() - 1000
    const done = driver.prompt().catch(() => {})
    driver.push('text', at)
    assert(driver.outputProgress())
    await driver[action]()
    assert.equal(driver.outputProgress(), undefined, action)
    await driver.stop(); await done
    const next = driver.prompt()
    assert.equal(driver.outputProgress(), undefined)
    await driver.stop(); await next
  }
})

test('DSH observes primary native stream frames and transmits only bounded numeric snapshots', () => {
  const listeners = new Map<string, (...args: any[]) => void>(), sent: any[] = []
  runInNewContext(DSH_STREAM_PLUGIN.replaceAll('export ', '') + '\napply(ctx)', {
    ctx: { on: (event: string, listener: (...args: any[]) => void) => listeners.set(event, listener) },
    process: { stdout: { write: (line: string) => sent.push(JSON.parse(line)) } },
  })
  const emit = listeners.get('agent/assistant-stream')!
  const agent = { session: { header: { id: 'main', origin: 'user' } } }
  const frame = { attemptId: 'attempt', revision: 1 }
  emit({ agent, frame: { ...frame, type: 'start' } })
  emit({ agent, frame: { ...frame, type: 'chunk', revision: 2, time: 1000, chunk: { type: 'text-delta', text: 'secret' } } })
  emit({ agent, frame: { ...frame, type: 'chunk', revision: 3, time: 1100, chunk: { type: 'reasoning-delta', text: '思考' } } })
  emit({ agent, frame: { ...frame, type: 'chunk', revision: 4, time: 1300, chunk: { type: 'tool-call-delta', name: 'read', argumentsDelta: '{}' } } })
  const before = sent.length
  emit({ agent: { session: { header: { id: 'sub', origin: 'subagent' } } }, frame: { ...frame, type: 'start' } })
  assert.equal(sent.length, before)
  assert.deepEqual(sent.map(f => f.params.phase), ['start', 'progress', 'progress'])
  assert.deepEqual(sent[2].params.progress, { output: 5, startedAt: 1000, updatedAt: 1300 })
  assert(!JSON.stringify(sent).includes('secret'))
  emit({ agent, frame: { ...frame, type: 'end', revision: 5 } })
  assert.equal(sent.at(-1).params.phase, 'end')
  emit({ agent, frame: { ...frame, type: 'chunk', revision: 6, time: 2000, chunk: { type: 'text-delta', text: 'late' } } })
  assert.equal(sent.length, before + 1)
  listeners.get('dispose')!()
})

test('live session samples never persist and remain scoped to active sessions', async () => {
  const home = mkdtempSync(join(tmpdir(), 'kona-live-samples-')), store = new Store(home)
  try {
    const project = store.addProject(home), a = store.createSession(project.id, 'pi', '', undefined, 'local'), b = store.createSession(project.id, 'pi', '', undefined, 'local')
    let running = true
    const progress = { output: 10, startedAt: Date.now() - 1000, updatedAt: Date.now() }
    const metrics = new SessionMetricsService({ store, profiles: { bound: () => null }, history: { use: async () => { throw new Error('unexpected read') } }, running: () => running, live: id => id === a.id ? progress : undefined })
    assert.deepEqual((await metrics.read(a.id)).live, progress)
    assert.equal((await metrics.read(b.id)).live, undefined)
    assert.equal(store.setting('session.' + a.id + '.usage'), undefined)
    running = false
    assert.equal((await metrics.read(a.id)).live, undefined)
    await metrics.close()
  } finally { store.close(); rmSync(home, { recursive: true, force: true }) }
})

test('AcpDriver accepts 0-based revisions, multi-attempt resets, and clears decode progress on stop/dispose', async () => {
  const driver = new AcpDriver(
    { command: process.execPath, cwd: process.cwd(), nativeId: null, model: '' },
    () => {},
    { args: ['-e', 'process.stdin.resume()'], streamMetrics: true },
  )
  try {
    const internal = driver as any
    internal.sessionId = 's1'
    internal.waiting = { resolve() {}, reject() {} }
    const now = Date.now()
    const send = (params: Record<string, unknown>) => internal.frame({ method: 'kona/output-progress', params: { sessionId: 's1', ...params } })

    // 0-based start and progress on attempt 1
    send({ attemptId: 'a1', revision: 0, phase: 'start' })
    send({ attemptId: 'a1', revision: 1, phase: 'progress', progress: { output: 10, startedAt: now - 500, updatedAt: now } })
    assert.deepEqual(driver.outputProgress(now), { output: 10, startedAt: now - 500, updatedAt: now })
    send({ attemptId: 'a1', revision: 2, phase: 'end' })
    assert.equal(driver.outputProgress(now), undefined)

    // Attempt 2 restarts revision at 0 and must still be accepted
    send({ attemptId: 'a2', revision: 0, phase: 'start' })
    send({ attemptId: 'a2', revision: 1, phase: 'progress', progress: { output: 20, startedAt: now - 400, updatedAt: now } })
    assert.deepEqual(driver.outputProgress(now), { output: 20, startedAt: now - 400, updatedAt: now })

    // Duplicate/stale revision within same attempt is ignored
    send({ attemptId: 'a2', revision: 0, phase: 'start' })
    assert.deepEqual(driver.outputProgress(now), { output: 20, startedAt: now - 400, updatedAt: now })

    await driver.stop()
    assert.equal(driver.outputProgress(now), undefined)
  } finally {
    driver.dispose()
    await driver.process.closed.catch(() => {})
  }
})
