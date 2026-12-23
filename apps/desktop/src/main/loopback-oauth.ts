import { t } from '@kona/shared/i18n'
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { createServer } from 'node:http'

export function localCallback(value: string, path: string): URL {
  let uri: URL
  try { uri = new URL(value) } catch { throw new Error(t('OAuth 回调地址无效。')) }
  if (uri.protocol !== 'http:' || uri.hostname !== '127.0.0.1' || !uri.port || Number(uri.port) < 1024 || uri.username || uri.password || uri.search || uri.hash || uri.pathname !== path || uri.href !== value) throw new Error(t('回调必须为 http://127.0.0.1:端口{0}，并在开放平台登记相同地址。', { 0: path }))
  return uri
}

export class LoopbackOAuth {
  readonly state = randomBytes(32).toString('base64url')
  readonly verifier = randomBytes(48).toString('base64url')
  readonly challenge = createHash('sha256').update(this.verifier).digest('base64url')
  readonly abort = new AbortController()
  private server = createServer((req, res) => {
    res.setHeader('Content-Type', 'text/plain; charset=utf-8'); res.setHeader('Cache-Control', 'no-store'); res.setHeader('Referrer-Policy', 'no-referrer'); res.setHeader('Content-Security-Policy', "default-src 'none'")
    let url: URL
    try { url = new URL(req.url ?? '/', this.redirect.origin) } catch { res.writeHead(400); res.end(); return }
    const state = url.searchParams.get('state') ?? '', same = Buffer.byteLength(state) === Buffer.byteLength(this.state) && timingSafeEqual(Buffer.from(state), Buffer.from(this.state))
    if (this.closed || req.method !== 'GET' || req.headers.host !== this.redirect.host || url.pathname !== this.redirect.pathname || !same || url.searchParams.getAll('state').length !== 1) { res.writeHead(400); res.end(t('授权回调无效。')); return }
    if (this.claimed) { res.writeHead(409); res.end(t('授权正在处理。')); return }
    if (url.searchParams.has('error')) { res.end(t('授权未完成，可以返回 Kona。')); this.done(t('用户未完成授权。')); return }
    const code = url.searchParams.get('code')
    if (!code || code.length > 4096 || url.searchParams.getAll('code').length !== 1) { res.writeHead(400); res.end(t('授权码无效。')); return }
    this.claimed = true; res.end(t('正在完成授权，请返回 Kona 查看结果。'))
    void this.exchange(code, this).then(() => this.done('')).catch(error => this.done(error instanceof Error ? error.message : t('授权失败。')))
  })
  private timer: NodeJS.Timeout | undefined
  private claimed = false
  private closed = false
  constructor(private redirect: URL, private exchange: (code: string, flow: LoopbackOAuth) => Promise<void>, private settled: (error: string) => void) {}
  async listen(): Promise<void> {
    await new Promise<void>((resolve, reject) => {
      this.server.once('error', reject)
      this.server.listen(Number(this.redirect.port), '127.0.0.1', () => { this.server.removeListener('error', reject); this.server.on('error', () => this.done(t('授权监听中断。'))); resolve() })
    })
    if (this.closed) { this.server.close(); throw new Error(t('授权已取消。')) }
    this.timer = setTimeout(() => this.done(t('授权超时，请重新授权。')), 5 * 60 * 1000); this.timer.unref()
  }
  private done(error: string): void { if (this.closed) return; this.close(); this.settled(error) }
  close(): void { this.closed = true; if (this.timer) clearTimeout(this.timer); this.abort.abort(); this.server.close(); this.server.closeAllConnections() }
}
