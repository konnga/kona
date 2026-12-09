import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, symlinkSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { zstdCompressSync } from 'node:zlib'
import { randomBytes } from 'node:crypto'
import { UsageParser } from '../src/service/usage-parsers.ts'
import { UsageCollector, readUsageFile, usageRoots } from '../src/service/usage-collector.ts'
import { aggregateDashboard, usageDays } from '../src/service/usage-dashboard.ts'
import { usageCost } from '../src/service/usage-pricing.ts'
import { usageHeatmap, usageSparkline, usageCacheRate, usageRequests, usageBreakdown } from '../src/renderer/src/usage-presentation.ts'
import { Store } from '../src/service/store.ts'
import type { IndexedUsageFile, UsageRoot } from '../src/service/usage-store.ts'
import type { UsageQuery } from '../src/shared/usage-dashboard.ts'

const at = Date.now() - 10000, stamp = new Date(at).toISOString(), cwd = '/work/kona'
const query: UsageQuery = { days: 7, timeZone: 'Asia/Shanghai' }
const source: UsageRoot = { id: 'root', path: '/logs', agent: 'claude', profileId: '', label: 'Claude' }
const claude = (output = 20, id = 'msg-1', extra = {}) => ({ type: 'assistant', sessionId: 'native-1', cwd, timestamp: stamp, message: { id, model: 'claude-sonnet-4-5', usage: { input_tokens: 100, output_tokens: output, cache_read_input_tokens: 40, cache_creation_input_tokens: 10, cache_creation: { ephemeral_5m_input_tokens: 10, ephemeral_1h_input_tokens: 0 } }, content: [{ type: 'text', text: 'private-body-never-save' }], ...extra } })
function parse(agent: UsageRoot['agent'], rows: unknown[]) { const p = new UsageParser(agent); rows.forEach(r => p.line(JSON.stringify(r))); return p.finish() }
function indexed(agent: UsageRoot['agent'], rows: unknown[], profileId = ''): IndexedUsageFile { return { ...parse(agent, rows), source: { ...source, agent, profileId }, path: '/logs/session.jsonl', updatedAt: at } }
const codexMeta = (id = 'native-1', parent?: string) => ({ type: 'session_meta', payload: { id, cwd, forked_from_id: parent } })
const context = (model = 'gpt-5.2') => ({ type: 'turn_context', payload: { model } })
const count = (input: number, output: number, when = at, lastInput = input, lastOutput = output) => ({ type: 'event_msg', timestamp: new Date(when).toISOString(), payload: { type: 'token_count', info: { total_token_usage: { input_tokens: input, output_tokens: output, total_tokens: input + output, cached_input_tokens: 0 }, last_token_usage: { input_tokens: lastInput, output_tokens: lastOutput, total_tokens: lastInput + lastOutput, cached_input_tokens: 0 } } } })

test('Claude streaming fragments replace measurements, preserve cache subsets and strip bodies', () => {
  const parsed = parse('claude', [claude(2), claude(20), claude(20), claude(20, 'msg-1', { usage: null })])
  assert.equal(parsed.facts.length, 1)
  assert.deepEqual(parsed.facts[0]!.tokens, { input: 150, output: 20, total: 170, cacheRead: 40, cacheWrite: 10 })
  assert(!JSON.stringify(parsed).includes('private-body'))
  assert.equal(usageCost(parsed.facts[0]!), (100 * 3 + 20 * 15 + 40 * .3 + 10 * 3.75) / 1e6)
})
test('Codex repeated cumulative events, model switches and resets never double count', () => {
  const result = parse('codex', [codexMeta(), context(), count(100, 20), count(100, 20), context('gpt-5.1'), count(150, 30, at + 1, 50, 10), count(10, 2, at + 2)])
  assert.deepEqual(result.facts.map(f => f.tokens?.total ?? null), [120, 60, 12])
  assert.deepEqual(result.facts.map(f => f.model), ['gpt-5.2', 'gpt-5.1', 'gpt-5.1'])
  assert.deepEqual(result.facts.map(f => f.requests), [1, 1, 1])
})
test('unknown and invalid telemetry remain unknown; missing models are not guessed', () => {
  const result = parse('claude', [claude(20, 'one', { usage: undefined }), claude(-1, 'two'), claude(20, 'three', { model: undefined })])
  assert.equal(result.facts[0]!.tokens, null)
  assert.equal(result.facts[1]!.tokens, null)
  assert.equal(result.facts[2]!.model, null)
  for (const fact of result.facts) assert.equal(usageCost(fact), null)
  const fake = { ...parse('claude', [claude()]).facts[0]!, model: '__proto__' }
  assert.equal(usageCost(fake), null)
})
test('Codex fork replays use matching ancestor events, not the parent current event count', () => {
  const parent = indexed('codex', [codexMeta('parent'), context(), count(100, 20), count(180, 40, at + 2, 80, 20)])
  const fork = indexed('codex', [codexMeta('child', 'parent'), context(), count(100, 20), count(130, 25, at + 1, 30, 5)])
  const result = aggregateDashboard(query, [fork, parent], [], [], [])
  assert.equal(result.totals.tokens, 255)
  assert.equal(result.totals.records, 3)
  const missing = aggregateDashboard(query, [fork], [], [], [])
  assert.equal(missing.totals.tokens, 0)
  assert.match(missing.notices.join(), /父记录/)
})
test('Codex ledger gaps use a retained model rate and stay unclassified', () => {
  const ledger = { id: 'ledger', nativeId: 'ledger-thread', at, model: 'gpt-5.2-codex', tokens: null, totalOnly: 1_000_000, fallback: true, requests: null }
  const file = { ...indexed('codex', [codexMeta(), context('gpt-5.2-codex')]), nativeId: 'ledger-thread', facts: [ledger] }
  const result = aggregateDashboard(query, [file], [], [], [])
  assert.equal(result.totals.tokens, 1_000_000)
  assert.equal(result.totals.unsplitTokens, 1_000_000)
  assert.equal(result.totals.pricedTokens, 1_000_000)
  assert.equal(result.totals.unpricedTokens, 0)
  assert(result.totals.costUsd > 0)
  assert.equal(usageCost(ledger, 'workbuddy'), null)
  assert.equal(usageCost({ ...ledger, model: null }, 'codex'), null)
})
test('native coverage excludes runtime fallback, retains real run counts, and respects account identity', () => {
  const dir = mkdtempSync(join(tmpdir(), 'kona-usage-test-')), store = new Store(dir)
  try {
    const project = store.addProject(cwd), session = store.createSession(project.id, 'claude')
    store.nativeId(session.id, 'native-1')
    const runId = store.startRun(session.id, 'secret')
    store.endRun(runId, 'completed')
    store.runResults.turnSummary(runId, { status: 'completed', tokens: { input: 150, output: 20, total: 170, cacheRead: 40, cacheWrite: 10 } })
    let result = aggregateDashboard(query, [indexed('claude', [claude()])], store.usage.runs(), store.sessions(), store.projects())
    assert.equal(result.totals.tokens, 170); assert.equal(result.runs, 1)
    assert.equal(result.sessions[0]!.sessionId, session.id)
    result = aggregateDashboard(query, [indexed('claude', [claude()], 'other-account')], store.usage.runs(), store.sessions(), store.projects())
    assert.equal(result.totals.tokens, 340)
    result = aggregateDashboard({ ...query, scope: 'kona' }, [indexed('claude', [claude()], 'other-account')], store.usage.runs(), store.sessions(), store.projects())
    assert.equal(result.totals.tokens, 170); assert.equal(result.models[0]!.id, 'unknown')
    assert.equal(result.totals.pricedTokens, 0)
  } finally { store.close(); rmSync(dir, { recursive: true, force: true }) }
})
test('project filters do not merge unrelated directories with the same basename', () => {
  const a = indexed('claude', [claude()]), b = indexed('claude', [{ ...claude(20, 'other'), sessionId: 'other', cwd: '/elsewhere/kona' }])
  const result = aggregateDashboard(query, [a, b], [], [], [])
  assert.equal(result.projects.length, 2)
  const filtered = aggregateDashboard({ ...query, project: result.projects[0]!.id }, [a, b], [], [], [])
  assert.equal(filtered.totals.tokens, 170)
  assert.equal(aggregateDashboard({ ...query, scope: 'kona' }, [a, b], [], [], []).totals.records, 0)
})
test('project model segments keep equal model names separate by Agent source', () => {
  const codex = indexed('codex', [codexMeta(), context('shared-model'), count(100, 20)])
  const claudeFile = indexed('claude', [claude(20, 'shared', { model: 'shared-model' })])
  const project = { id: 'project', name: 'Kona', path: cwd, createdAt: at }
  const result = aggregateDashboard(query, [codex, claudeFile], [], [], [project])
  const segments = result.projectModels.project!
  assert.equal(segments.length, 2)
  assert.equal(new Set(segments.map(row => row.id)).size, 2)
  assert(segments.every(row => row.label === 'shared-model'))
  assert.deepEqual(new Set(segments.map(row => row.source)), new Set(['codex', 'claude']))
  assert.equal(segments.reduce((sum, row) => sum + row.tokens, 0), result.projects[0]!.tokens)
})
test('timezone windows use calendar dates across DST and midnight boundaries', () => {
  const now = Date.parse('2026-11-02T06:30:00Z')
  assert.deepEqual(usageDays({ days: 7, timeZone: 'America/New_York' }, now).days, ['2026-10-27', '2026-10-28', '2026-10-29', '2026-10-30', '2026-10-31', '2026-11-01', '2026-11-02'])
  assert.equal(usageDays({ days: 1, timeZone: 'Asia/Shanghai' }, Date.parse('2026-11-02T16:00:00Z')).from, '2026-11-03')
})
test('year heatmap preserves dates, unknown values and week boundaries; sparklines break at missing data', () => {
  const result = aggregateDashboard({ days: 365, timeZone: 'Asia/Shanghai' }, [], [], [], [], Date.parse('2026-12-08T00:00:00Z'))
  assert.equal(result.daily.length, 365)
  const last = result.daily.at(-1)!
  last.records = 1; last.unknownRecords = 1
  const weeks = usageHeatmap(result.daily)
  assert.equal(weeks.length, 53)
  assert.equal(weeks[0]!.id, '2025-12-08')
  assert.equal(weeks.at(-1)!.values['1'], null, 'Tuesday is unknown rather than zero')
  assert.equal(weeks.at(-1)!.values['0'], 0, 'Monday has no recorded consumption')
  assert.equal(weeks.at(-1)!.values['2'], null, 'future Wednesday is outside the dataset')
  assert.equal((usageSparkline([1, null, 3]).match(/M/g) ?? []).length, 2)
})
test('Pi branches preserve message identity and DSH counts committed messages only', () => {
  const pi = indexed('pi', [{ type: 'session', version: 3, id: 'pi', cwd }, { type: 'message', id: 'm', timestamp: stamp, message: { role: 'assistant', model: 'gpt-5.2', usage: { input: 100, output: 20, cacheRead: 40, cacheWrite: 0, totalTokens: 160 } } }])
  const copy = { ...pi, nativeId: 'branch', facts: pi.facts.map(f => ({ ...f, nativeId: 'branch' })) }
  assert.equal(aggregateDashboard(query, [pi, copy], [], [], []).totals.tokens, 160)
  const dsh = parse('dsh', [{ type: 'session', id: 'dsh', cwd }, { type: 'assistant/chunk', time: at, data: { usage: { inputTokens: 999 } } }, { type: 'assistant/message', time: at, data: { message: { id: 'm', source: { model: 'deepseek-v3.2' } }, usage: { inputTokens: 100, outputTokens: 20, cacheReadTokens: 40, cacheWriteTokens: 0, totalTokens: 160 } } }])
  assert.equal(dsh.facts.length, 1); assert.equal(dsh.facts[0]!.tokens?.total, 160)
})
test('long contexts and default Claude cache writes receive standard-price estimates', () => {
  const fact = parse('claude', [claude()]).facts[0]!
  assert.equal(usageCost({ ...fact, cacheWriteHour: null }), usageCost(fact))
  assert.equal(usageCost({ ...fact, tokens: { input: 200000, output: 20, total: 200020, cacheRead: 0, cacheWrite: 0 } }), (200000 * 3 + 20 * 15) / 1e6)
})
test('unknown runtime cache fields remain unknown after aggregation', () => {
  const file = indexed('claude', [claude()])
  file.facts[0]!.tokens!.cacheRead = null
  const result = aggregateDashboard(query, [file], [], [], [])
  assert.equal(result.totals.tokens, 170)
  assert.equal(result.totals.cacheRead, null)
  assert.equal(result.totals.pricedTokens, 0)
})
test('mixed measured, estimated and incomplete records preserve a disjoint token breakdown', () => {
  const measured = indexed('claude', [claude()])
  const estimate = { ...measured, source: { ...source, agent: 'antigravity' }, facts: [{ ...measured.facts[0]!, id: 'estimate', estimated: true, tokens: { input: 30, output: 10, total: 40, cacheRead: 0, cacheWrite: 0 } }] }
  const partial = { ...measured, facts: [{ ...measured.facts[0]!, id: 'partial', tokens: { input: 100, output: 20, total: 120, cacheRead: 25, cacheWrite: null } }] }
  const unsplit = { ...measured, facts: [{ ...measured.facts[0]!, id: 'unsplit', tokens: null, totalOnly: 50 }] }
  const missing = { ...measured, facts: [{ ...measured.facts[0]!, id: 'missing', tokens: null }] }
  const result = aggregateDashboard(query, [measured, estimate, partial, unsplit, missing], [], [], [])
  const expected = { input: 130, output: 50, cacheRead: 65, cacheWrite: 10, unclassified: 125 }
  assert.equal(result.totals.tokens, 380)
  assert.equal(result.totals.cacheRead, null)
  assert.equal(result.totals.cacheWrite, null)
  assert.equal(result.totals.estimatedTokens, 40)
  assert.equal(result.totals.cacheSampleInput, 250, 'estimates stay outside measured cache samples')
  assert.deepEqual(usageBreakdown(result.totals), expected)
  assert.equal(Object.values(expected).reduce((sum, value) => sum + value, 0), result.totals.tokens)
  assert.deepEqual(result.daily.find(day => day.records)!.breakdown, expected)
  assert.deepEqual(result.hourly.find(hour => hour.records)!.breakdown, expected)
  assert.deepEqual(result.projects[0]!.breakdown, expected)
  const measuredAndEstimate = aggregateDashboard(query, [measured, estimate], [], [], []).totals
  assert.deepEqual(usageBreakdown(measuredAndEstimate), { input: 130, output: 30, cacheRead: 40, cacheWrite: 10, unclassified: 0 })
  assert.match(usageCacheRate(measuredAndEstimate), /26.7%/)
})
test('daily models, price, requests and measured cache ratio agree with the filtered aggregate', () => {
  const codex = indexed('codex', [codexMeta(), context(), count(240000, 20), count(240000, 20)])
  const claudeFile = indexed('claude', [claude(), claude(20, 'missing', { usage: undefined })])
  const result = aggregateDashboard(query, [codex, claudeFile], [], [], [])
  const day = result.daily.find(day => day.records)!
  assert.equal(day.tokens, result.totals.tokens)
  assert.equal(day.costUsd, result.totals.costUsd)
  assert.equal(day.pricedTokens, 240190)
  assert.equal(day.models.length, 2)
  assert.equal(day.models.reduce((sum, row) => sum + row.tokens, 0), day.tokens)
  assert.equal(day.requests, 3)
  assert.equal(day.cacheRead, null)
  assert.equal(day.cacheSampleInput, 240150)
  assert.equal(day.cacheSampleRead, 40)
  assert.match(usageCacheRate(day), /已知样本命中率/)
  assert.equal(usageRequests(day), '3 次请求')
  const onlyClaude = aggregateDashboard({ ...query, agent: 'claude' }, [codex, claudeFile], [], [], [])
  assert.equal(usageCacheRate(onlyClaude.totals), '已知样本命中率 26.7%')
  assert.equal(onlyClaude.daily.find(day => day.records)!.models.length, 1)
})
test('known routing prefixes and model case use explicit standard rates; unknown aliases are not guessed', () => {
  const fact = parse('claude', [claude(20, 'one', { model: 'workbuddy/deepseek-v4.1-flash', usage: { input_tokens: 100, output_tokens: 20, cache_read_input_tokens: 40 } })]).facts[0]!
  assert.equal(usageCost(fact), (100 * .15 + 20 * .6 + 40 * .003) / 1e6)
  assert.equal(usageCost({ ...fact, model: 'GLM-5.3-Flash' }), usageCost({ ...fact, model: 'zai/glm-5.3-flash' }))
  assert.notEqual(usageCost({ ...fact, model: 'zai/glm-5.3' }), usageCost({ ...fact, model: 'zhipuai/glm-5.3' }))
  assert.equal(usageCost({ ...fact, model: 'workbuddy/hy4free' }), null)
})
test('a parser version change refreshes unchanged numeric indexes and persists Codex request counts', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kona-usage-upgrade-')), root = { ...source, agent: 'codex' as const, path: join(dir, 'logs') }
  mkdirSync(root.path)
  const path = join(root.path, 'session.jsonl'), rows = [codexMeta(), context(), count(100, 20)]
  writeFileSync(path, rows.map(v => JSON.stringify(v)).join('\n') + '\n')
  const store = new Store(dir), collector = new UsageCollector(store.usage)
  try {
    const previous = parse('codex', rows), stats = statSync(path)
    previous.facts[0]!.requests = null
    store.usage.save(root, path, [stats.dev, stats.ino, stats.size, stats.mtimeMs, stats.ctimeMs].join(':'), previous)
    await collector.refresh([root], true)
    assert.equal(store.usage.files([root])[0]!.facts[0]!.requests, 1)
    await collector.refresh([root], true)
    assert.equal(aggregateDashboard(query, store.usage.files([root]), [], [], []).totals.requests, 1)
  } finally { await collector.close(); store.close(); rmSync(dir, { recursive: true, force: true }) }
})
test('collector survives replay, incomplete append, correction, deletion and restart without copying text', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kona-usage-collect-')), root = { ...source, path: join(dir, 'logs') }
  mkdirSync(root.path)
  const path = join(root.path, 'session.jsonl')
  let store = new Store(dir), collector = new UsageCollector(store.usage)
  try {
    writeFileSync(path, JSON.stringify(claude(2)) + '\n')
    await collector.refresh([root], true)
    assert.equal(store.usage.files([root])[0]!.facts[0]!.tokens?.total, 152)
    await collector.refresh([root], true)
    assert.equal(store.usage.files([root]).length, 1)
    writeFileSync(path, JSON.stringify(claude()) + '\n{"type":')
    await collector.refresh([root], true)
    assert.equal(store.usage.files([root])[0]!.facts[0]!.tokens?.total, 170)
    writeFileSync(path, JSON.stringify(claude()) + '\n' + JSON.stringify(claude(10, 'msg-2')) + '\n')
    await collector.refresh([root], true)
    assert.equal(store.usage.files([root])[0]!.facts.length, 2)
    await collector.close(); store.close()
    store = new Store(dir); collector = new UsageCollector(store.usage)
    await collector.refresh([root], true)
    assert.equal(aggregateDashboard(query, store.usage.files([root]), [], [], []).totals.tokens, 330)
    assert(!readFileSync(join(dir, 'kona.sqlite')).includes(Buffer.from('private-body-never-save')))
    rmSync(path); await collector.refresh([root], true)
    assert.equal(store.usage.files([root]).length, 0)
  } finally { await collector.close(); store.close(); rmSync(dir, { recursive: true, force: true }) }
})
test('compressed DSH files are bounded, and symlinks cannot escape the source root', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kona-usage-zstd-')), root = { ...source, agent: 'dsh' as const, path: join(dir, 'logs') }
  mkdirSync(root.path)
  try {
    const content = [{ type: 'session', id: 'native', cwd }, { type: 'assistant/message', time: at, data: { message: { id: 'm', source: { model: 'deepseek-v3.2' } }, usage: { inputTokens: 10, outputTokens: 5 } } }].map(v => JSON.stringify(v) + '\n').join('')
    const path = join(root.path, 'session.v3.jsonl.zstd')
    // Incompressible text forces the decoder to retain chunks across multiple file reads.
    const compressed = zstdCompressSync(content + JSON.stringify({ type: 'ignored', text: randomBytes(150000).toString('hex') }) + '\n')
    assert(compressed.length > 65536)
    writeFileSync(path, compressed)
    const result = await readUsageFile(path, root, new AbortController().signal)
    assert.equal(result.file.facts[0]!.tokens?.total, 15)
    writeFileSync(join(dir, 'outside.jsonl'), content)
    symlinkSync(join(dir, 'outside.jsonl'), join(root.path, 'link.jsonl'))
    await assert.rejects(readUsageFile(join(root.path, 'link.jsonl'), root, new AbortController().signal), /不属于/)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})
test('source inventory includes isolated accounts without mutating process environment', () => {
  const env = { CODEX_HOME: '/custom/codex' }
  const roots = usageRoots('/kona', [{ id: 'profile', agentId: 'codex', name: 'second', kind: 'api', endpoint: 'https://example.test', model: 'model', createdAt: 1 }], env, '/user')
  assert(roots.some(r => r.path === '/custom/codex/sessions'))
  assert(roots.some(r => r.path === '/kona/accounts/profile/sessions' && r.profileId === 'profile'))
  assert.deepEqual(env, { CODEX_HOME: '/custom/codex' })
})
