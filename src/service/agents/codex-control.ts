import { t } from '../../shared/i18n'
import { EventEmitter } from 'node:events'
import { lstat, realpath } from 'node:fs/promises'
import { connect } from 'node:net'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { WebSocket } from 'ws'
import { record, type AgentConnection, type Frame } from './json-process'

const timeout = 2500

export async function codexControlSocket(cwd: string, env: NodeJS.ProcessEnv): Promise<string | null> {
  if (process.platform === 'win32') return null
  const home = env.CODEX_HOME || process.env.CODEX_HOME || join(homedir(), '.codex')
  const path = resolve(cwd, home, 'app-server-control/app-server-control.sock')
  // Codex may publish an alias for the short socket it binds on macOS.
  const target = await realpath(path).catch(() => null)
  if (!target) return null
  const stat = await lstat(target).catch(() => null)
  return stat?.isSocket() && stat.uid === process.getuid?.() ? target : null
}

export class CodexControlConnection extends EventEmitter implements AgentConnection {
  private readonly socket: WebSocket
  private readonly opening: Promise<void>
  readonly closed: Promise<void>
  stderr = ''
  get alive() { return this.socket.readyState === WebSocket.OPEN }
  private counter = 0
  private pending = new Map<string, { resolve: (frame: Frame) => void; reject: (error: Error) => void; timer: NodeJS.Timeout }>()

  constructor(path: string) {
    super()
    this.socket = new WebSocket('ws://localhost/', { createConnection: () => connect(path), handshakeTimeout: timeout, maxPayload: 16 * 1024 * 1024 })
    this.opening = new Promise((resolve, reject) => {
      this.socket.once('open', resolve)
      this.socket.once('close', () => reject(new Error(t('无法连接 Codex App Server。'))))
    })
    void this.opening.catch(() => {})
    this.closed = new Promise(resolve => this.socket.once('close', () => {
      const error = new Error(t('Codex App Server 连接已关闭。'))
      for (const request of this.pending.values()) { clearTimeout(request.timer); request.reject(error) }
      this.pending.clear()
      this.emit('exit', null)
      resolve()
    }))
    this.socket.on('error', () => { this.stderr = t('Codex App Server 连接失败。') })
    this.socket.on('message', (data, binary) => {
      if (binary) return
      let frame: Frame
      try { frame = record(JSON.parse(data.toString())) } catch { this.kill(); return }
      const request = typeof frame.id === 'string' && !frame.method && this.pending.get(frame.id)
      if (!request) { this.emit('frame', frame); return }
      this.pending.delete(frame.id)
      clearTimeout(request.timer)
      if (frame.error) request.reject(new Error(JSON.stringify(frame.error)))
      else request.resolve(record(frame.result))
    })
  }

  send(frame: Frame): void {
    if (!this.alive) throw new Error(t('Codex App Server 连接已关闭。'))
    this.socket.send(JSON.stringify(frame))
  }

  async request(method: string, params: Frame = {}, _style: 'rpc' | 'pi' | 'claude' | 'zcode' = 'rpc', wait = timeout): Promise<Frame> {
    await this.opening
    const id = `kona-control-${++this.counter}`
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error(t('Codex 请求超时：{0}', { 0: method }))) }, wait)
      this.pending.set(id, { resolve, reject, timer })
      try { this.send({ jsonrpc: '2.0', id, method, params }) }
      catch (error) { clearTimeout(timer); this.pending.delete(id); reject(error) }
    })
  }

  kill(): void { this.socket.terminate() }
}

export async function initializeCodex(connection: AgentConnection): Promise<void> {
  await connection.request('initialize', { clientInfo: { name: 'kona', title: 'Kona', version: '0.1.0' }, capabilities: { experimentalApi: true } })
  connection.send({ jsonrpc: '2.0', method: 'initialized', params: {} })
}

export async function codexControlThread(connection: AgentConnection, threadId: string, cwd: string): Promise<Frame | null> {
  const { thread: value } = await connection.request('thread/read', { threadId, includeTurns: false }, 'rpc', timeout)
  const thread = record(value)
  if (thread.id !== threadId || typeof thread.cwd !== 'string') return null
  if (await realpath(thread.cwd) !== await realpath(cwd)) return null
  return thread
}

export async function activeCodexTurn(connection: AgentConnection, threadId: string, cwd: string): Promise<{ id: string; cwd: string } | null> {
  const thread = await codexControlThread(connection, threadId, cwd)
  if (!thread || record(thread.status).type !== 'active') return null
  const { data } = await connection.request('thread/turns/list', { threadId, limit: 1, sortDirection: 'desc', itemsView: 'notLoaded' }, 'rpc', timeout)
  const turn = record(Array.isArray(data) ? data[0] : null)
  return turn.status === 'inProgress' && typeof turn.id === 'string' && turn.id ? { id: turn.id, cwd: thread.cwd } : null
}
