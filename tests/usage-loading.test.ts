import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { Store } from '../src/service/store.ts'
import { AgentProfiles } from '../src/service/agent-profiles.ts'
import { UsageDashboardService, aggregateDashboard } from '../src/service/usage-dashboard.ts'
import { UsageDashboardLoader } from '../src/renderer/src/usage-dashboard-loader.ts'
import { usageCost, usagePricer, type PricingData } from '../src/service/usage-pricing.ts'
import type { UsageDashboard, UsageFact, UsageFile, UsageQuery } from '../src/shared/usage-dashboard.ts'
import type { UsageRoot } from '../src/service/usage-store.ts'

const query: UsageQuery = { days: 7, timeZone: 'UTC' }
const root: UsageRoot = { id: 'claude-test', agent: 'claude', profileId: '', path: '/logs', label: 'Claude' }
const fact: UsageFact = { id: 'fact', nativeId: 'native', at: Date.now() - 1000, model: 'claude-sonnet-4-5', tokens: { input: 150, output: 20, total: 170, cacheRead: 40, cacheWrite: 10 }, requests: 1 }
const file: UsageFile = { nativeId: 'native', cwd: '/project', parentId: null, facts: [fact], issues: [] }
const dashboard = (q = query): UsageDashboard => ({ ...aggregateDashboard(q, [], [], [], []), collectedAt: Date.now(), sources: [] })
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(done => { resolve = done }); return { promise, resolve } }

test('cached dashboard reads finish while collection is waiting on a slow source', async () => {
  const home = mkdtempSync(join(tmpdir(), 'kona-usage-loading-')), store = new Store(home)
  const service = new UsageDashboardService(store, new AgentProfiles(store), () => [root])
  const gate = deferred<void>()
  const internals = service as unknown as { collector: { active: boolean; refresh: () => Promise<void> }; external: { refresh: () => Promise<void> }; pricing: { refresh: () => Promise<void> } }
  Object.defineProperty(internals.collector, 'active', { get: () => true })
  internals.collector.refresh = () => gate.promise; internals.external.refresh = () => gate.promise; internals.pricing.refresh = () => gate.promise
  try {
    store.usage.save(root, '/logs/session', '1', file)
    const refreshing = service.read(query, true)
    const cached = await service.read(query)
    assert.equal(cached.totals.tokens, 170)
    store.usage.save(root, '/logs/session', '2', { ...file, facts: [{ ...fact, tokens: { ...fact.tokens!, input: 250, total: 270 } }] })
    gate.resolve(); assert.equal((await refreshing).totals.tokens, 270)
  } finally { gate.resolve(); await service.close(); store.close(); rmSync(home, { recursive: true, force: true }) }
})

test('numeric index cache invalidates for append, deletion and database replacement', () => {
  const home = mkdtempSync(join(tmpdir(), 'kona-usage-cache-')), store = new Store(home)
  try {
    store.usage.save(root, '/session', '1', file)
    assert.equal(store.usage.files([root])[0]!.facts[0]!.tokens!.total, 170)
    store.usage.save(root, '/session', '2', { ...file, facts: [] })
    assert.equal(store.usage.files([root])[0]!.facts.length, 0)
    store.usage.prune(root, new Set()); assert.equal(store.usage.files([root]).length, 0)
    store.usage.replaceDatabase(root, [{ path: 'database:native', file }], '3')
    assert.equal(store.usage.files([root])[0]!.facts.length, 1)
    store.usage.replaceDatabase(root, [], '4'); assert.equal(store.usage.files([root]).length, 0)
    assert.equal(store.usage.files([{ ...root, id: 'other-account' }]).length, 0)
  } finally { store.close(); rmSync(home, { recursive: true, force: true }) }
})

test('view loader shares cached reads and one collection across range changes and navigation', async () => {
  const gate = deferred<UsageDashboard>(), calls: [number, boolean][] = []
  let now = Date.now()
  const loader = new UsageDashboardLoader(async (q, refresh) => { calls.push([q.days, !!refresh]); return refresh ? gate.promise : dashboard(q) }, () => now)
  const first = loader.read(query), again = loader.read(query)
  assert.equal(first, again)
  await first
  assert(loader.peek(query)); assert.equal((await loader.read(query)).query.days, 7)
  assert.equal(calls.length, 1)
  const refresh = loader.refresh(query), range = { ...query, days: 30 as const }
  assert.equal(refresh, loader.refresh(range))
  assert.equal((await loader.read(range)).query.days, 30)
  assert(loader.peek(query))
  gate.resolve({ ...dashboard(), collectedAt: now + 1 }); await refresh
  assert.equal(loader.peek(query)!.collectedAt, now + 1)
  assert.equal(loader.peek(range), undefined)
  now += 60001
  assert(loader.shouldRefresh); await loader.read(query)
  assert.deepEqual(calls, [[7, false], [7, true], [30, false], [7, false]])
  loader.setContext('new-session-association'); assert.equal(loader.peek(query), undefined)
  await loader.read(query); loader.setContext('new-session-association'); assert(loader.peek(query))
  now += 86400000; assert.equal(loader.peek(query), undefined)
})

test('a read from before refresh cannot replace the refreshed view cache', async () => {
  const old = deferred<UsageDashboard>(), fresh = { ...dashboard(), collectedAt: 123 }
  const loader = new UsageDashboardLoader((_query, refresh) => refresh ? Promise.resolve(fresh) : old.promise)
  const pending = loader.read(query)
  await loader.refresh(query)
  old.resolve({ ...fresh, collectedAt: 1 }); await pending
  assert.equal(loader.peek(query)!.collectedAt, 123)
})

test('per-query price lookup preserves reported cost, cache TTL and new pricing snapshots', () => {
  const prices: PricingData = { exact: { 'anthropic/claude-sonnet-4-5': { input: 3, output: 15, cache_read: .3, cache_write: 3.75 } } }
  const calculate = usagePricer(prices)
  for (const value of [fact, { ...fact, cacheWriteHour: 10 }, { ...fact, model: 'unknown' }, { ...fact, tokens: { ...fact.tokens!, cacheRead: null } }, { ...fact, reportedCostUsd: 7 }]) assert.equal(calculate(value, 'claude'), usageCost(value, 'claude', prices))
  const newer = { exact: { 'anthropic/claude-sonnet-4-5': { input: 10, output: 30, cache_read: 1, cache_write: 12.5 } } }
  assert.notEqual(usagePricer(newer)(fact, 'claude'), calculate(fact, 'claude'))
})
