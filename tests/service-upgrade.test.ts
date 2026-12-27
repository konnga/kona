import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { randomBytes } from 'node:crypto'
import { WebSocketServer } from 'ws'
import { spawn, type ChildProcess } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync, chmodSync, copyFileSync, rmSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { ServiceClient } from '@kona/desktop/main/service-client'
import type { ServiceDescriptor, Snapshot, Session, SessionDetail } from '@kona/shared/protocol'

const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))
async function until<T>(get: () => Promise<T | null> | T | null, timeout = 20000): Promise<T> {
  const deadline = Date.now() + timeout
  while (Date.now() < deadline) { const value = await get(); if (value !== null) return value; await pause(50) }
  throw new Error('Lifecycle verification timed out')
}

test('new client leaves busy service alive, upgrades idle service, then recovers a crashed service without replay', { timeout: 60000 }, async () => {
  const home = mkdtempSync(join(tmpdir(), 'kona-service-upgrade-')), project = join(home, 'project')
  mkdirSync(project)
  const fixture = join(home, 'fixture-claude')
  copyFileSync(join(process.cwd(), 'tests/fixtures/claude-agent.mjs'), fixture); chmodSync(fixture, 0o755)
  const registerUrl = import.meta.resolve('tsx/esm/api')
  function entry(build: string): string {
    const path = join(home, `service-${build}.mjs`)
    writeFileSync(path, `import {register} from ${JSON.stringify(registerUrl)}; register(); globalThis.__KONA_RUNTIME_BUILD__=${JSON.stringify(build)}; await import(${JSON.stringify(pathToFileURL(join(process.cwd(), 'packages/service/src/index.ts')).href)});`)
    return path
  }
  const oldEntry = entry('old'), nextEntry = entry('next')
  let old: ChildProcess | undefined, client: ServiceClient | undefined
  function descriptor(): ServiceDescriptor | null { try { return JSON.parse(readFileSync(join(home, 'service.json'), 'utf8')) } catch { return null } }
  async function rpc(d: ServiceDescriptor, body: unknown) {
    const response = await fetch(`http://127.0.0.1:${d.port}/rpc`, { method: 'POST', headers: { Authorization: `Bearer ${d.token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    const result = await response.json() as { result?: unknown; error?: string }
    if (result.error) throw new Error(result.error)
    return result.result
  }
  const logs: string[] = []
  try {
    old = spawn(process.execPath, [oldEntry], { env: { ...process.env, KONA_HOME: home }, stdio: ['ignore', 'ignore', 'pipe'] })
    old.stderr?.on('data', data => logs.push(data.toString()))
    const first = await until(() => descriptor())
    await rpc(first, { method: 'agents.configure', id: 'claude', command: fixture })
    const p = await rpc(first, { method: 'projects.add', path: project }) as { id: string }
    const session = await rpc(first, { method: 'sessions.create', projectId: p.id, agentId: 'claude' }) as Session
    await rpc(first, { method: 'sessions.send', id: session.id, text: 'keep this task alive during upgrade' })
    await until(async () => ((await rpc(first, { method: 'sessions.get', id: session.id }) as SessionDetail).session.state === 'awaiting' ? true : null))

    const denied = await fetch(`http://127.0.0.1:${first.port}/shutdown-if-idle`, { method: 'POST', headers: { Authorization: `Bearer ${first.token}`, 'X-Kona-Build': 'old' } })
    assert.equal(denied.status, 409)
    const unauthorized = await fetch(`http://127.0.0.1:${first.port}/shutdown-if-idle`, { method: 'POST' })
    assert.equal(unauthorized.status, 401)
    client = new ServiceClient(home, () => {}, { buildId: 'next', servicePath: nextEntry })
    const snapshot = await client.call({ method: 'snapshot' }) as Snapshot
    assert.equal(snapshot.sessions[0]?.state, 'awaiting')
    assert.equal(client.status().state, 'update-pending')
    assert.equal(descriptor()?.pid, first.pid)
    await assert.rejects(() => client!.call({ method: 'sessions.send', id: session.id, text: 'must not start' }), /上一版本/)
    await client.call({ method: 'sessions.stop', id: session.id })
    await until(async () => {
      const d = descriptor()
      if (!d || d.pid !== first.pid) return null
      const detail = await rpc(d, { method: 'sessions.get', id: session.id }) as SessionDetail
      return detail.session.state === 'idle' ? true : null
    })
    const wrongBuild = await fetch(`http://127.0.0.1:${first.port}/shutdown-if-idle`, { method: 'POST', headers: { Authorization: `Bearer ${first.token}`, 'X-Kona-Build': 'wrong' } })
    assert.equal(wrongBuild.status, 409)
    await Promise.all([client.reconnect(), ...Array.from({ length: 12 }, () => client!.call({ method: 'snapshot' }))])
    const next = await until(() => { const d = descriptor(); return d && d.pid !== first.pid ? d : null })
    assert.equal(client.status().state, 'connected')
    const preserved = await client.call({ method: 'sessions.get', id: session.id }) as SessionDetail
    assert.equal(preserved.items.filter(item => item.kind === 'user').length, 1)
    assert(preserved.items.some(item => item.state === 'expired'))
    assert.equal(preserved.session.state, 'idle')

    await client.call({ method: 'sessions.send', id: session.id, text: 'crash recovery' })
    await until(async () => {
      const d = await client!.call({ method: 'sessions.get', id: session.id }) as SessionDetail
      return d.session.state === 'awaiting' ? true : null
    })
    process.kill(next.pid, 'SIGKILL')
    const recovered = await until(async () => {
      const d = descriptor(); if (!d || d.pid === next.pid) return null
      try { return await client!.call({ method: 'sessions.get', id: session.id }) as SessionDetail } catch { return null }
    })
    assert.equal(recovered.session.state, 'error')
    assert.equal(recovered.items.filter(item => item.kind === 'user').length, 2)
    assert(recovered.items.some(item => item.title === '运行已中断'))
    assert.equal(recovered.items.filter(item => item.state === 'pending').length, 0)
    const nativeSession = await client.call({ method: 'sessions.create', projectId: p.id, agentId: 'claude', historyMode: 'native' }) as Session
    await client.call({ method: 'sessions.send', id: nativeSession.id, text: 'NATIVE_CRASH_BODY_NOT_PERSISTED' })
    const awaiting = await until(async () => {
      const detail = await client!.call({ method: 'sessions.get', id: nativeSession.id }) as SessionDetail
      return detail.session.state === 'awaiting' ? detail : null
    })
    const requestId = awaiting.items.find(item => item.state === 'pending')!.requestId!
    const nativeOwner = descriptor()!; process.kill(nativeOwner.pid, 'SIGKILL')
    const nativeRecovered = await until(async () => {
      const owner = descriptor(); if (!owner || owner.pid === nativeOwner.pid) return null
      try { return await client!.call({ method: 'sessions.get', id: nativeSession.id }) as SessionDetail } catch { return null }
    })
    assert.equal(nativeRecovered.session.state, 'error')
    assert.equal(nativeRecovered.session.nativeId, awaiting.session.nativeId)
    assert(nativeRecovered.items.every(item => item.kind === 'notice'))
    await assert.rejects(() => client!.call({ method: 'sessions.answer', sessionId: nativeSession.id, requestId, allowed: true }), /过期/)
    const database = new DatabaseSync(join(home, 'kona.sqlite'), { readOnly: true })
    assert.equal(database.prepare('SELECT count(*) AS n FROM items WHERE session_id=?').get(nativeSession.id)?.n, 0); database.close()
  } catch (error) { console.error(logs.join('').slice(-2000)); throw error }
  finally {
    client?.disconnect()
    const current = descriptor()
    if (current) { try { process.kill(current.pid, 'SIGTERM') } catch {} }
    if (old && old.exitCode === null && old.signalCode === null) old.kill('SIGTERM')
    await until(() => {
      if (!current) return true
      try { process.kill(current.pid, 0); return null } catch { return true }
    }, 10000)
    rmSync(home, { recursive: true, force: true })
  }
})

test('explicit forceRestart replaces a busy older service while automatic reconnect keeps it alive', { timeout: 60000 }, async () => {
  const home = mkdtempSync(join(tmpdir(), 'kona-service-force-restart-')), project = join(home, 'project')
  mkdirSync(project)
  const fixture = join(home, 'fixture-claude')
  copyFileSync(join(process.cwd(), 'tests/fixtures/claude-agent.mjs'), fixture); chmodSync(fixture, 0o755)
  const registerUrl = import.meta.resolve('tsx/esm/api')
  function entry(build: string): string {
    const path = join(home, `service-${build}.mjs`)
    writeFileSync(path, `import {register} from ${JSON.stringify(registerUrl)}; register(); globalThis.__KONA_RUNTIME_BUILD__=${JSON.stringify(build)}; await import(${JSON.stringify(pathToFileURL(join(process.cwd(), 'packages/service/src/index.ts')).href)});`)
    return path
  }
  const oldEntry = entry('old'), nextEntry = entry('next')
  let old: ChildProcess | undefined, client: ServiceClient | undefined
  function descriptor(): ServiceDescriptor | null { try { return JSON.parse(readFileSync(join(home, 'service.json'), 'utf8')) } catch { return null } }
  async function rpc(d: ServiceDescriptor, body: unknown) {
    const response = await fetch(`http://127.0.0.1:${d.port}/rpc`, { method: 'POST', headers: { Authorization: `Bearer ${d.token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    const result = await response.json() as { result?: unknown; error?: string }
    if (result.error) throw new Error(result.error)
    return result.result
  }
  try {
    old = spawn(process.execPath, [oldEntry], { env: { ...process.env, KONA_HOME: home }, stdio: ['ignore', 'ignore', 'ignore'] })
    const first = await until(() => descriptor())
    await rpc(first, { method: 'agents.configure', id: 'claude', command: fixture })
    const p = await rpc(first, { method: 'projects.add', path: project }) as { id: string }
    const session = await rpc(first, { method: 'sessions.create', projectId: p.id, agentId: 'claude' }) as Session
    await rpc(first, { method: 'sessions.send', id: session.id, text: 'busy run during force restart' })
    await until(async () => ((await rpc(first, { method: 'sessions.get', id: session.id }) as SessionDetail).session.state === 'awaiting' ? true : null))

    const healthResp = await fetch(`http://127.0.0.1:${first.port}/health`, { headers: { Authorization: `Bearer ${first.token}` } })
    const healthJson = await healthResp.json() as { activeTerminals?: number; activeRuns?: number }
    assert.equal(healthJson.activeTerminals, 0)
    assert((healthJson.activeRuns ?? 0) >= 1)

    const wrongBuild = await fetch(`http://127.0.0.1:${first.port}/shutdown-now`, { method: 'POST', headers: { Authorization: `Bearer ${first.token}`, 'X-Kona-Build': 'wrong' } })
    assert.equal(wrongBuild.status, 409)

    client = new ServiceClient(home, () => {}, { buildId: 'next', servicePath: nextEntry })
    await client.call({ method: 'snapshot' })
    assert.equal(client.status().state, 'update-pending')
    assert.equal(client.status().canRestart, false)
    assert.equal(client.status().canForceRestart, true)

    await client.reconnect()
    assert.equal(descriptor()?.pid, first.pid)

    await client.forceRestart()
    const next = await until(() => { const d = descriptor(); return d && d.pid !== first.pid ? d : null })
    assert.notEqual(next.pid, first.pid)
    assert.equal(client.status().state, 'connected')
    const detail = await client.call({ method: 'sessions.get', id: session.id }) as SessionDetail
    assert.equal(detail.items.filter(item => item.kind === 'user').length, 1)
  } finally {
    client?.disconnect()
    const current = descriptor()
    if (current) { try { process.kill(current.pid, 'SIGTERM') } catch {} }
    if (old && old.exitCode === null && old.signalCode === null) old.kill('SIGTERM')
    await until(() => {
      if (!current) return true
      try { process.kill(current.pid, 0); return null } catch { return true }
    }, 10000)
    rmSync(home, { recursive: true, force: true })
  }
})

test('ServiceClient surfaces activeBlockers and waits for retirement instead of looping on closing old service', async () => {
  const home = mkdtempSync(join(tmpdir(), 'kona-service-closing-'))
  const oldToken = randomBytes(32).toString('hex'), nextToken = randomBytes(32).toString('hex')
  let oldClosing = false, shutdownIfIdleCalls = 0
  const oldServer = createServer((req, res) => {
    res.setHeader('Content-Type', 'application/json')
    if (req.url === '/health') {
      res.end(JSON.stringify({
        version: 1,
        pid: process.pid,
        buildId: 'old',
        activeRuns: oldClosing ? 0 : 1,
        activeOperations: 0,
        activeTerminals: 0,
        activeBlockers: oldClosing ? [] : ['usage'],
        closing: oldClosing,
        shutdownIfIdle: true,
      }))
      return
    }
    if (req.url === '/shutdown-if-idle') {
      shutdownIfIdleCalls++
      res.writeHead(409)
      res.end(JSON.stringify({ error: 'busy' }))
      return
    }
    if (req.url === '/rpc') {
      res.end(JSON.stringify({ result: { projects: [], sessions: [], agents: [], tasks: [], approvals: [] } }))
      return
    }
    res.writeHead(404); res.end('{}')
  })
  const nextServer = createServer((req, res) => {
    res.setHeader('Content-Type', 'application/json')
    if (req.url === '/health') {
      res.end(JSON.stringify({ version: 1, pid: process.pid, buildId: 'next', activeRuns: 0, activeOperations: 0, activeTerminals: 0, activeBlockers: [], closing: false, shutdownIfIdle: true }))
      return
    }
    res.end(JSON.stringify({ result: { projects: [], sessions: [], agents: [], tasks: [], approvals: [] } }))
  })
  const oldSockets = new WebSocketServer({ noServer: true }), nextSockets = new WebSocketServer({ noServer: true })
  oldServer.on('upgrade', (req, socket, head) => oldSockets.handleUpgrade(req, socket, head, ws => ws.on('error', () => {})))
  nextServer.on('upgrade', (req, socket, head) => nextSockets.handleUpgrade(req, socket, head, ws => ws.on('error', () => {})))
  await new Promise<void>(resolve => oldServer.listen(0, '127.0.0.1', resolve))
  await new Promise<void>(resolve => nextServer.listen(0, '127.0.0.1', resolve))
  const oldPort = (oldServer.address() as { port: number }).port
  const nextPort = (nextServer.address() as { port: number }).port
  writeFileSync(join(home, 'service.json'), JSON.stringify({ version: 1, port: oldPort, token: oldToken, pid: process.pid }))
  const client = new ServiceClient(home, () => {}, { buildId: 'next' })
  try {
    await client.call({ method: 'snapshot' })
    assert.equal(client.status().state, 'update-pending')
    assert.match(client.status().detail, /用量统计/)

    oldClosing = true
    const reconnecting = client.reconnect()
    await pause(150)
    assert.equal(shutdownIfIdleCalls, 0, 'must wait for retirement rather than retrying /shutdown-if-idle on a closing service')
    writeFileSync(join(home, 'service.json'), JSON.stringify({ version: 1, port: nextPort, token: nextToken, pid: process.pid }))
    await reconnecting
    assert.equal(client.status().state, 'connected')
  } finally {
    client.disconnect()
    for (const ws of [...oldSockets.clients, ...nextSockets.clients]) ws.terminate()
    oldSockets.close(); nextSockets.close()
    await new Promise<void>(resolve => oldServer.close(() => resolve()))
    await new Promise<void>(resolve => nextServer.close(() => resolve()))
    rmSync(home, { recursive: true, force: true })
  }
})

