import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { WebSocketServer } from 'ws'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { ServiceClient } from '../src/main/service-client.ts'
import { RuntimeUpdateRequiredError } from '../src/shared/runtime.ts'
import { readSessionGit, sessionGitFromState, sessionStatusReadable } from '../src/renderer/src/session-status-read.ts'
import type { GitState } from '../src/shared/git.ts'
import type { SessionGit, SessionMetrics } from '../src/shared/session-metrics.ts'

const gitState: GitState = { isGit: true, root: '/project', branch: 'main', head: 'a', revision: 'v1', operation: null, blocked: null, files: [
  { path: 'main.ts', index: 'M', worktree: 'M', untracked: false, conflict: false, submodule: false },
  { path: 'new.ts', index: 'A', worktree: ' ', untracked: false, conflict: false, submodule: false },
  { path: 'draft.txt', index: '?', worktree: '?', untracked: true, conflict: false, submodule: false },
  { path: 'conflict.txt', index: 'U', worktree: 'U', untracked: false, conflict: true, submodule: false },
] }
test('session status remains readable during pending/legacy upgrade, without treating disconnected/updating as ready', () => {
  for (const state of ['connected', 'update-pending', 'legacy'] as const) assert.equal(sessionStatusReadable(true, state), true)
  for (const state of ['disconnected', 'updating'] as const) assert.equal(sessionStatusReadable(true, state), false)
  assert.equal(sessionStatusReadable(false, 'update-pending'), false)
  const value = sessionGitFromState(gitState)
  assert.equal(value.changed, 4); assert.equal(value.staged, 3); assert.equal(value.unstaged, 2)
  assert.deepEqual(value.counts, { modified: 1, added: 1, deleted: 0, renamed: 0, copied: 0, typeChanged: 0, untracked: 1, conflicted: 1 })
})
test('busy old service allows HUD reads and falls back only for absent read APIs; new work remains blocked', async () => {
  const home = mkdtempSync(join(tmpdir(), 'kona-status-upgrade-')), called: string[] = []
  let summary = true, metrics = true, legacyGit = true
  const server = createServer(async (request, response) => {
    response.setHeader('Content-Type', 'application/json')
    if (request.url === '/health') { response.end(JSON.stringify({ version: 1, pid: process.pid, buildId: 'old', activeRuns: 1, activeOperations: 0, shutdownIfIdle: true })); return }
    if (request.url === '/shutdown-if-idle') { assert.fail('status reads must not stop the busy service') }
    const chunks: Buffer[] = []; for await (const chunk of request) chunks.push(chunk)
    const body = JSON.parse(Buffer.concat(chunks).toString()); called.push(body.method)
    if (body.method === 'snapshot') response.end(JSON.stringify({ result: { sessions: [] } }))
    else if (body.method === 'sessions.gitSummary' && summary) response.end(JSON.stringify({ result: sessionGitFromState(gitState) }))
    else if (body.method === 'sessions.metrics' && metrics) response.end(JSON.stringify({ result: { sessionId: body.id } }))
    else if (body.method === 'git.state' && legacyGit) response.end(JSON.stringify({ result: gitState }))
    else { response.statusCode = 400; response.end(JSON.stringify({ error: '请求参数无效' })) }
  })
  const sockets = new WebSocketServer({ server, path: '/events' })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const address = server.address(); assert(address && typeof address !== 'string')
  writeFileSync(join(home, 'service.json'), JSON.stringify({ version: 1, pid: process.pid, port: address.port, token: 'a'.repeat(64) }))
  const client = new ServiceClient(home, () => {}, { buildId: 'new' })
  try {
    await client.call({ method: 'snapshot' }); assert.equal(client.status().state, 'update-pending')
    const bridge = { sessionGit: (id: string) => client.call({ method: 'sessions.gitSummary', id }) as Promise<SessionGit>, gitState: (id: string) => client.call({ method: 'git.state', id }) as Promise<GitState> }
    assert.equal((await readSessionGit(bridge, 's', false)).compatibility, false)
    assert.equal((await client.call({ method: 'sessions.metrics', id: 's' }) as SessionMetrics).sessionId, 's')
    summary = false; const fallback = await readSessionGit(bridge, 's', false)
    assert.equal(fallback.compatibility, true); assert.equal(fallback.value.branch, 'main'); assert.equal(fallback.value.counts?.modified, 1)
    const before = called.filter(method => method === 'sessions.gitSummary').length
    await readSessionGit(bridge, 's', false, true)
    assert.equal(called.filter(method => method === 'sessions.gitSummary').length, before)
    metrics = false; legacyGit = false
    await assert.rejects(() => client.call({ method: 'sessions.metrics', id: 's' }), RuntimeUpdateRequiredError)
    await assert.rejects(() => readSessionGit(bridge, 's', false), RuntimeUpdateRequiredError)
    for (const method of ['sessions.send', 'git.stage', 'terminal.open']) await assert.rejects(() => client.call({ method, id: 's' }), RuntimeUpdateRequiredError)
    assert(called.every(method => !['sessions.send', 'git.stage', 'terminal.open'].includes(method)))
    const original = new Error('real Git read failure')
    await assert.rejects(() => readSessionGit({ ...bridge, sessionGit: async () => { throw original }, gitState: async () => { assert.fail('real failures must not be hidden by fallback') } }, 's', false), error => error === original)
  } finally { client.disconnect(); for (const ws of sockets.clients) ws.terminate(); sockets.close(); server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); rmSync(home, { recursive: true, force: true }) }
})
