import { t } from '@kona/shared/i18n'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import type { CredentialStore } from './credential-store'
import type { WorkbuddyAgent, WorkbuddyAccountStatus } from '@kona/shared/workbuddy-account'

const token = z.string().min(1).max(32768).refine(value => !/[\r\n\0]/.test(value))
const field = z.string().max(512).refine(value => !/[\r\n\0]/.test(value))
const sessionSchema = z.object({ access: token, refresh: z.string().max(32768).refine(value => !/[\r\n\0]/.test(value)), expiresAt: z.number().finite().positive(), refreshExpiresAt: z.number().finite().nonnegative(), uid: field.min(1), domain: field, enterpriseId: field, name: z.string().max(200) })
export type WorkbuddyAccountSession = z.infer<typeof sessionSchema>
const sites = {
  workbuddy: { origin: 'https://copilot.tencent.com', platform: 'workbuddy', login: ['https://www.workbuddy.cn', 'https://copilot.tencent.com'] },
  'workbuddy-ai': { origin: 'https://www.workbuddy.ai', platform: 'workbuddy-ai', login: ['https://www.workbuddy.ai'] },
} as const
const CLIENT_VERSION = '5.9.3'
export function workbuddyClientHeaders(id: WorkbuddyAgent, session: Pick<WorkbuddyAccountSession, 'domain' | 'uid' | 'enterpriseId'>): Record<string, string> {
  return { 'X-Product': 'SaaS', 'X-IDE-Type': 'WorkBuddy', 'X-IDE-Name': 'WorkBuddy', 'X-IDE-Version': CLIENT_VERSION, 'X-Requested-With': 'XMLHttpRequest', 'X-Domain': session.domain || new URL(sites[id].origin).host, 'X-User-Id': encodeURIComponent(session.uid), ...(session.enterpriseId ? { 'X-Enterprise-Id': session.enterpriseId, 'X-Tenant-Id': session.enterpriseId } : {}) }
}
class ResponseError extends Error { constructor(readonly status: number, readonly code: number) { super(t('WorkBuddy 登录接口未成功（HTTP {0}，错误码 {1}）。', { 0: status, 1: code })) } }
function decodeSession(raw: unknown, previous?: WorkbuddyAccountSession): WorkbuddyAccountSession {
  const data = z.object({ accessToken: token, refreshToken: token.optional(), expiresAt: z.number().positive().optional(), expiresIn: z.number().positive().max(31536000).optional(), refreshExpiresAt: z.number().positive().optional(), refreshExpiresIn: z.number().positive().max(63072000).optional(), domain: field.optional() }).parse(raw)
  const expiresAt = data.expiresAt ?? (data.expiresIn ? Date.now() + data.expiresIn * 1000 : 0)
  if (expiresAt <= Date.now()) throw new Error(t('WorkBuddy 未返回有效的令牌有效期。'))
  return { access: data.accessToken, refresh: data.refreshToken ?? '', expiresAt, refreshExpiresAt: data.refreshExpiresAt ?? (data.refreshExpiresIn ? Date.now() + data.refreshExpiresIn * 1000 : 0), domain: data.domain ?? previous?.domain ?? '', uid: previous?.uid ?? '', enterpriseId: previous?.enterpriseId ?? '', name: previous?.name ?? '' }
}

/** Compatibility login, separate from developer OAuth. Tokens never leave main except via authenticated backend RPC. */
export class WorkbuddyAccount {
  private session: WorkbuddyAccountSession | null = null
  private loading: Promise<void> | undefined
  private pending: AbortController | null = null
  private job: Promise<void> | null = null
  private refreshing: Promise<void> | null = null
  private error = ''
  private closed = false
  constructor(readonly id: WorkbuddyAgent, private store: CredentialStore, private openBrowser: (url: string) => Promise<void>, private changed: () => void, private request: typeof fetch = fetch, private pollMs = 1500) {}
  private load(): Promise<void> {
    this.loading ??= (async () => { const value = await this.store.read(); if (value !== null) { const result = sessionSchema.safeParse(value); if (!result.success) throw new Error(t('WorkBuddy 账号文件不兼容，原文件已保留。')); this.session = result.data } })()
    return this.loading
  }
  async status(): Promise<WorkbuddyAccountStatus> {
    await this.load(); const s = this.session
    return { signedIn: !!s && (s.expiresAt > Date.now() || !!s.refresh && (!s.refreshExpiresAt || s.refreshExpiresAt > Date.now())), signingIn: !!this.pending, name: s?.name ?? '', expiresAt: s?.expiresAt ?? null, error: this.error }
  }
  private async call(path: string, method: 'GET' | 'POST', headers: Record<string, string>, signal?: AbortSignal): Promise<unknown> {
    let response: Response
    try { response = await this.request(sites[this.id].origin + path, { method, headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'User-Agent': `WorkBuddy/${CLIENT_VERSION}`, ...headers }, ...(method === 'POST' ? { body: '{}' } : {}), redirect: 'error', signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(15000)]) : AbortSignal.timeout(15000) }) }
    catch { throw new Error(t('WorkBuddy 登录连接中断，请重试。')) }
    const reader = response.body?.getReader(), chunks: Uint8Array[] = []; let size = 0, raw: unknown
    try { if (!reader) throw new Error(); for (;;) { const next = await reader.read(); if (next.done) break; size += next.value.byteLength; if (size > 1024 * 1024) throw new Error(); chunks.push(next.value) }; raw = JSON.parse(Buffer.concat(chunks).toString()) }
    catch { await reader?.cancel().catch(() => {}); throw new Error(t('WorkBuddy 登录响应无效或过大。')) }
    const parsed = z.object({ code: z.number().int(), data: z.unknown().optional() }).safeParse(raw)
    if (!response.ok || !parsed.success || parsed.data.code !== 0) throw new ResponseError(response.status, parsed.success ? parsed.data.code : -1)
    return parsed.data.data
  }
  private async poll(path: string, headers: Record<string, string>, waiting: number, controller: AbortController): Promise<unknown> {
    while (!controller.signal.aborted) {
      try { const value = await this.call(path, 'GET', headers, controller.signal); if (value && typeof value === 'object' && Object.keys(value).length) return value }
      catch (error) { if (!(error instanceof ResponseError && (error.code === waiting || [408, 429].includes(error.status)))) throw error }
      await new Promise<void>(resolve => { const done = () => { clearTimeout(timer); controller.signal.removeEventListener('abort', done); resolve() }; const timer = setTimeout(done, this.pollMs); controller.signal.addEventListener('abort', done, { once: true }); if (controller.signal.aborted) done() })
    }
    throw new Error(t('WorkBuddy 登录已取消或超时。'))
  }
  async begin(): Promise<void> {
    await this.load()
    if (this.closed || this.pending || this.job || this.refreshing) throw new Error(t('请等待当前登录操作结束。'))
    const controller = new AbortController(); this.pending = controller; this.error = ''; this.changed()
    const timer = setTimeout(() => controller.abort(), 300000); timer.unref()
    try {
      const data = z.object({ state: z.string().min(1).max(4096), authUrl: z.string().max(8192) }).parse(await this.call(`/v2/plugin/auth/state?platform=${sites[this.id].platform}`, 'POST', { 'X-No-Authorization': 'true', 'X-No-User-Id': 'true', 'X-No-Enterprise-Id': 'true', 'X-No-Department-Info': 'true' }, controller.signal))
      const url = new URL(data.authUrl)
      if (url.username || url.password || url.hash || !(sites[this.id].login as readonly string[]).includes(url.origin)) throw new Error(t('WorkBuddy 返回了未确认的登录地址。'))
      url.searchParams.set('version', CLIENT_VERSION); url.searchParams.set('loginSessionId', randomUUID())
      if (controller.signal.aborted || this.closed) throw new Error(t('登录已取消。'))
      await this.openBrowser(url.href)
      this.job = (async () => {
        const query = encodeURIComponent(data.state)
        const next = decodeSession(await this.poll(`/v2/plugin/auth/token?state=${query}`, {}, 11217, controller))
        const who = z.object({ uid: field.min(1), enterpriseId: field.optional(), nickname: z.string().max(200).optional() }).parse(await this.poll(`/v2/plugin/login/account?state=${query}`, { Authorization: `Bearer ${next.access}`, 'X-Domain': next.domain || new URL(sites[this.id].origin).host, 'X-No-User-Id': 'true', 'X-No-Enterprise-Id': 'true' }, 12151, controller))
        const value = sessionSchema.parse({ ...next, uid: who.uid, enterpriseId: who.enterpriseId ?? '', name: who.nickname || who.uid })
        if (controller.signal.aborted || this.closed) return
        const previous = this.session
        await this.store.write(value)
        if (controller.signal.aborted || this.closed) { if (previous) await this.store.write(previous); else await this.store.clear(); return }
        this.session = value; this.error = ''
      })().catch(error => { this.error = controller.signal.aborted ? t('登录已取消或超时。') : error instanceof z.ZodError ? t('WorkBuddy 登录数据不兼容。') : error instanceof Error ? error.message : t('登录失败。') }).finally(() => { clearTimeout(timer); if (this.pending === controller) this.pending = null; this.job = null; this.changed() })
    } catch (error) {
      clearTimeout(timer); controller.abort(); this.pending = null; this.error = error instanceof z.ZodError ? t('WorkBuddy 登录数据不兼容。') : error instanceof Error ? error.message : t('登录失败。'); this.changed(); throw new Error(this.error)
    }
  }
  cancel(): void { this.pending?.abort() }
  async credential(): Promise<WorkbuddyAccountSession> {
    await this.load()
    if (this.pending || this.closed) throw new Error(t('请先完成 WorkBuddy 登录。'))
    if (this.refreshing) await this.refreshing
    const old = this.session
    if (!old) throw new Error(t('请先登录此版本的 WorkBuddy 账号。'))
    if (old.expiresAt <= Date.now() + 60000) {
      if (!old.refresh || old.refreshExpiresAt && old.refreshExpiresAt <= Date.now()) throw new Error(t('WorkBuddy 登录已过期，请重新登录。'))
      this.refreshing = (async () => {
        const consumed = { ...old, refresh: '', refreshExpiresAt: 0 }
        await this.store.write(consumed); this.session = consumed
        try {
          const value = sessionSchema.parse(decodeSession(await this.call('/v2/plugin/auth/token/refresh', 'POST', { ...workbuddyClientHeaders(this.id, old), 'X-Refresh-Token': old.refresh, 'X-Auth-Refresh-Source': 'plugin' }), old))
          await this.store.write(value); this.session = value; this.error = ''
        } catch { this.error = t('WorkBuddy 续期未完成，请重新登录；旧刷新令牌不会重用。'); throw new Error(this.error) }
        finally { this.changed() }
      })().finally(() => { this.refreshing = null })
      await this.refreshing
    }
    return { ...this.session! }
  }
  async forget(): Promise<void> {
    this.cancel(); await this.job; await this.refreshing?.catch(() => {}); await this.loading?.catch(() => {})
    await this.store.clear(); this.session = null; this.loading = Promise.resolve(); this.error = ''; this.changed()
  }
  close(): void { this.closed = true; this.cancel() }
}
