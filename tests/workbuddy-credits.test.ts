import test from 'node:test'
import assert from 'node:assert/strict'
import { parseWorkbuddyCredits, readWorkbuddyCredits, workbuddyBillingOrigin } from '../src/service/agents/workbuddy-credits.ts'
import { visibleAgentUsage, type AgentUsage } from '../src/shared/agent-usage.ts'
import type { WorkbuddyRuntimeCredential } from '../src/shared/workbuddy-runtime.ts'

const NOW = Date.UTC(2026, 11, 14, 4, 0, 0)
const CRED: WorkbuddyRuntimeCredential = {
  access: 'synthetic-token',
  expiresAt: NOW + 86_400_000,
  uid: 'user-123',
  domain: 'copilot.tencent.com',
  enterpriseId: '',
}

test('workbuddyBillingOrigin routes cloud-hosted enterprises and keeps iOA on default origin', () => {
  assert.equal(workbuddyBillingOrigin('workbuddy', ''), 'https://copilot.tencent.com')
  assert.equal(workbuddyBillingOrigin('workbuddy-ai', ''), 'https://www.workbuddy.ai')
  assert.equal(workbuddyBillingOrigin('workbuddy', 'acme.sso.copilot.tencent.com'), 'https://acme.sso.copilot.tencent.com')
  assert.equal(workbuddyBillingOrigin('workbuddy', 'acme.sso.codebuddy.cn'), 'https://acme.sso.codebuddy.cn')
  assert.equal(workbuddyBillingOrigin('workbuddy', 'tencent.sso.copilot.tencent.com'), 'https://copilot.tencent.com')
  assert.equal(workbuddyBillingOrigin('workbuddy', 'evil.example.com'), 'https://copilot.tencent.com')
})

test('parseWorkbuddyCredits splits plan base and extra credits with total, reset time and soonest expiry', () => {
  const summary = {
    IsPaidUser: true,
    SubscriptionPackageCode: 'TCACA_code_002_AkiJS3ZHF5',
    CreditGroups: [
      { Kind: 'plan_base', CycleTotalCapacity: '1000', CycleUsedCapacity: '250.5' },
      { Kind: 'addon', CycleTotalCapacity: '500', CycleUsedCapacity: '100' },
    ],
    Packages: [
      { PackageCode: 'TCACA_code_002_AkiJS3ZHF5', CycleTotalCapacity: '1000', CycleUsedCapacity: '250.5' },
      { PackageCode: 'TCACA_code_009_0XmEQc2xOf', CycleTotalCapacity: '500', CycleUsedCapacity: '100' },
    ],
  }
  const packages = [
    {
      PackageCode: 'TCACA_code_002_AkiJS3ZHF5',
      CycleEndTime: '2027-01-01 00:00:00',
      CycleCapacityRemainPrecise: '749.5',
    },
    {
      PackageCode: 'TCACA_code_009_0XmEQc2xOf',
      ExpiredTime: '2026-12-25 23:59:59',
      CycleCapacityRemainPrecise: '400',
    },
  ]
  const parsed = parseWorkbuddyCredits('workbuddy', summary, packages, null, NOW)
  assert.ok(parsed)
  assert.equal(parsed.plan, 'Pro')
  assert.deepEqual(parsed.buckets.map(b => [b.id, b.used, b.total, b.remaining]), [
    ['total', 350.5, 1500, 1149.5],
    ['plan', 250.5, 1000, 749.5],
    ['extra', 100, 500, 400],
  ])
  assert.equal(parsed.buckets[0]!.resetsAt, Date.parse('2027-01-01T00:00:00+08:00'))
  assert.equal(parsed.buckets[0]!.expiresAt, Date.parse('2026-12-25T23:59:59+08:00'))
  assert.equal(parsed.buckets[0]!.expiringAmount, 400)
})

test('parseWorkbuddyCredits discovers detail-only extra credits for China free plan and handles enterprise fallback', () => {
  const freeSummary = {
    IsPaidUser: false,
    SubscriptionPackageCode: '',
    Packages: [{ PackageCode: 'TCACA_code_008_cfWoLwvjU4', CycleTotalCapacity: '500', CycleUsedCapacity: '120' }],
  }
  const freePackages = [
    { PackageCode: 'TCACA_code_008_cfWoLwvjU4', CapacityType: '4', CycleEndTime: '2027-01-01 00:00:00' },
    {
      PackageCode: 'TCACA_code_007_nzdH5h4Nl0',
      CycleCapacitySizePrecise: '300',
      CycleCapacityRemainPrecise: '220',
      ExpiredTime: '2026-12-20 23:59:59',
    },
  ]
  const free = parseWorkbuddyCredits('workbuddy', freeSummary, freePackages, null, NOW)
  assert.ok(free)
  assert.equal(free.plan, '免费版')
  assert.deepEqual(free.buckets.map(b => [b.id, b.remaining, b.total]), [
    ['total', 600, 800],
    ['plan', 380, 500],
    ['extra', 220, 300],
  ])
  assert.equal(free.buckets[1]!.resetsAt, Date.parse('2027-01-01T00:00:00+08:00'))
  assert.equal(free.buckets[2]!.expiringAmount, 220)

  const ent = parseWorkbuddyCredits('workbuddy', { Packages: [] }, [], { limitNum: '2000', credit: '450.25', cycleResetTime: '2027-01-01 00:00:00' }, NOW)
  assert.ok(ent)
  assert.equal(ent.plan, '企业版')
  assert.equal(ent.buckets.length, 1)
  assert.equal(ent.buckets[0]!.id, 'enterprise')
  assert.equal(ent.buckets[0]!.remaining, 1549.75)
  assert.equal(ent.buckets[0]!.resetsAt, Date.parse('2027-01-01T00:00:00+08:00'))
})

test('readWorkbuddyCredits handles signed-out, 401, 429 and visibleAgentUsage expiry', async () => {
  const missing = await readWorkbuddyCredits('workbuddy', undefined, new AbortController().signal, async () => { throw new Error('must not fetch') }, NOW)
  assert.equal(missing.state, 'signed-out')
  assert.equal(missing.automaticPaused, true)

  const unauth = await readWorkbuddyCredits('workbuddy', CRED, new AbortController().signal, async () => new Response(JSON.stringify({ code: 401 }), { status: 401, headers: { 'www-authenticate': 'Bearer error="invalid_token"' } }), NOW)
  assert.equal(unauth.state, 'signed-out')

  const limited = await readWorkbuddyCredits('workbuddy', CRED, new AbortController().signal, async () => new Response('', { status: 429, headers: { 'retry-after': '120' } }), NOW)
  assert.equal(limited.state, 'unavailable')
  assert.equal(limited.failureKind, 'rate-limited')
  assert.ok(limited.retryAt && limited.retryAt > Date.now())

  const usage: AgentUsage = {
    agentId: 'workbuddy',
    profileId: '',
    state: 'ready',
    detail: 'WorkBuddy Pro积分',
    checkedAt: NOW - 3600_000,
    updatedAt: NOW - 3600_000,
    expiresAt: NOW - 1000,
    windows: [],
    credits: { provider: 'workbuddy', plan: 'Pro', unit: 'credits', buckets: [{ id: 'plan', label: '积分额度', used: 10, total: 100, remaining: 90, resetsAt: null }] },
  }
  const expired = visibleAgentUsage(usage, NOW)
  assert.equal(expired.state, 'expired')
  assert.equal(expired.credits, undefined)
})
