import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:net'
import { WorkBuddyConnection, validateCallback } from '@kona/desktop/main/workbuddy'

const scopes = 'user.localassistant.readable user.localassistant.invokable'
const credentials = { clientId: 'own-application', clientSecret: 'fixture-secret-never-print', redirectUri: 'http://127.0.0.1:47629/oauth/workbuddy/callback' }
const token = { accessToken: 'fixture-access-never-print', refreshToken: 'fixture-refresh-never-print', expiresAt: Date.now() + 3600000, scopes: scopes.split(' ') }
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } })
function vault(initial: unknown = null) {
  let saved = initial
  return { read: async () => saved, write: async (value: unknown) => { saved = structuredClone(value) }, clear: async () => { saved = null }, value: () => saved }
}
async function callback(): Promise<string> {
  const server = createServer(); await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const port = (server.address() as { port: number }).port
  await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
  return `http://127.0.0.1:${port}/oauth/workbuddy/callback`
}
async function until(check: () => Promise<boolean>) {
  for (let i = 0; i < 100; i++) { if (await check()) return; await new Promise(resolve => setTimeout(resolve, 20)) }
  assert.fail('Condition timed out')
}

test('WorkBuddy configuration is private, validates loopback callback, invalidates authorization on application change', async () => {
  for (const uri of ['https://example.com/callback', 'http://localhost:47629/oauth/workbuddy/callback', 'http://127.0.0.1:80/oauth/workbuddy/callback', 'http://127.0.0.1:47629/oauth/workbuddy/callback?code=stolen']) assert.throws(() => validateCallback(uri))
  const store = vault({ ...credentials, token })
  const connection = new WorkBuddyConnection(store, async () => assert.fail('No browser expected'), () => {}, async () => assert.fail('No network expected'))
  const initial = await connection.status()
  assert.equal(initial.authorized, true)
  assert.equal(JSON.stringify(initial).includes('never-print'), false)
  await connection.configure({ ...credentials, clientSecret: '' })
  assert.equal((await connection.status()).authorized, true)
  await assert.rejects(() => connection.configure({ ...credentials, clientId: 'other', clientSecret: '' }), /Client Secret/)
  await connection.configure({ ...credentials, clientId: 'other' })
  assert.equal((await connection.status()).authorized, false)
  await connection.forget(); assert.equal(store.value(), null)
})

test('WorkBuddy OAuth binds exact callback/state and keeps secrets out of URL, status and error messages', async () => {
  const redirectUri = await callback(), store = vault()
  let browser: URL | undefined, exchanges = 0
  const connection = new WorkBuddyConnection(store, async url => { browser = new URL(url) }, () => {}, async (url, init) => {
    assert.equal(String(url), 'https://www.workbuddy.cn/openapi/v2/token')
    assert.equal(init?.redirect, 'error')
    const body = new URLSearchParams(String(init?.body))
    assert.equal(body.get('client_secret'), credentials.clientSecret)
    assert.equal(body.get('redirect_uri'), redirectUri)
    assert.equal(body.get('code'), 'single-use-code'); exchanges++
    return json({ access_token: token.accessToken, refresh_token: token.refreshToken, expires_in: 3600, token_type: 'Bearer', scope: scopes })
  })
  try {
    await connection.configure({ ...credentials, redirectUri })
    await connection.authorize()
    assert.equal(browser!.origin, 'https://www.workbuddy.cn')
    assert.equal(browser!.searchParams.get('scope'), scopes)
    assert.equal(browser!.href.includes(credentials.clientSecret), false)
    assert.equal((await connection.status()).authorizing, true)
    await assert.rejects(() => connection.configure({ ...credentials, redirectUri }), /尚未结束/)
    await assert.rejects(() => connection.check(), /授权完成/)
    assert.equal((await fetch(`${redirectUri}?code=bad&state=invalid`)).status, 400)
    assert.equal(exchanges, 0)
    const response = await fetch(`${redirectUri}?code=single-use-code&state=${browser!.searchParams.get('state')}`)
    assert.equal(response.status, 200)
    assert.equal((await response.text()).includes('single-use-code'), false)
    await until(async () => !(await connection.status()).authorizing)
    const status = await connection.status()
    assert.equal(status.authorized, true); assert.equal(status.online, null)
    assert.equal(JSON.stringify(status).includes('never-print'), false); assert.equal(exchanges, 1)
  } finally { connection.close() }
})

test('WorkBuddy cancellation invalidates a late token response', async () => {
  const store = vault(), redirectUri = await callback()
  let browser: URL | undefined, resolveToken: ((response: Response) => void) | undefined
  const connection = new WorkBuddyConnection(store, async url => { browser = new URL(url) }, () => {}, async () => new Promise<Response>(resolve => { resolveToken = resolve }))
  try {
    await connection.configure({ ...credentials, redirectUri }); await connection.authorize()
    await fetch(`${redirectUri}?code=test&state=${browser!.searchParams.get('state')}`)
    await until(async () => !!resolveToken)
    connection.cancelAuthorization()
    resolveToken!(json({ access_token: token.accessToken, expires_in: 3600, token_type: 'Bearer', scope: scopes }))
    await new Promise(resolve => setTimeout(resolve, 50))
    assert.equal((await connection.status()).authorized, false)
    assert.equal((store.value() as { token: unknown }).token, null)
  } finally { connection.close() }
})

test('WorkBuddy API refresh is single flight, accepts messages without claiming task completion, never retries an uncertain send', async () => {
  const store = vault({ ...credentials, token: { ...token, expiresAt: 0 } })
  let refreshes = 0, sends = 0
  const connection = new WorkBuddyConnection(store, async () => {}, () => {}, async (url, init) => {
    const path = new URL(String(url)).pathname
    if (path.endsWith('/token')) {
      refreshes++; await new Promise(resolve => setTimeout(resolve, 20))
      return json({ access_token: 'new-access', refresh_token: 'rotated-refresh', expires_in: 3600, token_type: 'Bearer', scope: scopes })
    }
    assert.equal((init!.headers as Record<string, string>).Authorization, 'Bearer new-access')
    if (path.endsWith('/localassistant')) return json({ code: 0, data: { online: true } })
    if (init?.method === 'GET') return json({ code: 0, data: { messages: [{ message_id: 'answer', role: 'assistant', content: ['<script>text only</script>'], msg_type: 'text', created_at: '2026-12-03T01:00:01Z' }] } })
    sends++; assert.deepEqual(JSON.parse(String(init!.body)), { content: 'local task', msg_type: 'text' })
    throw new Error('Response lost fixture-secret-never-print')
  })
  const [status, messages] = await Promise.all([connection.check(), connection.messages()])
  assert.equal(refreshes, 1); assert.equal(status.online, true)
  assert.equal(messages.messages[0]?.text, '<script>text only</script>')
  assert.equal((store.value() as { token: { refreshToken: string } }).token.refreshToken, 'rotated-refresh')
  await assert.rejects(() => connection.send('local task'), error => error instanceof Error && error.message.includes('不会自动重试') && !error.message.includes('never-print'))
  assert.equal(sends, 1)
})

test('WorkBuddy blocks concurrent sends and configuration changes during a request; ignores reflected vendor errors', async () => {
  let release: ((value: Response) => void) | undefined
  const connection = new WorkBuddyConnection(vault({ ...credentials, token }), async () => {}, () => {}, async () => new Promise<Response>(resolve => { release = resolve }))
  const send = connection.send('one task')
  await until(async () => !!release)
  await assert.rejects(() => connection.send('duplicate'), /重复发送/)
  await assert.rejects(() => connection.forget(), /尚未结束/)
  release!(json({ error: token.accessToken }, 401))
  await assert.rejects(() => send, error => error instanceof Error && error.message.includes('401') && !error.message.includes('never-print'))
})

test('WorkBuddy refuses tokens with insufficient scopes and does not persist them', async () => {
  const store = vault(), redirectUri = await callback(); let browser: URL | undefined
  const connection = new WorkBuddyConnection(store, async url => { browser = new URL(url) }, () => {}, async () => json({ access_token: token.accessToken, expires_in: 3600, token_type: 'Bearer', scope: 'user.task.invokable' }))
  try {
    await connection.configure({ ...credentials, redirectUri }); await connection.authorize()
    await fetch(`${redirectUri}?code=test&state=${browser!.searchParams.get('state')}`)
    await until(async () => !(await connection.status()).authorizing)
    assert.equal((await connection.status()).authorized, false)
    assert.match((await connection.status()).error, /缺少本机助手/)
  } finally { connection.close() }
})

test('WorkBuddy message queries validate pagination, encode incremental IDs and retain chronological order', async () => {
  const requests: URL[] = []
  const connection = new WorkBuddyConnection(vault({ ...credentials, token }), async () => {}, () => {}, async url => {
    const path = new URL(String(url)); requests.push(path)
    const rows = Array.from({ length: path.searchParams.has('message_id') ? 1 : 100 }, (_, i) => ({ message_id: `m${i}`, role: 'assistant', content: [`text ${i}`], msg_type: 'text', created_at: new Date(1796227200000 - i * 1000).toISOString() }))
    return json({ code: 0, data: { messages: rows } })
  })
  await assert.rejects(() => connection.messages({ offset: -1 }), /参数无效/)
  await assert.rejects(() => connection.messages({ offset: 0, afterId: 'x' }), /参数无效/)
  assert.equal(requests.length, 0)
  const page = await connection.messages({ offset: 100 }); assert.equal(page.nextOffset, 200); assert.equal(page.messages[0]?.id, 'm99')
  assert.equal(requests[0]!.searchParams.get('offset'), '100')
  const incremental = await connection.messages({ afterId: 'id&offset=999' }); assert.equal(incremental.nextOffset, null)
  assert.equal(requests[1]!.searchParams.get('message_id'), 'id&offset=999'); assert.equal(requests[1]!.searchParams.has('offset'), false)
})

test('a rejected access token disables authorization and survives restart without repeating a send', async () => {
  const store = vault({ ...credentials, token }); let requests = 0
  const connection = new WorkBuddyConnection(store, async () => {}, () => {}, async () => { requests++; return json({ error: token.accessToken }, 401) })
  await assert.rejects(() => connection.send('one task'), /401/)
  assert.equal(requests, 1); assert.equal((await connection.status()).authorized, false); assert.equal((await connection.status()).secretSet, true)
  assert.equal((store.value() as { token: unknown }).token, null)
  await assert.rejects(() => connection.send('two'), /请先授权/); assert.equal(requests, 1)
  const restart = new WorkBuddyConnection(store, async () => {}, () => {})
  assert.equal((await restart.status()).authorized, false)
})

test('invalid_grant clears expired credentials, while forbidden or transient refresh failures preserve them', async () => {
  for (const [status, error, cleared] of [[400, 'invalid_grant', true], [400, 'server_error', false], [403, 'forbidden', false], [503, 'unavailable', false]] as const) {
    const store = vault({ ...credentials, token: { ...token, expiresAt: 0 } })
    const connection = new WorkBuddyConnection(store, async () => {}, () => {}, async () => json({ error, error_description: credentials.clientSecret }, status))
    await assert.rejects(() => connection.check(), cause => cause instanceof Error && !cause.message.includes('never-print'))
    assert.equal((store.value() as { token: unknown }).token === null, cleared)
    assert.equal((await connection.status()).authorized, !cleared)
  }
})

test('expired credentials without a refresh token are not shown as authorized', async () => {
  const connection = new WorkBuddyConnection(vault({ ...credentials, token: { ...token, expiresAt: 0, refreshToken: '' } }), async () => {}, () => {}, async () => assert.fail('Expired token must not be sent'))
  assert.equal((await connection.status()).authorized, false)
  await assert.rejects(() => connection.check(), /已过期/)
})
