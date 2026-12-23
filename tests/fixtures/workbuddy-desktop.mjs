// Isolated Electron UI fixture. All WorkBuddy HTTP is intercepted in this
// process; synthetic authorization is never used by the production entry point.
import { app, BrowserWindow, ipcMain } from 'electron'
import { register } from 'tsx/esm/api'
import { fileURLToPath } from 'node:url'
register()
void (async () => {
const { WorkBuddyConnection } = await import('@kona/desktop/main/workbuddy')
app.setName('Kona WorkBuddy Verification')
app.setPath('userData', process.env.KONA_HOME)
await app.whenReady()
const fixture = globalThis.konaWorkBuddyFixture = { calls: [], messages: [], offline: false, unauthorized: false, sends: 0, epoch: Date.now() }
for (let i = 0; i < 101; i++) fixture.messages.push({ message_id: `msg-${i}`, role: i % 2 ? 'assistant' : 'user', content: [`测试消息 ${i}`], msg_type: 'text', created_at: new Date(fixture.epoch + i).toISOString() })
let saved = { clientId: 'ui-fixture-app', clientSecret: 'synthetic-private', redirectUri: 'http://127.0.0.1:47629/oauth/workbuddy/callback', token: { accessToken: 'synthetic-access', refreshToken: 'synthetic-refresh', expiresAt: Date.now() + 3600000, scopes: ['user.localassistant.readable', 'user.localassistant.invokable'] } }
const json = (value, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } })
const connection = new WorkBuddyConnection({ read: async () => saved, write: async value => { saved = structuredClone(value) }, clear: async () => { saved = null } }, async () => { throw new Error('Browser authorization is not part of the UI fixture') }, () => {
  for (const window of BrowserWindow.getAllWindows()) window.webContents.send('workbuddy:changed')
}, async (input, init) => {
  const url = new URL(input); fixture.calls.push({ path: url.pathname, query: url.search, method: init.method })
  if (fixture.offline) throw new Error('Synthetic offline state')
  if (fixture.unauthorized) return json({ error: 'invalid_token' }, 401)
  if (url.pathname.endsWith('/localassistant')) return json({ code: 0, data: { online: true } })
  if (url.pathname.endsWith('/message') && init.method === 'GET') {
    const afterId = url.searchParams.get('message_id'), offset = Number(url.searchParams.get('offset') ?? 0)
    const messages = afterId ? fixture.messages.slice(fixture.messages.findIndex(message => message.message_id === afterId) + 1) : fixture.messages.slice().reverse().slice(offset, offset + 100)
    return json({ code: 0, data: { messages } })
  }
  if (url.pathname.endsWith('/message') && init.method === 'POST') {
    fixture.sends++
    const body = JSON.parse(init.body), id = `sent-${fixture.sends}`
    fixture.messages.push({ message_id: id, role: 'user', content: [body.content], msg_type: 'text', created_at: new Date(fixture.epoch + 200 + fixture.sends).toISOString() })
    return json({ code: 0, data: { message_id: id } })
  }
  throw new Error('Unexpected fixture endpoint')
})
ipcMain.handle('runtime:status', () => ({ state: 'connected', detail: '', canRestart: false }))
ipcMain.handle('runtime:call', (_event, input) => {
  if (input.method !== 'snapshot') throw new Error('Only fixture snapshot is supported')
  return { projects: [], sessions: [], agents: [{ id: 'workbuddy', name: 'WorkBuddy', command: null, version: null, installed: false, supported: false, detail: '', probe: null, transport: 'application' }] }
})
const handlers = { status: () => connection.status(), configure: input => connection.configure(input), authorize: () => connection.authorize(), cancel: () => connection.cancelAuthorization(), forget: () => connection.forget(), check: () => connection.check(), messages: input => connection.messages(input), send: input => connection.send(input) }
for (const [name, handle] of Object.entries(handlers)) ipcMain.handle(`workbuddy:${name}`, (_event, input) => handle(input))
const window = new BrowserWindow({ width: 1180, height: 800, show: false, webPreferences: { preload: fileURLToPath(new URL('../../out/preload/index.cjs', import.meta.url)), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false } })
await window.loadFile(fileURLToPath(new URL('../../out/renderer/index.html', import.meta.url)))
app.on('before-quit', () => connection.close())

})().catch(error => { console.error(error); app.exit(1) })
