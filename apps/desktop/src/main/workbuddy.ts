import { t } from '@kona/shared/i18n'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import { z } from 'zod'
import type { CredentialStore } from './credential-store'
import { WORKBUDDY_CALLBACK, type WorkBuddyMessagePage, type WorkBuddyStatus } from '@kona/shared/workbuddy'

const ORIGIN = 'https://www.workbuddy.cn'
const SCOPES = ['user.localassistant.readable', 'user.localassistant.invokable']
const tokenSchema = z.object({ accessToken: z.string().min(1), refreshToken: z.string(), expiresAt: z.number().finite(), scopes: z.array(z.string()) })
const storedSchema = z.object({ clientId: z.string().min(1).max(256), clientSecret: z.string().min(1).max(4096), redirectUri: z.string().max(1024), token: tokenSchema.nullable() })
type Stored = z.infer<typeof storedSchema>
const configSchema = storedSchema.omit({ token: true }).extend({ clientSecret: z.string().max(4096) }).strict()
const tokenResponseSchema = z.object({ access_token: z.string().min(1), refresh_token: z.string().optional(), token_type: z.literal('Bearer'), expires_in: z.number().positive().max(31536000), scope: z.string() })
const messageSchema = z.object({ message_id: z.string().min(1).max(500), role: z.enum(['user', 'assistant']), content: z.array(z.unknown()), msg_type: z.string(), created_at: z.string().refine(value => Number.isFinite(Date.parse(value))) })
const messageQuerySchema = z.object({ offset: z.number().int().nonnegative().max(1000000).optional(), afterId: z.string().min(1).max(500).optional() }).strict().refine(value => value.offset === undefined || value.afterId === undefined)
class WorkBuddyHttpError extends Error {
  constructor(readonly status: number, readonly authenticationRejected = status === 401) { super(t('WorkBuddy 请求失败（HTTP {0}）。{1}', { 0: status, 1: authenticationRejected ? t('请重新授权。') : status === 403 ? t('请检查开放平台权限。') : '' })) }
}
type Pending = { server: Server; controller: AbortController; state: string; timer: NodeJS.Timeout; claimed: boolean }

export function validateCallback(value: string): URL {
  let url: URL
  try { url = new URL(value) } catch { throw new Error(t('回调地址格式无效。')) }
  if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || !url.port || Number(url.port) < 1024 || url.username || url.password || url.search || url.hash || url.pathname !== '/oauth/workbuddy/callback' || url.href !== value) throw new Error(t('本机授权回调必须使用 http://127.0.0.1:端口/oauth/workbuddy/callback，并在开放平台登记相同地址。'))
  return url
}

export class WorkBuddyConnection {
  private configuration: Stored | null = null
  private loaded = false
  private loading: Promise<void> | null = null
  private pending: Pending | null = null
  private busy = false
  private active = 0
  private sending = false
  private refreshing: Promise<void> | null = null
  private closed = false
  private online: boolean | null = null
  private checkedAt: number | null = null
  private error = ''
  constructor(private store: CredentialStore, private openBrowser: (url: string) => Promise<void>, private changed: () => void, private request: typeof fetch = fetch) {}

  private async load(): Promise<void> {
    if (this.loaded) return
    this.loading ??= (async () => {
      const raw = await this.store.read()
      if (raw !== null) {
        const result = storedSchema.safeParse(raw)
        if (!result.success) throw new Error(t('WorkBuddy 配置格式无效，原文件已保留。'))
        validateCallback(result.data.redirectUri)
        this.configuration = result.data
      }
      this.loaded = true
    })().finally(() => { this.loading = null })
    return this.loading
  }
  async status(): Promise<WorkBuddyStatus> {
    await this.load()
    const token = this.configuration?.token
    return { clientId: this.configuration?.clientId ?? '', redirectUri: this.configuration?.redirectUri ?? WORKBUDDY_CALLBACK, secretSet: !!this.configuration?.clientSecret, authorized: !!token && (token.expiresAt > Date.now() || !!token.refreshToken), authorizing: !!this.pending, online: this.online, checkedAt: this.checkedAt, error: this.error }
  }
  private claim(): void {
    if (this.closed) throw new Error(t('应用正在退出。'))
    if (this.busy || this.pending || this.active) throw new Error(t('WorkBuddy 请求尚未结束，请稍后再修改配置。'))
    this.busy = true
  }
  async configure(input: unknown): Promise<WorkBuddyStatus> {
    this.claim()
    try {
      await this.load()
      const parsed = configSchema.safeParse(input)
      if (!parsed.success) throw new Error(t('请填写有效的 Client ID、应用密钥与回调地址。'))
      const value = parsed.data
      if (value.clientId.trim() !== value.clientId || /\s/.test(value.clientId)) throw new Error(t('Client ID 不能包含空白字符。'))
      validateCallback(value.redirectUri)
      const sameClient = value.clientId === this.configuration?.clientId
      const secret = value.clientSecret || (sameClient ? this.configuration?.clientSecret : '')
      if (!secret) throw new Error(t('请填写此应用的 Client Secret。'))
      const same = sameClient && secret === this.configuration?.clientSecret && value.redirectUri === this.configuration?.redirectUri
      const next: Stored = { ...value, clientSecret: secret, token: same ? this.configuration!.token : null }
      await this.store.write(next); this.configuration = next
      this.online = null; this.checkedAt = null; this.error = ''; this.changed()
      return this.status()
    } finally { this.busy = false }
  }
  async forget(): Promise<WorkBuddyStatus> {
    this.claim()
    try {
      await this.loading?.catch(() => {})
      await this.store.clear(); this.configuration = null; this.loaded = true
      this.online = null; this.checkedAt = null; this.error = ''; this.changed()
      return this.status()
    } finally { this.busy = false }
  }
  async authorize(): Promise<void> {
    this.claim()
    try {
      await this.load()
      if (!this.configuration) throw new Error(t('请先保存 WorkBuddy 应用配置。'))
      const redirect = validateCallback(this.configuration.redirectUri)
      const server = createServer((req, res) => {
        const pending = this.pending
        let url: URL
        try { url = new URL(req.url ?? '/', redirect.origin) } catch { res.writeHead(400); res.end(); return }
        const state = url.searchParams.get('state') ?? ''
        const validState = pending && Buffer.byteLength(state) === Buffer.byteLength(pending.state) && timingSafeEqual(Buffer.from(state), Buffer.from(pending.state))
        res.setHeader('Content-Type', 'text/plain; charset=utf-8'); res.setHeader('Cache-Control', 'no-store'); res.setHeader('Referrer-Policy', 'no-referrer'); res.setHeader('Content-Security-Policy', "default-src 'none'")
        if (req.method !== 'GET' || req.headers.host !== redirect.host || url.pathname !== redirect.pathname || !pending || !validState || url.searchParams.getAll('state').length !== 1) { res.writeHead(400); res.end(t('授权回调无效。')); return }
        if (pending.claimed) { res.writeHead(409); res.end(t('授权正在处理。')); return }
        const code = url.searchParams.get('code')
        if (url.searchParams.has('error')) { res.end(t('未完成授权，可以返回 Kona。')); this.finishAuthorization(pending, t('WorkBuddy 授权未完成。')); return }
        if (!code || code.length > 4096 || url.searchParams.getAll('code').length !== 1) { res.writeHead(400); res.end(t('缺少有效授权码。')); return }
        pending.claimed = true
        res.end(t('正在完成授权，请返回 Kona 查看结果。'))
        void this.exchange(code, pending).then(() => this.finishAuthorization(pending, '')).catch(error => this.finishAuthorization(pending, error instanceof Error ? error.message : t('授权失败。')))
      })
      const pending: Pending = { server, state: randomBytes(32).toString('hex'), controller: new AbortController(), claimed: false, timer: setTimeout(() => { if (this.pending === pending) this.finishAuthorization(pending, t('授权已超时，请重新授权。')) }, 10 * 60 * 1000) }
      pending.timer.unref(); this.pending = pending; this.error = ''
      try {
        await new Promise<void>((resolve, reject) => { server.once('error', reject); server.listen(Number(redirect.port), '127.0.0.1', () => { server.removeListener('error', reject); server.on('error', () => this.finishAuthorization(pending, t('授权回调服务已中断。'))); resolve() }) })
        if (this.closed || this.pending !== pending) throw new Error(t('授权已取消。'))
        const url = new URL('/openapi/v2/authorize', ORIGIN)
        url.search = new URLSearchParams({ response_type: 'code', client_id: this.configuration.clientId, redirect_uri: this.configuration.redirectUri, scope: SCOPES.join(' '), state: pending.state, prompt: 'consent' }).toString()
        await this.openBrowser(url.href); this.changed()
      } catch { this.finishAuthorization(pending, t('无法启动授权，请检查回调端口是否被占用或浏览器是否可用。')); throw new Error(this.error) }
    } finally { this.busy = false }
  }
  cancelAuthorization(): void { if (this.pending) this.finishAuthorization(this.pending, t('授权已取消。')) }
  private finishAuthorization(pending: Pending, error: string): void {
    if (this.pending !== pending) return
    this.pending = null; clearTimeout(pending.timer); pending.controller.abort(); pending.server.close(); pending.server.closeAllConnections()
    this.error = error; this.changed()
  }
  private async exchange(code: string, pending: Pending): Promise<void> {
    const config = this.configuration!
    const token = await this.getToken({ grant_type: 'authorization_code', code, redirect_uri: config.redirectUri }, config, pending.controller.signal)
    if (this.pending !== pending || this.closed) return
    // Keep cancellation/config edits from racing the encrypted write.
    this.active++
    try {
      await this.store.write({ ...config, token })
      if (this.pending !== pending || this.closed) { await this.store.write(config); return }
      this.configuration = { ...config, token }; this.online = null; this.checkedAt = null
    } finally { this.active-- }
  }
  private async json(path: string, init: RequestInit): Promise<unknown> {
    let response: Response
    try { response = await this.request(new URL(path, ORIGIN), { ...init, redirect: 'error', signal: init.signal ? AbortSignal.any([init.signal, AbortSignal.timeout(20000)]) : AbortSignal.timeout(20000) }) }
    catch { throw new Error(t('WorkBuddy 网络请求未确认。发送操作不会自动重试，请先查看消息历史。')) }
    if (!response.ok) {
      // Only inspect known OAuth error codes; never expose a vendor response body.
      let rejected = response.status === 401
      if (path === '/openapi/v2/token' && response.status === 400) {
        const reader = response.body?.getReader()
        if (reader) {
          let text = ''; const decoder = new TextDecoder()
          try { for (;;) { const chunk = await reader.read(); if (chunk.done) break; text += decoder.decode(chunk.value); if (text.length > 4096) break }; const error = JSON.parse(text).error; rejected = ['invalid_grant', 'invalid_client'].includes(typeof error === 'string' ? error : error?.code) }
          catch { /* Preserve credentials for unrecognized failures. */ }
          finally { await reader.cancel().catch(() => {}) }
        }
      } else await response.body?.cancel()
      throw new WorkBuddyHttpError(response.status, rejected)
    }
    const reader = response.body?.getReader()
    if (!reader) throw new Error(t('WorkBuddy 返回了空响应。'))
    const chunks: Uint8Array[] = []; let size = 0
    try { for (;;) { const result = await reader.read(); if (result.done) break; size += result.value.length; if (size > 4 * 1024 * 1024) throw new Error('large'); chunks.push(result.value) }; return JSON.parse(Buffer.concat(chunks).toString('utf8')) }
    catch { await reader.cancel().catch(() => {}); throw new Error(t('WorkBuddy 响应格式无效或过大。发送结果可能未确认，请先查看历史。')) }
  }
  private async getToken(fields: Record<string, string>, config: Stored, signal?: AbortSignal): Promise<NonNullable<Stored['token']>> {
    const raw = await this.json('/openapi/v2/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }, body: new URLSearchParams({ ...fields, client_id: config.clientId, client_secret: config.clientSecret }), ...(signal ? { signal } : {}) })
    const parsed = tokenResponseSchema.safeParse(raw)
    if (!parsed.success) throw new Error(t('WorkBuddy 未返回有效的授权凭据，请检查应用配置并重新授权。'))
    const data = parsed.data, scopes = data.scope.split(/\s+/)
    if (!SCOPES.every(scope => scopes.includes(scope))) throw new Error(t('授权缺少本机助手读取或调用权限，请在开放平台启用这两项权限后重新授权。'))
    return { accessToken: data.access_token, refreshToken: data.refresh_token ?? config.token?.refreshToken ?? '', expiresAt: Date.now() + data.expires_in * 1000, scopes }
  }
  private async accessToken(): Promise<string> {
    const config = this.configuration
    if (!config?.token) throw new Error(t('请先授权 WorkBuddy。'))
    if (config.token.expiresAt <= Date.now() + 30000) {
      if (!config.token.refreshToken) { await this.invalidateToken(config.token.accessToken); throw new Error(t('WorkBuddy 授权已过期，请重新授权。')) }
      this.refreshing ??= (async () => {
        try {
          const token = await this.getToken({ grant_type: 'refresh_token', refresh_token: config.token!.refreshToken }, config)
          const next = { ...config, token }; await this.store.write(next); this.configuration = next
        } catch (error) {
          if (error instanceof WorkBuddyHttpError && error.authenticationRejected) await this.invalidateToken(config.token!.accessToken)
          throw error
        }
      })().finally(() => { this.refreshing = null })
      await this.refreshing
    }
    if (!this.configuration?.token) throw new Error(t('WorkBuddy 授权已失效，请重新授权。'))
    return this.configuration.token.accessToken
  }
  private async invalidateToken(usedToken: string): Promise<void> {
    const current = this.configuration
    // A late response to an older token must not erase a newer authorization.
    if (!current?.token || current.token.accessToken !== usedToken) return
    const next = { ...current, token: null }
    this.configuration = next; this.online = null; this.checkedAt = null; this.error = t('WorkBuddy 授权已失效，请重新授权。')
    try { await this.store.write(next) }
    catch { this.error += t(' 本机凭据清理失败，请移除本机配置。') }
    this.changed()
  }
  private async api(path: string, body?: unknown): Promise<unknown> {
    if (this.closed || this.busy || this.pending) throw new Error(t('请等待 WorkBuddy 配置或授权完成。'))
    this.active++
    try {
      await this.load()
      const token = await this.accessToken()
      let raw: unknown
      try { raw = await this.json(path, { method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) }) }
      catch (error) { if (error instanceof WorkBuddyHttpError && error.authenticationRejected) await this.invalidateToken(token); throw error }
      const result = z.object({ code: z.number(), data: z.unknown() }).safeParse(raw)
      if (!result.success || result.data.code !== 0) throw new Error(t('WorkBuddy 未确认操作成功{0}。', { 0: result.success ? t('（错误码 {0}）', { 0: result.data.code }) : '' }))
      return result.data.data
    } finally { this.active-- }
  }
  async check(): Promise<WorkBuddyStatus> {
    this.online = null; this.checkedAt = null
    try {
      const parsed = z.object({ online: z.boolean() }).safeParse(await this.api('/openapi/v2/localassistant'))
      if (!parsed.success) throw new Error(t('WorkBuddy 返回了无效的在线状态。'))
      this.online = parsed.data.online; this.checkedAt = Date.now(); this.error = ''
    } catch (error) { this.error = error instanceof Error ? error.message : t('检查连接失败。'); throw error }
    finally { this.changed() }
    return this.status()
  }
  async messages(input: unknown = {}): Promise<WorkBuddyMessagePage> {
    const query = messageQuerySchema.safeParse(input)
    if (!query.success) throw new Error(t('WorkBuddy 消息分页参数无效。'))
    const { offset = 0, afterId } = query.data
    const params = afterId ? new URLSearchParams({ message_id: afterId }) : new URLSearchParams({ limit: '100', offset: String(offset) })
    const parsed = z.object({ messages: z.array(messageSchema).max(afterId ? 2000 : 100) }).safeParse(await this.api(`/openapi/v2/localassistant/message?${params}`))
    if (!parsed.success) throw new Error(t('WorkBuddy 消息格式无效。'))
    return { messages: parsed.data.messages.map(m => ({ id: m.message_id, role: m.role, text: m.content.map(value => typeof value === 'string' ? value : JSON.stringify(value)).join('\n'), type: m.msg_type, createdAt: m.created_at })).sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt)), nextOffset: !afterId && parsed.data.messages.length === 100 ? offset + 100 : null }
  }
  async send(input: unknown): Promise<{ messageId: string }> {
    if (this.sending) throw new Error(t('上一条消息正在提交，请勿重复发送。'))
    const parsed = z.string().trim().min(1).max(20000).safeParse(input)
    if (!parsed.success) throw new Error(t('请输入 1–20000 字的消息。'))
    this.sending = true
    try {
      const result = z.object({ message_id: z.string().min(1) }).safeParse(await this.api('/openapi/v2/localassistant/message', { content: parsed.data, msg_type: 'text' }))
      if (!result.success) throw new Error(t('WorkBuddy 未返回消息编号，发送结果未确认，请先查看历史。'))
      return { messageId: result.data.message_id }
    } finally { this.sending = false }
  }
  close(): void { this.closed = true; this.cancelAuthorization() }
}
