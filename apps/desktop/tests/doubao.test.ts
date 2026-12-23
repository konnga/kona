import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:net'
import { createHash } from 'node:crypto'
import { DoubaoConnection } from '@kona/desktop/main/doubao'
import { DOUBAO_SCOPES } from '@kona/shared/doubao'
import { localCallback } from '@kona/desktop/main/loopback-oauth'

const config = { clientId: 'own-doubao-app', clientSecret: 'SYNTHETIC_SECRET_NEVER_LOG', redirectUri: 'http://127.0.0.1:47630/oauth/doubao/callback' }
const token = { access: 'SYNTHETIC_ACCESS_NEVER_LOG', expiresAt: Date.now() + 3600000, refresh: 'SINGLE_USE_REFRESH', refreshExpiresAt: Date.now() + 86400000, scopes: [...DOUBAO_SCOPES] }
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
const session = (id = 's1') => ({ id, name: '测试会话', status: 'idle', created_at: '2026-12-03T00:00:00Z', updated_at: '2026-12-03T00:00:01Z' })
const message = (id = 'u1', role = 'user', sessionId = 's1') => ({ id, role, session_id: sessionId, status: 'completed', created_at: '2026-12-03T00:00:00Z', updated_at: '2026-12-03T00:00:01Z', items: [{ id: 'text', seq: 1, type: 'text', text: '测试正文' }] })
function vault(initial: unknown = null) { let value = initial; return { read: async () => structuredClone(value), write: async (next: unknown) => { value = structuredClone(next) }, clear: async () => { value = null }, value: () => value } }
async function callback(): Promise<string> { const server = createServer(); await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve)); const port = (server.address() as { port: number }).port; await new Promise<void>(resolve => server.close(() => resolve())); return `http://127.0.0.1:${port}/oauth/doubao/callback` }
async function until(predicate: () => Promise<boolean>) { for (let i = 0; i < 100; i++) { if (await predicate()) return; await new Promise(resolve => setTimeout(resolve, 10)) }; assert.fail('Doubao fixture timed out') }
const tokenResponse = () => ({ code: 0, access_token: 'new-access', expires_in: 3600, refresh_token: 'rotated-refresh', refresh_token_expires_in: 86400, token_type: 'Bearer', scope: DOUBAO_SCOPES.join(' ') })

test('Doubao OAuth verifies state and PKCE, requests verified scopes and never exposes credentials in status or URL', async () => {
  const redirectUri = await callback(), store = vault(); let browser: URL | undefined, calls = 0
  const connection = new DoubaoConnection(store, async url => { browser = new URL(url) }, () => {}, async (url, init) => {
    calls++; assert.equal(String(url), 'https://accounts.doubao.com/oauth/v3/token'); assert.equal(init?.redirect, 'error')
    const body = new URLSearchParams(String(init?.body)), verifier = body.get('code_verifier')!
    assert.equal(verifier.length, 64)
    assert.equal(createHash('sha256').update(verifier).digest('base64url'), browser!.searchParams.get('code_challenge'))
    assert.equal(body.get('redirect_uri'), redirectUri); assert.equal(body.get('client_secret'), config.clientSecret); assert.equal(body.get('code'), 'single-code')
    return json(tokenResponse())
  })
  try {
    for (const value of ['https://example.com/callback', 'http://localhost:47630/oauth/doubao/callback', 'http://127.0.0.1:80/oauth/doubao/callback']) assert.throws(() => localCallback(value, '/oauth/doubao/callback'))
    await connection.configure({ ...config, redirectUri }); await connection.authorize()
    assert.equal(browser!.origin, 'https://accounts.doubao.com'); assert.equal(browser!.searchParams.get('code_challenge_method'), 'S256'); assert.equal(browser!.searchParams.get('scope'), DOUBAO_SCOPES.join(' ')); assert(!browser!.href.includes('SECRET'))
    assert.equal((await fetch(`${redirectUri}?code=bad&state=wrong`)).status, 400); assert.equal(calls, 0)
    await assert.rejects(() => connection.configure({ ...config, redirectUri }), /尚未结束/)
    await fetch(`${redirectUri}?code=single-code&state=${browser!.searchParams.get('state')}`)
    await until(async () => !(await connection.status()).authorizing)
    assert.equal((await connection.status()).authorized, true); assert.equal(calls, 1); assert(!JSON.stringify(await connection.status()).includes('SYNTHETIC'))
  } finally { connection.close() }
})

test('Doubao cancellation invalidates delayed token exchange and preserves the prior app configuration', async () => {
  const redirectUri = await callback(), store = vault(); let browser: URL | undefined, complete: ((value: Response) => void) | undefined
  const connection = new DoubaoConnection(store, async url => { browser = new URL(url) }, () => {}, () => new Promise(resolve => { complete = resolve }))
  try {
    await connection.configure({ ...config, redirectUri }); await connection.authorize()
    await fetch(`${redirectUri}?code=test&state=${browser!.searchParams.get('state')}`)
    await until(async () => !!complete); connection.cancelAuthorization(); complete!(json(tokenResponse()))
    await until(async () => !(await connection.status()).authorizing); await new Promise(resolve => setTimeout(resolve, 20))
    assert.equal((await connection.status()).authorized, false); assert.equal((store.value() as { token: unknown }).token, null)
  } finally { connection.close() }
})

test('Doubao consumes the single-use refresh token before request, rotates it once for concurrent reads, and fails closed on lost response', async () => {
  const store = vault({ ...config, token: { ...token, expiresAt: 0 } }); let refreshes = 0
  const connection = new DoubaoConnection(store, async () => {}, () => {}, async (url, init) => {
    if (String(url).includes('/oauth/')) {
      refreshes++; assert.equal((store.value() as any).token.refresh, '')
      assert.equal(new URLSearchParams(String(init?.body)).get('refresh_token'), token.refresh)
      await new Promise(resolve => setTimeout(resolve, 10)); return json(tokenResponse())
    }
    assert.equal((init!.headers as any).Authorization, 'Bearer new-access')
    return json({ code: 0, data: { sessions: [session()], has_more: false } })
  })
  await Promise.all([connection.sessions(), connection.sessions()]); assert.equal(refreshes, 1); assert.equal((store.value() as any).token.refresh, 'rotated-refresh')
  const lostStore = vault({ ...config, token: { ...token, expiresAt: 0 } }); let requests = 0
  const lost = new DoubaoConnection(lostStore, async () => {}, () => {}, async () => { requests++; throw new Error('lost response containing secret') })
  await assert.rejects(() => lost.sessions(), /未确认/); assert.equal((lostStore.value() as any).token.refresh, '')
  const restart = new DoubaoConnection(lostStore, async () => {}, () => {}, async () => { requests++; return json({}) })
  assert.equal((await restart.status()).authorized, false); await assert.rejects(() => restart.sessions(), /过期/); assert.equal(requests, 1)
})

test('Doubao client uses vendor-native session/message ids, validates pagination and sends targeted interrupt without auto retries', async () => {
  const calls: Array<{ url: URL; init: RequestInit | undefined }> = []
  const connection = new DoubaoConnection(vault({ ...config, token }), async () => {}, () => {}, async (url, init) => {
    const path = new URL(String(url)); calls.push({ url: path, init })
    assert.equal(path.origin, 'https://open.doubao.com'); assert.equal(init!.redirect, 'error')
    if (path.pathname.endsWith('/events')) {
      const body = JSON.parse(String(init!.body)); assert.match(body.uuid, /^[a-f\d-]{36}$/)
      if (body.events[0].type === 'user.message') { assert.deepEqual(body.events, [{ type: 'user.message', contents: [{ type: 'text', text: 'hello' }] }]); return json({ code: 0, data: { messages: [message()] } }) }
      assert.deepEqual(body.events, [{ type: 'user.interrupt', message_id: 'a1' }]); return json({ code: 0, data: { messages: [{ ...message('a1', 'assistant'), status: 'cancelled' }] } })
    }
    if (path.pathname.endsWith('/messages')) return json({ code: 0, data: { messages: [message()], has_more: true, page_token: 'older&encoded' } })
    if (init?.method === 'POST') { const body = JSON.parse(String(init.body)); assert.equal(body.name, 'Kona'); assert.equal(body.initial_events, undefined); return json({ code: 0, data: session() }) }
    if (path.pathname.endsWith('/s1')) return json({ code: 0, data: { session: session() } })
    return json({ code: 0, data: { sessions: [session()], has_more: true, page_token: 'next' } })
  })
  assert.equal((await connection.sessions('cursor&order=asc')).nextCursor, 'next'); assert.equal(calls[0]!.url.searchParams.get('page_token'), 'cursor&order=asc'); assert.equal(calls[0]!.url.searchParams.get('order'), 'desc')
  assert.equal((await connection.create('Kona')).id, 's1'); assert.equal((await connection.session('s1')).status, 'idle')
  assert.equal((await connection.messages('s1')).nextCursor, 'older&encoded')
  assert.equal((await connection.send('s1', 'hello'))[0]?.id, 'u1')
  assert.equal((await connection.interrupt('s1', 'a1'))[0]?.status, 'cancelled')
  const previous = calls.length; for (const id of ['..', 'a/b', 'a\\b', '']) await assert.rejects(() => connection.messages(id))
  assert.equal(calls.length, previous)
})

test('Doubao rejects cross-session responses, missing page cursors and unsafe status; errors do not echo server secrets', async () => {
  let body: unknown = { code: 0, data: { messages: [message('a1', 'assistant', 'foreign')], has_more: false } }, http = 200
  const store = vault({ ...config, token }), connection = new DoubaoConnection(store, async () => {}, () => {}, async () => json(body, http))
  await assert.rejects(() => connection.messages('s1'), /不属于/)
  body = { code: 0, data: { sessions: [session()], has_more: true } }; await assert.rejects(() => connection.sessions(), /下一页/)
  body = { code: 0, data: { session: { ...session(), status: 'unknown' } } }; await assert.rejects(() => connection.session('s1'), /接口约定/)
  body = { code: 99991679, msg: token.access }; http = 403
  await assert.rejects(() => connection.sessions(), error => error instanceof Error && error.message.includes('403') && !error.message.includes('SYNTHETIC'))
  assert.equal((await connection.status()).authorized, true)
  http = 401; await assert.rejects(() => connection.sessions(), /401/); assert.equal((await connection.status()).authorized, false); assert.equal((store.value() as any).token, null)
})

test('Doubao serializes mutations per session and preserves app config when sending fails', async () => {
  let release: ((value: Response) => void) | undefined, count = 0
  const connection = new DoubaoConnection(vault({ ...config, token }), async () => {}, () => {}, async () => { count++; return new Promise(resolve => { release = resolve }) })
  const first = connection.send('s1', 'hello'); await until(async () => !!release)
  await assert.rejects(() => connection.send('s1', 'duplicate'), /重复/); await assert.rejects(() => connection.forget(), /尚未结束/)
  release!(json({ code: 3440010, msg: config.clientSecret }, 500)); await assert.rejects(() => first, error => error instanceof Error && !error.message.includes('SYNTHETIC'))
  assert.equal(count, 1); assert.equal((await connection.status()).secretSet, true)
})
