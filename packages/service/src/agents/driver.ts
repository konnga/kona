import { t } from '@kona/shared/i18n'
import { randomUUID } from 'node:crypto'
import type { ChatItem, ExecutionMode, PermissionAnswer } from '@kona/shared/protocol'
import { JsonProcess, type AgentConnection, type Frame } from './json-process'
import type { AgentModel } from '@kona/shared/agent-models'
import type { RunEvidence } from '@kona/shared/run-results'
import type { SessionTokens, SessionUsageUpdate } from '@kona/shared/session-metrics'

export type DriverItem = Omit<ChatItem, 'id' | 'sessionId' | 'runId' | 'createdAt'> & { key: string; approvalTarget?: string }
export type DriverEvent = { type: 'turn-usage'; tokens: SessionTokens | null; scope: 'all' | 'main' } | { type: 'usage'; usage: SessionUsageUpdate } | { type: 'item'; item: DriverItem } | { type: 'native'; id: string } | { type: 'model'; model: string } | { type: 'title'; title: string }
  | { type: 'turn'; id: string } | { type: 'evidence'; evidence: Omit<RunEvidence, 'itemId' | 'command' | 'output' | 'contentHash'> }
  | { type: 'codex-thread-updated' }
export interface LaunchMcpServer { command: string; args: string[]; env: Record<string, string> }
export interface Launch { command: string; cwd: string; nativeId: string | null; model: string; effort?: string | null; contextWindow?: string | null; env?: NodeJS.ProcessEnv; probe?: boolean; mcpServer?: LaunchMcpServer; extraDirs?: string[]; isolateNativeMemory?: boolean; executionMode?: ExecutionMode }
export abstract class Driver {
  readonly process: AgentConnection
  protected waiting: { resolve: () => void; reject: (error: Error) => void } | null = null
  private permissions = new Map<string, { key: string; item: DriverItem; answer: (input: PermissionAnswer) => void }>()
  private emittedItems = new Map<string, DriverItem>()
  constructor(command: string, args: string[], protected readonly cwd: string, protected emit: (event: DriverEvent) => void, env: NodeJS.ProcessEnv = {}, connection?: AgentConnection) {
    this.process = connection ?? new JsonProcess(command, args, cwd, env)
    this.process.on('frame', frame => { try { this.frame(frame) } catch (error) { this.finish(error instanceof Error ? error : new Error(String(error))); this.dispose() } })
    this.process.on('fault', error => this.finish(error))
    this.process.on('exit', code => this.finish(new Error(this.process.stderr || t('Agent 进程退出（{0}）', { 0: code }))))
  }
  abstract ready(): Promise<void>
  models(): Promise<AgentModel[]> { return Promise.reject(new Error(t('此 Agent 尚未提供模型目录。'))) }
  abstract prompt(text: string): Promise<void>
  steer(_text: string): Promise<void> { return Promise.reject(new Error(t('当前 Agent 暂不支持回合中插话，请等待本轮结束或停止后发送。'))) }
  abstract stop(): Promise<void>
  protected abstract frame(frame: Frame): void
  protected begin(send: () => void): Promise<void> {
    if (this.waiting) return Promise.reject(new Error(t('Agent 正在处理另一条消息')))
    this.emittedItems.clear()
    return new Promise((resolve, reject) => {
      this.waiting = { resolve, reject }
      try { send() } catch (error) { this.finish(error instanceof Error ? error : new Error(String(error))) }
    })
  }
  protected finish(error?: Error): void {
    const waiting = this.waiting; this.waiting = null
    if (error) waiting?.reject(error); else waiting?.resolve()
  }
  protected previousItem(key: string): DriverItem | undefined { return this.emittedItems.get(key) }
  protected item(item: DriverItem): void {
    const previous = this.emittedItems.get(item.key)
    const merged = previous?.tool || item.tool ? { ...item, tool: { ...previous?.tool, ...item.tool, phase: item.tool?.phase ?? previous!.tool!.phase } } : item
    this.emittedItems.set(item.key, merged)
    this.emit({ type: 'item', item: merged })
  }
  protected evidence(evidence: Omit<RunEvidence, 'itemId' | 'command' | 'output' | 'contentHash'>): void { this.emit({ type: 'evidence', evidence }) }
  protected ask(item: DriverItem, answer: (input: PermissionAnswer) => void): string {
    const requestId = randomUUID()
    const requested = { ...item, key: `request:${requestId}`, state: 'pending' as const, requestId }
    this.permissions.set(requestId, { key: requested.key, item: requested, answer })
    this.item(requested)
    return requestId
  }
  answer(input: PermissionAnswer): void | Promise<void> {
    const request = this.permissions.get(input.requestId)
    if (!request) throw new Error(t('请求已过期或已处理'))
    request.answer(input)
    this.permissions.delete(input.requestId)
    this.item({ ...request.item, state: input.allowed ? 'approved' : 'denied' })
  }
  expire(): void {
    for (const request of this.permissions.values()) this.item({ ...request.item, state: 'expired' })
    this.permissions.clear()
  }
  protected withdraw(requestId: string): void {
    const request = this.permissions.get(requestId)
    if (!request) return
    this.permissions.delete(requestId)
    this.item({ ...request.item, state: 'expired' })
  }
  dispose(): void { this.expire(); this.process.kill() }
}
