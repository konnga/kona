import { createServer } from 'node:http'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync, renameSync, unlinkSync, openSync, closeSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { WebSocketServer, WebSocket } from 'ws'
import { z } from 'zod'
import { Store } from './store'
import { Manager } from './manager'
import type { ServiceDescriptor, ServiceNotice } from '@kona/shared/protocol'
import { RUNTIME_BUILD } from '@kona/shared/runtime'
import { ServiceLifecycle } from './lifecycle'
import { supportsPrivateInput } from './client-capabilities'
import { ensureLocaleCatalog, isLocalePreference, resolveSystemLocale, setLocale, t } from '@kona/shared/i18n'
import { createServiceRouter } from './rpc'

const home = process.env.KONA_HOME
if (!home) throw new Error('KONA_HOME is required')
mkdirSync(home, { recursive: true, mode: 0o700 })
try {
  const savedLocale = JSON.parse(readFileSync(join(home, 'locale-preference.json'), 'utf8')) as { locale?: unknown }
  if (isLocalePreference(savedLocale?.locale)) {
    const fallback = process.env.KONA_LOCALE || Intl.DateTimeFormat().resolvedOptions().locale
    const initialLocale = savedLocale.locale === 'auto' ? resolveSystemLocale(fallback) : savedLocale.locale
    await ensureLocaleCatalog(initialLocale).catch(() => {})
    setLocale(initialLocale)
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
function terminalData(event: import('@kona/shared/terminal').TerminalStreamEvent): void {
  const payload = JSON.stringify({ type: 'terminal', event })
  for (const client of sockets.clients) if (client.readyState === WebSocket.OPEN) client.send(payload)
}

const manager = new Manager(new Store(resolve(home)), changed, terminalData)
const lifecycle = new ServiceLifecycle(() => manager.activeCount())
const router = createServiceRouter()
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

const server = createServer(async (req, res) => {
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  if (req.headers.origin || !authorized(req.headers.authorization)) { res.writeHead(401); res.end(JSON.stringify({ error: 'Unauthorized' })); return }
  if (req.method === 'GET' && req.url === '/health') { res.end(JSON.stringify({ version: 1, pid: process.pid, buildId: RUNTIME_BUILD, ...lifecycle.status(), activeTerminals: manager.activeTerminalCount(), activeBlockers: manager.activeBlockers(), shutdownIfIdle: true })); return }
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
    const result = await router.dispatch(
      JSON.parse(Buffer.concat(chunks).toString('utf8')),
      { manager, privateInput: supportsPrivateInput(req.headers['x-kona-client-capabilities']) },
    )
    res.end(JSON.stringify({ result: result ?? null }))
  } catch (error) {
    res.writeHead(lifecycle.isClosing() ? 503 : 400)
    res.end(JSON.stringify({ error: error instanceof z.ZodError ? t('请求参数无效') : error instanceof Error ? error.message : t('后台请求失败') }))
  } finally {
    release?.()
  }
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
