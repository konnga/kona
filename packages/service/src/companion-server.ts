import { getLocale, t } from '@kona/shared/i18n'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import { networkInterfaces } from 'node:os'
import type { CompanionStatus } from '@kona/shared/phase3'
import type { PermissionAnswer, Snapshot } from '@kona/shared/protocol'
import type { AuditEntry } from '@kona/shared/platform-governance'

export interface CompanionHost {
  snapshot(): Snapshot
  answer(input: PermissionAnswer): void | Promise<void>
  send(sessionId: string, text: string): Promise<void>
  stop(sessionId: string): Promise<void>
  recentAudit(): AuditEntry[]
}

function lanAddresses(): string[] {
  const urls: string[] = ['127.0.0.1']
  const nets = networkInterfaces()
  for (const entries of Object.values(nets)) {
    for (const net of entries ?? []) {
      if (net.family === 'IPv4' && !net.internal && net.address) {
        if (!urls.includes(net.address)) urls.push(net.address)
      }
    }
  }
  return urls
}

function renderCompanionHtml(): string {
  const escHtml = (value: string) => value.replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch] ?? ch))
  const strings = {
    title: t('Kona 移动审批伴侣'),
    connecting: t('连接中…'),
    tokenHint: t('请输入配对令牌（可在 Kona 设置 → 网络与远程 中复制）'),
    tokenPlaceholder: t('输入令牌'),
    connect: t('连接'),
    needToken: t('需要令牌'),
    unpaired: t('未配对'),
    connectedPrefix: t('已连接 · '),
    itemsSuffix: t(' 项'),
    empty: t('当前没有活跃或待处理的会话。'),
    allow: t('允许'),
    deny: t('拒绝'),
    stop: t('停止运行'),
    followUp: t('快捷追问或下一步指令…'),
    send: t('发送'),
  }
  return `<!doctype html>
<html lang="${escHtml(getLocale())}">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
<title>${escHtml(strings.title)}</title>
<style>
  :root { color-scheme: light dark; --bg: #f5f5f7; --card: #ffffff; --text: #1c1c1e; --muted: #6e6e73; --line: rgba(0,0,0,.1); --accent: #006adc; --warn: #d97706; --ok: #15803d; --danger: #dc2626; }
  @media (prefers-color-scheme: dark) { :root { --bg: #141416; --card: #1f1f22; --text: #f2f2f7; --muted: #a1a1aa; --line: rgba(255,255,255,.12); --accent: #409cff; } }
  * { box-sizing: border-box; }
  body { margin: 0; font: 14px/1.5 -apple-system, BlinkMacSystemFont, sans-serif; background: var(--bg); color: var(--text); padding: 16px; }
  header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 16px; }
  h1 { margin: 0; font-size: 18px; }
  .pill { font-size: 12px; padding: 2px 8px; border-radius: 999px; background: var(--line); }
  .card { background: var(--card); border: 1px solid var(--line); border-radius: 12px; padding: 14px; margin-bottom: 12px; }
  .card-top { display: flex; justify-content: space-between; gap: 8px; align-items: baseline; }
  .muted { color: var(--muted); font-size: 12px; }
  .actions { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 10px; }
  button { border: 1px solid var(--line); background: var(--card); color: var(--text); border-radius: 8px; padding: 7px 12px; font: inherit; cursor: pointer; }
  button.primary { background: var(--accent); border-color: var(--accent); color: #fff; }
  button.danger { border-color: var(--danger); color: var(--danger); }
  input { width: 100%; padding: 8px 10px; border-radius: 8px; border: 1px solid var(--line); background: var(--bg); color: var(--text); font: inherit; }
  .row { display: flex; gap: 8px; margin-top: 10px; }
  .approval { margin-top: 8px; padding: 10px; border-radius: 8px; border: 1px solid var(--warn); }
  code { font: 12px ui-monospace, Menlo, monospace; word-break: break-all; }
</style>
</head>
<body>
<header><h1>${escHtml(strings.title)}</h1><span id="status" class="pill">${escHtml(strings.connecting)}</span></header>
<div id="authBox" class="card" style="display:none">
  <p style="margin-top:0">${escHtml(strings.tokenHint)}</p>
  <div class="row"><input id="tokenInput" placeholder="${escHtml(strings.tokenPlaceholder)}" /><button class="primary" onclick="saveToken()">${escHtml(strings.connect)}</button></div>
</div>
<main id="app"></main>
<script>
const S = ${JSON.stringify(strings)};
const urlToken = new URLSearchParams(location.search).get('token');
if (urlToken) { sessionStorage.setItem('kona.companion.token', urlToken); history.replaceState({}, '', '/'); }
let token = sessionStorage.getItem('kona.companion.token') || '';
function saveToken() { token = document.getElementById('tokenInput').value.trim(); sessionStorage.setItem('kona.companion.token', token); poll(); }
async function api(path, body) {
  const res = await fetch(path, { method: body ? 'POST' : 'GET', headers: { Authorization: 'Bearer ' + token, ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  if (res.status === 401) { document.getElementById('authBox').style.display = 'block'; document.getElementById('status').textContent = S.needToken; throw new Error('unauthorized'); }
  document.getElementById('authBox').style.display = 'none';
  return res.json();
}
async function decide(sessionId, requestId, allowed) { await api('/api/answer', { sessionId, requestId, allowed }); poll(); }
async function stopSession(sessionId) { await api('/api/stop', { sessionId }); poll(); }
async function sendMsg(sessionId) { const el = document.getElementById('msg-' + sessionId); const text = (el?.value || '').trim(); if (!text) return; el.value = ''; await api('/api/send', { sessionId, text }); poll(); }
function esc(s) { return String(s || '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c])); }
async function poll() {
  if (!token) { document.getElementById('authBox').style.display = 'block'; document.getElementById('status').textContent = S.unpaired; return; }
  try {
    const data = await api('/api/state');
    document.getElementById('status').textContent = S.connectedPrefix + data.sessions.length + S.itemsSuffix;
    const root = document.getElementById('app');
    if (!data.sessions.length) { root.innerHTML = '<div class="card"><span class="muted">' + esc(S.empty) + '</span></div>'; return; }
    root.innerHTML = data.sessions.map(s => {
      const reqs = (s.approvals || []).map(a => '<div class="approval"><div><strong>' + esc(a.title) + '</strong></div>' + (a.target ? '<code>' + esc(a.target) + '</code>' : '') + '<div class="actions"><button class="primary" onclick="decide(\\'' + esc(s.id) + '\\',\\'' + esc(a.requestId) + '\\',true)">' + esc(S.allow) + '</button><button class="danger" onclick="decide(\\'' + esc(s.id) + '\\',\\'' + esc(a.requestId) + '\\',false)">' + esc(S.deny) + '</button></div></div>').join('');
      const controls = ['starting','running','awaiting'].includes(s.state)
        ? '<div class="actions"><button class="danger" onclick="stopSession(\\'' + esc(s.id) + '\\')">' + esc(S.stop) + '</button></div>'
        : '<div class="row"><input id="msg-' + esc(s.id) + '" placeholder="' + esc(S.followUp) + '" /><button class="primary" onclick="sendMsg(\\'' + esc(s.id) + '\\')">' + esc(S.send) + '</button></div>';
      return '<div class="card"><div class="card-top"><strong>' + esc(s.title) + '</strong><span class="pill">' + esc(s.state) + '</span></div><div class="muted">' + esc(s.projectName) + ' · ' + esc(s.agentId) + '</div>' + reqs + controls + '</div>';
    }).join('');
  } catch {}
}
poll();
setInterval(poll, 2500);
</script>
</body>
</html>`
}

export class CompanionServer {
  private server: Server | null = null
  private port: number | null = null
  private token = ''
  private startedAt: number | null = null

  constructor(private readonly host: CompanionHost) {}

  status(): CompanionStatus {
    const urls = this.server && this.port
      ? lanAddresses().map(ip => `http://${ip}:${this.port}/?token=${this.token}`)
      : []
    return {
      enabled: Boolean(this.server),
      port: this.port,
      token: this.token,
      urls,
      startedAt: this.startedAt,
    }
  }

  private authorized(header: string | undefined): boolean {
    if (!this.token) return false
    const received = Buffer.from(header ?? '')
    const expected = Buffer.from(`Bearer ${this.token}`)
    return received.length === expected.length && timingSafeEqual(received, expected)
  }

  async configure(enabled: boolean, rotateToken = false): Promise<CompanionStatus> {
    if (!enabled) {
      await this.close()
      return this.status()
    }
    if (!this.token || rotateToken) {
      this.token = randomBytes(12).toString('hex')
    }
    if (this.server) return this.status()

    const srv = createServer(async (req, res) => {
      try {
        const url = new URL(req.url ?? '/', 'http://127.0.0.1')
        if (req.method === 'GET' && url.pathname === '/') {
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' })
          res.end(renderCompanionHtml())
          return
        }
        res.setHeader('Content-Type', 'application/json; charset=utf-8')
        res.setHeader('Cache-Control', 'no-store')
        if (!this.authorized(req.headers.authorization)) {
          res.writeHead(401)
          res.end(JSON.stringify({ error: 'Unauthorized' }))
          return
        }
        if (req.method === 'GET' && url.pathname === '/api/state') {
          const snap = this.host.snapshot()
          const projects = new Map(snap.projects.map(p => [p.id, p.name]))
          const pendingBySession = new Map<string, { requestId: string; title: string; target?: string }[]>()
          for (const p of snap.pending ?? []) {
            if (p.kind === 'approval' && p.request?.kind === 'approval' && p.request.requestId) {
              const list = pendingBySession.get(p.sessionId) ?? []
              list.push({ requestId: p.request.requestId, title: p.request.title, ...(p.request.target ? { target: p.request.target } : {}) })
              pendingBySession.set(p.sessionId, list)
            }
          }
          const sessions = snap.sessions
            .filter(s => !s.archived)
            .slice(0, 12)
            .map(s => ({
              id: s.id,
              title: s.title,
              agentId: s.agentId,
              state: s.state,
              projectName: projects.get(s.projectId) ?? '',
              approvals: pendingBySession.get(s.id) ?? [],
            }))
          res.end(JSON.stringify({ sessions, audit: this.host.recentAudit().slice(0, 10) }))
          return
        }
        if (req.method === 'POST') {
          const chunks: Buffer[] = []
          let size = 0
          for await (const chunk of req) {
            size += chunk.length
            if (size > 128 * 1024) throw new Error('Payload too large')
            chunks.push(chunk)
          }
          const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>
          if (url.pathname === '/api/answer') {
            await Promise.resolve(this.host.answer({
              sessionId: String(body.sessionId ?? ''),
              requestId: String(body.requestId ?? ''),
              allowed: Boolean(body.allowed),
            }))
            res.end(JSON.stringify({ ok: true }))
            return
          }
          if (url.pathname === '/api/send') {
            await this.host.send(String(body.sessionId ?? ''), String(body.text ?? ''))
            res.end(JSON.stringify({ ok: true }))
            return
          }
          if (url.pathname === '/api/stop') {
            await this.host.stop(String(body.sessionId ?? ''))
            res.end(JSON.stringify({ ok: true }))
            return
          }
        }
        res.writeHead(404)
        res.end(JSON.stringify({ error: 'Not found' }))
      } catch (error) {
        res.writeHead(400)
        res.end(JSON.stringify({ error: error instanceof Error ? error.message : 'Request failed' }))
      }
    })

    await new Promise<void>((resolve, reject) => {
      srv.once('error', reject)
      srv.listen(0, '0.0.0.0', () => resolve())
    })
    const addr = srv.address()
    this.server = srv
    this.port = addr && typeof addr !== 'string' ? addr.port : null
    this.startedAt = Date.now()
    return this.status()
  }

  async close(): Promise<void> {
    if (!this.server) return
    const srv = this.server
    this.server = null
    this.port = null
    this.startedAt = null
    await new Promise<void>(resolve => srv.close(() => resolve()))
  }
}
