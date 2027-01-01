import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { CodexDriver } from '@kona/service/agents/codex'
import { Store } from '@kona/service/store'
import { Manager } from '@kona/service/manager'
import {
  canPoolCodexLaunch,
  codexPoolArgs,
  codexPoolKey,
  CodexSharedServerPool,
} from '@kona/service/agents/codex-shared-pool'
import type { AgentConnection, Frame } from '@kona/service/agents/json-process'
import type { DriverEvent } from '@kona/service/agents/driver'

const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

class FakeCodexServerProcess extends EventEmitter implements AgentConnection {
  readonly closed: Promise<void>
  private closeResolve!: () => void
  readonly child: { pid: number }
  alive = true
  stderr = ''
  requests: Array<{ method: string; params: Frame }> = []
  sent: Frame[] = []
  killed = false

  constructor(pid: number, private readonly handler: (method: string, params: Frame, proc: FakeCodexServerProcess) => Frame | Promise<Frame>) {
    super()
    this.child = { pid }
    this.closed = new Promise(resolve => { this.closeResolve = resolve })
  }

  send(frame: Frame): void {
    if (!this.alive) throw new Error('closed')
    this.sent.push(frame)
  }

  async request(method: string, params: Frame = {}): Promise<Frame> {
    if (!this.alive) throw new Error('closed')
    this.requests.push({ method, params })
    return this.handler(method, params, this)
  }

  kill(): void {
    if (!this.alive) return
    this.alive = false
    this.killed = true
    this.emit('exit', 0)
    this.closeResolve()
  }
}

test('pool key ignores KONA_SESSION_ID, separates cwd/env, and excludes probes and mcpServer launches', () => {
  const base = { command: 'codex', cwd: '/proj/a', nativeId: null, model: '', env: { CODEX_HOME: '/h1', KONA_SESSION_ID: 's1' } }
  const same = { command: 'codex', cwd: '/proj/a', nativeId: 'thr-1', model: 'gpt-5', env: { KONA_SESSION_ID: 's2', CODEX_HOME: '/h1' } }
  const otherCwd = { ...base, cwd: '/proj/b' }
  const otherEnv = { ...base, env: { CODEX_HOME: '/h2', KONA_SESSION_ID: 's1' } }
  assert.equal(codexPoolKey(base), codexPoolKey(same))
  assert.notEqual(codexPoolKey(base), codexPoolKey(otherCwd))
  assert.notEqual(codexPoolKey(base), codexPoolKey(otherEnv))
  const custom = { ...base, contextWindow: '256000' }
  assert.notEqual(codexPoolKey(custom), codexPoolKey(base))
  assert.notEqual(codexPoolKey(custom), codexPoolKey({ ...custom, contextWindow: '131072' }))
  assert.deepEqual(codexPoolArgs(custom), ['-c', 'model_context_window=256000', 'app-server'])
  assert.deepEqual(codexPoolArgs(base), ['app-server'])
  assert.equal(canPoolCodexLaunch(base), true)
  assert.equal(canPoolCodexLaunch({ ...base, probe: true }), false)
  assert.equal(canPoolCodexLaunch({ ...base, mcpServer: { command: 'node', args: ['x'], env: { KONA_SESSION_ID: 's1' } } }), false)
})

test('shared pool multiplexes two CodexDriver sessions on one process, routes frames/approvals per threadId, and stops after idle timeout', async () => {
  const spawned: FakeCodexServerProcess[] = []
  let threadSeq = 0
  let turnSeq = 0

  const pool = new CodexSharedServerPool({
    idleStopMs: 80,
    createProcess: () => {
      const proc = new FakeCodexServerProcess(1000 + spawned.length, (method, params) => {
        if (method === 'initialize') return { userAgent: 'fake-codex' }
        if (method === 'thread/start') return { thread: { id: `thr-${++threadSeq}`, cwd: params.cwd, status: { type: 'idle' } } }
        if (method === 'turn/start') {
          const turnId = `turn-${++turnSeq}`
          const threadId = String(params.threadId)
          queueMicrotask(() => {
            proc.emit('frame', { method: 'turn/started', params: { threadId, turn: { id: turnId, status: 'inProgress' } } })
            proc.emit('frame', {
              jsonrpc: '2.0',
              id: `req-${turnId}`,
              method: 'item/commandExecution/requestApproval',
              params: { threadId, turnId, itemId: `cmd-${turnId}`, command: `echo ${threadId}` },
            })
            proc.emit('frame', {
              method: 'item/agentMessage/delta',
              params: { threadId, turnId, itemId: `msg-${turnId}`, delta: `reply-for-${threadId}` },
            })
            proc.emit('frame', {
              method: 'turn/completed',
              params: { threadId, turn: { id: turnId, status: 'completed' } },
            })
          })
          return { turn: { id: turnId } }
        }
        return {}
      })
      spawned.push(proc)
      return proc
    },
  })

  try {
    const launchA = { command: 'codex', cwd: '/repo', nativeId: null, model: '', env: { KONA_SESSION_ID: 'a' } }
    const launchB = { command: 'codex', cwd: '/repo', nativeId: null, model: '', env: { KONA_SESSION_ID: 'b' } }
    const eventsA: DriverEvent[] = []
    const eventsB: DriverEvent[] = []

    const driverA = new CodexDriver(launchA, e => eventsA.push(e), pool.acquire(launchA), { externalControl: false })
    const driverB = new CodexDriver(launchB, e => eventsB.push(e), pool.acquire(launchB), { externalControl: false })

    await Promise.all([driverA.ready(), driverB.ready()])
    assert.equal(spawned.length, 1, 'both Codex sessions must share one underlying process')
    const proc = spawned[0]!
    assert.equal(proc.requests.filter(r => r.method === 'initialize').length, 1, 'initialize must only be sent once')
    assert.equal(proc.sent.filter(f => f.method === 'initialized').length, 1, 'initialized must only be sent once')

    await Promise.all([driverA.prompt('hello A'), driverB.prompt('hello B')])

    const textsA = eventsA.filter(e => e.type === 'item' && e.item.kind === 'assistant').map(e => e.item.text)
    const textsB = eventsB.filter(e => e.type === 'item' && e.item.kind === 'assistant').map(e => e.item.text)
    assert(textsA.some(t => t.includes('reply-for-thr-1')))
    assert(!textsA.some(t => t.includes('reply-for-thr-2')))
    assert(textsB.some(t => t.includes('reply-for-thr-2')))
    assert(!textsB.some(t => t.includes('reply-for-thr-1')))

    // Disposing driverA must NOT kill the shared server while driverB is still active.
    driverA.dispose()
    await driverA.process.closed
    assert.equal(proc.alive, true)
    assert.equal(pool.stats().leases, 1)

    // Unmatched server request for disposed thread is safely cancelled by the shared server.
    const sentBefore = proc.sent.length
    proc.emit('frame', {
      jsonrpc: '2.0',
      id: 'orphan-req',
      method: 'item/commandExecution/requestApproval',
      params: { threadId: 'thr-1', turnId: 'turn-1', itemId: 'cmd-x' },
    })
    const cancelReply = proc.sent.slice(sentBefore).find(f => f.id === 'orphan-req')
    assert.deepEqual(cancelReply, { jsonrpc: '2.0', id: 'orphan-req', result: { decision: 'cancel' } })

    // Releasing the last lease triggers idle shutdown after idleStopMs.
    driverB.dispose()
    await driverB.process.closed
    assert.equal(proc.alive, true)
    await pause(120)
    assert.equal(proc.alive, false)
    assert.equal(proc.killed, true)
    assert.equal(pool.stats().activeServers, 0)
  } finally {
    await pool.close()
  }
})

test('shared pool drains server exceeding memory ceiling without interrupting active leases', async () => {
  const spawned: FakeCodexServerProcess[] = []
  let memoryBytes = 100

  const pool = new CodexSharedServerPool({
    idleStopMs: 60_000,
    memoryCeilingBytes: 500,
    sampleMinAgeMs: 0,
    sampleProcessBytes: async () => memoryBytes,
    createProcess: () => {
      const proc = new FakeCodexServerProcess(2000 + spawned.length, method => (method === 'initialize' ? {} : { thread: { id: `t-${spawned.length}` } }))
      spawned.push(proc)
      return proc
    },
  })

  try {
    const launch = { command: 'codex', cwd: '/repo', nativeId: null, model: '' }
    const lease1 = pool.acquire(launch)
    assert.equal(spawned.length, 1)
    await pause(5)

    // Exceed memory ceiling and sample.
    memoryBytes = 1000
    const drained = await pool.sampleMemoryIfStale(Date.now() + 1000)
    assert.equal(drained, true)
    assert.equal(spawned[0]!.alive, true, 'draining server must stay alive while lease1 is active')

    // Next lease gets a fresh server process.
    memoryBytes = 100
    const lease2 = pool.acquire(launch)
    assert.equal(spawned.length, 2)
    assert.equal(pool.stats().activeServers, 1)
    assert.equal(pool.stats().drainingServers, 1)

    // Releasing lease1 immediately stops the draining server.
    lease1.kill()
    await lease1.closed
    assert.equal(spawned[0]!.alive, false)
    assert.equal(spawned[1]!.alive, true)
    assert.equal(pool.stats().drainingServers, 0)

    lease2.kill()
    await lease2.closed
  } finally {
    await pool.close()
  }
})

test('Manager reuses one real spawned codex app-server process across two sessions in the same workspace', { skip: process.platform === 'win32' }, async () => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'kona-codex-pool-e2e-')))
  const cwd = join(home, 'repo')
  mkdirSync(cwd)
  const spawnLog = join(home, 'spawns.log')
  const codexBin = join(home, 'codex-fixture')
  writeFileSync(codexBin, `#!/usr/bin/env node
import { appendFileSync } from 'node:fs'
import { createInterface } from 'node:readline'
if (process.argv.includes('--version')) { console.log('codex-fixture 1.0'); process.exit(0) }
appendFileSync(${JSON.stringify(spawnLog)}, String(process.pid) + '\\n')
let threads = 0, turns = 0
const send = frame => process.stdout.write(JSON.stringify(frame) + '\\n')
createInterface({ input: process.stdin }).on('line', line => {
  if (!line.trim()) return
  const msg = JSON.parse(line)
  if (!msg.method) return
  if (msg.method === 'initialize') { send({ jsonrpc: '2.0', id: msg.id, result: { userAgent: 'codex-fixture' } }); return }
  if (msg.method === 'thread/start') {
    const id = 'thr-' + (++threads)
    send({ jsonrpc: '2.0', id: msg.id, result: { thread: { id, cwd: msg.params.cwd, status: { type: 'idle' } } } })
    return
  }
  if (msg.method === 'thread/resume') {
    send({ jsonrpc: '2.0', id: msg.id, result: { thread: { id: msg.params.threadId, cwd: msg.params.cwd, status: { type: 'idle' } } } })
    return
  }
  if (msg.method === 'turn/start') {
    const turnId = 'turn-' + (++turns)
    const threadId = msg.params.threadId
    const promptText = msg.params.input?.[0]?.text ?? ''
    send({ jsonrpc: '2.0', id: msg.id, result: { turn: { id: turnId } } })
    send({ jsonrpc: '2.0', method: 'turn/started', params: { threadId, turn: { id: turnId, status: 'inProgress' } } })
    send({ jsonrpc: '2.0', method: 'item/completed', params: { threadId, turnId, item: { id: 'msg-' + turnId, type: 'agentMessage', text: 'echo:' + promptText, status: 'completed' } } })
    send({ jsonrpc: '2.0', method: 'turn/completed', params: { threadId, turn: { id: turnId, status: 'completed' } } })
    return
  }
  if (msg.id !== undefined) send({ jsonrpc: '2.0', id: msg.id, result: {} })
})
`)
  chmodSync(codexBin, 0o755)
  const store = new Store(join(home, 'data'))
  const manager = new Manager(store, () => {})
  const until = async (check: () => boolean, timeout = 10000) => {
    const end = Date.now() + timeout
    while (Date.now() < end) {
      if (check()) return
      await pause(20)
    }
    assert.fail('Codex shared pool e2e test timed out')
  }
  try {
    await manager.configureAgent('codex', codexBin)
    const project = await manager.addProject(cwd)
    const s1 = await manager.createSession({ projectId: project.id, agentId: 'codex', title: 's1', historyMode: 'local' })
    const s2 = await manager.createSession({ projectId: project.id, agentId: 'codex', title: 's2', historyMode: 'local' })

    manager.send(s1.id, 'first-session')
    await until(() => store.session(s1.id).state === 'idle' && store.items(s1.id).some(i => i.kind === 'assistant'))
    manager.send(s2.id, 'second-session')
    await until(() => store.session(s2.id).state === 'idle' && store.items(s2.id).some(i => i.kind === 'assistant'))

    assert.equal(store.session(s1.id).nativeId, 'thr-1')
    assert.equal(store.session(s2.id).nativeId, 'thr-2')
    assert(store.items(s1.id).some(i => i.kind === 'assistant' && i.text.includes('echo:first-session')))
    assert(store.items(s2.id).some(i => i.kind === 'assistant' && i.text.includes('echo:second-session')))

    const pids = readFileSync(spawnLog, 'utf8').trim().split('\n').filter(Boolean)
    assert.equal(pids.length, 1, `expected 1 shared codex app-server spawn, got ${pids.length}`)

    // Reclaiming s1 keeps the shared process alive for s2.
    assert.equal(await manager.releaseIdleDrivers(Date.now() + 120_000, { idleMs: 60_000, keepRecent: 1 }), 1)
    manager.send(s2.id, 'still-warm')
    await until(() => store.session(s2.id).state === 'idle' && store.items(s2.id).some(i => i.kind === 'assistant' && i.text.includes('echo:still-warm')))
    assert.equal(readFileSync(spawnLog, 'utf8').trim().split('\n').filter(Boolean).length, 1)
  } finally {
    await manager.close()
    rmSync(home, { recursive: true, force: true })
  }
})

