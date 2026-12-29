import { t } from '@kona/shared/i18n'
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { PROCESS_HOST_SOURCE } from './process-host'
import { runtimePath } from './runtime-path'
import { nodeExecPath } from '../node-exec'

export type Frame = Record<string, any>
export type AgentConnection = EventEmitter & Pick<JsonProcess, 'alive' | 'closed' | 'stderr' | 'send' | 'request' | 'kill'>
export function record(value: unknown): Frame { return value && typeof value === 'object' && !Array.isArray(value) ? value as Frame : {} }
export function textOf(value: unknown): string {
  if (typeof value === 'string') return value
  if (Array.isArray(value)) return value.map(v => { const r = record(v); return typeof r.text === 'string' ? r.text : '' }).filter(Boolean).join('\n')
  return ''
}
export class JsonProcess extends EventEmitter {
  readonly child: ChildProcessWithoutNullStreams
  readonly closed: Promise<void>
  stderr = ''
  alive = true
  private buffer = ''
  private pending = new Map<string, { resolve: (value: Frame) => void; reject: (error: Error) => void; timer: NodeJS.Timeout }>()
  private counter = 0
  constructor(command: string, args: string[], cwd: string, extraEnv: NodeJS.ProcessEnv = {}) {
    super()
    const env: NodeJS.ProcessEnv = { ...process.env, PATH: runtimePath(process.env.PATH), NO_COLOR: '1', PI_SKIP_VERSION_CHECK: '1', ...extraEnv }
    delete env.CLAUDECODE
    const hostEnv = { ...process.env, ...(process.versions.electron ? { ELECTRON_RUN_AS_NODE: '1' } : {}) }
    const host = spawn(nodeExecPath(), ['-e', PROCESS_HOST_SOURCE], { cwd, env: hostEnv, stdio: ['pipe', 'pipe', 'pipe', 'ipc'], windowsHide: true, shell: false })
    this.child = host as ChildProcessWithoutNullStreams
    this.child.stdout.setEncoding('utf8')
    this.child.stderr.setEncoding('utf8')
    this.child.stdout.on('data', (chunk: string) => this.receive(chunk))
    this.child.stderr.on('data', (chunk: string) => { this.stderr = (this.stderr + chunk).slice(-6000) })
    this.child.stdin.on('error', () => {})
    this.child.on('error', error => this.emit('fault', error))
    this.closed = new Promise(resolve => this.child.on('close', code => {
      this.alive = false
      for (const request of this.pending.values()) { clearTimeout(request.timer); request.reject(new Error(this.stderr || t('Agent 进程退出（{0}）', { 0: code }))) }
      this.pending.clear()
      this.emit('exit', code)
      resolve()
    }))
    host.send({ command, args, cwd, env }, error => { if (error) this.emit('fault', error) })
  }
  send(frame: Frame): void {
    if (!this.alive || !this.child.stdin.writable) throw new Error(t('Agent 进程已关闭'))
    this.child.stdin.write(JSON.stringify(frame) + '\n')
  }
  request(method: string, params: Frame = {}, style: 'rpc' | 'pi' | 'claude' | 'zcode' = 'rpc', timeout = 30000): Promise<Frame> {
    const id = `kona-${++this.counter}`
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error(t('Agent 请求超时：{0}', { 0: method }))) }, timeout)
      this.pending.set(id, { resolve, reject, timer })
      try {
        this.send(style === 'pi' ? { id, type: method, ...params } : style === 'claude' ? { type: 'control_request', request_id: id, request: { subtype: method, ...params } } : style === 'zcode' ? { id, method, params } : { jsonrpc: '2.0', id, method, params })
      } catch (error) { clearTimeout(timer); this.pending.delete(id); reject(error) }
    })
  }
  private receive(chunk: string): void {
    this.buffer += chunk
    if (this.buffer.length > 16 * 1024 * 1024) { this.emit('fault', new Error(t('Agent 输出超出单帧限制'))); this.kill(); return }
    let newline: number
    while ((newline = this.buffer.indexOf('\n')) >= 0) {
      const line = this.buffer.slice(0, newline).trim(); this.buffer = this.buffer.slice(newline + 1)
      if (!line) continue
      let frame: Frame
      try { frame = record(JSON.parse(line)) } catch { this.emit('diagnostic', line.slice(0, 1000)); continue }
      const control = record(frame.response)
      const id = String(frame.type === 'control_response' ? control.request_id : frame.id)
      const request = this.pending.get(id)
      const response = frame.type === 'response' || frame.type === 'control_response' || ('result' in frame && !frame.method) || ('error' in frame && !frame.method)
      if (request && response) {
        clearTimeout(request.timer); this.pending.delete(id)
        const error = frame.error ?? control.error
        if (error || frame.success === false || control.subtype === 'error') request.reject(new Error(typeof error === 'string' ? error : JSON.stringify(error ?? t('Agent 拒绝请求'))))
        else request.resolve(record(frame.result ?? frame.data ?? control.response))
      } else this.emit('frame', frame)
    }
  }
  kill(): void {
    if (!this.alive) return
    try { this.child.kill('SIGTERM') } catch {}
  }
}
