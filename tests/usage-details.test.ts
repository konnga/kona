import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { Store } from '../src/service/store.ts'
import { AgentProfiles } from '../src/service/agent-profiles.ts'
import { UsageDashboardService, aggregateDashboard } from '../src/service/usage-dashboard.ts'
import { createUsagePricer } from '../src/service/usage-pricing.ts'
import { usageDetailSchema, usagePriceRuleSchema, usageQuerySchema } from '../src/service/usage-query-schema.ts'
import type { UsageFact, UsagePriceRule, UsageQuery } from '../src/shared/usage-dashboard.ts'
import type { UsageRoot } from '../src/service/usage-store.ts'
const query: UsageQuery = { days: 7, timeZone: 'Asia/Shanghai' }
const root: UsageRoot = { id: 'test', agent: 'codex', profileId: '', label: 'Codex', path: '/logs' }
const fact = (id: string, at = Date.now() - 60000): UsageFact => ({ id, nativeId: 'native', at, model: 'gpt-6-astra', tokens: { input: 100, output: 20, cacheRead: 60, cacheWrite: 0, total: 120 }, requests: 1, singleRequest: true })
async function withService(run: (store: Store, service: UsageDashboardService) => Promise<void>) {
  const home = mkdtempSync(join(tmpdir(), 'kona-usage-details-')), store = new Store(home)
  const service = new UsageDashboardService(store, new AgentProfiles(store), () => [root])
  try { await run(store, service) } finally { await service.close(); store.close(); rmSync(home, { recursive: true, force: true }) }
}
function seed(store: Store, facts: UsageFact[], nativeTotal = 0) { store.usage.save(root, '/logs/native', 'v1', { nativeId: 'native', cwd: '/project', parentId: null, facts, issues: [], ...(nativeTotal ? { nativeTotal } : {}) }) }

test('detail pagination and groups share deduplication and costs; next page reuses numeric snapshot', async () => withService(async (store, service) => {
  const facts = Array.from({ length: 135 }, (_, i) => fact(`f-${i}`, Date.now() - 60000 - i))
  seed(store, facts, 20000)
  store.usage.save(root, '/logs/mirror', 'v1', { nativeId: 'native', cwd: '/project', parentId: null, facts, issues: [], nativeTotal: 20000 })
  store.usage.save(root, 'database:native', 'v1', { nativeId: 'native', cwd: '/project', parentId: null, facts: [{ ...fact('ledger'), tokens: null, totalOnly: 20050, fallback: true }], issues: [] })
  const dashboard = await service.read(query)
  assert.equal(dashboard.totals.tokens, 135 * 120 + 50)
  const original = store.usage.files.bind(store.usage); let reads = 0
  store.usage.files = roots => { reads++; return original(roots) }
  const first = await service.details({ query, view: 'records', limit: 50 }), firstReads = reads
  assert.deepEqual(first.totals, dashboard.totals); assert.equal(first.records.length, 50)
  const second = await service.details({ query, view: 'records', limit: 50, cursor: first.nextCursor! })
  assert.equal(reads, firstReads, 'next page must not load or traverse the numeric file index again')
  const third = await service.details({ query, view: 'records', limit: 50, cursor: second.nextCursor! })
  const records = [...first.records, ...second.records, ...third.records]
  assert.equal(new Set(records.map(record => record.id)).size, 136)
  assert.equal(records.reduce((n, record) => n + record.tokens, 0), dashboard.totals.tokens)
  assert(Math.abs(records.reduce((n, record) => n + (record.pricing.costUsd ?? 0), 0) - dashboard.totals.costUsd) < 1e-8)
  assert.equal(records.find(record => record.granularity === 'ledger')!.tokens, 50)
  const groups = await service.details({ query, view: 'models' })
  assert.equal(groups.rows.reduce((n, row) => n + row.tokens, 0), dashboard.totals.tokens)
  assert.equal(reads, firstReads)
  seed(store, [...facts, fact('new')], 20120)
  const continued = await service.details({ query, view: 'records', cursor: first.nextCursor! })
  assert.equal(continued.snapshot, first.snapshot, 'in-flight collection must not reorder an open snapshot')
  assert.deepEqual(continued.totals, first.totals)
  assert.notEqual((await service.details({ query, view: 'records' })).snapshot, first.snapshot)
}))

test('detail filtering keeps source, model, local hour and linked session identity', async () => withService(async (store, service) => {
  const project = store.addProject('/project'), session = store.createSession(project.id, 'codex'); store.nativeId(session.id, 'native')
  const at = Date.parse('2026-12-03T01:20:00Z')
  seed(store, [fact('one', at), { ...fact('two', at + 3600000), model: 'gpt-6.2-sol' }])
  const filtered: UsageQuery = { ...query, date: '2026-12-03', hour: 9, model: 'gpt-6-astra', scope: 'kona' }
  const groups = await service.details({ query: filtered, view: 'sessions' })
  assert.equal(groups.rows.length, 1); assert.equal(groups.rows[0]!.sessionId, session.id)
  const records = await service.details({ query: { ...filtered, session: groups.rows[0]!.id }, view: 'records' })
  assert.equal(records.records.length, 1); assert.equal(records.records[0]!.at, at)
  assert.equal(records.records[0]!.granularity, 'request')
  assert.equal(records.totals.tokens, (await service.read(filtered)).totals.tokens)
}))

test('pricing preview, persistence, reported precedence, restore, and stale edits', async () => withService(async (store, service) => {
  const facts = [fact('one'), { ...fact('reported'), reportedCostUsd: 3 }, { ...fact('missing'), model: 'private/model' }]
  seed(store, facts)
  const before = await service.read(query), rows = await service.details({ query, view: 'records', limit: 1 })
  const rule: UsagePriceRule = { source: 'codex', model: 'private/model', target: 'tencent/hy4-flash', rate: null }
  const preview = await service.previewPrice(rule, false, query)
  assert.equal(preview.tokens, 120); assert.equal(preview.beforeUnpriced, 120); assert.equal(preview.afterUnpriced, 0)
  assert.equal((await service.read(query)).totals.costUsd, before.totals.costUsd, 'preview must not mutate prices')
  await service.savePrice(rule, false, preview.revision)
  const after = await service.read(query)
  assert.equal(after.totals.tokens, before.totals.tokens); assert.equal(after.totals.unpricedTokens, 0)
  assert(Math.abs(after.totals.costUsd - before.totals.costUsd - preview.after) < 1e-8)
  await assert.rejects(service.details({ query, view: 'records', cursor: rows.nextCursor! }), /已更新/)
  await assert.rejects(service.savePrice(rule, false, preview.revision), /已变化/)
  assert.equal((await service.priceSettings()).rules[0]!.target, 'tencent/hy4-flash')
  const restored = await service.previewPrice(rule, true, query); await service.savePrice(rule, true, restored.revision)
  assert.deepEqual((await service.read(query)).totals, before.totals)
  const custom: UsagePriceRule = { source: 'codex', model: 'gpt-6-astra', target: null, rate: { input: 0, output: 0, cache_read: 0, cache_write: 0 } }
  const free = await service.previewPrice(custom, false, query)
  assert.equal(free.after, 3, 'reported fees are not overwritten by custom prices')
  assert.equal(free.afterUnpriced, 0)
}))

test('price explanations distinguish missing models, unknown cache, mappings and reported amounts', () => {
  const prices = createUsagePricer(null, [{ source: 'codex', model: 'custom', target: 'tencent/hy4-flash', rate: null }])
  assert.equal(prices.explain({ ...fact('a'), model: 'custom' }, 'codex').matchedModel, 'tencent/hy4-flash')
  assert.equal(prices.explain({ ...fact('a'), model: 'custom' }, 'codex').basis, 'custom')
  assert.equal(prices.explain({ ...fact('a'), model: null }, 'codex').reason, '原始记录未提供模型')
  assert.equal(prices.explain({ ...fact('a'), tokens: { ...fact('a').tokens!, cacheRead: null } }, 'codex').reason, '缓存分类不完整')
  assert.equal(prices.explain({ ...fact('a'), model: null, reportedCostUsd: 0 }, 'codex').basis, 'reported')
})

test('failed/partial attempts preserve last success and never advance collectedAt', async () => withService(async (store, service) => {
  seed(store, [fact('a')])
  store.usage.status(root, { agent: 'codex', label: 'Codex', files: 1, updatedAt: 1000, issues: [], state: 'success' })
  store.usage.status(root, { agent: 'codex', label: 'Codex', files: 1, updatedAt: 2000, issues: ['读取失败'], state: 'failed' })
  const failed = (await service.read(query))
  assert.equal(failed.collectedAt, 1000); assert.equal(failed.sources[0]!.attemptedAt, 2000); assert.equal(failed.sources[0]!.succeededAt, 1000)
  store.usage.status(root, { agent: 'codex', label: 'Codex', files: 1, updatedAt: 3000, issues: ['分批采集'], state: 'partial' })
  assert.equal((await service.read(query)).collectedAt, 1000)
  store.usage.status(root, { agent: 'codex', label: 'Codex', files: 1, updatedAt: 4000, issues: [], state: 'success' })
  assert.equal((await service.read(query)).collectedAt, 4000)
}))

test('native retry refreshes only its selected source and rejects arbitrary source paths', async () => {
  const home = mkdtempSync(join(tmpdir(), 'kona-usage-retry-')), store = new Store(join(home, 'data'))
  const roots = ['a', 'b'].map(id => ({ ...root, id, path: join(home, id) }))
  const service = new UsageDashboardService(store, new AgentProfiles(store), () => roots)
  try {
    for (const item of roots) { mkdirSync(item.path); writeFileSync(join(item.path, 'log.jsonl'), [
      { type: 'session_meta', payload: { id: item.id, cwd: '/project' } }, { type: 'turn_context', payload: { model: 'gpt-6-astra' } },
      { type: 'event_msg', timestamp: new Date().toISOString(), payload: { type: 'token_count', info: { total_token_usage: { input_tokens: 10, output_tokens: 2, total_tokens: 12 }, last_token_usage: { input_tokens: 10, output_tokens: 2, total_tokens: 12 } } } },
    ].map(row => JSON.stringify(row)).join('\n')) }
    await service.retrySource('a'); assert.equal(store.usage.files([roots[0]!]).length, 1); assert.equal(store.usage.files([roots[1]!]).length, 0)
    await assert.rejects(service.retrySource('/private/path'), /来源已变化/)
  } finally { await service.close(); store.close(); rmSync(home, { recursive: true, force: true }) }
})

test('usage request schemas bound pages, prices and query fields', () => {
  assert(!usageDetailSchema.safeParse({ query, view: 'records', limit: 10000 }).success)
  assert(!usageQuerySchema.safeParse({ ...query, path: '/secret' }).success)
  assert(!usagePriceRuleSchema.safeParse({ source: '', model: 'x', target: null, rate: { input: -1, output: 1 } }).success)
  assert(!usagePriceRuleSchema.safeParse({ source: '', model: 'x', target: 'y', rate: { input: 1, output: 1 } }).success)
})

test('aliases and custom rates persist across restart, account identities stay separate, and hourly preview stays scoped', async () => {
  const home = mkdtempSync(join(tmpdir(), 'kona-usage-rule-persist-'))
  let store = new Store(home), service = new UsageDashboardService(store, new AgentProfiles(store), () => [root, { ...root, id: 'account', profileId: 'second-account' }])
  try {
    const at = Date.parse('2026-12-03T01:20:00Z'), next = at + 3600000
    seed(store, [fact('a', at), fact('b', next)])
    store.usage.save({ ...root, id: 'account', profileId: 'second-account' }, '/logs/account', '1', { nativeId: 'native', cwd: '/project', parentId: null, facts: [fact('a', at)], issues: [] })
    const scoped = { ...query, date: '2026-12-03', hour: 9 }
    const rule: UsagePriceRule = { source: 'codex', model: 'gpt-6-astra', target: null, rate: { input: 2, output: 3, cache_read: .1, cache_write: 1 } }
    const preview = await service.previewPrice(rule, false, scoped)
    assert.equal(preview.records, 2)
    await service.savePrice(rule, false, preview.revision)
    const result = await service.details({ query: scoped, view: 'sessions' }); assert.equal(result.rows.length, 2)
    await service.close(); store.close(); store = new Store(home); service = new UsageDashboardService(store, new AgentProfiles(store), () => [root])
    assert.deepEqual((await service.priceSettings()).rules[0], rule)
    assert.equal((await service.read(scoped)).totals.costUsd, (40 * 2 + 20 * 3 + 60 * .1) / 1e6)
  } finally { await service.close(); store.close(); rmSync(home, { recursive: true, force: true }) }
})

test('price refresh invalidates a previously reviewed change', async () => withService(async (store, service) => {
  seed(store, [fact('a')])
  const rule: UsagePriceRule = { source: 'codex', model: 'gpt-6-astra', target: 'tencent/hy4-flash', rate: null }
  const preview = await service.previewPrice(rule, false, query)
  const internals = service as unknown as { pricing: { overlay: unknown } }
  internals.pricing.overlay = { exact: { 'tencent/hy4-flash': { input: 4, output: 8, cache_read: 1 } } }
  await assert.rejects(service.savePrice(rule, false, preview.revision), /价格表或计价设置已变化/)
}))
