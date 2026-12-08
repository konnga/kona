import test from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, copyFileSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { codexUsageWindows, antigravityUsageWindows, claudeUsageWindows, readAgentUsage, antigravityUsageVersion, antigravityUsageFailure, usageRetryAt } from '../src/service/agents/usage'
import { AgentUsageReader, type UsageContext } from '../src/service/agent-usage'
import { usageRemaining, visibleAgentUsage, USAGE_FRESH_MS, USAGE_STALE_MS, USAGE_LIMITED_STALE_MS } from '../src/shared/agent-usage'
import { agentUsageContext, usageHeadline, usageRequestFailure, usageStateLabel } from '../src/renderer/src/agent-usage'
import { Manager } from '../src/service/manager'
import { Store } from '../src/service/store'
import type { AgentInfo } from '../src/shared/protocol'
const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))
const agent: AgentInfo = { id: 'codex', name: 'Codex', command: '/fixture', version: '1', installed: true, supported: true, transport: 'codex', detail: '', probe: null }
const window = { id: 'one', group: 'Codex', label: '5h', durationMinutes: 300, usedPercent: 13, resetsAt: null }
const context = (profileId = ''): UsageContext => ({ agent, profileId, revision: '', cwd: tmpdir(), environment: async () => ({}) })

test('an older preload or service is a restart requirement rather than a provider quota failure, without exposing errors', () => {
  for (const [error, hasBridge] of [[null, false], [new Error("Error invoking remote method 'runtime:call': Error: 请求参数无效"), true], [new Error('正在使用上一版本的后台。'), true]] as const) {
    const result = usageRequestFailure('antigravity', 'account-one', error, hasBridge)
    assert.equal(result.state, 'update-required'); assert.equal(result.profileId, 'account-one'); assert.equal(usageStateLabel(result, false), '需重启'); assert.deepEqual(result.windows, [])
  }
  const failed = usageRequestFailure('codex', '', new Error('PRIVATE_TOKEN: network error'))
  assert.equal(failed.state, 'unavailable'); assert(!JSON.stringify(failed).includes('PRIVATE_TOKEN'))
})

test('quota parsing preserves provider groups and real windows, rejects malformed numbers, and never invents missing reset times', () => {
  const windows = codexUsageWindows({ rateLimits: { primary: { usedPercent: 12, windowDurationMins: 300 }, secondary: { usedPercent: 0, windowDurationMins: 1440, resetsAt: 0 } } })
  assert.equal(windows[0]?.label, '5h'); assert.equal(windows[1]?.label, '1d'); assert.equal(windows[1]?.resetsAt, null)
  for (const value of [-1, 101, '20', NaN, Infinity, null]) assert.deepEqual(codexUsageWindows({ rateLimits: { primary: { usedPercent: value, windowDurationMins: 300 } } }), [])
  const multiple = codexUsageWindows({ rateLimits: { primary: { usedPercent: 99, windowDurationMins: 300 } }, rateLimitsByLimitId: { codex: { limitName: 'Codex', primary: { usedPercent: 10, windowDurationMins: 300 }, secondary: { usedPercent: 20, windowDurationMins: 10080 } }, review: { limitName: 'Review', primary: { usedPercent: 30, windowDurationMins: 10080 } } } })
  assert.equal(multiple.length, 3); assert.deepEqual(usageHeadline(multiple).map(value => value.group), ['Codex', 'Codex'])
  const agy = antigravityUsageWindows({ status: 'SUCCESS', num_turns: 0, command: { name: 'usage', data: { groups: [{ name: 'Gemini', buckets: [{ id: 'one', window: '5h', remaining_fraction: 0.87 }, { id: 'two', window: 'weekly', remaining_fraction: 0, reset_time: '1970-01-01T00:00:00Z' }, { disabled: true, remaining_fraction: 1 }, { remaining_fraction: 1.1 }] }] } } })
  assert.equal(agy.length, 2); assert.equal(usageRemaining(agy[0]!), 87); assert.equal(usageRemaining(agy[1]!), 0); assert.equal(agy[1]?.resetsAt, null)
  assert.deepEqual(antigravityUsageWindows({ status: 'SUCCESS', num_turns: 1, result: 'quota: 99%' }), [])
  assert.deepEqual(claudeUsageWindows({ five_hour: null, seven_day: { utilization: 0 }, seven_day_sonnet: { utilization: 42 }, extra_usage: { utilization: 50 } }).map(value => value.group), ['Claude', 'sonnet'])
})
test('quota cache shares concurrent reads, separates accounts, forces manual refresh, preserves stale samples, and cancels on invalidation', async t => {
  let now = 1000000, reads = 0, fail = false
  t.mock.method(Date, 'now', () => now)
  const reader = new AgentUsageReader(async () => { reads++; await sleep(5); return fail ? { state: 'unavailable', windows: [], detail: 'read failed' } : { state: 'ready', detail: 'native', windows: [window] } })
  const [first, second] = await Promise.all([reader.get(context()), reader.get(context())]); assert.deepEqual(first, second); assert.equal(reads, 1)
  await reader.get(context()); assert.equal(reads, 1)
  await reader.get(context(), true); assert.equal(reads, 2)
  await reader.get(context('other-account')); assert.equal(reads, 3)
  now += 16000; fail = true
  const stale = await reader.get(context(), true); assert.equal(stale.state, 'stale'); assert.equal(stale.updatedAt, first.updatedAt); assert.equal(stale.windows[0]?.usedPercent, 13)
  now += 60001; fail = false; assert.equal((await reader.get(context())).state, 'ready')
  const before = reads; await reader.get({ ...context(), profileKind: 'api', profileId: 'api' }); assert.equal(reads, before)
  await reader.close(); assert.equal(reader.activeCount(), 0); await assert.rejects(reader.get(context()), /退出/)
  let cancelled = false
  const pending = new AgentUsageReader(async (_id, _command, _cwd, _env, signal) => { await new Promise<void>(resolve => signal.addEventListener('abort', () => { cancelled = true; resolve() }, { once: true })); return { state: 'unavailable', detail: '', windows: [] } })
  const read = pending.get(context()); await sleep(5); pending.invalidate('codex'); await read; assert(cancelled); await pending.close()
})
test('native quota adapters execute only quota/account reads and release cancelled processes; synthetic protocol fixture', async () => {
  const home = mkdtempSync(join(tmpdir(), 'kona-usage-')), command = join(home, 'usage-agent')
  copyFileSync(new URL('./fixtures/agent-usage-agent.mjs', import.meta.url), command); chmodSync(command, 0o755)
  const env = { KONA_USAGE_FIXTURE_HOME: home }
  try {
    for (const id of ['codex', 'antigravity'] as const) {
      const result = await readAgentUsage(id, command, home, env, new AbortController().signal)
      assert.equal(result.state, 'ready'); assert(result.windows.length >= 2)
      assert(!JSON.stringify(result).includes('PRIVATE_'))
    }
    writeFileSync(join(home, 'mode'), 'api'); assert.equal((await readAgentUsage('codex', command, home, env, new AbortController().signal)).state, 'unsupported')
    writeFileSync(join(home, 'mode'), 'signed-out'); assert.equal((await readAgentUsage('codex', command, home, env, new AbortController().signal)).state, 'signed-out')
    writeFileSync(join(home, 'mode'), 'prompt'); assert.equal((await readAgentUsage('antigravity', command, home, env, new AbortController().signal)).state, 'unsupported')
    writeFileSync(join(home, 'mode'), 'login')
    const login = await readAgentUsage('antigravity', command, home, env, new AbortController().signal)
    assert.equal(login.state, 'signed-out'); assert.equal(login.automaticPaused, true); assert(!JSON.stringify(login).includes('PRIVATE_LOGIN_URL'))
    writeFileSync(join(home, 'mode'), 'limited')
    const limited = await readAgentUsage('antigravity', command, home, env, new AbortController().signal)
    assert.equal(limited.failureKind, 'rate-limited'); assert(limited.retryAt! > Date.now()); assert(!JSON.stringify(limited).includes('PRIVATE_DIAGNOSTIC'))
    const beforeOld = readFileSync(join(home, 'calls'), 'utf8')
    writeFileSync(join(home, 'mode'), 'old-version')
    assert.equal((await readAgentUsage('antigravity', command, home, env, new AbortController().signal)).failureKind, 'version')
    assert.equal(readFileSync(join(home, 'calls'), 'utf8'), beforeOld, 'unsupported versions never launch /usage')
    assert.equal(antigravityUsageVersion('agy 1.1.11'), true); assert.equal(antigravityUsageVersion('v2.0.0'), true); assert.equal(antigravityUsageVersion('1.1.10'), false)
    assert.equal(antigravityUsageFailure('', 'Authentication required. Please visit the URL https://private.invalid/token').automaticPaused, true)
    writeFileSync(join(home, 'mode'), 'hold')
    for (const id of ['codex', 'antigravity'] as const) { const abort = new AbortController(), job = readAgentUsage(id, command, home, env, abort.signal); await sleep(100); const started = Date.now(); abort.abort(); assert.equal((await job).state, 'unavailable'); assert(Date.now() - started < 2500) }
    assert.doesNotMatch(readFileSync(join(home, 'calls'), 'utf8'), /turn\/start|thread\/start|sessions|send/)
    const agyCalls = readFileSync(join(home, 'calls'), 'utf8').trim().split('\n').map(line => JSON.parse(line)).filter(call => call.args?.includes('/usage'))
    assert(agyCalls.every(call => call.updaterDisabled))
  } finally { rmSync(home, { recursive: true, force: true }) }
})
test('usage follows session-bound profile after changing the default and rejects another agent session', async () => {
  const home = mkdtempSync(join(tmpdir(), 'kona-usage-profile-')), project = join(home, 'project'), command = join(home, 'usage-agent')
  mkdirSync(project); copyFileSync(new URL('./fixtures/agent-usage-agent.mjs', import.meta.url), command); chmodSync(command, 0o755)
  const previous = process.env.KONA_USAGE_FIXTURE_HOME; process.env.KONA_USAGE_FIXTURE_HOME = home
  const store = new Store(join(home, 'data')), manager = new Manager(store, () => {})
  try {
    await manager.configureAgent('codex', command)
    const p = await manager.addProject(project)
    const profile = await manager.addAgentProfile({ id: crypto.randomUUID(), agentId: 'codex', name: 'API account', kind: 'api', endpoint: 'https://example.invalid/v1', model: 'test-model', createdAt: Date.now() })
    await manager.selectAgentProfile('codex', profile.id)
    const session = store.createSession(p.id, 'codex'); manager.profiles.bind(session.id)
    await manager.selectAgentProfile('codex', '')
    const usage = await manager.agentUsage('codex', session.id)
    assert.equal(usage.profileId, profile.id); assert.equal(usage.state, 'unsupported'); assert.deepEqual(usage.windows, [])
    assert.equal((await manager.agentUsage('codex')).state, 'ready')
    assert.throws(() => manager.agentUsage('antigravity', session.id), /不匹配/)
    const current = manager.snapshot().agents.find(agent => agent.id === 'codex')!
    assert.notEqual(agentUsageContext(current, session), agentUsageContext(current, null))
  } finally { await manager.close(); if (previous === undefined) delete process.env.KONA_USAGE_FIXTURE_HOME; else process.env.KONA_USAGE_FIXTURE_HOME = previous; rmSync(home, { recursive: true, force: true }) }
})

test('automatic quota reads use five-minute freshness, poll independently, and back off failures without blocking manual refresh', async t => {
  let now = 1000000, calls = 0, fail = false
  t.mock.method(Date, 'now', () => now)
  const reader = new AgentUsageReader(async () => { calls++; return fail ? { state: 'unavailable', detail: 'temporary', windows: [], failureKind: 'network' } : { state: 'ready', detail: 'native', windows: [window] } })
  try {
    await reader.get(context()); assert.equal(calls, 1)
    now += USAGE_FRESH_MS - 1; await reader.get(context()); assert.equal(calls, 1)
    now++; await reader.get(context()); assert.equal(calls, 2)
    await reader.get(context(), 'poll'); assert.equal(calls, 3)
    fail = true
    let failed = await reader.get(context(), 'manual'); assert.equal(failed.state, 'stale'); assert.equal(failed.retryAt, now + 30000)
    for (const delay of [30000, 60000, 120000, 240000, 480000, 900000]) {
      const before = calls
      now = failed.retryAt! - 1; await reader.get(context(), 'activation'); await reader.get(context(), 'poll'); assert.equal(calls, before)
      now++; failed = await reader.get(context()); assert.equal(calls, before + 1)
      assert.equal(failed.retryAt, now + Math.min(delay * 2, 900000))
    }
    const before = calls; await reader.get(context(), 'manual'); assert.equal(calls, before + 1)
    fail = false; const good = await reader.get(context(), 'manual'); assert.equal(good.state, 'ready'); assert.equal(good.retryAt, undefined)
    now += USAGE_FRESH_MS; fail = true; const freshFailure = await reader.get(context()); assert.equal(freshFailure.retryAt, now + 30000)
  } finally { await reader.close() }
})

test('quota expiry removes reset windows, caps stale samples and respects provider Retry-After', async t => {
  let now = 1000000, mode = 'ready', calls = 0
  t.mock.method(Date, 'now', () => now)
  const reader = new AgentUsageReader(async () => { calls++; return mode === 'ready' ? { state: 'ready', detail: 'native', windows: [{ ...window, resetsAt: now + 1000 }, { ...window, id: 'week', label: '1w', resetsAt: null }] } : mode === 'limited' ? { state: 'unavailable', detail: 'limited', windows: [], failureKind: 'rate-limited', retryAt: now + 3600000 } : { state: 'unavailable', detail: 'failed', windows: [], failureKind: 'network' } })
  try {
    const first = await reader.get(context())
    now += 1000; const partial = await reader.get(context(), 'cached'); assert.equal(partial.windows.length, 1); assert.equal(calls, 1)
    mode = 'failed'; const stale = await reader.get(context(), 'manual'); assert.equal(stale.state, 'stale'); assert.equal(stale.updatedAt, first.updatedAt)
    now = first.updatedAt! + USAGE_STALE_MS; const expired = await reader.get(context(), 'cached'); assert.equal(expired.state, 'expired'); assert.deepEqual(expired.windows, [])
    mode = 'ready'; await reader.get(context(), 'manual'); mode = 'limited'
    const limited = await reader.get(context(), 'manual'); assert.equal(limited.expiresAt, limited.updatedAt! + USAGE_LIMITED_STALE_MS)
    now += 3599999; const before = calls; await reader.get(context(), 'poll'); assert.equal(calls, before)
    now++; await reader.get(context(), 'poll'); assert.equal(calls, before + 1)
    now = limited.updatedAt! + USAGE_LIMITED_STALE_MS; assert.deepEqual((await reader.get(context(), 'cached')).windows, [])
    assert.equal(usageRetryAt('120', 1000), 121000); assert.equal(usageRetryAt('garbage', 1000), undefined)
    assert.equal(usageRetryAt('Wed, 01 Jan 2020 00:00:00 GMT', Date.UTC(2019, 0, 1)), Date.UTC(2020, 0, 1))
    assert.deepEqual(visibleAgentUsage(first, first.expiresAt).windows, [])
  } finally { await reader.close() }
})

test('login pauses are lifted by manual refresh, native credential changes or account invalidation; billed-command protection stays latched', async t => {
  let now = 1000000, calls = 0, stamp = 'one', mode = 'login'
  t.mock.method(Date, 'now', () => now)
  const reader = new AgentUsageReader(async () => { calls++; return mode === 'login' ? { state: 'signed-out', detail: 'sign in', windows: [], failureKind: 'login-required', automaticPaused: true } : mode === 'prompt' ? { state: 'unsupported', detail: '/usage prompt', windows: [], failureKind: 'command-unsupported', automaticPaused: true } : { state: 'ready', detail: 'native', windows: [window] } }, async () => stamp)
  const agy = { ...context(), agent: { ...agent, id: 'antigravity' as const } }
  try {
    assert.equal((await reader.get(agy)).state, 'signed-out'); now += 86400000
    await reader.get(agy, 'poll'); assert.equal(calls, 1)
    mode = 'ready'; stamp = 'two'; assert.equal((await reader.get(agy)).state, 'ready'); assert.equal(calls, 2)
    mode = 'login'; await reader.get(agy, 'manual'); mode = 'ready'; assert.equal((await reader.get(agy, 'manual')).state, 'ready')
    mode = 'login'; await reader.get(agy, 'manual'); reader.invalidate('antigravity'); mode = 'ready'; assert.equal((await reader.get(agy)).state, 'ready')
    mode = 'prompt'; await reader.get(agy, 'manual'); const before = calls
    reader.invalidate('antigravity'); mode = 'ready'; assert.equal((await reader.get(agy, 'manual')).state, 'unsupported'); assert.equal(calls, before)
    assert.equal((await reader.get({ ...agy, agent: { ...agy.agent, version: 'new' } }, 'manual')).state, 'ready')
  } finally { await reader.close() }
})

test('Antigravity has a separate bounded lane; invalidated queued jobs never run or repopulate cache', async () => {
  const started: string[] = [], releases = new Map<string, () => void>()
  const reader = new AgentUsageReader(async (id, _command, _cwd, env, signal) => {
    const key = String(env.PROFILE); started.push(key)
    if (id === 'codex') await new Promise<void>(resolve => { releases.set(key, resolve); signal.addEventListener('abort', () => resolve(), { once: true }) })
    return { state: 'ready', detail: '', windows: [window] }
  })
  const contexts = ['one', 'two', 'three'].map(id => ({ ...context(id), environment: async () => ({ PROFILE: id }) }))
  const jobs = contexts.map(c => reader.get(c))
  await sleep(10); assert.deepEqual(started, ['one', 'two'])
  assert.equal((await reader.get({ ...context(), agent: { ...agent, id: 'antigravity' }, environment: async () => ({ PROFILE: 'agy' }) })).state, 'ready')
  reader.invalidate('codex'); await Promise.all(jobs)
  assert(!started.includes('three')); assert.equal((await reader.get(context('one'), 'cached')).state, 'idle')
  assert.equal(reader.activeCount(), 0); await reader.close()
})
