import { t } from '@kona/shared/i18n'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import type { CredentialStore } from './credential-store'
import { LoopbackOAuth, localCallback } from './loopback-oauth'
import { DOUBAO_CALLBACK, DOUBAO_SCOPES, type DoubaoStatus, type DoubaoSession, type DoubaoSessionPage, type DoubaoMessage, type DoubaoMessagePage, type DoubaoItem } from '@kona/shared/doubao'

const API = 'https://open.doubao.com/open-apis/agent/v1'
const TOKEN = 'https://accounts.doubao.com/oauth/v3/token'
const id = z.string().min(1).max(256).refine(value => !/[\u0000-\u001f/\\]/.test(value) && value !== '.' && value !== '..')
const cursor = z.string().max(4096).optional()
const iso = z.string().refine(value => Number.isFinite(Date.parse(value)))
const sessionSchema = z.object({ id, name: z.string(), status: z.enum(['idle', 'in_progress', 'failed', 'requires_action']), created_at: iso, updated_at: iso })
const messageSchema = z.object({ id, session_id: id, role: z.enum(['user', 'assistant']), status: z.enum(['in_progress', 'completed', 'failed', 'cancelled']), reply_id: id.optional(), created_at: iso, updated_at: iso, items: z.array(z.record(z.string(), z.unknown())).max(20000) })
const credentials = z.object({ clientId: z.string().min(1).max(256).regex(/^\S+$/), clientSecret: z.string().min(1).max(16384), redirectUri: z.string().max(1024), token: z.object({ access: z.string(), expiresAt: z.number(), refresh: z.string(), refreshExpiresAt: z.number(), scopes: z.array(z.string()) }).nullable() })
type Credentials = z.infer<typeof credentials>
const responseToken = z.object({ code: z.literal(0), access_token: z.string().min(1).max(32768), token_type: z.literal('Bearer'), expires_in: z.number().positive().max(31536000), refresh_token: z.string().max(32768).optional(), refresh_token_expires_in: z.number().positive().max(63072000).optional(), scope: z.string() })
class ApiError extends Error { constructor(readonly http: number, readonly code: number | undefined, write: boolean) { super(t('豆包请求未成功（HTTP {0}{1}）。{2}', { 0: http, 1: code === undefined ? '' : t('，错误码 {0}', { 0: code }), 2: http === 401 ? t('请重新授权。') : http === 403 ? t('请检查应用权限及 IP 白名单。') : http === 409 ? t('会话忙碌或请求已受理，请先刷新历史。') : write ? t('结果未确认，请先刷新历史，避免重复提交。') : '' })) } }

export class DoubaoConnection {
  private config: Credentials | null = null
  private loaded = false
  private loading: Promise<void> | null = null
  private busy = false
  private active = 0
  private refreshing: Promise<void> | null = null
  private pending: LoopbackOAuth | null = null
  private mutations = new Set<string>()
  private closed = new AbortController()
  private error = ''
  constructor(private store: CredentialStore, private openBrowser: (url: string) => Promise<void>, private changed: () => void, private request: typeof fetch = fetch) {}
  private async load(): Promise<void> {
    if (this.loaded) return
    this.loading ??= (async () => {
      const raw = await this.store.read()
      if (raw !== null) { const parsed = credentials.safeParse(raw); if (!parsed.success) throw new Error(t('豆包配置格式无效，原文件已保留。')); localCallback(parsed.data.redirectUri, '/oauth/doubao/callback'); this.config = parsed.data }
      this.loaded = true
    })().finally(() => { this.loading = null })
    return this.loading
  }
  async status(): Promise<DoubaoStatus> {
    await this.load(); const token = this.config?.token
    return { clientId: this.config?.clientId ?? '', redirectUri: this.config?.redirectUri ?? DOUBAO_CALLBACK, secretSet: !!this.config?.clientSecret, authorized: !!token && (token.expiresAt > Date.now() || !!token.refresh && token.refreshExpiresAt > Date.now()), authorizing: !!this.pending, scopes: token?.scopes ?? [], error: this.error }
  }
  private claim(): void { if (this.closed.signal.aborted || this.busy || this.pending || this.active) throw new Error(t('豆包请求或授权尚未结束，请稍后操作。')); this.busy = true }
  async configure(input: unknown): Promise<DoubaoStatus> {
    this.claim()
    try {
      await this.load()
      const result = credentials.omit({ token: true }).extend({ clientSecret: z.string().max(16384) }).strict().safeParse(input)
      if (!result.success) throw new Error(t('请填写有效的豆包 App ID、App Secret 和回调地址。'))
      const value = result.data; localCallback(value.redirectUri, '/oauth/doubao/callback')
      const secret = value.clientSecret || (value.clientId === this.config?.clientId ? this.config.clientSecret : '')
      if (!secret) throw new Error(t('请填写该应用的 App Secret。'))
      const same = this.config?.clientId === value.clientId && this.config.clientSecret === secret && this.config.redirectUri === value.redirectUri
      const next = { ...value, clientSecret: secret, token: same ? this.config!.token : null }
      await this.store.write(next); this.config = next; this.error = ''; this.changed(); return this.status()
    } finally { this.busy = false }
  }
  async forget(): Promise<DoubaoStatus> {
    this.claim()
    try { await this.loading?.catch(() => {}); await this.store.clear(); this.config = null; this.loaded = true; this.error = ''; this.changed(); return this.status() }
    finally { this.busy = false }
  }
  async authorize(): Promise<void> {
    this.claim()
    try {
      await this.load(); const config = this.config
      if (!config) throw new Error(t('请先保存豆包应用配置。'))
      const flow = new LoopbackOAuth(localCallback(config.redirectUri, '/oauth/doubao/callback'), async (code, current) => {
        this.active++
        try {
          const token = await this.exchange(config, { grant_type: 'authorization_code', code, redirect_uri: config.redirectUri, code_verifier: current.verifier, scope: DOUBAO_SCOPES.join(' ') }, current.abort.signal)
          if (this.pending !== current || this.closed.signal.aborted) return
          await this.store.write({ ...config, token })
          if (this.pending !== current || this.closed.signal.aborted) { await this.store.write(config); return }
          this.config = { ...config, token }
        } finally { this.active-- }
      }, error => { if (this.pending === flow) { this.pending = null; this.error = error; this.changed() } })
      this.pending = flow; this.error = ''
      try {
        await flow.listen()
        if (this.pending !== flow || this.closed.signal.aborted) throw new Error(t('授权已取消。'))
        const url = new URL('https://accounts.doubao.com/open-apis/authen/v1/authorize')
        url.search = new URLSearchParams({ client_id: config.clientId, response_type: 'code', redirect_uri: config.redirectUri, scope: DOUBAO_SCOPES.join(' '), state: flow.state, code_challenge: flow.challenge, code_challenge_method: 'S256', prompt: 'consent' }).toString()
        await this.openBrowser(url.href); this.changed()
      } catch { flow.close(); this.pending = null; this.error = t('无法启动豆包授权，请检查回调端口或浏览器。'); this.changed(); throw new Error(this.error) }
    } finally { this.busy = false }
  }
  cancelAuthorization(): void { this.pending?.close(); this.pending = null; this.error = t('授权已取消。'); this.changed() }
  private async json(url: string, init: RequestInit, write: boolean): Promise<unknown> {
    let response: Response
    try { response = await this.request(url, { ...init, redirect: 'error', signal: AbortSignal.any([this.closed.signal, init.signal ?? AbortSignal.timeout(20000), AbortSignal.timeout(20000)]) }) }
    catch { throw new Error(write ? t('豆包请求结果未确认。请先刷新历史，操作不会自动重发。') : t('豆包连接中断，请重试读取。')) }
    const reader = response.body?.getReader(); const parts: Uint8Array[] = []; let size = 0, raw: unknown
    try {
      if (!reader) throw new Error()
      for (;;) { const chunk = await reader.read(); if (chunk.done) break; size += chunk.value.byteLength; if (size > 8 * 1024 * 1024) throw new Error(); parts.push(chunk.value) }
      raw = JSON.parse(Buffer.concat(parts).toString('utf8'))
    } catch { await reader?.cancel().catch(() => {}); if (!response.ok) throw new ApiError(response.status, undefined, write); throw new Error(write ? t('豆包返回内容无法确认，请先查看原生会话，避免重复提交。') : t('豆包响应格式无效或超过读取上限。')) }
    const envelope = z.object({ code: z.number() }).safeParse(raw)
    if (!response.ok || !envelope.success || envelope.data.code !== 0) throw new ApiError(response.status, envelope.success ? envelope.data.code : undefined, write)
    return raw
  }
  private async exchange(config: Credentials, fields: Record<string, string>, signal?: AbortSignal): Promise<NonNullable<Credentials['token']>> {
    const raw = await this.json(TOKEN, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }, body: new URLSearchParams({ ...fields, client_id: config.clientId, client_secret: config.clientSecret }), ...(signal ? { signal } : {}) }, true)
    const result = responseToken.safeParse(raw)
    if (!result.success) throw new Error(t('豆包未返回有效授权凭据。'))
    const token = result.data, scopes = token.scope.split(/\s+/)
    if (!DOUBAO_SCOPES.filter(scope => scope !== 'offline_access').every(scope => scopes.includes(scope))) throw new Error(t('豆包授权缺少会话列表、创建、详情、消息读取或事件提交权限，请开通所需权限后重新授权。'))
    if (token.refresh_token && !token.refresh_token_expires_in) throw new Error(t('豆包未返回刷新凭据有效期，请重新授权。'))
    return { access: token.access_token, expiresAt: Date.now() + token.expires_in * 1000, refresh: token.refresh_token ?? '', refreshExpiresAt: token.refresh_token_expires_in ? Date.now() + token.refresh_token_expires_in * 1000 : 0, scopes }
  }
  private async token(): Promise<string> {
    const config = this.config
    if (!config?.token) throw new Error(t('请先授权豆包应用。'))
    if (config.token.expiresAt <= Date.now() + 30000) {
      if (this.refreshing) { await this.refreshing; if (!this.config?.token) throw new Error(t('请重新授权豆包。')); return this.config.token.access }
      if (!config.token.refresh || config.token.refreshExpiresAt <= Date.now()) throw new Error(t('豆包授权已过期，请重新授权。'))
      this.refreshing = (async () => {
        // Refresh tokens are single use. Persist consumption before sending so a
        // lost response or application crash cannot replay an old refresh token.
        const consumed = { ...config, token: { ...config.token!, refresh: '', refreshExpiresAt: 0 } }
        await this.store.write(consumed); this.config = consumed
        try {
          const token = await this.exchange(config, { grant_type: 'refresh_token', refresh_token: config.token!.refresh, scope: DOUBAO_SCOPES.join(' ') })
          await this.store.write({ ...config, token }); this.config = { ...config, token }; this.error = ''
        } catch (error) { this.error = t('刷新豆包授权未完成，请重新授权。'); this.changed(); throw error }
      })().finally(() => { this.refreshing = null })
      await this.refreshing
    }
    return this.config!.token!.access
  }
  private async api(path: string, body?: unknown): Promise<unknown> {
    if (this.busy || this.pending || this.closed.signal.aborted) throw new Error(t('请等待豆包授权或配置操作结束。'))
    if (this.active >= 8) throw new Error(t('豆包请求过多，请等待当前请求结束。'))
    this.active++
    try {
      await this.load(); const access = await this.token()
      try {
        const raw = await this.json(API + path, { method: body === undefined ? 'GET' : 'POST', headers: { Authorization: `Bearer ${access}`, Accept: 'application/json', 'Content-Type': 'application/json; charset=utf-8' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }, body !== undefined)
        return (raw as { data?: unknown }).data
      } catch (error) {
        if (error instanceof ApiError && error.http === 401 && this.config?.token?.access === access) {
          const next = { ...this.config, token: null }; this.config = next; this.error = t('豆包授权已失效，请重新授权。')
          await this.store.write(next).catch(() => { this.error += t(' 本机凭据清理失败。') }); this.changed()
        }
        throw error
      }
    } finally { this.active-- }
  }
  private parse<T>(schema: z.ZodType<T>, value: unknown): T { const parsed = schema.safeParse(value); if (!parsed.success) throw new Error(t('豆包响应数据不符合接口约定，请刷新原生会话确认结果。')); return parsed.data }
  private sessionValue(value: unknown): DoubaoSession {
    const s = this.parse(sessionSchema, value); return { id: s.id, name: s.name || t('未命名会话'), status: s.status, createdAt: s.created_at, updatedAt: s.updated_at }
  }
  async sessions(input?: unknown): Promise<DoubaoSessionPage> {
    const c = this.parse(cursor, input), query = new URLSearchParams({ page_size: '30', order: 'desc', ...(c ? { page_token: c } : {}) })
    const data = this.parse(z.object({ sessions: z.array(sessionSchema).max(100), has_more: z.boolean(), page_token: z.string().optional() }), await this.api(`/sessions?${query}`))
    if (data.has_more && !data.page_token) throw new Error(t('豆包未返回下一页会话标记。'))
    return { sessions: data.sessions.map(value => this.sessionValue(value)), nextCursor: data.has_more ? data.page_token! : null }
  }
  async session(input: unknown): Promise<DoubaoSession> {
    const key = this.parse(id, input), data = this.parse(z.object({ session: sessionSchema }), await this.api(`/sessions/${encodeURIComponent(key)}`))
    if (data.session.id !== key) throw new Error(t('豆包返回了不匹配的会话。'))
    return this.sessionValue(data.session)
  }
  async messages(input: unknown, next?: unknown): Promise<DoubaoMessagePage> {
    const key = this.parse(id, input), c = this.parse(cursor, next), query = new URLSearchParams({ page_size: '30', order: 'desc', ...(c ? { page_token: c } : {}) })
    const data = this.parse(z.object({ messages: z.array(messageSchema).max(100), has_more: z.boolean(), page_token: z.string().optional() }), await this.api(`/sessions/${encodeURIComponent(key)}/messages?${query}`))
    if (data.has_more && !data.page_token) throw new Error(t('豆包未返回下一页消息标记。'))
    return { messages: this.messagesValue(key, data.messages), nextCursor: data.has_more ? data.page_token! : null }
  }
  private messagesValue(key: string, input: unknown): DoubaoMessage[] {
    return this.parse(z.array(messageSchema).max(100), input).map(message => {
      if (message.session_id !== key) throw new Error(t('豆包消息不属于所选会话。'))
      return { id: message.id, sessionId: key, role: message.role, status: message.status, replyId: message.reply_id ?? null, createdAt: message.created_at, updatedAt: message.updated_at, items: message.items.map((item, index): DoubaoItem => {
        const seq = typeof item.seq === 'number' ? item.seq : index, itemId = typeof item.id === 'string' ? item.id : `item-${seq}`
        if (item.type === 'text') return { id: itemId, seq, kind: 'text', text: typeof item.text === 'string' ? item.text : '' }
        if (item.type === 'reasoning') return { id: itemId, seq, kind: 'reasoning', text: Array.isArray(item.summary) ? item.summary.map(value => typeof value?.text === 'string' ? value.text : '').join('\n') : '' }
        if (item.type === 'artifact') return { id: itemId, seq, kind: 'artifact', text: [item.name, item.brief, item.state === 'deleted' ? t('已删除') : ''].filter(value => typeof value === 'string' && value).join('\n') || t('豆包产物') }
        return { id: itemId, seq, kind: 'notice', text: t('此内容类型请在豆包原生会话中查看。') }
      }).sort((a, b) => a.seq - b.seq) }
    }).sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))
  }
  private async mutate<T>(key: string, action: () => Promise<T>): Promise<T> {
    if (this.mutations.has(key)) throw new Error(t('此豆包操作尚未确认，请勿重复提交。'))
    this.mutations.add(key); try { return await action() } finally { this.mutations.delete(key) }
  }
  async create(input: unknown): Promise<DoubaoSession> {
    const name = this.parse(z.string().trim().max(60), input)
    return this.mutate('create', async () => this.sessionValue(await this.api('/sessions', { uuid: randomUUID(), ...(name ? { name } : {}) })))
  }
  async send(sessionId: unknown, text: unknown): Promise<DoubaoMessage[]> {
    const key = this.parse(id, sessionId), prompt = this.parse(z.string().trim().min(1).max(65535), text)
    return this.mutate(key, async () => {
      const data = this.parse(z.object({ messages: z.array(messageSchema) }), await this.api(`/sessions/${encodeURIComponent(key)}/events`, { uuid: randomUUID(), events: [{ type: 'user.message', contents: [{ type: 'text', text: prompt }] }] }))
      const messages = this.messagesValue(key, data.messages)
      if (!messages.length || messages.some(message => message.role !== 'user')) throw new Error(t('豆包未返回本次用户消息，受理结果未确认。请先刷新历史。'))
      return messages
    })
  }
  async interrupt(sessionId: unknown, messageId: unknown): Promise<DoubaoMessage[]> {
    const key = this.parse(id, sessionId), message = this.parse(id, messageId)
    return this.mutate(key, async () => {
      const data = this.parse(z.object({ messages: z.array(messageSchema) }), await this.api(`/sessions/${encodeURIComponent(key)}/events`, { uuid: randomUUID(), events: [{ type: 'user.interrupt', message_id: message }] }))
      const messages = this.messagesValue(key, data.messages)
      if (messages.some(value => value.id !== message || value.role !== 'assistant')) throw new Error(t('豆包返回了不同回复的状态，请刷新原生会话确认停止结果。'))
      return messages
    })
  }
  close(): void { this.pending?.close(); this.pending = null; this.closed.abort() }
}
