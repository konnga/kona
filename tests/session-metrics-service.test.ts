import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Store } from '../src/service/store.ts'
import { SessionMetricsService } from '../src/service/session-metrics.ts'
import type { NativeHistoryReader } from '../src/service/agents/native-history.ts'
import type { NativeHistoryService } from '../src/service/native-history-service.ts'
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(done => { resolve = done }); return { promise, resolve } }
const sample = (total: number, observedAt = 100) => ({ observedAt, usage: { tokens: { input: total, output: 0, total, cacheRead: null, cacheWrite: null }, scope: 'session' as const } })
function fixture(t: test.TestContext) {
  const home = mkdtempSync(join(tmpdir(), 'kona-metrics-owner-')), store = new Store(home), project = store.addProject(home)
  const session = store.createSession(project.id, 'codex', '', { cwd: home, baseCommit: null, worktree: false }); store.nativeId(session.id, 'native')
  let reads = 0, running = false
  const reader = { metrics: async () => sample(100) }
  const history: Pick<NativeHistoryService, 'use'> = { use: async (context, action) => { reads++; assert.equal(context.profileId, 'fixed'); return action(reader as unknown as NativeHistoryReader) } }
  const service = new SessionMetricsService({ store, profiles: { bound: () => 'fixed' }, history, running: () => running })
  t.after(async () => { await service.close(); store.close(); rmSync(home, { recursive: true, force: true }) })
  return { service, store, session, reader, reads: () => reads, setRunning: (value: boolean) => { running = value } }
}

test('concurrent metrics reads coalesce and cache a bound native sample', async t => {
  const f = fixture(t), pending = deferred<ReturnType<typeof sample>>()
  f.reader.metrics = () => pending.promise
  const first = f.service.read(f.session.id), second = f.service.read(f.session.id, true)
  assert.equal(f.reads(), 1)
  pending.resolve(sample(100)); const values = await Promise.all([first, second])
  assert(values.every(value => value.usage.tokens?.total === 100))
  await f.service.read(f.session.id); assert.equal(f.reads(), 1)
})

test('a late native result cannot replace newer live usage or a new execution', async t => {
  const f = fixture(t), pending = deferred<ReturnType<typeof sample>>()
  f.reader.metrics = () => pending.promise
  const reading = f.service.read(f.session.id)
  f.service.record(f.session.id, sample(200).usage, 200)
  pending.resolve(sample(100, 100)); await reading
  assert.equal(f.service.usage(f.session.id).tokens?.total, 200)
  const later = deferred<ReturnType<typeof sample>>(); f.reader.metrics = () => later.promise
  const again = f.service.read(f.session.id, true)
  f.store.startRun(f.session.id, 'new run'); f.setRunning(true)
  later.resolve(sample(300, 300)); await again
  assert.equal(f.service.usage(f.session.id).tokens?.total, 200)
})

test('closing waits for backfill but refuses its late persistence', async t => {
  const f = fixture(t), pending = deferred<ReturnType<typeof sample>>()
  f.reader.metrics = () => pending.promise
  const reading = f.service.read(f.session.id), closing = f.service.close()
  pending.resolve(sample(100)); await Promise.all([reading, closing])
  assert.equal(f.service.usage(f.session.id).tokens, null)
  await assert.rejects(f.service.read(f.session.id), /退出/)
})
