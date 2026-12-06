// Isolated authenticated UI fixture. No vendor network, model or real credentials.
import { app, BrowserWindow, ipcMain } from 'electron'
import { register } from 'tsx/esm/api'
import { fileURLToPath } from 'node:url'
register()
void (async () => {
  const { DoubaoConnection } = await import('../../src/main/doubao.ts')
  const { DOUBAO_SCOPES } = await import('../../src/shared/doubao.ts')
  app.setName('Kona Doubao Verification'); app.setPath('userData', process.env.KONA_HOME); await app.whenReady()
  const stamp = '2026-12-03T00:00:00Z'
  const fixture = globalThis.konaDoubaoFixture = { calls: [], creates: 0, sends: 0, interrupts: 0, hold: false, revoked: false, offline: false, pending: null, sessions: [{ id: 's1', name: '已有豆包会话', status: 'idle', created_at: stamp, updated_at: stamp }], messages: { s1: [
    { id: 'old-user', session_id: 's1', role: 'user', status: 'completed', created_at: stamp, updated_at: stamp, items: [{ id: 'old-text', seq: 1, type: 'text', text: '既有上下文保存在豆包。' }] },
    { id: 'old-answer', session_id: 's1', role: 'assistant', status: 'completed', reply_id: 'old-user', created_at: '2026-12-03T00:00:01Z', updated_at: '2026-12-03T00:00:01Z', items: [{ id: 'old-reply', seq: 2, type: 'text', text: '可以在原生会话继续。' }] },
  ] } }
  let stored = { clientId: 'fixture-app', clientSecret: 'synthetic-secret', redirectUri: 'http://127.0.0.1:47630/oauth/doubao/callback', token: { access: 'synthetic-access', expiresAt: Date.now() + 3600000, refresh: '', refreshExpiresAt: 0, scopes: [...DOUBAO_SCOPES] } }
  const json = (data, status = 200) => new Response(JSON.stringify(status === 200 ? { code: 0, data } : { code: 99991663, msg: 'fixture authorization expired' }), { status, headers: { 'Content-Type': 'application/json' } })
  const connection = new DoubaoConnection({ read: async () => stored, write: async value => { stored = structuredClone(value) }, clear: async () => { stored = null } }, async () => { throw new Error('OAuth fixture not enabled') }, () => { for (const window of BrowserWindow.getAllWindows()) window.webContents.send('doubao:changed') }, async (input, init) => {
    const url = new URL(input), path = url.pathname.split('/').filter(Boolean); fixture.calls.push({ path: url.pathname, method: init.method })
    if (fixture.offline) throw new Error('Offline fixture')
    if (fixture.revoked) return json({}, 401)
    if (url.pathname.endsWith('/sessions') && init.method === 'POST') {
      fixture.creates++; const body = JSON.parse(init.body), s = { id: `new-${fixture.creates}`, name: body.name || '新会话', status: 'idle', created_at: stamp, updated_at: stamp }; fixture.sessions.unshift(s); fixture.messages[s.id] = []; return json(s)
    }
    if (url.pathname.endsWith('/sessions')) return json({ sessions: fixture.sessions, has_more: false })
    const id = path[4], session = fixture.sessions.find(value => value.id === id)
    if (!session) return json({}, 404)
    if (url.pathname.endsWith('/messages')) {
      const all = fixture.messages[id], older = url.searchParams.has('page_token')
      const snapshot = json({ messages: older ? all.slice(0, -1).reverse() : all.slice(-1), has_more: !older && all.length > 1, ...(!older && all.length > 1 ? { page_token: 'older' } : {}) })
      if (fixture.delayNextMessages) {
        fixture.delayNextMessages = false
        await new Promise(resolve => { fixture.releaseMessages = () => { fixture.releaseMessages = null; resolve() } })
      }
      return snapshot
    }
    if (url.pathname.endsWith('/events')) {
      const body = JSON.parse(init.body), event = body.events[0]
      if (event.type === 'user.interrupt') {
        fixture.interrupts++; const target = fixture.messages[id].find(value => value.id === event.message_id)
        if (!target) return json({}, 404)
        target.status = 'cancelled'; target.updated_at = new Date().toISOString(); session.status = 'idle'; fixture.pending = null; return json({ messages: [target] })
      }
      fixture.sends++; const now = new Date().toISOString(), user = { id: `u${fixture.sends}`, session_id: id, role: 'user', status: 'completed', created_at: now, updated_at: now, items: [{ id: `ut${fixture.sends}`, seq: 1, type: 'text', text: event.contents[0].text }] }
      const answer = { id: `a${fixture.sends}`, session_id: id, role: 'assistant', status: 'in_progress', reply_id: user.id, created_at: now, updated_at: now, items: [] }
      fixture.messages[id].push(user, answer); session.status = 'in_progress'; fixture.pending = { sessionId: id, messageId: answer.id }
      if (!fixture.hold) setTimeout(() => { answer.items = [{ id: `at${fixture.sends}`, seq: 2, type: 'text', text: '豆包测试回复已完成。' }]; answer.status = 'completed'; answer.updated_at = new Date().toISOString(); session.status = 'idle'; fixture.pending = null }, 100)
      return json({ messages: [user] })
    }
    return json({ session })
  })
  ipcMain.handle('runtime:status', () => ({ state: 'connected', detail: '', canRestart: false }))
  ipcMain.handle('runtime:call', (_event, input) => { if (input.method !== 'snapshot') throw new Error('Unexpected fixture operation'); return { projects: [], sessions: [], agents: [{ id: 'doubao', name: '豆包', command: null, version: null, installed: false, supported: false, detail: '', probe: null, transport: 'application' }] } })
  const handlers = { status: () => connection.status(), configure: input => connection.configure(input), authorize: () => connection.authorize(), cancel: () => connection.cancelAuthorization(), forget: () => connection.forget(), sessions: input => connection.sessions(input.cursor), session: input => connection.session(input.id), messages: input => connection.messages(input.id, input.cursor), create: input => connection.create(input.name), send: input => connection.send(input.id, input.text), interrupt: input => connection.interrupt(input.id, input.messageId) }
  for (const [name, handle] of Object.entries(handlers)) ipcMain.handle(`doubao:${name}`, (_event, input) => handle(input))
  const window = new BrowserWindow({ width: 1180, height: 800, show: false, webPreferences: { preload: fileURLToPath(new URL('../../out/preload/index.cjs', import.meta.url)), contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false } })
  await window.loadFile(fileURLToPath(new URL('../../out/renderer/index.html', import.meta.url)))
  app.on('before-quit', () => connection.close())
})().catch(error => { console.error(error); app.exit(1) })
