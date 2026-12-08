import test from 'node:test'
import assert from 'node:assert/strict'
import { NativeHistoryService } from '../src/service/native-history-service.ts'
import type { NativeHistoryReader } from '../src/service/agents/native-history.ts'
import type { AgentInfo, Project } from '../src/shared/protocol.ts'
import type { AgentProfile } from '../src/shared/agent-profiles.ts'
function deferred<T = void>() { let resolve!: (value: T) => void; const promise = new Promise<T>(done => { resolve = done }); return { promise, resolve } }
const context = { projectId: 'project', agentId: 'codex' as const, profileId: 'fixed' }
function fixture(t: test.TestContext) {
  let opened = 0, closed = 0
  const host = {
    store: { project: () => ({ path: '/project' } as Project) },
    profiles: { environment: async (_id: string): Promise<NodeJS.ProcessEnv> => ({}), home: () => '/profile', get: () => ({ id: 'fixed' } as AgentProfile) },
    agent: () => ({ command: '/codex' } as AgentInfo), guard: () => {},
    createReader: () => { opened++; return { close: async () => { closed++ }, error: (cause: unknown) => cause as Error } as NativeHistoryReader },
  }
  const service = new NativeHistoryService(host)
  t.after(() => service.close())
  return { service, host, opened: () => opened, closed: () => closed }
}

test('history shutdown includes environment preparation and never creates a late reader', async t => {
  const f = fixture(t), env = deferred<NodeJS.ProcessEnv>(), entered = deferred()
  f.host.profiles.environment = async () => { entered.resolve(); return env.promise }
  const job = f.service.use(context, async () => 1), rejected = assert.rejects(job, /退出/)
  await entered.promise
  assert.equal(f.service.activeCount(), 1); assert(f.service.hasAgent('codex'))
  let closed = false; const closing = f.service.close().then(() => { closed = true })
  await new Promise(resolve => setImmediate(resolve)); assert.equal(closed, false)
  env.resolve({}); await Promise.all([rejected, closing])
  assert.equal(f.opened(), 0); assert.equal(f.service.activeCount(), 0)
})

test('reader close failure always frees the queue slot and activity bookkeeping', async t => {
  const f = fixture(t)
  f.host.createReader = () => ({ close: async () => { throw new Error('close failed') }, error: (cause: unknown) => cause as Error } as NativeHistoryReader)
  for (let i = 0; i < 5; i++) await assert.rejects(f.service.use(context, async () => 1), /close failed/)
  assert.equal(f.service.activeCount(), 0)
})

test('shutdown closes a live reader exactly once and rejects queued reads', async t => {
  const f = fixture(t), release = deferred(), entered = deferred()
  let closes = 0
  f.host.createReader = () => ({ close: async () => { closes++; release.resolve() }, error: (cause: unknown) => cause as Error } as NativeHistoryReader)
  const jobs = Array.from({ length: 3 }, () => f.service.use(context, async () => { entered.resolve(); await release.promise; return 1 }))
  await entered.promise
  const queued = f.service.use(context, async () => 2), rejected = assert.rejects(queued, /退出/)
  await f.service.close(); await Promise.all(jobs); await rejected
  assert.equal(closes, 3); assert.equal(f.service.activeCount(), 0)
})
