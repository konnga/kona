import { t } from '../../shared/i18n'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import type { NativeAccountAgent, NativeAccountStatus } from '../../shared/agent-setup'
import { JsonProcess, record } from './json-process'
const exec = promisify(execFile)
export function nativeLoginUrl(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length > 8192) return
  try { const url = new URL(value); if (url.protocol === 'https:' && !url.username && !url.password && !url.port && ['auth.openai.com', 'claude.ai', 'console.anthropic.com', 'platform.claude.com'].includes(url.hostname)) return url.href } catch {}
}
async function initialize(process: JsonProcess) {
  await process.request('initialize', { clientInfo: { name: 'kona-account', title: 'Kona', version: '0.1.0' } }, 'rpc', 10000)
  process.send({ jsonrpc: '2.0', method: 'initialized', params: {} })
}
export async function readNativeAccount(id: NativeAccountAgent, command: string, cwd: string, env: NodeJS.ProcessEnv = {}, signal?: AbortSignal): Promise<NativeAccountStatus> {
  let process: JsonProcess | undefined
  const cancel = () => process?.kill()
  signal?.addEventListener('abort', cancel, { once: true })
  try {
    if (signal?.aborted) throw new Error('cancelled')
    let connected = false
    if (id === 'codex') {
      process = new JsonProcess(command, ['app-server'], cwd, env); process.on('fault', () => process?.kill())
      await initialize(process)
      const value = await process.request('account/read', { refreshToken: false }, 'rpc', 10000)
      if (typeof value.requiresOpenaiAuth !== 'boolean') throw new Error('incompatible')
      connected = value.requiresOpenaiAuth === false || ['chatgpt', 'apiKey'].includes(record(value.account).type)
    } else {
      const launchEnv = { ...globalThis.process.env, ...env }; delete launchEnv.CLAUDECODE
      const output = await exec(command, ['auth', 'status', '--json'], { cwd, env: launchEnv, timeout: 10000, maxBuffer: 32768, windowsHide: true, ...(signal ? { signal } : {}) }).catch(error => {
        if (error.code === 1 && typeof error.stdout === 'string') return { stdout: error.stdout }
        throw error
      })
      const value = JSON.parse(output.stdout)
      if (typeof value.loggedIn !== 'boolean') throw new Error('incompatible')
      connected = value.loggedIn
    }
    return { state: connected ? 'signed-in' : 'signed-out', detail: connected ? t('已识别原生登录或接口配置。') : t('原生 Agent 尚未登录。'), checkedAt: Date.now() }
  } catch { return { state: 'unknown', detail: t('无法确认原生登录；仍可沿用已有配置尝试任务，或检查原客户端。'), checkedAt: Date.now() } }
  finally { signal?.removeEventListener('abort', cancel); process?.kill(); await process?.closed; if (process) process.stderr = '' }
}
export class NativeAccountLogin {
  readonly done: Promise<NativeAccountStatus>
  private process: JsonProcess
  private cancelled = false
  private readAbort = new AbortController()
  private settle!: (success: boolean) => void
  private loginId: string | undefined
  constructor(id: NativeAccountAgent, command: string, cwd: string, update: (status: NativeAccountStatus) => void, env: NodeJS.ProcessEnv = {}) {
    const native = this.process = new JsonProcess(command, id === 'codex' ? ['app-server'] : ['auth', 'login', '--claudeai'], cwd, env)
    const ended = new Promise<boolean>(resolve => { this.settle = resolve })
    if (id === 'claude') {
      let text = '', shown = false
      const link = (chunk: string | Buffer) => {
        if (shown || this.cancelled) return
        text = (text + String(chunk)).replace(/\x1b\[[0-9;]*m/g, '').slice(-16384)
        for (const match of text.matchAll(/https:\/\/[^\s<>"']+(?=[\s<>"'])/g)) {
          const url = nativeLoginUrl(match[0])
          if (url) { shown = true; text = ''; update({ state: 'signing-in', detail: t('在原生登录页面完成授权后返回。'), checkedAt: Date.now(), url }); break }
        }
      }
      native.child.stdout.on('data', link); native.child.stderr.on('data', link)
    }
    native.on('fault', () => { native.kill(); this.settle(false) })
    native.on('exit', code => this.settle(id === 'claude' && code === 0))
    let completed: { loginId: string; success: boolean } | undefined
    native.on('frame', frame => {
      if (frame.method === 'account/login/completed' && typeof frame.params?.loginId === 'string') {
        completed = { loginId: frame.params.loginId, success: frame.params.success === true }
        if (completed.loginId === this.loginId) this.settle(completed.success)
      } else if (frame.method && frame.id !== undefined) {
        native.send({ jsonrpc: '2.0', id: frame.id, error: { code: -32601, message: 'Account login does not execute requests' } })
      }
    })
    const timer = setTimeout(() => this.settle(false), 300000); timer.unref()
    this.done = (async () => {
      try {
        if (id === 'codex') {
          await initialize(native)
          if (this.cancelled) throw new Error('cancelled')
          const value = await native.request('account/login/start', { type: 'chatgpt' })
          this.loginId = typeof value.loginId === 'string' ? value.loginId : undefined
          const url = nativeLoginUrl(value.authUrl)
          if (!url || !this.loginId) throw new Error('incompatible')
          if (!this.cancelled) update({ state: 'signing-in', detail: t('在浏览器完成登录后返回此处。'), checkedAt: Date.now(), url })
          if (completed?.loginId === this.loginId) this.settle(completed.success)
        }
        const success = await ended
        native.kill(); await native.closed
        if (this.cancelled) return { state: 'unknown' as const, detail: t('登录已取消；需要时可重新检查原生账号。'), checkedAt: Date.now() }
        if (!success) throw new Error('login failed')
        const status = await readNativeAccount(id, command, cwd, env, this.readAbort.signal)
        if (this.cancelled) return { state: 'unknown' as const, detail: t('登录流程已停止，可重新检查原生账号。'), checkedAt: Date.now() }
        return status.state === 'signed-in' ? status : { state: 'error' as const, detail: t('登录进程已结束，但尚未确认账号，请重新检查。'), checkedAt: Date.now() }
      } catch { return { state: this.cancelled ? 'unknown' as const : 'error' as const, detail: this.cancelled ? t('登录已取消。') : t('登录未完成，请检查原客户端或重试。'), checkedAt: Date.now() } }
      finally { clearTimeout(timer); native.kill(); await native.closed; native.stderr = '' }
    })()
  }
  async cancel() {
    this.cancelled = true; this.readAbort.abort(); this.settle(false)
    if (this.loginId && this.process.alive) await this.process.request('account/login/cancel', { loginId: this.loginId }, 'rpc', 1000).catch(() => {})
    this.process.kill(); await this.done
  }
}
