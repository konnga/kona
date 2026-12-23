import test from 'node:test'
import assert from 'node:assert/strict'
import { AgentUsageMonitor } from '@kona/desktop/main/agent-usage-monitor'
import { AgentUsageReader } from '@kona/service/agent-usage'
import { USAGE_POLL_MS, USAGE_FRESH_MS, type AgentUsage, type AgentUsageUpdate } from '@kona/shared/agent-usage'
import type { AgentInfo } from '@kona/shared/protocol'
const drain = async () => { for (let i = 0; i < 40; i++) await Promise.resolve() }
const info: AgentInfo = { id: 'codex', name: 'Codex', command: '/fixture', version: '1', installed: true, supported: true, transport: 'codex', detail: '', probe: null }
const sample = (profileId = ''): AgentUsage => ({ agentId: 'codex', profileId, state: 'ready', detail: '', checkedAt: Date.now(), updatedAt: Date.now(), windows: [{ id: 'one', label: '5h', durationMinutes: 300, usedPercent: 12, group: 'Codex', resetsAt: Date.now() + 3600000 }], expiresAt: Date.now() + 1800000 })

test('native-window monitor polls at 15 minutes, gates focus at five minutes, pauses when unfocused and never polls after detach', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'], now: 1000000 })
  let active = false, available = true, reads = 0
  const updates: AgentUsageUpdate[] = []
  const reader = new AgentUsageReader(async () => { reads++; return { state: 'ready', detail: '', windows: sample().windows } })
  const monitor = new AgentUsageMonitor(async (target, mode) => reader.get({ agent: info, profileId: target.sessionId ?? '', revision: '', cwd: '/tmp', environment: async () => ({}) }, mode), () => available)
  monitor.attach(1, { active: () => active, send: update => updates.push(update) })
  try {
    monitor.watch(1, { id: 'first', targets: [{ agentId: 'codex' }] }); await drain()
    t.mock.timers.tick(1000); await drain(); assert.equal(reads, 0)
    active = true; monitor.activate(1); await drain(); assert.equal(reads, 1)
    t.mock.timers.tick(USAGE_FRESH_MS - 1); monitor.activate(1); await drain(); assert.equal(reads, 1)
    t.mock.timers.tick(1); monitor.activate(1); await drain(); assert.equal(reads, 2)
    t.mock.timers.tick(USAGE_POLL_MS - USAGE_FRESH_MS - 1000); await drain(); assert.equal(reads, 3)
    active = false; t.mock.timers.tick(USAGE_POLL_MS); await drain(); assert.equal(reads, 3)
    assert.equal((await monitor.request(1, { agentId: 'codex' }, true))?.state, 'ready'); assert.equal(reads, 4)
    available = false; active = true; t.mock.timers.tick(USAGE_POLL_MS); monitor.activate(1); await drain(); assert.equal(reads, 4)
    available = true; monitor.reconnect(); await drain(); assert.equal(reads, 5)
    monitor.detach(1); t.mock.timers.tick(USAGE_POLL_MS * 2); await drain(); assert.equal(reads, 5)
    assert(updates.some(update => update.usage?.state === 'ready'))
  } finally { monitor.close(); await reader.close() }
})

test('subscription generations fence old account responses, old unwatch cannot remove the new subscription, and expiry publishes without network', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'], now: 1000000 })
  const updates: AgentUsageUpdate[] = [], pending = new Map<string, (value: AgentUsage) => void>()
  let reads = 0
  const monitor = new AgentUsageMonitor(async (target, mode) => { reads++; if (mode === 'cached') return { ...sample(target.sessionId), state: 'idle', windows: [], updatedAt: null }; return new Promise(resolve => pending.set(target.sessionId!, resolve)) }, () => true)
  monitor.attach(1, { active: () => true, send: update => updates.push(update) })
  try {
    monitor.watch(1, { id: 'old', targets: [{ agentId: 'codex', sessionId: 'old-account' }] }); await drain(); monitor.activate(1); await drain()
    monitor.watch(1, { id: 'new', targets: [{ agentId: 'codex', sessionId: 'new-account' }] }); await drain(); monitor.activate(1); await drain()
    monitor.unwatch(1, 'old')
    pending.get('old-account')!(sample('old-account')); pending.get('new-account')!({ ...sample('new-account'), windows: [{ ...sample().windows[0]!, resetsAt: Date.now() + 2000 }] }); await drain()
    assert(!updates.some(update => update.usage?.profileId === 'old-account' && update.usage.state === 'ready'))
    assert.equal(updates.at(-1)?.subscriptionId, 'new'); assert.equal(updates.at(-1)?.usage?.state, 'ready')
    // Stop only the startup timeout via detach would also stop expiry, so its cached activation
    // is allowed here; it is not a provider read in production (covered by the integrated test).
    t.mock.timers.tick(1000); await drain(); pending.get('new-account')!({ ...sample('new-account'), windows: [{ ...sample().windows[0]!, resetsAt: Date.now() + 1000 }] }); await drain()
    const before = reads; t.mock.timers.tick(1000); await drain()
    assert.equal(reads, before); assert.equal(updates.at(-1)?.usage?.state, 'expired'); assert.deepEqual(updates.at(-1)?.usage?.windows, [])
  } finally { monitor.close() }
})

test('monetary balance expires through the window scheduler without percentage windows', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'], now: Date.UTC(2026, 11, 8) })
  const updates: AgentUsageUpdate[] = []
  const value: AgentUsage = { agentId: 'dsh', profileId: '', state: 'ready', detail: 'balance', windows: [], checkedAt: Date.now(), updatedAt: Date.now(), expiresAt: Date.now() + 500,
    balance: { provider: 'deepseek', source: 'harness-account', amounts: [{ currency: 'CNY', total: 8.6, granted: 0, toppedUp: 8.6 }] } }
  let reads = 0
  const monitor = new AgentUsageMonitor(async () => { reads++; return value }, () => true)
  try {
    monitor.attach(1, { active: () => false, send: update => updates.push(update) })
    monitor.watch(1, { id: 'balance', targets: [{ agentId: 'dsh' }] }); await drain()
    assert.equal(updates.at(-1)?.usage?.balance?.amounts[0]?.total, 8.6)
    const before = reads; t.mock.timers.tick(501); await drain()
    assert.equal(reads, before); assert.equal(updates.at(-1)?.usage?.state, 'expired'); assert.equal(updates.at(-1)?.usage?.balance, undefined)
  } finally { monitor.close() }
})
