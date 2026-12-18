import { t } from '../../shared/i18n'
import type { WorkbuddyAgent } from '../../shared/workbuddy-account'
import type { WorkbuddyRuntimeCredential } from '../../shared/workbuddy-runtime'
import type { AgentCreditBucket, AgentCredits } from '../../shared/agent-usage'
import { record } from './json-process'
import type { UsageResult } from './usage'
import { usageRetryAt } from './usage'

const SITES = {
  workbuddy: { origin: 'https://copilot.tencent.com', app: '5.12.3', ai: false },
  'workbuddy-ai': { origin: 'https://www.workbuddy.ai', app: '5.12.4', ai: true },
} as const

const IOA_HOSTS = new Set(['tencent.sso.copilot.tencent.com'])
const CLOUD_HOSTED = [
  /^[a-z0-9-]+\.sso\.copilot\.tencent\.com$/,
  /^[a-z0-9-]+\.copilot\.qq\.com$/,
  /^[a-z0-9-]+\.sso\.codebuddy\.cn$/,
]

const CODE = (n: string, s: string) => `TCACA_code_${n}_${s}`
const PAID_CODES = [
  CODE('002', 'AkiJS3ZHF5'), CODE('005', 'maRGyrHhw1'), CODE('003', 'FAnt7lcmRT'), CODE('023', '4xbGhMrE6q'),
  CODE('026', 'BaESVICNoi'), CODE('027', '0FCGVA6vSa'), CODE('043', '6oIkxT7Z0S'), CODE('009', '0XmEQc2xOf'),
  CODE('038', 'OhvqZtiPKr'), CODE('036', 'lupO5WgNdG'),
]
const DAILY_CODE = CODE('001', 'PqouKr6QWV')
const FREE_MON = CODE('008', 'cfWoLwvjU4')
const FREE_CODES = [
  DAILY_CODE, FREE_MON, CODE('035', 'ArVxJcGDsm'), CODE('006', 'DbXS0lrypC'), CODE('039', 'KRcQj7wUat'),
  CODE('040', 'mi9rCYg46x'), CODE('007', 'nzdH5h4Nl0'), CODE('028', 'NtpWi0jzXs'), CODE('037', 'WxOD3MpI2o'),
  CODE('029', '6wCGEWquYy'), CODE('030', 'BjSt89qTvr'),
]
const PLAN_CODES = new Set([
  CODE('002', 'AkiJS3ZHF5'), CODE('005', 'maRGyrHhw1'), CODE('003', 'FAnt7lcmRT'), CODE('023', '4xbGhMrE6q'),
  CODE('026', 'BaESVICNoi'), CODE('027', '0FCGVA6vSa'), CODE('043', '6oIkxT7Z0S'), CODE('035', 'ArVxJcGDsm'),
  CODE('039', 'KRcQj7wUat'), CODE('040', 'mi9rCYg46x'),
])
const EXTRA_CODES = [
  CODE('028', 'NtpWi0jzXs'), CODE('037', 'WxOD3MpI2o'), CODE('009', '0XmEQc2xOf'), CODE('038', 'OhvqZtiPKr'),
  CODE('036', 'lupO5WgNdG'), CODE('007', 'nzdH5h4Nl0'), CODE('029', '6wCGEWquYy'), CODE('030', 'BjSt89qTvr'),
]
const EXTRA_AI = [FREE_MON, CODE('006', 'DbXS0lrypC')]
const SLICE_TYPE = '4'
const MAX_BODY_BYTES = 512 * 1024

class MeterError extends Error {
  constructor(readonly status: number, readonly code: number, readonly invalidToken: boolean, readonly retryAt?: number) {
    super(`WorkBuddy billing error (${status}, code ${code})`)
  }
}

export function workbuddyBillingOrigin(id: WorkbuddyAgent, domain: string): string {
  const host = domain.trim().toLowerCase()
  if (!host || IOA_HOSTS.has(host)) return SITES[id].origin
  return CLOUD_HOSTED.some(pattern => pattern.test(host)) ? `https://${host}` : SITES[id].origin
}

function roundCredit(value: number): number {
  return Math.round(Math.max(0, value) * 100) / 100
}

function capacity(value: unknown): number {
  if (value == null || value === '') return 0
  if (typeof value === 'number') return Number.isFinite(value) && value >= 0 ? value : 0
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (!trimmed) return 0
    const parsed = Number(trimmed)
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0
  }
  return 0
}

function hasField(value: unknown): boolean {
  return value !== null && value !== undefined && value !== ''
}

function parseWorkbuddyTime(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) && value >= Date.UTC(2000, 0, 1) ? value : null
  }
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (!trimmed) return null
  const ms = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(trimmed)
    ? Date.parse(trimmed.replace(' ', 'T') + '+08:00')
    : Date.parse(trimmed)
  return Number.isFinite(ms) && ms >= Date.UTC(2000, 0, 1) ? ms : null
}

function beijingDay(now: number): string {
  return new Date(now + 8 * 3600_000).toISOString().slice(0, 10)
}

function packageEnd(pkg: Record<string, unknown>): number | null {
  const deduction = Number(pkg.DeductionEndTime)
  if (Number.isFinite(deduction) && deduction >= Date.UTC(2000, 0, 1)) return deduction
  return parseWorkbuddyTime(pkg.ExpiredTime) ?? parseWorkbuddyTime(pkg.CycleEndTime)
}

function isPlanCode(summary: Record<string, unknown>, ai: boolean): (code: unknown) => boolean {
  const subscription = typeof summary.SubscriptionPackageCode === 'string' ? summary.SubscriptionPackageCode : ''
  return (code: unknown) =>
    typeof code === 'string' && !!code && (code === subscription || PLAN_CODES.has(code) || (!ai && code === FREE_MON))
}

interface CreditPool { total: number; used: number }

function splitSummary(summary: Record<string, unknown>, ai: boolean) {
  const ofPlan = isPlanCode(summary, ai)
  const plan: CreditPool = { total: 0, used: 0 }
  const extra: CreditPool = { total: 0, used: 0 }
  let prepaid = 0
  let bags = 0

  const add = (target: CreditPool, entry: Record<string, unknown>) => {
    target.total += capacity(entry.CycleTotalCapacity)
    target.used += capacity(entry.CycleUsedCapacity)
  }

  const rawGroups = Array.isArray(summary.CreditGroups) ? summary.CreditGroups : []
  const groups = rawGroups.map(record).filter(group => hasField(group.CycleTotalCapacity))
  for (const group of groups) add(group.Kind === 'plan_base' ? plan : extra, group)

  const rawPackages = Array.isArray(summary.Packages) ? summary.Packages : []
  for (const raw of rawPackages) {
    const pkg = record(raw)
    if (hasField(pkg.CycleTotalCapacity)) {
      if (!groups.length) add(ofPlan(pkg.PackageCode) ? plan : extra, pkg)
    } else if (hasField(pkg.CycleRemainCapacity)) {
      prepaid += capacity(pkg.CycleRemainCapacity)
      bags++
    }
  }
  return { plan, extra, prepaid: roundCredit(prepaid), bags }
}

function listedExtraFromPackages(
  summary: Record<string, unknown>,
  packages: Record<string, unknown>[],
  ai: boolean,
  now: number,
): { total: number; used: number; expiresAt: number | null; expiringAmount: number | null } | null {
  const summed = new Set(
    (Array.isArray(summary.Packages) ? summary.Packages : [])
      .map(entry => record(entry).PackageCode)
      .filter((code): code is string => typeof code === 'string'),
  )
  const codes = new Set(ai ? [...EXTRA_CODES, ...EXTRA_AI] : EXTRA_CODES)
  let total = 0
  let left = 0
  let soonestAt: number | null = null
  let expiring = 0

  for (const pkg of packages) {
    const code = pkg.PackageCode
    if (typeof code !== 'string' || !codes.has(code) || summed.has(code)) continue
    const end = packageEnd(pkg)
    if (end !== null && end <= now) continue
    const isSlice = String(pkg.CapacityType) === SLICE_TYPE
    const slice = isSlice && Array.isArray(pkg.SlicePeriodUsageDetails) ? record(pkg.SlicePeriodUsageDetails[0]) : null
    const size = capacity(slice ? slice.SlicePeriodCapacitySizePrecise : pkg.CycleCapacitySizePrecise)
    const remain = Math.min(size, capacity(slice ? slice.SlicePeriodCapacityRemainPrecise : pkg.CycleCapacityRemainPrecise))
    if (!(size > 0)) continue
    total += size
    left += remain
    if (remain > 0 && end !== null && !isSlice) {
      if (soonestAt === null || end < soonestAt) {
        soonestAt = end
        expiring = remain
      } else if (end === soonestAt) {
        expiring += remain
      }
    }
  }
  if (!(total > 0)) return null
  return {
    total: roundCredit(total),
    used: roundCredit(Math.max(0, total - left)),
    expiresAt: soonestAt,
    expiringAmount: soonestAt !== null ? roundCredit(expiring) : null,
  }
}

function cycleResetTime(summary: Record<string, unknown>, packages: Record<string, unknown>[], now: number): number | null {
  const subCode = typeof summary.SubscriptionPackageCode === 'string' ? summary.SubscriptionPackageCode : ''
  if (subCode) {
    for (const pkg of packages) {
      if (pkg.PackageCode === subCode) {
        const end = parseWorkbuddyTime(pkg.CycleEndTime)
        return end !== null && end > now ? end : null
      }
    }
    return null
  }
  for (const pkg of packages) {
    if (String(pkg.CapacityType) === SLICE_TYPE) {
      const end = parseWorkbuddyTime(pkg.CycleEndTime)
      if (end !== null && end > now) return end
    }
  }
  return null
}

function soonestExpiry(
  summary: Record<string, unknown>,
  packages: Record<string, unknown>[],
  now: number,
  only: (code: unknown) => boolean,
  ai: boolean | null,
): { expiresAt: number; expiringAmount: number } | null {
  const counted = new Set(
    (Array.isArray(summary.Packages) ? summary.Packages : [])
      .map(entry => record(entry).PackageCode)
      .filter((code): code is string => typeof code === 'string'),
  )
  if (ai !== null) {
    for (const code of ai ? [...EXTRA_CODES, ...EXTRA_AI] : EXTRA_CODES) counted.add(code)
  }
  let soonestAt = 0
  let amount = 0
  for (const pkg of packages) {
    const code = pkg.PackageCode
    if (typeof code !== 'string' || !counted.has(code) || !only(code) || code === DAILY_CODE || String(pkg.CapacityType) === SLICE_TYPE) continue
    const left = capacity(pkg.CycleCapacityRemainPrecise ?? pkg.CycleCapacityRemain)
    const end = packageEnd(pkg)
    if (left <= 0 || end === null || end <= now) continue
    if (!soonestAt || end < soonestAt) {
      soonestAt = end
      amount = left
    } else if (end === soonestAt) {
      amount += left
    }
  }
  return soonestAt ? { expiresAt: soonestAt, expiringAmount: roundCredit(amount) } : null
}

function makeBucket(
  id: AgentCreditBucket['id'],
  label: string,
  used: number,
  total: number,
  resetsAt: number | null,
  expiry?: { expiresAt: number | null; expiringAmount: number | null } | null,
): AgentCreditBucket {
  const safeTotal = roundCredit(total)
  const safeUsed = roundCredit(Math.min(used, safeTotal))
  const remaining = roundCredit(Math.max(0, safeTotal - safeUsed))
  return {
    id,
    label,
    used: safeUsed,
    total: safeTotal,
    remaining,
    resetsAt,
    ...(expiry?.expiresAt ? { expiresAt: expiry.expiresAt, expiringAmount: expiry.expiringAmount ?? null } : {}),
  }
}

export function parseWorkbuddyCredits(
  id: WorkbuddyAgent,
  summaryRaw: unknown,
  packagesRaw: unknown[] = [],
  enterpriseRaw: unknown = null,
  now = Date.now(),
): AgentCredits | null {
  const ai = SITES[id].ai
  const summary = record(summaryRaw)
  const packages = packagesRaw.map(record)
  const { plan, extra, prepaid, bags } = splitSummary(summary, ai)
  const ofPlan = isPlanCode(summary, ai)
  const resetsAt = cycleResetTime(summary, packages, now)

  const buckets: AgentCreditBucket[] = []
  let extraPool = extra.total > 0 ? { total: extra.total, used: extra.used, expiry: soonestExpiry(summary, packages, now, code => !ofPlan(code), ai) } : null

  if (plan.total > 0 && !extraPool && packages.length) {
    const listed = listedExtraFromPackages(summary, packages, ai, now)
    if (listed) {
      extraPool = {
        total: listed.total,
        used: listed.used,
        expiry: listed.expiresAt ? { expiresAt: listed.expiresAt, expiringAmount: listed.expiringAmount ?? 0 } : null,
      }
    }
  }

  if (plan.total > 0 && extraPool && extraPool.total > 0) {
    const planExpiry = soonestExpiry(summary, packages, now, ofPlan, null)
    const planBucket = makeBucket('plan', t('套餐基础积分'), plan.used, plan.total, resetsAt, planExpiry)
    const extraBucket = makeBucket('extra', t('额外积分'), extraPool.used, extraPool.total, null, extraPool.expiry)
    const totalExpiry = pickSoonest(planExpiry, extraPool.expiry)
    const totalBucket = makeBucket('total', t('总积分'), planBucket.used + extraBucket.used, (planBucket.total ?? 0) + (extraBucket.total ?? 0), resetsAt, totalExpiry)
    buckets.push(totalBucket, planBucket, extraBucket)
  } else {
    const total = plan.total + (extraPool?.total ?? 0)
    const used = plan.used + (extraPool?.used ?? 0)
    if (total > 0) {
      const expiry = soonestExpiry(summary, packages, now, () => true, ai)
      buckets.push(makeBucket('plan', t('积分额度'), used, total, resetsAt, expiry))
    }
  }

  const totalCounted = plan.total + (extraPool?.total ?? 0)
  if (bags > 0 && (totalCounted === 0 || prepaid > 0)) {
    buckets.push({ id: 'prepaid', label: t('预付积分'), used: 0, total: null, remaining: prepaid, resetsAt: null })
  }

  if (!buckets.length && enterpriseRaw) {
    const ent = record(enterpriseRaw)
    const limit = capacity(ent.limitNum)
    if (limit > 0) {
      const used = capacity(ent.credit)
      const entReset = parseWorkbuddyTime(ent.cycleResetTime)
      return {
        provider: id,
        plan: t('企业版'),
        unit: 'credits',
        buckets: [makeBucket('enterprise', t('企业周期积分'), used, limit, entReset)],
      }
    }
  }

  if (!buckets.length) return null
  return {
    provider: id,
    plan: summary.IsPaidUser ? 'Pro' : t('免费版'),
    unit: 'credits',
    buckets,
  }
}

function pickSoonest(
  a: { expiresAt: number; expiringAmount: number } | null | undefined,
  b: { expiresAt: number; expiringAmount: number } | null | undefined,
): { expiresAt: number; expiringAmount: number } | null {
  if (!a && !b) return null
  if (a && !b) return a
  if (!a && b) return b
  if (a!.expiresAt < b!.expiresAt) return a!
  if (b!.expiresAt < a!.expiresAt) return b!
  return { expiresAt: a!.expiresAt, expiringAmount: roundCredit(a!.expiringAmount + b!.expiringAmount) }
}

async function readBoundedJson(response: Response): Promise<unknown> {
  if (Number(response.headers.get('content-length')) > MAX_BODY_BYTES) throw new Error('response too large')
  const reader = response.body?.getReader()
  if (!reader) return null
  let size = 0
  const chunks: Uint8Array[] = []
  try {
    for (;;) {
      const part = await reader.read()
      if (part.done) break
      size += part.value.byteLength
      if (size > MAX_BODY_BYTES) throw new Error('response too large')
      chunks.push(part.value)
    }
  } finally {
    await reader.cancel().catch(() => {})
  }
  const text = Buffer.concat(chunks).toString('utf8').trim()
  return text ? JSON.parse(text) : null
}

async function callMeter(
  id: WorkbuddyAgent,
  auth: WorkbuddyRuntimeCredential,
  path: string,
  body: Record<string, unknown>,
  signal: AbortSignal,
  fetcher: typeof fetch,
): Promise<unknown> {
  const site = SITES[id]
  const origin = workbuddyBillingOrigin(id, auth.domain)
  const host = auth.domain.trim() || new URL(site.origin).host
  const response = await fetcher(origin + path, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'User-Agent': `WorkBuddy/${site.app}`,
      Authorization: `Bearer ${auth.access}`,
      'X-User-Id': encodeURIComponent(auth.uid),
      'X-Domain': host,
      'X-Product': 'SaaS',
      'X-IDE-Type': 'WorkBuddy',
      ...(auth.enterpriseId ? { 'X-Enterprise-Id': auth.enterpriseId, 'X-Tenant-Id': auth.enterpriseId } : {}),
    },
    body: JSON.stringify(body),
    redirect: 'error',
    signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
  })
  const invalidToken = response.status === 401 && /invalid_token/i.test(response.headers.get('www-authenticate') ?? '')
  const retryAt = response.status === 429 ? usageRetryAt(response.headers.get('retry-after')) ?? Date.now() + 15 * 60 * 1000 : undefined
  let parsed: Record<string, unknown> = {}
  try { parsed = record(await readBoundedJson(response)) } catch {
    if (!response.ok) throw new MeterError(response.status, 0, invalidToken, retryAt)
    throw new MeterError(response.status, -1, false)
  }
  const code = Number.parseInt(String(parsed.code ?? 0), 10) || 0
  if (!response.ok || code !== 0) throw new MeterError(response.status, code, invalidToken, retryAt)
  return parsed.data ?? null
}

async function fetchPackages(
  id: WorkbuddyAgent,
  auth: WorkbuddyRuntimeCredential,
  signal: AbortSignal,
  fetcher: typeof fetch,
  now: number,
): Promise<unknown[]> {
  const day = beijingDay(now)
  const lists: [string, Record<string, unknown>][] = [
    ['/billing/meter/get-user-resource-paid-packages', { PackageCodes: PAID_CODES, NeedRenewInfo: true }],
    ['/billing/meter/get-user-resource-free-packages', { PackageCodes: FREE_CODES, SlicePeriodStartTime: `${day} 00:00:00`, SlicePeriodEndTime: `${day} 23:59:59` }],
  ]
  const out: unknown[] = []
  for (const [path, extra] of lists) {
    for (let page = 1; page <= 5; page++) {
      const data = record(await callMeter(id, auth, path, { PageNumber: page, PageSize: 200, Status: [0, 3], ...extra }, signal, fetcher))
      const accounts = Array.isArray(data.Accounts) ? data.Accounts : []
      out.push(...accounts)
      const totalCount = Number(data.TotalCount ?? 0)
      if (accounts.length < 200 || (totalCount > 0 && out.length >= totalCount)) break
    }
  }
  return out
}

const signedOut = (id: WorkbuddyAgent): UsageResult => ({
  state: 'signed-out',
  detail: t('请先在设置中登录 {0} 账号后刷新积分。', { 0: id === 'workbuddy-ai' ? 'WorkBuddy AI' : 'WorkBuddy' }),
  windows: [],
  failureKind: 'login-required',
  automaticPaused: true,
})

const failed = (failureKind: NonNullable<UsageResult['failureKind']>, detail: string, retryAt?: number): UsageResult => ({
  state: 'unavailable',
  windows: [],
  failureKind,
  detail,
  ...(retryAt !== undefined ? { retryAt } : {}),
})

export async function readWorkbuddyCredits(
  id: WorkbuddyAgent,
  credential: WorkbuddyRuntimeCredential | undefined,
  signal: AbortSignal,
  fetcher: typeof fetch = fetch,
  now = Date.now(),
): Promise<UsageResult> {
  if (!credential || credential.expiresAt <= now) return signedOut(id)
  try {
    const summary = await callMeter(id, credential, '/billing/meter/get-user-resource-summary', {}, signal, fetcher)
    let packages: unknown[] = []
    let enterprise: unknown = null

    const initial = parseWorkbuddyCredits(id, summary, [], null, now)
    if (!initial) {
      try {
        enterprise = await callMeter(id, credential, '/billing/meter/get-enterprise-user-usage', {}, signal, fetcher)
      } catch {}
    } else {
      try {
        packages = await fetchPackages(id, credential, signal, fetcher, now)
      } catch {}
    }

    const credits = parseWorkbuddyCredits(id, summary, packages, enterprise, now)
    if (!credits) return failed('parse', t('WorkBuddy 暂未返回可用积分信息。'))
    return {
      state: 'ready',
      windows: [],
      credits,
      detail: t('{0} {1}积分', { 0: id === 'workbuddy-ai' ? 'WorkBuddy AI' : 'WorkBuddy', 1: credits.plan }),
    }
  } catch (error) {
    if (signal.aborted) return failed('cancelled', t('积分读取已取消，请刷新。'))
    if (error instanceof MeterError) {
      if (error.status === 401 || error.invalidToken) return signedOut(id)
      if (error.status === 429) return failed('rate-limited', t('WorkBuddy 积分接口暂时限流，请稍后刷新。'), error.retryAt)
      return failed('network', t('WorkBuddy 积分服务暂时不可用，请稍后刷新。'))
    }
    return failed('network', t('暂时无法读取 WorkBuddy 积分，请稍后刷新。'))
  }
}
