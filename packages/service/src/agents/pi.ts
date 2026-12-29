import { t } from '@kona/shared/i18n'
import { piTokens, context, count, sumTokens } from '../session-usage'
import { Driver, type DriverEvent, type Launch } from './driver'
import { record, textOf, type Frame } from './json-process'
import { mkdtempSync, writeFileSync, readFileSync, rmSync, realpathSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { piPolicySource } from './pi-policy'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { modelCatalog } from './model-catalog'
import type { SessionTokens } from '@kona/shared/session-metrics'
import type { AgentModel } from '@kona/shared/agent-models'

export class PiDriver extends Driver {
  private text = ''
  private turnUsage = new Map<number, SessionTokens>()
  private usageIncomplete = false
  private message = 0
  private turnError: Error | undefined
  private modelAvailable = false
  private defaultModelId = ''
  private contextLimit: number | null = null
  private sequence = 0
  private readyFile: string
  private nonce: string
  constructor(private launch: Launch, emit: (event: DriverEvent) => void) {
    if (launch.nativeId) {
      let valid = false
      try { const file = statSync(launch.nativeId); valid = file.isFile() && file.size > 0 } catch {}
      if (!valid) throw new Error(t('Pi 原生会话文件不存在或为空，已停止恢复，避免创建空会话。'))
    }
    const folder = mkdtempSync(join(tmpdir(), 'kona-pi-policy-'))
    const extension = join(folder, 'policy.mjs'), readyFile = join(folder, 'ready'), nonce = randomUUID()
    writeFileSync(extension, piPolicySource(), { mode: 0o600 })
    super(launch.command, ['--mode', 'rpc', '--no-extensions', '--no-mcp', '--extension', extension, '--tools', 'read,grep,find,ls,write,edit,bash', ...(launch.probe ? ['--no-session'] : []), ...(launch.nativeId ? ['--session', launch.nativeId] : []), ...(launch.model ? ['--model', launch.model] : [])], launch.cwd, emit, { ...launch.env, KONA_PI_READY: readyFile, KONA_PI_NONCE: nonce, KONA_EXECUTION_MODE: launch.executionMode ?? 'default' })
    this.readyFile = readyFile; this.nonce = nonce
    void this.process.closed.then(() => rmSync(folder, { recursive: true, force: true }))
  }
  async ready(): Promise<void> {
    const version = await promisify(execFile)(this.launch.command, ['--version'], { env: { ...process.env, ...this.launch.env }, timeout: 5000, maxBuffer: 65536, windowsHide: true })
    const parsed = /^(\d+)\.(\d+)\.(\d+)(?:\s|$)/.exec(version.stdout.trim())
    if (!parsed || Number(parsed[1]) < 1 || (Number(parsed[1]) === 1 && Number(parsed[2]) < 7)) throw new Error(t('Kona 的 Pi 接入需要 Pi 1.7 或更新版本。'))
    const state = await this.process.request('get_state', {}, 'pi')
    if (this.launch.nativeId && (typeof state.sessionFile !== 'string' || realpathSync(state.sessionFile) !== realpathSync(this.launch.nativeId))) throw new Error(t('Pi 返回了不同的原生会话，未发送新消息。'))
    let ready = false
    try { ready = readFileSync(this.readyFile, 'utf8') === this.nonce } catch {}
    if (!ready) throw new Error(t('Pi 未加载 Kona 审批扩展，请使用 Pi 1.7 或更新版本。'))
    this.modelAvailable = Boolean(state.model)
    this.defaultModelId = typeof state.model?.provider === 'string' && typeof state.model?.id === 'string' ? `${state.model.provider}/${state.model.id}` : ''
    this.contextLimit = count(state.model?.contextWindow)
    if (state.sessionFile) this.emit({ type: 'native', id: String(state.sessionFile) })
  }
  prompt(text: string): Promise<void> {
    if (!this.modelAvailable) return Promise.reject(new Error(t('Pi 没有可用模型，请先在 Pi 中登录或配置模型服务。')))
    this.turnUsage.clear(); this.usageIncomplete = false
    this.text = ''; this.message = 0; this.turnError = undefined
    const sequence = ++this.sequence
    return this.begin(() => {
      void this.process.request('prompt', { message: text }, 'pi').then(result => {
        if (sequence === this.sequence && result.disposition === 'handled') this.finish()
      }, error => { if (sequence === this.sequence) this.finish(error) })
    })
  }
  override async models(): Promise<AgentModel[]> {
    const result = await this.process.request('get_available_models', {}, 'pi')
    if (!Array.isArray(result.models)) throw new Error(t('Pi 模型目录格式不兼容。'))
    return modelCatalog(result.models.map((value: Frame) => {
      if (typeof value.provider !== 'string' || !value.provider || typeof value.id !== 'string' || !value.id) throw new Error(t('Pi 模型标识格式不兼容。'))
      const id = `${value.provider}/${value.id}`
      return {
        id, name: `${value.provider} · ${value.name ?? value.id}`,
        ...(this.defaultModelId && id === this.defaultModelId ? { isDefault: true as const } : {}),
      }
    }))
  }
  async stop(): Promise<void> { await this.process.request('abort', {}, 'pi', 5000) }
  protected frame(frame: Frame): void {
    if (frame.type === 'message_start') { this.resetDecode(); this.message++; this.text = '' }
    if (frame.type === 'message_update') {
      const event = record(frame.assistantMessageEvent)
      if (['text_delta', 'thinking_delta', 'toolcall_delta'].includes(event.type)) this.startDecode(event.delta)
      if (event.type === 'text_delta') { this.text += String(event.delta ?? ''); this.item({ key: `message:${this.message}`, kind: 'assistant', title: '', text: this.text, state: 'running' }) }
    }
    if (frame.type === 'message_end' && frame.message?.role === 'assistant') {
      const usage = piTokens(frame.message.usage), value = usage && context(usage.input, this.contextLimit, 'last-input')
      if (frame.message.stopReason === 'error' || frame.message.stopReason === 'aborted') this.resetDecode()
      else this.finishDecode(usage?.output)
      if (usage) this.turnUsage.set(this.message, usage)
      else this.usageIncomplete = true
      if (value) this.emit({ type: 'usage', usage: { context: value } })
      this.item({ key: `message:${this.message}`, kind: 'assistant', title: '', text: textOf(frame.message.content) || this.text, state: frame.message.stopReason === 'error' ? 'error' : 'done' })
      this.turnError = frame.message.errorMessage ? new Error(String(frame.message.errorMessage)) : undefined
    }
    if (String(frame.type).startsWith('tool_execution_')) {
      this.resetDecode()
      const ended = frame.type === 'tool_execution_end', output = frame.result ?? frame.partialResult
      this.item({ key: `tool:${frame.toolCallId}`, kind: 'tool', title: String(frame.toolName ?? t('工具')), text: textOf(frame.result?.content) || JSON.stringify(frame.args ?? frame.partialResult ?? {}, null, 2), state: ended ? frame.isError ? 'error' : 'done' : 'running', tool: { id: String(frame.toolCallId), phase: 'complete', ...(frame.args !== undefined ? { input: JSON.stringify(frame.args, null, 2) } : {}), ...(output !== undefined ? { output: textOf(record(output).content) || JSON.stringify(output, null, 2) } : {}), status: ended ? frame.isError ? 'error' : 'done' : 'running' } })
    }
    if (frame.type === 'extension_ui_request') {
      if (['confirm', 'select', 'input', 'editor'].includes(frame.method)) {
        const question = { id: 'answer', text: String(frame.message ?? frame.title ?? ''), options: Array.isArray(frame.options) ? frame.options.map(String) : [] }
        this.ask({ key: '', kind: frame.method === 'confirm' ? 'approval' : 'question', title: String(frame.title ?? t('确认操作')), text: String(frame.message ?? ''), state: 'pending', ...(frame.method === 'confirm' ? {} : { questions: [question] }) }, answer => this.process.send({ type: 'extension_ui_response', id: frame.id, ...(frame.method === 'confirm' ? { confirmed: answer.allowed } : answer.allowed ? { value: answer.answers?.answer ?? '' } : { cancelled: true }) }))
      }
    }
    if (frame.type === 'auto_retry_start') this.resetDecode()
    if (frame.type === 'auto_retry_end' && frame.success === false) this.turnError = new Error(String(frame.finalError ?? t('Pi 模型请求失败')))
    if (frame.type === 'agent_settled') {
      const sequence = this.sequence
      void this.process.request('get_state', {}, 'pi').then(async state => {
        if (sequence !== this.sequence) return
        if (state.sessionFile) this.emit({ type: 'native', id: String(state.sessionFile) })
        try {
          const stats = await this.process.request('get_session_stats', {}, 'pi', 3000)
          const usage = piTokens(stats.tokens)
          if (sequence !== this.sequence) return
          if (usage) this.emit({ type: 'usage', usage: { tokens: usage, scope: 'session' } })
        } catch { /* Optional native metrics must not change the turn result. */ }
        if (sequence === this.sequence) {
          const value = !this.usageIncomplete && sumTokens([...this.turnUsage.values()])
          if (value) this.emit({ type: 'turn-usage', tokens: value, scope: 'main' })
          this.finish(this.turnError)
        }
      }, error => { if (sequence === this.sequence) this.finish(error) })
    }
  }
}
