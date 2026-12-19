import { usageQuerySchema, usageDetailSchema, usagePriceRuleSchema } from './usage-query-schema'
import { capabilityMutationSchema, capabilityBatchSchema, skillImportSchema } from './capability-mutation-schema'
import { fetchMcpMarketCandidates, searchMcpMarket, searchSkillMarket } from './capability-market'
import { createServer } from 'node:http'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync, renameSync, unlinkSync, openSync, closeSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { WebSocketServer, WebSocket } from 'ws'
import { z } from 'zod'
import { Store } from './store'
import { Manager } from './manager'
import { agentId } from './agents/catalog'
import type { ServiceDescriptor, ServiceNotice } from '../shared/protocol'
import { RUNTIME_BUILD } from '../shared/runtime'
import { ServiceLifecycle } from './lifecycle'
import { sessionForClient, supportsPrivateInput } from './client-capabilities'
import { profileSchema } from './agent-profiles'
import { providerProbeSchema, storedModelProviderSchema } from './model-providers'
import { workbuddyCredentialSchema } from './agents/workbuddy'
import { codexModelSelectionSchema } from './agents/model-catalog'
import { imageLocationSchema } from './image-location-schema'
import { isLocalePreference, resolveSystemLocale, setLocale, SUPPORTED_LOCALES, t } from '../shared/i18n'

const home = process.env.KONA_HOME
if (!home) throw new Error('KONA_HOME is required')
mkdirSync(home, { recursive: true, mode: 0o700 })
try {
  const savedLocale = JSON.parse(readFileSync(join(home, 'locale-preference.json'), 'utf8')) as { locale?: unknown }
  if (isLocalePreference(savedLocale?.locale)) {
    const fallback = process.env.KONA_LOCALE || Intl.DateTimeFormat().resolvedOptions().locale
    setLocale(savedLocale.locale === 'auto' ? resolveSystemLocale(fallback) : savedLocale.locale)
  }
} catch {
  // Missing preference file keeps default / KONA_LOCALE.
}
const metadata = join(home, 'service.json'), lock = join(home, 'service.lock')
const owner = JSON.stringify({ pid: process.pid, nonce: randomBytes(16).toString('hex') })
function claim(): void {
  try { const fd = openSync(lock, 'wx', 0o600); writeFileSync(fd, owner); closeSync(fd) }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    const previous = readFileSync(lock, 'utf8')
    const pid: unknown = JSON.parse(previous).pid
    if (!Number.isInteger(pid) || Number(pid) <= 0) throw new Error(t('后台锁文件无效，请检查 Kona 数据目录'))
    try { process.kill(Number(pid), 0); throw new Error(t('Kona 后台已经运行')) }
    catch (probe) { if ((probe as NodeJS.ErrnoException).code !== 'ESRCH') throw probe }
    if (readFileSync(lock, 'utf8') !== previous) throw new Error(t('后台正在启动，请重试'))
    unlinkSync(lock)
    const fd = openSync(lock, 'wx', 0o600); writeFileSync(fd, owner); closeSync(fd)
  }
}
claim()
const token = randomBytes(32).toString('hex')
const sockets = new WebSocketServer({ noServer: true, maxPayload: 1024 })
function terminalData(event: import('../shared/terminal').TerminalStreamEvent): void {
  const payload = JSON.stringify({ type: 'terminal', event })
  for (const client of sockets.clients) if (client.readyState === WebSocket.OPEN) client.send(payload)
}
const manager = new Manager(new Store(resolve(home)), changed, terminalData)
const lifecycle = new ServiceLifecycle(() => manager.activeCount())
const notices = new Map<string, ServiceNotice>()
let noticeTimer: NodeJS.Timeout | undefined
function changed(notice: ServiceNotice): void {
  notices.set(JSON.stringify([notice.sessionId ?? '', notice.reason ?? '']), notice)
  noticeTimer ??= setTimeout(() => {
    for (const { sessionId, reason } of notices.values()) {
      const data = JSON.stringify({ type: 'changed', ...(sessionId ? { sessionId } : {}), ...(reason ? { reason } : {}) })
      for (const client of sockets.clients) if (client.readyState === WebSocket.OPEN) client.send(data)
    }
    notices.clear(); noticeTimer = undefined
  }, 50)
}
function authorized(header: string | undefined): boolean {
  const received = Buffer.from(header ?? ''), expected = Buffer.from(`Bearer ${token}`)
  return received.length === expected.length && timingSafeEqual(received, expected)
}
const short = z.string().min(1).max(500)
const cols = z.number().int().min(20).max(300), rows = z.number().int().min(5).max(120)
const commitId = z.string().regex(/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/)
const presetReference = z.object({ id: z.string().uuid(), revision: z.number().int().positive() }).strict()
const presetSelection = z.object({ role: presetReference.nullable(), template: presetReference.nullable() }).strict()
const presetDefaults = { agentId: short, model: z.string().max(4096), historyMode: z.enum(['native', 'local']) }
const codeReview = z.object({
  id: z.string().uuid(),
  path: z.string().min(1).max(4096).refine(path => !path.includes('\0') && !/^[a-z]:/i.test(path) && path.split('/').every(part => part && part !== '.' && part !== '..' && part.toLowerCase() !== '.git')),
  side: z.enum(['old', 'new']),
  start: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  end: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  code: z.string().max(12000),
  offset: z.number().int().nonnegative().max(200000),
}).strict().refine(note => note.end >= note.start && note.end - note.start < 200)
const requestSchema = z.discriminatedUnion('method', [
  z.object({ method: z.literal('usage.dashboard'), query: usageQuerySchema, refresh: z.boolean().optional() }).strict(),
  z.object({ method: z.literal('usage.details'), input: usageDetailSchema }).strict(),
  z.object({ method: z.literal('usage.price-settings') }).strict(),
  z.object({ method: z.literal('usage.price-preview'), rule: usagePriceRuleSchema, remove: z.boolean(), query: usageQuerySchema }).strict(),
  z.object({ method: z.literal('usage.price-save'), rule: usagePriceRuleSchema, remove: z.boolean(), revision: z.string().regex(/^[a-f0-9]{64}$/) }).strict(),
  z.object({ method: z.literal('usage.retry-source'), id: z.string().min(1).max(200) }).strict(),
  z.object({ method: z.literal('internal.profile-add'), profile: profileSchema }),
  z.object({ method: z.literal('internal.profile-secrets'), secrets: z.record(z.string().uuid(), z.string().min(1).max(32768)) }),
  z.object({ method: z.literal('internal.provider-save'), provider: storedModelProviderSchema }).strict(),
  z.object({ method: z.literal('internal.provider-secrets'), secrets: z.record(z.string().uuid(), z.string().min(1).max(32768)) }).strict(),
  z.object({ method: z.literal('internal.locale-set'), locale: z.enum(SUPPORTED_LOCALES) }).strict(),
  z.object({ method: z.enum(['internal.provider-test', 'internal.provider-fetch-models']), target: providerProbeSchema }).strict(),
  z.object({ method: z.literal('providers.list') }).strict(),
  z.object({ method: z.literal('providers.toggle'), id: z.string().uuid(), enabled: z.boolean() }).strict(),
  z.object({ method: z.enum(['providers.remove', 'providers.test', 'providers.fetch-models']), id: z.string().uuid() }).strict(),
  z.strictObject({ method: z.literal('internal.image-path'), input: imageLocationSchema }),
  z.strictObject({ method: z.literal('internal.file-reveal-path'), id: short, path: z.string().max(4096) }),
  z.strictObject({ method: z.literal('internal.file-trash-prepare'), id: short, path: z.string().min(1).max(4096) }),
  z.strictObject({ method: z.literal('internal.file-mutated'), id: short }),
  z.object({ method: z.enum(['agents.install-prepare', 'agents.install-cancel', 'agents.profiles']), id: short }),
  z.object({ method: z.literal('agents.install'), id: short, planId: z.string().uuid() }),
  z.object({ method: z.enum(['agents.profile-select', 'agents.profile-remove']), id: short, profileId: z.string().max(100) }),
  z.object({ method: z.enum(['agents.account-status', 'agents.account-signin', 'agents.account-cancel']), id: z.enum(['codex', 'claude']) }),
  z.object({ method: z.literal('capabilities.edit'), id: short, revision: z.string().regex(/^[a-f0-9]{64}$/), kind: z.enum(['skill','mcp']), itemId: z.string().regex(/^[a-f0-9]{64}$/) }),
  z.object({ method: z.literal('capabilities.groups') }).strict(),
  z.object({ method: z.literal('capabilities.groups-sync-skillbuddy') }).strict(),
  z.object({ method: z.literal('capabilities.groups-save'), revision: z.number().int().nonnegative(), groups: z.array(z.object({name:z.string().trim().min(1).max(120), description:z.string().max(200).optional(), skills:z.array(z.string().trim().min(1).max(200)).max(250)}).strict()).max(100) }).strict(),
  z.object({ method: z.literal('instructions.scan') }).strict(),
  z.object({ method: z.literal('instructions.read'), path: z.string().min(1).max(4096) }).strict(),
  z.object({
    method: z.literal('instructions.effective-chain'),
    surface: z.object({ vendorId: short, productId: short, surfaceId: short }).strict(),
    projectRoot: z.string().min(1).max(4096),
    targetDirectory: z.string().min(1).max(4096),
    includeGlobal: z.boolean().optional(),
  }).strict(),
  z.object({
    method: z.literal('instructions.write-prepare'),
    path: z.string().min(1).max(4096),
    content: z.string().max(1024 * 1024),
    expectedHash: z.string().max(128).nullable(),
  }).strict(),
  z.object({
    method: z.literal('instructions.delete-prepare'),
    path: z.string().min(1).max(4096),
    expectedHash: z.string().max(128),
  }).strict(),
  z.object({
    method: z.literal('instructions.bridge-prepare'),
    sourcePath: z.string().min(1).max(4096),
    expectedHash: z.string().max(128),
  }).strict(),
  z.object({ method: z.enum(['instructions.plan-apply', 'instructions.plan-discard']), planId: z.string().uuid() }).strict(),
  z.object({ method: z.literal('instructions.restore'), operationId: z.string().uuid() }).strict(),
  z.object({ method: z.literal('capabilities.context'), agentId: short, projectId: short.nullable() }).strict(),
  z.object({method:z.literal('capabilities.skill-import'), id:short, requestId:z.string().uuid(), revision:z.string().regex(/^[a-f0-9]{64}$/), targetId:z.string().regex(/^[a-f0-9]{64}$/), drafts:skillImportSchema}).strict(),
  z.object({ method: z.literal('capabilities.batch-prepare'), id: short, requestId: z.string().uuid(), revision: z.string().regex(/^[a-f0-9]{64}$/), input: capabilityBatchSchema }).strict(),
  z.object({ method: z.literal('capabilities.change-prepare'), id: short, requestId: z.string().uuid(), revision: z.string().regex(/^[a-f0-9]{64}$/), mutation: capabilityMutationSchema }),
  z.object({ method: z.enum(['capabilities.change-apply','capabilities.change-discard']), id: short, planId: z.string().uuid() }),
  z.object({ method: z.literal('capabilities.change-restore'), id: short, requestId: z.string().uuid(), recoveryId: z.string().uuid() }),
  z.object({ method: z.enum(['capabilities.change-recoveries','capabilities.runtime']), id: short }),
  z.object({ method: z.literal('capabilities.toggle-prepare'), id: short, requestId: z.string().uuid(), revision: z.string().regex(/^[a-f0-9]{64}$/), mcpId: z.string().regex(/^[a-f0-9]{64}$/), enabled: z.boolean() }),
  z.object({ method: z.literal('capabilities.restore-prepare'), id: short, requestId: z.string().uuid(), recoveryId: z.string().uuid() }),
  z.object({ method: z.enum(['capabilities.apply', 'capabilities.discard']), id: short, planId: z.string().uuid() }),
  z.object({ method: z.literal('capabilities.recoveries'), id: short }),
  z.object({ method: z.literal('capabilities.inspect'), id: short, includeResources: z.boolean().optional() }).strict(),
  z.object({ method: z.literal('capabilities.cancel'), id: short }).strict(),
  z.object({ method: z.enum(['capabilities.skill','capabilities.skill-bundle']), id: short, revision: z.string().regex(/^[a-f0-9]{64}$/), skillId: z.string().regex(/^[a-f0-9]{64}$/) }),
  z.object({ method: z.literal('capabilities.skill-market-search'), source: z.enum(['skills-sh', 'skillhub', 'github']), query: z.string().max(120), page: z.number().int().min(1).max(40) }).strict(),
  z.object({ method: z.literal('capabilities.skill-market-fetch'), choice: z.object({path: z.string().min(1).max(4096), revision: z.string().regex(/^[a-f0-9]{64}$/)}).strict().optional(), item: z.object({ key: z.string().min(1).max(500), source: z.enum(['skills-sh', 'skillhub', 'github']), id: z.string().min(1).max(240), name: z.string().min(1).max(200), description: z.string().max(1200), repository: z.string().max(201), installs: z.number().int().nonnegative(), stars: z.number().int().nonnegative().nullable(), slug: z.string().max(120).optional(), namespace: z.string().max(120).optional() }).strict() }).strict(),
  z.object({ method: z.literal('capabilities.packages') }).strict(),
  z.object({ method: z.literal('capabilities.mcp-market-search'), query: z.string().max(200), page: z.number().int().min(1).max(40), source: z.enum(['modelscope','mcpso']).optional() }).strict(),
  z.object({ method: z.literal('capabilities.mcp-market-fetch'), item: z.object({ source: z.enum(['modelscope','mcpso']).optional(), key: z.string().min(1).max(300), id: z.string().min(1).max(242), name: z.string().min(1).max(200), description: z.string().max(1500), publisher: z.string().max(200), tags: z.array(z.string().max(160)).max(16) }).strict() }).strict(),
  z.object({ method: z.literal('presets.list') }),
  z.object({ method: z.literal('presets.role-save'), id: z.string().uuid().nullable(), revision: z.number().int().positive().nullable(), input: z.object({ ...presetDefaults, name: z.string().min(1).max(100), instructions: z.string().min(1).max(12000), capabilities: z.object({ skills: z.array(z.string().min(1).max(128)).max(30), mcp: z.array(z.string().min(1).max(128)).max(30) }).optional() }).strict() }),
  z.object({ method: z.literal('presets.template-save'), id: z.string().uuid().nullable(), revision: z.number().int().positive().nullable(), input: z.object({ ...presetDefaults, name: z.string().min(1).max(100), title: z.string().min(1).max(200), goal: z.string().min(1).max(20000), plan: z.string().max(20000), isolated: z.boolean(), roleId: z.string().uuid().nullable() }).strict() }),
  z.object({ method: z.literal('presets.archive'), kind: z.enum(['role', 'template']), id: z.string().uuid(), revision: z.number().int().positive(), archived: z.boolean() }),
  z.object({ method: z.literal('internal.workbuddy-auth'), id: z.enum(['workbuddy', 'workbuddy-ai']), credential: workbuddyCredentialSchema.nullable(), profileId: z.string().uuid().optional() }),
  z.object({ method: z.literal('native.list'), projectId: short, agentId: short, cursor: z.string().min(1).max(10000).optional(), search: z.string().max(200).optional() }),
  z.object({ method: z.literal('native.item'), projectId: short, agentId: z.enum(['codex', 'claude']), nativeId: z.string().min(1).max(4096), sessionId: short.optional(), turnId: short, itemId: short }).strict(),
  z.object({ method: z.literal('native.subagent'), projectId: short, agentId: z.literal('claude'), nativeId: z.string().min(1).max(4096), sessionId: short.optional(), subagentId: z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/) }).strict(),
  z.object({ method: z.literal('native.image'), projectId: short, agentId: z.enum(['codex', 'claude']), nativeId: z.string().min(1).max(4096), sessionId: short.optional(), turnId: short, itemId: short, index: z.number().int().min(0).max(19) }).strict(),
  z.object({ method: z.literal('native.read'), projectId: short, agentId: short, nativeId: z.string().min(1).max(4096), sessionId: short.optional(), cursor: z.string().min(1).max(10000).optional() }),
  z.object({ method: z.literal('native.link'), projectId: short, agentId: short, nativeId: z.string().min(1).max(4096) }),
  z.object({ method: z.enum(['native.takeover', 'native.stop']), sessionId: short, turnId: short }).strict(),
  z.object({ method: z.literal('snapshot') }), z.object({ method: z.literal('agents.refresh') }),
  z.object({ method: z.literal('agents.configure'), id: short, command: z.string().max(2000) }),
  z.object({ method: z.literal('agents.probe'), id: short }),
  z.object({ method: z.literal('agents.usage'), id: short, sessionId: short.optional(), refresh: z.boolean().optional(), mode: z.enum(['cached', 'activation', 'poll']).optional() }),
  z.object({ method: z.enum(['agents.check-model', 'agents.cancel-model-check']), id: short }),
  z.object({ method: z.literal('agents.models'), projectId: short, agentId: short, profileId: z.string().max(100).optional() }),
  z.object({ method: z.literal('sessions.models'), id: short }),
  z.object({ method: z.literal('projects.add'), path: short }),
  z.object({ method: z.literal('projects.remove'), id: short }),
  z.object({ method: z.literal('sessions.create'), projectId: short, agentId: short, model: z.string().max(4096).optional(), isolated: z.boolean().optional(), historyMode: z.enum(['native', 'local']).optional() }),
  z.object({ method: z.literal('sessions.get'), id: short }),
  z.object({ method: z.literal('runs.list'), id: short, before: z.string().uuid().optional() }),
  z.object({ method: z.literal('runs.get'), id: short, runId: z.string().uuid() }),
  z.object({ method: z.literal('runs.answer'), id: short, runId: z.string().uuid() }),
  z.object({ method: z.literal('runs.artifact'), id: short, runId: z.string().uuid(), path: z.string().min(1).max(4096) }),
  z.object({ method: z.literal('runs.artifact-data'), id: short, runId: z.string().uuid(), path: z.string().min(1).max(4096) }),
  z.object({ method: z.literal('tasks.result-receipt'), id: short, runId: z.string().uuid() }),
  z.object({ method: z.literal('tasks.artifact'), id: short, receiptId: z.string().uuid(), path: z.string().min(1).max(4096) }),
  z.object({ method: z.literal('tasks.artifact-data'), id: short, receiptId: z.string().uuid(), path: z.string().min(1).max(4096) }),
  z.object({ method: z.literal('runs.evidence'), id: short, runId: z.string().uuid(), key: z.string().min(1).max(500) }),
  z.object({ method: z.literal('tasks.create'), presets: presetSelection.optional(), projectId: short, agentId: short, title: z.string().trim().min(1).max(200), goal: z.string().trim().min(1).max(20000), plan: z.string().max(20000), model: z.string().max(4096).optional(), isolated: z.boolean().optional(), historyMode: z.enum(['native', 'local']).optional() }),
  z.object({ method: z.literal('tasks.get'), id: short }),
  z.object({ method: z.literal('tasks.delegate-prepare'), parentId: short, revision: z.number().int().positive(), input: z.object({ presets: presetSelection.optional(), agentId: short, title: z.string().min(1).max(200), goal: z.string().min(1).max(20000), plan: z.string().max(20000), model: z.string().max(4096), historyMode: z.enum(['native', 'local']) }) }),
  z.object({ method: z.enum(['tasks.delegate-apply', 'tasks.delegate-discard']), parentId: short, planId: z.string().uuid() }),
  z.object({ method: z.literal('tasks.result-prepare'), childId: short, revision: z.number().int().positive(), summary: z.string().min(1).max(4000) }),
  z.object({ method: z.enum(['tasks.result-apply', 'tasks.result-discard']), childId: short, planId: z.string().uuid() }),
  z.object({ method: z.literal('tasks.result-feedback'), parentId: short, childId: short }),
  z.object({ method: z.literal('tasks.queue'), parentId: short }),
  z.object({ method: z.literal('tasks.dependencies'), childId: short, revision: z.number().int().positive(), dependencies: z.array(short).max(15) }),
  z.object({ method: z.literal('tasks.queue-prepare'), parentId: short, revision: z.number().int().positive(), taskIds: z.array(short).min(1).max(16), concurrency: z.number().int().min(1).max(4) }),
  z.object({ method: z.enum(['tasks.queue-apply', 'tasks.queue-discard']), parentId: short, planId: z.string().uuid() }),
  z.object({ method: z.literal('tasks.queue-control'), parentId: short, batchId: z.string().uuid(), revision: z.number().int().positive(), action: z.enum(['pause', 'resume', 'cancel']) }),
  z.object({ method: z.literal('tasks.queue-cancel-entry'), parentId: short, entryId: z.string().uuid() }),
  z.object({ method: z.literal('tasks.edit'), id: short, revision: z.number().int().positive(), content: z.object({ title: z.string().trim().min(1).max(200), goal: z.string().trim().min(1).max(20000), plan: z.string().max(20000) }) }),
  z.object({ method: z.literal('tasks.link'), id: short, revision: z.number().int().positive(), sessionId: short }),
  z.object({ method: z.literal('tasks.transition'), id: short, revision: z.number().int().positive(), action: z.enum(['review', 'accept', 'reopen']), note: z.string().max(4000).optional() }),
  z.object({ method: z.literal('attachments.read'), id: short, attachmentId: short }),
  z.object({ method: z.literal('attachments.import'), name: z.string().min(1).max(255), data: z.string().max(13981016) }),
  z.object({ method: z.literal('sessions.send'), id: short, text: z.string().trim().max(200000), attachmentIds: z.array(z.string().uuid()).max(10).optional(), reviews: z.array(codeReview).max(100).optional(), codexSelection: codexModelSelectionSchema.optional(), executionMode: z.enum(['default', 'plan', 'auto', 'full-access']).optional() }),
  z.object({ method: z.literal('reviews.list'), id: short, before: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).optional() }),
  z.object({ method: z.literal('reviews.get'), id: short, reviewId: z.string().uuid() }),
  z.object({ method: z.literal('reviews.resolve'), id: short, reviewId: z.string().uuid(), resolved: z.boolean() }),
  z.object({ method: z.literal('sessions.stop'), id: short }),
  z.object({ method: z.literal('sessions.rename'), id: short, title: z.string().trim().min(1).max(200) }),
  z.object({ method: z.literal('sessions.archive'), id: short, archived: z.boolean() }),
  z.object({ method: z.literal('sessions.delete'), id: short }),
  z.object({ method: z.literal('native.hide'), projectId: short, agentId: short, profileId: z.string().max(256), nativeId: short }),
  z.object({ method: z.literal('sessions.changes'), id: short }),
  z.object({ method: z.literal('sessions.metrics'), id: short, refresh: z.boolean().optional() }),
  z.object({ method: z.literal('sessions.gitSummary'), id: short, refresh: z.boolean().optional() }),
  z.object({ method: z.literal('files.list'), id: short, path: z.string().max(4096), hidden: z.boolean() }),
  z.object({ method: z.literal('files.search'), id: short, query: z.string().trim().min(1).max(256) }),
  z.object({
    method: z.literal('files.search-text'),
    id: short,
    query: z.string().min(1).max(512),
    options: z.object({
      caseSensitive: z.boolean().optional(),
      wholeWord: z.boolean().optional(),
      regex: z.boolean().optional(),
      include: z.string().max(1000).optional(),
      exclude: z.string().max(1000).optional(),
      maxMatches: z.number().int().min(1).max(2000).optional(),
    }).optional(),
  }),
  z.object({ method: z.literal('files.read'), id: short, path: z.string().min(1).max(4096) }),
  z.object({ method: z.literal('files.save'), id: short, path: z.string().min(1).max(4096), revision: z.string().regex(/^[a-f0-9]{64}$/), text: z.string().max(1048576) }),
  z.object({ method: z.literal('files.create'), id: short, parentPath: z.string().max(4096), name: z.string().min(1).max(255), kind: z.enum(['file', 'directory']) }),
  z.object({ method: z.literal('files.rename'), id: short, path: z.string().min(1).max(4096), newName: z.string().min(1).max(255) }),
  z.object({ method: z.literal('terminal.list'), id: short.optional() }),
  z.object({ method: z.literal('terminal.open'), id: short, requestId: z.string().uuid(), cols, rows }),
  z.object({ method: z.literal('terminal.read'), id: short, terminalId: z.string().uuid(), after: z.number().int().nonnegative().optional() }),
  z.object({ method: z.literal('terminal.write'), id: short, terminalId: z.string().uuid(), inputId: z.string().uuid(), data: z.string().min(1).max(16384) }),
  z.object({ method: z.literal('terminal.resize'), id: short, terminalId: z.string().uuid(), cols, rows }),
  z.object({ method: z.literal('terminal.close'), id: short, terminalId: z.string().uuid() }),
  z.object({ method: z.literal('sessions.diff'), id: short, path: z.string().min(1).max(4096) }),
  z.object({ method: z.literal('git.conflict'), id: short, path: z.string().min(1).max(4096), revision: z.string().regex(/^[a-f0-9]{64}$/) }),
  z.object({ method: z.literal('git.conflict-save'), id: short, path: z.string().min(1).max(4096), revision: z.string().regex(/^[a-f0-9]{64}$/), version: z.string().regex(/^[a-f0-9]{64}$/), text: z.string().max(1048576) }),
  z.object({ method: z.literal('git.conflict-resolve'), id: short, path: z.string().min(1).max(4096), revision: z.string().regex(/^[a-f0-9]{64}$/), version: z.string().regex(/^[a-f0-9]{64}$/) }),
  z.object({ method: z.literal('git.state'), id: short }),
  z.object({ method: z.literal('git.operation-prepare'), id: short, action: z.enum(['continue', 'abort']), revision: z.string().regex(/^[a-f0-9]{64}$/) }),
  z.object({ method: z.enum(['git.operation-apply', 'git.operation-discard']), id: short, planId: z.string().uuid() }),
  z.object({ method: z.literal('git.repository'), id: short }),
  z.object({ method: z.literal('git.remotes'), id: short }),
  z.object({ method: z.literal('git.sync'), id: short, mode: z.enum(['fetch', 'pull']).optional() }),
  z.object({ method: z.literal('pr.context'), id: short }),
  z.object({ method: z.literal('pr.configure'), command: z.string().min(1).max(4096) }),
  z.object({ method: z.literal('pr.prepare'), id: short, requestId: z.string().uuid(), input: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('link'), revision: z.string().regex(/^[a-f0-9]{64}$/), url: z.string().min(1).max(2048) }),
    z.object({ kind: z.literal('create'), revision: z.string().regex(/^[a-f0-9]{64}$/), ref: z.string().min(1).max(500), tip: commitId, headRemote: z.string().min(1).max(240), baseRemote: z.string().min(1).max(240), headBranch: z.string().min(1).max(240), baseBranch: z.string().max(240), title: z.string().min(1).max(256), body: z.string().max(60000), draft: z.boolean() }),
  ]) }),
  z.object({ method: z.literal('pr.discard'), id: short, requestId: z.string().uuid() }),
  z.object({ method: z.literal('pr.apply'), id: short, planId: z.string().uuid() }),
  z.object({ method: z.literal('pr.acknowledge'), id: short, attemptId: z.string().uuid() }),
  z.object({ method: z.literal('git.push-prepare'), id: short, requestId: z.string().uuid(), input: z.object({ ref: z.string().min(1).max(500), tip: commitId, revision: z.string().regex(/^[a-f0-9]{64}$/), remote: z.string().min(1).max(240), remoteRef: z.string().min(1).max(500) }) }),
  z.object({ method: z.literal('git.push-discard'), id: short, requestId: z.string().uuid() }),
  z.object({ method: z.literal('git.push-apply'), id: short, planId: z.string().uuid() }),
  z.object({ method: z.literal('git.outgoing'), id: short, input: z.object({ ref: z.string().min(1).max(500), tip: commitId, revision: z.string().regex(/^[a-f0-9]{64}$/), offset: z.number().int().min(0).max(9950) }) }),
  z.object({ method: z.literal('git.branch-prepare'), id: short, revision: z.string().regex(/^[a-f0-9]{64}$/), action: z.discriminatedUnion('kind', [z.object({ kind: z.literal('create'), name: z.string().min(1).max(240), startPoint: commitId }), z.object({ kind: z.literal('switch'), ref: z.string().min(1).max(500) }), z.object({ kind: z.literal('delete'), ref: z.string().min(1).max(500) })]) }),
  z.object({ method: z.literal('git.branch-apply'), id: short, planId: z.string().uuid() }),
  z.object({ method: z.literal('git.log'), id: short, input: z.object({ ref: z.string().min(1).max(4096), tip: commitId.nullable(), revision: z.string().regex(/^[a-f0-9]{64}$/), offset: z.number().int().min(0).max(9950), search: z.string().max(200), path: z.string().max(4096) }) }),
  z.object({ method: z.literal('git.commit-detail'), id: short, oid: commitId }),
  z.object({ method: z.literal('git.comparison'), id: short, from: commitId.nullable(), to: commitId }),
  z.object({ method: z.literal('git.branch-comparison'), id: short, base: commitId, tip: commitId }),
  z.object({ method: z.literal('git.history-patch'), id: short, from: commitId.nullable(), to: commitId, path: z.string().min(1).max(4096) }),
  z.object({ method: z.literal('git.history-file'), id: short, oid: commitId, path: z.string().min(1).max(4096) }),
  z.object({ method: z.literal('git.preview'), id: short, path: z.string().min(1).max(4096), side: z.enum(['unstaged', 'staged']), revision: z.string().regex(/^[a-f0-9]{64}$/) }),
  z.object({ method: z.enum(['git.stage', 'git.unstage']), id: short, path: z.string().min(1).max(4096), revision: z.string().regex(/^[a-f0-9]{64}$/) }),
  z.object({ method: z.literal('git.stage-all'), id: short, side: z.enum(['unstaged', 'staged']), revision: z.string().regex(/^[a-f0-9]{64}$/) }),
  z.object({ method: z.literal('git.restore-unstaged'), id: short, revision: z.string().regex(/^[a-f0-9]{64}$/) }),
  z.object({ method: z.literal('git.restore-file'), id: short, path: z.string().min(1).max(4096), revision: z.string().regex(/^[a-f0-9]{64}$/) }),
  z.object({ method: z.literal('git.hunk'), id: short, path: z.string().min(1).max(4096), side: z.enum(['unstaged', 'staged']), revision: z.string().regex(/^[a-f0-9]{64}$/), hunkId: z.string().regex(/^[a-f0-9]{64}$/) }),
  z.object({ method: z.literal('git.lines'), id: short, path: z.string().min(1).max(4096), side: z.enum(['unstaged', 'staged']), revision: z.string().regex(/^[a-f0-9]{64}$/), lineIds: z.array(z.string().regex(/^[a-f0-9]{64}$/)).min(1).max(2000) }),
  z.object({ method: z.literal('git.commit'), id: short, message: z.string().min(1).max(10000), revision: z.string().regex(/^[a-f0-9]{64}$/) }),
  z.object({ method: z.literal('sessions.handoff'), id: short, agentId: short, instruction: z.string().max(20000) }),
  z.object({ method: z.literal('sessions.steer'), id: short, text: z.string().min(1).max(20000) }).strict(),
  z.object({ method: z.literal('sessions.fork'), id: short, beforeItemId: short, editedText: z.string().min(1).max(20000) }).strict(),
  z.object({ method: z.literal('sessions.answer'), sessionId: short, requestId: short, allowed: z.boolean(), answers: z.record(z.string(), z.string().max(20000)).optional(), formValues: z.record(z.string().max(128), z.union([z.string().max(20000), z.number().finite(), z.boolean(), z.array(z.string().max(20000)).max(100)])).refine(value => Object.keys(value).length <= 30).optional() }),
  z.object({ method: z.literal('platform.settings') }).strict(),
  z.object({ method: z.literal('platform.settings-save'), settings: z.unknown() }).strict(),
  z.object({ method: z.literal('platform.budget') }).strict(),
  z.object({ method: z.literal('platform.webhook-test'), url: z.string().min(1).max(2000) }).strict(),
  z.object({ method: z.literal('platform.gates-run'), sessionId: short }).strict(),
  z.object({ method: z.literal('platform.gates-list'), sessionId: short }).strict(),
  z.object({ method: z.literal('platform.worktrees') }).strict(),
  z.object({ method: z.literal('platform.worktree-prune'), projectId: short, path: z.string().min(1).max(4096), deleteBranch: z.boolean() }).strict(),
  z.object({ method: z.literal('platform.integrate-subtask'), parentTaskId: short, childTaskId: short, mode: z.enum(['cherry-pick', 'merge']) }).strict(),
  z.object({ method: z.literal('platform.rules-read'), projectId: short }).strict(),
  z.object({ method: z.literal('platform.rules-sync'), projectId: short, content: z.string().max(64000), targets: z.array(z.enum(['AGENTS.md', 'CLAUDE.md', '.cursorrules', '.codex/instructions.md'])).min(1).max(4) }).strict(),
  z.object({ method: z.literal('platform.compares') }).strict(),
  z.object({ method: z.literal('platform.compare-create'), input: z.object({ projectId: short, title: z.string().max(120), prompt: z.string().min(1).max(20000), candidates: z.array(z.object({ agentId: short, model: z.string().max(240).optional() }).strict()).min(2).max(4) }).strict() }).strict(),
  z.object({ method: z.literal('platform.compare-pick'), compareId: short, sessionId: short, archiveOthers: z.boolean() }).strict(),
  z.object({ method: z.literal('platform.search'), query: z.string().min(1).max(400), projectId: short.optional(), agentId: short.optional() }).strict(),
  z.object({ method: z.literal('platform.audit'), limit: z.number().int().min(1).max(500).optional(), kind: z.enum(['approval', 'tool', 'gate', 'worktree', 'handoff', 'compare', 'schedule', 'rules']).optional(), sessionId: short.optional() }).strict(),
  z.object({ method: z.literal('platform.job-run'), jobId: short }).strict(),
  z.object({ method: z.literal('platform.promote-session'), sessionId: short, title: z.string().max(200), goal: z.string().max(20000) }).strict(),
  z.object({ method: z.literal('platform.context-bundle'), sessionId: short }).strict(),
  z.object({ method: z.literal('platform.benchmarks') }).strict(),
  z.object({ method: z.literal('orchestration.workers'), parentSessionId: short.optional() }).strict(),
  z.object({ method: z.literal('orchestration.dispatch'), input: z.object({ parentSessionId: short, agentId: short, title: z.string().max(120), goal: z.string().min(1).max(16000), mode: z.enum(['readonly', 'worktree']), model: z.string().max(240).optional(), deliveryMode: z.enum(['auto', 'silent']).optional(), contextMode: z.enum(['compact', 'full']).optional() }).strict() }).strict(),
  z.object({ method: z.literal('orchestration.stop'), workerId: short }).strict(),
  z.object({ method: z.literal('orchestration.redirect'), workerId: short, note: z.string().min(1).max(4000) }).strict(),
  z.object({ method: z.literal('orchestration.ask-caller'), childSessionId: short, question: z.string().min(1).max(2000), options: z.array(z.string().max(120)).max(6).optional() }).strict(),
  z.object({ method: z.literal('orchestration.reply-question'), workerId: short, questionId: short, answer: z.string().min(1).max(4000), by: z.enum(['caller', 'user']) }).strict(),
  z.object({ method: z.literal('orchestration.forward-question'), workerId: short, questionId: short }).strict(),
  z.object({ method: z.literal('orchestration.child-approvals'), parentSessionId: short }).strict(),
  z.object({ method: z.literal('orchestration.mcp-config') }).strict(),
  z.object({ method: z.literal('orchestration.worktree-preview'), target: z.object({ workerId: short.optional(), sessionId: short.optional() }).strict() }).strict(),
  z.object({ method: z.literal('orchestration.worktree-merge'), input: z.object({ workerId: short.optional(), sessionId: short.optional(), mode: z.enum(['merge', 'squash']), autoCommitDirty: z.boolean().optional(), cleanupWorktree: z.boolean().optional(), commitMessage: z.string().max(240).optional() }).strict() }).strict(),
  z.object({ method: z.literal('orchestration.presets') }).strict(),
  z.object({
    method: z.literal('orchestration.preset-save'),
    input: z.object({
      id: short.optional(),
      name: z.string().min(1).max(80),
      description: z.string().max(300),
      leadAgentId: short,
      leadModel: z.string().max(240).optional(),
      autoOrchestrationMcp: z.boolean(),
      deliveryMode: z.enum(['auto', 'silent']).optional(),
      contextMode: z.enum(['compact', 'full']).optional(),
      leadPrompt: z.string().max(4000),
      members: z.array(z.object({
        role: z.enum(['planner', 'implementer', 'reviewer', 'researcher']),
        label: z.string().max(60),
        agentId: short,
        model: z.string().max(240).optional(),
        mode: z.enum(['readonly', 'worktree']),
        instruction: z.string().max(2000),
      }).strict()).min(1).max(6),
    }).strict(),
  }).strict(),
  z.object({ method: z.literal('orchestration.preset-delete'), presetId: short }).strict(),
  z.object({ method: z.literal('orchestration.preset-launch'), input: z.object({ projectId: short, presetId: short, goal: z.string().min(1).max(16000), title: z.string().max(120).optional() }).strict() }).strict(),
  z.object({ method: z.literal('orchestration.session-preset'), sessionId: short }).strict(),
  z.object({ method: z.literal('orchestration.deliver-worker'), workerId: short }).strict(),
  z.object({ method: z.literal('orchestration.token-savings'), parentSessionId: short.optional(), days: z.number().int().min(1).max(365).optional() }).strict(),
  z.object({ method: z.literal('blindReview.list') }).strict(),
  z.object({ method: z.literal('blindReview.create'), input: z.object({ projectId: short, title: z.string().max(120), topic: z.string().min(1).max(12000), mode: z.enum(['roundtable', 'review']), anonymous: z.boolean(), members: z.array(z.object({ agentId: short, model: z.string().max(240).optional(), role: z.enum(['chair', 'author', 'reviewer', 'participant']) }).strict()).min(2).max(5) }).strict() }).strict(),
  z.object({ method: z.literal('blindReview.continue'), id: short, note: z.string().max(4000).optional() }).strict(),
  z.object({ method: z.literal('blindReview.delete'), id: short }).strict(),
  z.object({ method: z.literal('phase3.attached-list'), sessionId: short }).strict(),
  z.object({ method: z.literal('phase3.attached-add'), input: z.object({ sessionId: short, projectId: short, mode: z.enum(['readonly', 'worktree']) }).strict() }).strict(),
  z.object({ method: z.literal('phase3.attached-remove'), sessionId: short, projectId: short }).strict(),
  z.object({ method: z.literal('phase3.inbox-list'), projectId: short, provider: z.enum(['github', 'linear']) }).strict(),
  z.object({ method: z.literal('phase3.inbox-gh-comments'), projectId: short, issueNumber: short }).strict(),
  z.object({ method: z.literal('phase3.inbox-issue-image'), projectId: short, url: z.string().min(8).max(2048) }).strict(),
  z.object({ method: z.literal('phase3.inbox-comment-gh'), projectId: short, issueNumber: short, body: z.string().min(1).max(12000) }).strict(),
  z.object({ method: z.literal('phase3.inbox-github-token'), token: z.string().max(500) }).strict(),
  z.object({ method: z.literal('phase3.inbox-github-status') }).strict(),
  z.object({ method: z.literal('phase3.inbox-linear-key'), apiKey: z.string().max(500) }).strict(),
  z.object({ method: z.literal('phase3.inbox-linear-status') }).strict(),
  z.object({ method: z.literal('phase3.inbox-ideas-list') }).strict(),
  z.object({ method: z.literal('phase3.inbox-idea-save'), input: z.object({ id: short.optional(), title: z.string().min(1).max(200), body: z.string().max(20000).optional(), projectId: short.nullable().optional(), tags: z.array(z.string().max(32)).max(12).optional() }).strict() }).strict(),
  z.object({ method: z.literal('phase3.inbox-idea-status'), id: short, status: z.enum(['open', 'promoted', 'archived']), taskId: short.nullable().optional() }).strict(),
  z.object({ method: z.literal('phase3.inbox-idea-delete'), id: short }).strict(),
  z.object({ method: z.literal('phase3.companion-status') }).strict(),
  z.object({ method: z.literal('phase3.companion-configure'), enabled: z.boolean(), rotateToken: z.boolean().optional() }).strict(),
  z.object({ method: z.literal('phase3.remote-list') }).strict(),
  z.object({ method: z.literal('phase3.remote-save'), input: z.object({ id: short.optional(), name: z.string().min(1).max(80), host: z.string().min(1).max(200), user: z.string().max(80), port: z.number().int().min(1).max(65535), defaultPath: z.string().max(500) }).strict() }).strict(),
  z.object({ method: z.literal('phase3.remote-remove'), id: short }).strict(),
  z.object({ method: z.literal('phase3.remote-probe'), id: short }).strict(),
  z.object({ method: z.literal('phase3.remote-inspect'), hostId: short, remotePath: z.string().max(500).optional() }).strict(),
  z.object({ method: z.literal('phase3.remote-worktree'), hostId: short, remotePath: z.string().max(500), name: z.string().min(1).max(60) }).strict(),
])
async function dispatch(value: unknown, privateInput: boolean): Promise<unknown> {
  const p = requestSchema.parse(value)
  switch (p.method) {
    case 'capabilities.edit': return manager.capabilityEdit(p.id, p.revision, p.kind, p.itemId)
    case 'capabilities.groups': return manager.skillGroups()
    case 'capabilities.groups-sync-skillbuddy': return manager.syncSkillBuddyGroups()
    case 'capabilities.groups-save': return manager.saveSkillGroups(p.revision,p.groups)
    case 'instructions.scan': return manager.scanInstructions()
    case 'instructions.read': return manager.readInstruction(p.path)
    case 'instructions.effective-chain': return manager.effectiveInstructionChain(p.surface, p.projectRoot, p.targetDirectory, p.includeGlobal)
    case 'instructions.write-prepare': return manager.prepareInstructionWrite(p.path, p.content, p.expectedHash)
    case 'instructions.delete-prepare': return manager.prepareInstructionDelete(p.path, p.expectedHash)
    case 'instructions.bridge-prepare': return manager.prepareInstructionBridge(p.sourcePath, p.expectedHash)
    case 'instructions.plan-apply': return manager.applyInstructionPlan(p.planId)
    case 'instructions.plan-discard': return manager.discardInstructionPlan(p.planId)
    case 'instructions.restore': return manager.restoreInstruction(p.operationId)
    case 'capabilities.context': return manager.capabilityContext(agentId(p.agentId), p.projectId)
    case 'capabilities.skill-import': return manager.prepareSkillImport(p.id,p.requestId,p.revision,p.targetId,p.drafts)
    case 'capabilities.batch-prepare': return manager.prepareCapabilityBatch(p.id, p.requestId, p.revision, p.input)
    case 'capabilities.change-prepare': return manager.prepareCapabilityChange(p.id, p.requestId, p.revision, p.mutation)
    case 'capabilities.change-apply': return manager.applyCapabilityChange(p.id, p.planId)
    case 'capabilities.change-discard': return manager.discardCapabilityChange(p.id, p.planId)
    case 'capabilities.change-restore': return manager.prepareCapabilityRecovery(p.id, p.requestId, p.recoveryId)
    case 'capabilities.change-recoveries': return manager.capabilityRecoveries(p.id)
    case 'capabilities.runtime': return manager.inspectCapabilityRuntime(p.id)
    case 'capabilities.toggle-prepare': return manager.prepareMcpToggle(p.id, p.requestId, p.revision, p.mcpId, p.enabled)
    case 'capabilities.restore-prepare': return manager.prepareMcpRestore(p.id, p.requestId, p.recoveryId)
    case 'capabilities.apply': return manager.applyMcpConfiguration(p.id, p.planId)
    case 'capabilities.discard': return manager.discardMcpConfiguration(p.id, p.planId)
    case 'capabilities.recoveries': return manager.mcpConfigurationRecoveries(p.id)
    case 'capabilities.inspect': return manager.inspectAgentCapabilities(p.id, p.includeResources)
    case 'capabilities.cancel': return manager.cancelCapabilityInspection(p.id)
    case 'capabilities.skill-bundle': return manager.readCapabilitySkillBundle(p.id,p.revision,p.skillId)
    case 'capabilities.skill': return manager.readCapabilitySkill(p.id, p.revision, p.skillId)
    case 'capabilities.skill-market-search': return searchSkillMarket(p.source, p.query, p.page)
    case 'capabilities.skill-market-fetch': return manager.inspectMarketSkill(p.item,p.choice)
    case 'capabilities.packages': return manager.discoverLocalMcpPackages()
    case 'capabilities.mcp-market-search': return searchMcpMarket(p.query, p.page, p.source)
    case 'capabilities.mcp-market-fetch': return fetchMcpMarketCandidates(p.item)
    case 'presets.list': return manager.taskPresets()
    case 'presets.role-save': return manager.saveAgentRole(p.id, p.revision, { ...p.input, agentId: agentId(p.input.agentId) })
    case 'presets.template-save': return manager.saveTaskTemplate(p.id, p.revision, { ...p.input, agentId: agentId(p.input.agentId) })
    case 'presets.archive': return manager.archiveTaskPreset(p.kind, p.id, p.revision, p.archived)
    case 'internal.workbuddy-auth': return manager.setWorkbuddyCredential(p.id, p.credential, p.profileId)
    case 'native.list': return manager.nativeSessions({ projectId: p.projectId, agentId: agentId(p.agentId), ...(p.cursor ? { cursor: p.cursor } : {}), ...(p.search ? { search: p.search } : {}) })
    case 'native.item': return manager.nativeItem({ projectId: p.projectId, agentId: p.agentId, nativeId: p.nativeId, turnId: p.turnId, itemId: p.itemId, ...(p.sessionId ? { sessionId: p.sessionId } : {}) })
    case 'native.subagent': return manager.nativeSubagent({ projectId: p.projectId, agentId: p.agentId, nativeId: p.nativeId, subagentId: p.subagentId, ...(p.sessionId ? { sessionId: p.sessionId } : {}) })
    case 'native.image': return manager.nativeImage({ projectId: p.projectId, agentId: p.agentId, nativeId: p.nativeId, turnId: p.turnId, itemId: p.itemId, index: p.index, ...(p.sessionId ? { sessionId: p.sessionId } : {}) })
    case 'native.read': return manager.nativeHistory({ projectId: p.projectId, agentId: agentId(p.agentId), nativeId: p.nativeId, ...(p.sessionId ? { sessionId: p.sessionId } : {}), ...(p.cursor ? { cursor: p.cursor } : {}) })
    case 'native.link': return manager.linkNativeSession({ projectId: p.projectId, agentId: agentId(p.agentId), nativeId: p.nativeId })
    case 'native.takeover': return manager.takeOverNativeTurn(p.sessionId, p.turnId)
    case 'native.stop': return manager.stopNativeTurn(p.sessionId, p.turnId)
    case 'agents.account-status': return manager.nativeAccountStatus(p.id)
    case 'agents.account-signin': return manager.signInNativeAccount(p.id)
    case 'agents.account-cancel': return manager.cancelNativeAccountSignIn(p.id)
    case 'internal.profile-add': return manager.addAgentProfile(p.profile)
    case 'internal.profile-secrets': for (const profile of manager.profiles.all()) if (profile.kind === 'api' && p.secrets[profile.id]) manager.profiles.secret(profile.id, p.secrets[profile.id]!); return
    case 'internal.provider-save': return manager.saveModelProvider(p.provider)
    case 'internal.provider-secrets': manager.providers.setSecrets(p.secrets); return
    case 'internal.locale-set': setLocale(p.locale); return
    case 'internal.provider-test': return manager.testModelProviderDirect(p.target)
    case 'internal.provider-fetch-models': return manager.fetchModelProviderModelsDirect(p.target)
    case 'providers.list': return manager.listModelProviders()
    case 'providers.toggle': return manager.toggleModelProvider(p.id, p.enabled)
    case 'providers.remove': return manager.removeModelProvider(p.id)
    case 'providers.test': return manager.testModelProvider(p.id)
    case 'providers.fetch-models': return manager.fetchModelProviderModels(p.id)
    case 'internal.image-path': {
      if (p.input.kind !== 'native') return manager.imagePath(p.input)
      const { sessionId, ...image } = p.input
      return manager.imagePath({ ...image, ...(sessionId ? { sessionId } : {}) })
    }
    case 'internal.file-reveal-path': return manager.workspaceRevealPath(p.id, p.path)
    case 'internal.file-trash-prepare': return manager.prepareWorkspaceTrash(p.id, p.path)
    case 'internal.file-mutated': return manager.notifyWorkspaceFileMutated(p.id)
    case 'agents.profiles': return manager.profiles.list(agentId(p.id))
    case 'agents.profile-select': return manager.selectAgentProfile(agentId(p.id), p.profileId)
    case 'agents.profile-remove': return manager.removeAgentProfile(agentId(p.id), p.profileId)
    case 'agents.install-prepare': return manager.installer.prepare(agentId(p.id))
    case 'agents.install': return manager.startAgentInstall(agentId(p.id), p.planId)
    case 'agents.install-cancel': return manager.installer.cancel(p.id)
    case 'snapshot': return manager.snapshot()
    case 'agents.refresh': return manager.refreshAgents()
    case 'agents.configure': return manager.configureAgent(p.id, p.command)
    case 'agents.probe': return manager.probeAgent(p.id)
    case 'agents.usage': return manager.agentUsage(agentId(p.id), p.sessionId, p.refresh, p.mode)
    case 'agents.check-model': return manager.checkAgentModel(p.id)
    case 'agents.cancel-model-check': return manager.cancelAgentModelCheck(p.id)
    case 'agents.models': return manager.agentModels(p.projectId, agentId(p.agentId), p.profileId)
    case 'sessions.models': return manager.sessionModels(p.id)
    case 'projects.add': return manager.addProject(p.path)
    case 'projects.remove': return manager.removeProject(p.id)
    case 'sessions.create': return manager.createSession({ projectId: p.projectId, agentId: agentId(p.agentId), ...(p.model ? { model: p.model } : {}), ...(p.isolated !== undefined ? { isolated: p.isolated } : {}), ...(p.historyMode ? { historyMode: p.historyMode } : {}) })
    case 'sessions.get': return sessionForClient(manager.detail(p.id), privateInput)
    case 'tasks.create': return manager.createTask({ ...(p.presets ? { presets: p.presets } : {}), projectId: p.projectId, agentId: agentId(p.agentId), title: p.title, goal: p.goal, plan: p.plan, ...(p.model !== undefined ? { model: p.model } : {}), ...(p.isolated !== undefined ? { isolated: p.isolated } : {}), ...(p.historyMode ? { historyMode: p.historyMode } : {}) })
    case 'tasks.get': return manager.task(p.id)
    case 'tasks.delegate-prepare': return manager.prepareDelegation(p.parentId, p.revision, { title: p.input.title, goal: p.input.goal, plan: p.input.plan, model: p.input.model, historyMode: p.input.historyMode, agentId: agentId(p.input.agentId), ...(p.input.presets ? { presets: p.input.presets } : {}) })
    case 'tasks.delegate-apply': return manager.applyDelegation(p.parentId, p.planId)
    case 'tasks.delegate-discard': return manager.discardDelegation(p.parentId, p.planId)
    case 'tasks.result-prepare': return manager.prepareTaskResult(p.childId, p.revision, p.summary)
    case 'tasks.result-apply': return manager.applyTaskResult(p.childId, p.planId)
    case 'tasks.result-discard': return manager.discardTaskResult(p.childId, p.planId)
    case 'tasks.result-feedback': return manager.taskResultFeedback(p.parentId, p.childId)
    case 'tasks.queue': return manager.taskQueueView(p.parentId)
    case 'tasks.dependencies': return manager.setTaskDependencies(p.childId, p.revision, p.dependencies)
    case 'tasks.queue-prepare': return manager.prepareTaskQueue(p.parentId, p.revision, p.taskIds, p.concurrency)
    case 'tasks.queue-apply': return manager.applyTaskQueue(p.parentId, p.planId)
    case 'tasks.queue-discard': return manager.discardTaskQueue(p.parentId, p.planId)
    case 'tasks.queue-control': return manager.controlTaskQueue(p.parentId, p.batchId, p.revision, p.action)
    case 'tasks.queue-cancel-entry': return manager.cancelQueuedTask(p.parentId, p.entryId)
    case 'tasks.edit': return manager.editTask(p.id, p.revision, p.content)
    case 'tasks.link': return manager.linkTaskSession(p.id, p.revision, p.sessionId)
    case 'tasks.transition': return manager.transitionTask(p.id, p.revision, p.action, p.note)
    case 'sessions.send': return manager.send(p.id, p.text, p.attachmentIds, p.reviews, p.codexSelection, p.executionMode)
    case 'reviews.list': return manager.codeReviews(p.id, p.before)
    case 'reviews.get': return manager.codeReview(p.id, p.reviewId)
    case 'reviews.resolve': return manager.resolveCodeReview(p.id, p.reviewId, p.resolved)
    case 'attachments.read': return manager.readAttachment(p.id, p.attachmentId)
    case 'attachments.import': return manager.importAttachment({ name: p.name, data: p.data })
    case 'sessions.stop': return manager.stop(p.id)
    case 'sessions.rename': return manager.rename(p.id, p.title)
    case 'sessions.archive': return manager.archive(p.id, p.archived)
    case 'sessions.delete': return manager.deleteSession(p.id)
    case 'native.hide': return manager.hideNativeThread(p.projectId, agentId(p.agentId), p.profileId, p.nativeId)
    case 'usage.dashboard': return manager.usageDashboard(p.query, p.refresh)
    case 'usage.details': return manager.usageDetails(p.input)
    case 'usage.price-settings': return manager.usagePriceSettings()
    case 'usage.price-preview': return manager.usagePricePreview(p.rule, p.remove, p.query)
    case 'usage.price-save': return manager.usagePriceSave(p.rule, p.remove, p.revision)
    case 'usage.retry-source': return manager.usageRetrySource(p.id)
    case 'sessions.metrics': return manager.sessionMetrics(p.id, p.refresh)
    case 'sessions.gitSummary': return manager.sessionGit(p.id, p.refresh)
    case 'sessions.changes': return manager.changes(p.id)
    case 'runs.list': return manager.sessionRuns(p.id, p.before)
    case 'runs.get': return manager.runResults(p.id, p.runId)
    case 'runs.answer': return manager.runAnswer(p.id, p.runId)
    case 'runs.artifact': return manager.runArtifact(p.id, p.runId, p.path)
    case 'runs.artifact-data': return manager.runArtifactData(p.id, p.runId, p.path)
    case 'tasks.result-receipt': return manager.taskResultReceipt(p.id, p.runId)
    case 'tasks.artifact': return manager.taskArtifact(p.id, p.receiptId, p.path)
    case 'tasks.artifact-data': return manager.taskArtifactData(p.id, p.receiptId, p.path)
    case 'runs.evidence': return manager.runEvidence(p.id, p.runId, p.key)
    case 'files.list': return manager.listFiles(p.id, p.path, p.hidden)
    case 'files.search': return manager.searchFiles(p.id, p.query)
    case 'files.search-text': return manager.searchText(p.id, p.query, p.options)
    case 'files.read': return manager.readWorkspaceFile(p.id, p.path)
    case 'files.save': return manager.saveWorkspaceFile(p.id, p.path, p.revision, p.text)
    case 'files.create': return manager.createWorkspaceEntry(p.id, p.parentPath, p.name, p.kind)
    case 'files.rename': return manager.renameWorkspaceEntry(p.id, p.path, p.newName)
    case 'terminal.list': return manager.terminals(p.id)
    case 'terminal.open': return manager.openTerminal(p.id, p.requestId, p.cols, p.rows)
    case 'terminal.read': return manager.readTerminal(p.id, p.terminalId, p.after)
    case 'terminal.write': return manager.writeTerminal(p.id, p.terminalId, p.inputId, p.data)
    case 'terminal.resize': return manager.resizeTerminal(p.id, p.terminalId, p.cols, p.rows)
    case 'terminal.close': return manager.closeTerminal(p.id, p.terminalId)
    case 'sessions.diff': return manager.diff(p.id, p.path)
    case 'git.conflict': return manager.gitConflict(p.id, p.path, p.revision)
    case 'git.conflict-save': return manager.saveGitConflict(p.id, p.path, p.revision, p.version, p.text)
    case 'git.conflict-resolve': return manager.resolveGitConflict(p.id, p.path, p.revision, p.version)
    case 'git.state': return manager.gitState(p.id)
    case 'git.operation-prepare': return manager.prepareGitOperation(p.id, p.action, p.revision)
    case 'git.operation-apply': return manager.applyGitOperation(p.id, p.planId)
    case 'git.operation-discard': return manager.discardGitOperation(p.id, p.planId)
    case 'git.repository': return manager.gitRepository(p.id)
    case 'git.remotes': return manager.gitRemotes(p.id)
    case 'git.sync': return manager.gitSync(p.id, p.mode)
    case 'pr.context': return manager.pullRequestContext(p.id)
    case 'pr.configure': return manager.configureGitHub(p.command)
    case 'pr.prepare': return manager.preparePullRequest(p.id, p.requestId, p.input)
    case 'pr.discard': return manager.discardPullRequest(p.id, p.requestId)
    case 'pr.apply': return manager.applyPullRequest(p.id, p.planId)
    case 'pr.acknowledge': return manager.acknowledgePullRequestAttempt(p.id, p.attemptId)
    case 'git.push-prepare': return manager.prepareGitPush(p.id, p.requestId, p.input)
    case 'git.push-discard': return manager.discardGitPush(p.id, p.requestId)
    case 'git.push-apply': return manager.applyGitPush(p.id, p.planId)
    case 'git.outgoing': return manager.gitOutgoing(p.id, p.input)
    case 'git.branch-prepare': return manager.prepareGitBranch(p.id, p.action, p.revision)
    case 'git.branch-apply': return manager.applyGitBranch(p.id, p.planId)
    case 'git.log': return manager.gitLog(p.id, p.input)
    case 'git.commit-detail': return manager.gitCommitDetail(p.id, p.oid)
    case 'git.comparison': return manager.gitComparison(p.id, p.from, p.to)
    case 'git.branch-comparison': return manager.gitBranchComparison(p.id, p.base, p.tip)
    case 'git.history-patch': return manager.gitHistoryPatch(p.id, p.from, p.to, p.path)
    case 'git.history-file': return manager.gitHistoryFile(p.id, p.oid, p.path)
    case 'git.preview': return manager.gitPreview(p.id, p.path, p.side, p.revision)
    case 'git.stage': case 'git.unstage': return manager.gitStage(p.id, p.path, p.revision, p.method === 'git.unstage')
    case 'git.stage-all': return manager.gitStageAll(p.id, p.side, p.revision)
    case 'git.restore-unstaged': return manager.gitRestoreUnstaged(p.id, p.revision)
    case 'git.restore-file': return manager.gitRestoreFile(p.id, p.path, p.revision)
    case 'git.hunk': return manager.gitApplyHunk(p.id, p.path, p.side, p.revision, p.hunkId)
    case 'git.lines': return manager.gitApplyLines(p.id, p.path, p.side, p.revision, p.lineIds)
    case 'git.commit': return manager.gitCommit(p.id, p.message, p.revision)
    case 'sessions.handoff': return manager.handoff(p.id, p.agentId, p.instruction)
    case 'sessions.steer': return manager.steer(p.id, p.text)
    case 'sessions.fork': return manager.forkSession(p.id, p.beforeItemId, p.editedText)
    case 'sessions.answer': return manager.answer({ sessionId: p.sessionId, requestId: p.requestId, allowed: p.allowed, ...(p.answers ? { answers: p.answers } : {}), ...(p.formValues ? { formValues: p.formValues } : {}) }, privateInput)
    case 'platform.settings': return manager.governance.getSettings()
    case 'platform.settings-save': return manager.governance.saveSettings(p.settings)
    case 'platform.budget': return manager.governance.budgetStatus()
    case 'platform.webhook-test': return manager.governance.testWebhook(p.url)
    case 'platform.gates-run': return manager.governance.runGates(p.sessionId, false)
    case 'platform.gates-list': return manager.governance.getGateRuns(p.sessionId)
    case 'platform.worktrees': return manager.governance.listWorktrees()
    case 'platform.worktree-prune': return manager.governance.pruneWorktree(p.projectId, p.path, p.deleteBranch)
    case 'platform.integrate-subtask': return manager.governance.integrateSubtask(p.parentTaskId, p.childTaskId, p.mode)
    case 'platform.rules-read': return manager.governance.readProjectRules(p.projectId)
    case 'platform.rules-sync': return manager.governance.syncProjectRules(p.projectId, p.content, p.targets)
    case 'platform.compares': return manager.governance.listCompares()
    case 'platform.compare-create': return manager.governance.createCompare({ ...p.input, candidates: p.input.candidates.map(c => ({ agentId: agentId(c.agentId), ...(c.model ? { model: c.model } : {}) })) })
    case 'platform.compare-pick': return manager.governance.pickCompareWinner(p.compareId, p.sessionId, p.archiveOthers)
    case 'platform.search': return manager.governance.globalSearch(p.query, p.projectId, p.agentId ? agentId(p.agentId) : undefined)
    case 'platform.audit': return manager.governance.listAudit(p.limit, p.kind, p.sessionId)
    case 'platform.job-run': return manager.governance.runScheduledJob(p.jobId)
    case 'platform.promote-session': return manager.governance.promoteSessionToTask(p.sessionId, p.title, p.goal)
    case 'platform.context-bundle': return manager.governance.buildContextBundle(p.sessionId)
    case 'platform.benchmarks': return manager.governance.computeBenchmarks()
    case 'orchestration.workers': return manager.orchestration.listWorkers(p.parentSessionId)
    case 'orchestration.dispatch': return manager.orchestration.dispatchWorker({ ...p.input, agentId: agentId(p.input.agentId) })
    case 'orchestration.stop': return manager.orchestration.stopWorker(p.workerId)
    case 'orchestration.redirect': return manager.orchestration.redirectWorker(p.workerId, p.note)
    case 'orchestration.ask-caller': return manager.orchestration.askCaller(p.childSessionId, p.question, p.options)
    case 'orchestration.reply-question': return manager.orchestration.replyQuestion(p.workerId, p.questionId, p.answer, p.by)
    case 'orchestration.forward-question': return manager.orchestration.forwardQuestionToParent(p.workerId, p.questionId)
    case 'orchestration.child-approvals': return manager.orchestration.childApprovals(p.parentSessionId)
    case 'orchestration.mcp-config': return manager.orchestration.mcpConfig()
    case 'orchestration.worktree-preview': return manager.orchestration.previewWorktreeMerge(p.target)
    case 'orchestration.worktree-merge': return manager.orchestration.mergeWorktree(p.input)
    case 'orchestration.presets': return manager.orchestration.listPresets()
    case 'orchestration.preset-save': return manager.orchestration.savePreset({
      ...p.input,
      leadAgentId: agentId(p.input.leadAgentId),
      members: p.input.members.map(m => ({ ...m, agentId: agentId(m.agentId) })),
    })
    case 'orchestration.preset-delete': return manager.orchestration.deletePreset(p.presetId)
    case 'orchestration.preset-launch': return manager.orchestration.launchPreset(p.input)
    case 'orchestration.session-preset': return manager.orchestration.sessionPreset(p.sessionId)
    case 'orchestration.deliver-worker': return manager.orchestration.deliverWorker(p.workerId)
    case 'orchestration.token-savings': return manager.orchestration.tokenSavings(p.parentSessionId, p.days)
    case 'blindReview.list': return manager.orchestration.listBlindReviews()
    case 'blindReview.create': return manager.orchestration.createBlindReview({ ...p.input, members: p.input.members.map(m => ({ ...m, agentId: agentId(m.agentId) })) })
    case 'blindReview.continue': return manager.orchestration.continueBlindReview(p.id, p.note)
    case 'blindReview.delete': return manager.orchestration.deleteBlindReview(p.id)
    case 'phase3.attached-list': return manager.attachedProjects.list(p.sessionId)
    case 'phase3.attached-add': return manager.attachedProjects.attach(p.input)
    case 'phase3.attached-remove': return manager.attachedProjects.detach(p.sessionId, p.projectId)
    case 'phase3.inbox-list': return manager.inbox.list(p.projectId, p.provider)
    case 'phase3.inbox-gh-comments': return manager.inbox.listGitHubComments(p.projectId, p.issueNumber)
    case 'phase3.inbox-issue-image': return manager.inbox.fetchIssueImage(p.projectId, p.url)
    case 'phase3.inbox-comment-gh': return manager.inbox.commentGitHub(p.projectId, p.issueNumber, p.body)
    case 'phase3.inbox-github-token': return manager.inbox.saveGitHubToken(p.token)
    case 'phase3.inbox-github-status': return manager.inbox.githubStatus()
    case 'phase3.inbox-linear-key': return manager.inbox.saveLinearKey(p.apiKey)
    case 'phase3.inbox-linear-status': return manager.inbox.linearStatus()
    case 'phase3.inbox-ideas-list': return manager.inbox.listIdeas()
    case 'phase3.inbox-idea-save': return manager.inbox.saveIdea(p.input)
    case 'phase3.inbox-idea-status': return manager.inbox.setIdeaStatus(p.id, p.status, p.taskId)
    case 'phase3.inbox-idea-delete': return manager.inbox.deleteIdea(p.id)
    case 'phase3.companion-status': return manager.companion.status()
    case 'phase3.companion-configure': return manager.companion.configure(p.enabled, p.rotateToken)
    case 'phase3.remote-list': return manager.remoteHosts.list()
    case 'phase3.remote-save': return manager.remoteHosts.save(p.input)
    case 'phase3.remote-remove': return manager.remoteHosts.remove(p.id)
    case 'phase3.remote-probe': return manager.remoteHosts.probe(p.id)
    case 'phase3.remote-inspect': return manager.remoteHosts.inspectRepo(p.hostId, p.remotePath)
    case 'phase3.remote-worktree': return manager.remoteHosts.createWorktree(p.hostId, p.remotePath, p.name)
  }
}
const server = createServer(async (req, res) => {
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  if (req.headers.origin || !authorized(req.headers.authorization)) { res.writeHead(401); res.end(JSON.stringify({ error: 'Unauthorized' })); return }
  if (req.method === 'GET' && req.url === '/health') { res.end(JSON.stringify({ version: 1, pid: process.pid, buildId: RUNTIME_BUILD, ...lifecycle.status(), activeTerminals: manager.activeTerminalCount(), shutdownIfIdle: true })); return }
  if (req.method === 'POST' && req.url === '/shutdown-if-idle') {
    if (req.headers['x-kona-build'] !== RUNTIME_BUILD) { res.writeHead(409); res.end(JSON.stringify({ error: t('后台版本已变化，请重新连接') })); return }
    if (!lifecycle.requestIdleShutdown()) { res.writeHead(409); res.end(JSON.stringify({ error: t('任务或操作尚未结束，后台继续运行') })); return }
    res.once('finish', () => void close())
    res.end(JSON.stringify({ accepted: true })); return
  }
  if (req.method === 'POST' && req.url === '/shutdown-now') {
    if (req.headers['x-kona-build'] !== RUNTIME_BUILD) { res.writeHead(409); res.end(JSON.stringify({ error: t('后台版本已变化，请重新连接') })); return }
    lifecycle.close()
    res.once('finish', () => void close())
    res.end(JSON.stringify({ accepted: true })); return
  }
  if (req.method !== 'POST' || req.url !== '/rpc') { res.writeHead(404); res.end('{}'); return }
  let release: (() => void) | undefined
  try {
    release = lifecycle.enter()
    const chunks: Buffer[] = []; let size = 0
    for await (const chunk of req) { size += chunk.length; if (size > 15 * 1024 * 1024) throw new Error(t('请求过大')); chunks.push(chunk) }
    const result = await dispatch(JSON.parse(Buffer.concat(chunks).toString('utf8')), supportsPrivateInput(req.headers['x-kona-client-capabilities']))
    res.end(JSON.stringify({ result: result ?? null }))
  } catch (error) { res.writeHead(lifecycle.isClosing() ? 503 : 400); res.end(JSON.stringify({ error: error instanceof z.ZodError ? t('请求参数无效') : error instanceof Error ? error.message : t('后台请求失败') })) }
  finally { release?.() }
})
server.on('upgrade', (request, socket, head) => {
  if (request.url !== '/events' || request.headers.origin || !authorized(request.headers.authorization)) { socket.destroy(); return }
  sockets.handleUpgrade(request, socket, head, client => { client.on('error', () => {}); sockets.emit('connection', client) })
})
await manager.refreshAgents()
server.listen(0, '127.0.0.1', () => {
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error(t('无法创建本机服务'))
  const descriptor: ServiceDescriptor = { port: address.port, token, pid: process.pid, version: 1 }
  const temporary = `${metadata}.${process.pid}`
  writeFileSync(temporary, JSON.stringify(descriptor), { mode: 0o600 }); renameSync(temporary, metadata)
})
let closing = false
async function close(): Promise<void> {
  if (closing) return; closing = true
  lifecycle.close()
  if (noticeTimer) clearTimeout(noticeTimer)
  for (const client of sockets.clients) client.terminate()
  server.close(); sockets.close()
  await manager.close()
  try { if (readFileSync(lock, 'utf8') === owner) unlinkSync(lock) } catch {}
  try { if (JSON.parse(readFileSync(metadata, 'utf8')).token === token) unlinkSync(metadata) } catch {}
  process.exit(0)
}
process.on('SIGTERM', () => void close()); process.on('SIGINT', () => void close())
