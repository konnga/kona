import { t } from '@kona/shared/i18n'
import { acpTokens, context } from '../session-usage'
import { Driver, type DriverEvent, type DriverItem, type Launch } from './driver'
import { record, textOf, type Frame } from './json-process'
import { acpModels } from './model-catalog'
import { approvalPath, fileToolTarget } from './approval-target'
import type { AgentModel } from '@kona/shared/agent-models'
import { normalizeNativeTitle } from '@kona/shared/native-history'
import type { ExecutionMode } from '@kona/shared/protocol'
import { acpToolDetails, printed, toolItemState } from './tool-presentation'

export function acpModeForExecution(availableModes: unknown, executionMode: ExecutionMode = 'default'): string | null {
  if (!Array.isArray(availableModes)) return null
  const ids = availableModes.map(m => String(record(m).id ?? '')).filter(Boolean)
  if (!ids.length) return null
  const pick = (candidates: readonly string[]) => candidates.find(candidate => ids.includes(candidate)) ?? null
  if (executionMode === 'plan') return pick(['plan', 'architect', 'read-only', 'readonly', 'default'])
  if (executionMode === 'full-access') return pick(['bypassPermissions', 'bypass', 'yolo', 'full-access', 'full_access', 'dontAsk', 'auto', 'default'])
  return pick(['default'])
}

export function acpModelChoice(opened: Frame, requested: string): { method: string; params: Frame } {
  const configs: Frame[] = Array.isArray(opened.configOptions) ? opened.configOptions : []
  const models = configs.filter(option => option.category === 'model' || (!option.category && option.id === 'model'))
  if (models.length) {
    if (models.length !== 1 || models[0]!.type !== 'select' || typeof models[0]!.id !== 'string') throw new Error(t('Agent 返回的模型配置不明确，已停止选择模型。'))
    const config = models[0]!, options: Frame[] = (Array.isArray(config.options) ? config.options : []).flatMap((option: Frame) => Array.isArray(option.options) ? option.options.map((nested: Frame) => ({ ...nested, disabled: option.disabled === true || option.enabled === false || (typeof option.disabledReason === 'string' && Boolean(option.disabledReason.trim())) || nested.disabled === true })) : [option])
    const exact = options.filter(option => option.value === requested), named = options.filter(option => option.name === requested)
    const matches = exact.length ? exact : named
    if (matches.length !== 1 || typeof matches[0]!.value !== 'string' || matches[0]!.disabled === true || matches[0]!.enabled === false || (typeof matches[0]!.disabledReason === 'string' && Boolean(matches[0]!.disabledReason.trim()))) throw new Error(t('模型未出现在 Agent 的可选列表中、当前不可用或名称不唯一。'))
    return { method: 'session/set_config_option', params: { configId: config.id, value: matches[0]!.value } }
  }
  const options: Frame[] = Array.isArray(opened.models?.availableModels) ? opened.models.availableModels : []
  const exact = options.filter(option => option.modelId === requested), named = options.filter(option => option.name === requested)
  const matches = exact.length ? exact : named
  if (matches.length !== 1 || typeof matches[0]!.modelId !== 'string' || matches[0]!.disabled === true || matches[0]!.enabled === false || (typeof matches[0]!.disabledReason === 'string' && Boolean(matches[0]!.disabledReason.trim()))) throw new Error(t('Agent 未提供可匹配的可用模型选项。'))
  return { method: 'session/set_model', params: { modelId: matches[0]!.modelId } }
}

export function acpCurrentModel(opened: Frame): string {
  const configs: Frame[] = Array.isArray(opened.configOptions) ? opened.configOptions : []
  const models = configs.filter(option => option.category === 'model' || (!option.category && option.id === 'model'))
  if (models.length === 1 && typeof models[0]!.currentValue === 'string' && models[0]!.currentValue.trim()) {
    return models[0]!.currentValue.trim()
  }
  if (typeof opened.models?.currentModelId === 'string' && opened.models.currentModelId.trim()) {
    return opened.models.currentModelId.trim()
  }
  return ''
}

export function acpCurrentConfigValue(opened: Frame, categoryOrId: string): string {
  const configs: Frame[] = Array.isArray(opened.configOptions) ? opened.configOptions : []
  const match = configs.find(option => option.type === 'select' && (option.category === categoryOrId || option.id === categoryOrId))
  return typeof match?.currentValue === 'string' ? match.currentValue.trim() : ''
}

export class AcpDriver extends Driver {
  private sessionId = ''
  private currentModel = ''
  private currentModelId = ''
  private currentThoughtLevel = ''
  private currentContextWindow = ''
  private message = 0
  private messageKind = ''
  private content = ''
  private stopping = false
  private supportsClose = false
  private closing = false
  private opened: Frame = {}
  private streamAttempt = ''
  private streamRevision = -1
  private tools = new Map<string, DriverItem>()
  private requests = new Map<string, { id: string | number; localId: string; signature: string; response: Frame | undefined; withdrawn: boolean }>()
  constructor(private launch: Launch, emit: (event: DriverEvent) => void, private options: { args?: string[]; requireDefault?: boolean; streamMetrics?: boolean } = {}) { super(launch.command, options.args ?? ['acp'], launch.cwd, emit, launch.env) }
  private syncConfigState(opened: Frame): void {
    this.currentThoughtLevel = acpCurrentConfigValue(opened, 'thought_level')
    this.currentContextWindow = acpCurrentConfigValue(opened, 'context_window')
  }
  async ready(): Promise<void> {
    const init = await this.process.request('initialize', { protocolVersion: 1, clientInfo: { name: 'kona', version: '0.1.0' }, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false } })
    if (init.protocolVersion !== 1) throw new Error(t('该 Agent 的 ACP 版本尚不兼容'))
    this.supportsClose = !!init.agentCapabilities?.sessionCapabilities?.close
    const canResume = init.agentCapabilities?.sessionCapabilities?.resume && typeof init.agentCapabilities.sessionCapabilities.resume === 'object'
    const method = this.launch.nativeId ? canResume ? 'session/resume' : init.agentCapabilities?.loadSession === true ? 'session/load' : null : 'session/new'
    if (!method) throw new Error(t('此 Agent 未声明原生会话恢复能力；请新建会话'))
    const opened = await this.process.request(method, { cwd: this.launch.cwd, mcpServers: [], ...(this.launch.nativeId ? { sessionId: this.launch.nativeId } : {}) })
    this.opened = opened
    this.syncConfigState(opened)
    this.sessionId = String(opened.sessionId ?? this.launch.nativeId ?? '')
    if (!this.sessionId) throw new Error(t('ACP Agent 未返回 session ID'))
    if (this.launch.nativeId && this.sessionId !== this.launch.nativeId) throw new Error(t('Agent 返回了不同的原生会话，未发送新消息。'))
    const modeId = acpModeForExecution(opened.modes?.availableModes, this.launch.executionMode ?? 'default')
    if (modeId) await this.process.request('session/set_mode', { sessionId: this.sessionId, modeId })
    else if (this.options.requireDefault) throw new Error(t('此运行时未提供逐项审批模式，已停止启动。'))
    if (this.launch.model) {
      await this.setModel(this.launch.model)
    } else {
      const advertised = acpCurrentModel(opened)
      if (advertised) {
        this.currentModel = advertised
        this.currentModelId = advertised
        this.emit({ type: 'model', model: advertised })
      }
    }
    if (this.launch.effort) await this.setConfigOption('thought_level', this.launch.effort)
    if (this.launch.contextWindow) await this.setConfigOption('context_window', this.launch.contextWindow)
    this.emit({ type: 'native', id: this.sessionId })
  }
  matchesModel(model: string): boolean {
    return !!model && (model === this.currentModel || model === this.currentModelId)
  }
  hasConfigOption(categoryOrId: 'thought_level' | 'context_window'): boolean {
    const configs: Frame[] = Array.isArray(this.opened.configOptions) ? this.opened.configOptions : []
    return configs.some(item => item.type === 'select' && (item.category === categoryOrId || item.id === categoryOrId))
  }
  matchesConfigOption(categoryOrId: 'thought_level' | 'context_window', value: string): boolean {
    return !!value && (categoryOrId === 'thought_level' ? this.currentThoughtLevel === value : this.currentContextWindow === value)
  }
  private mergeConfigOptions(returned: Frame[]): void {
    const returnedIds = new Set(returned.map((option: Frame) => option.id))
    const preserved = Array.isArray(this.opened.configOptions)
      ? this.opened.configOptions.filter((option: Frame) => !returnedIds.has(option.id))
      : []
    const merged = returned.map((option: Frame) => {
      const prev = Array.isArray(this.opened.configOptions)
        ? this.opened.configOptions.find((item: Frame) => item.id === option.id)
        : undefined
      return option.type === 'select' && Array.isArray(option.options) ? option : prev ? { ...prev, currentValue: option.currentValue } : option
    })
    this.opened = { ...this.opened, configOptions: [...preserved, ...merged] }
    this.syncConfigState(this.opened)
  }
  async setConfigOption(categoryOrId: 'thought_level' | 'context_window', value: string): Promise<void> {
    if (this.closing) throw new Error(t('Agent 会话正在关闭'))
    if (this.waiting) throw new Error(t('Agent 正在处理另一条消息'))
    const configs: Frame[] = Array.isArray(this.opened.configOptions) ? this.opened.configOptions : []
    const option = configs.find(item => item.type === 'select' && (item.category === categoryOrId || item.id === categoryOrId))
    if (!option || typeof option.id !== 'string') return
    const choices: Frame[] = (Array.isArray(option.options) ? option.options : []).flatMap((item: Frame) => Array.isArray(item.options) ? item.options : [item])
    if (!choices.some(item => item.value === value)) return
    if (option.currentValue === value) {
      if (categoryOrId === 'thought_level') this.currentThoughtLevel = value
      else this.currentContextWindow = value
      return
    }
    const result = await this.process.request('session/set_config_option', { sessionId: this.sessionId, configId: option.id, value })
    if (Array.isArray(result.configOptions)) {
      this.mergeConfigOptions(result.configOptions)
    } else {
      if (categoryOrId === 'thought_level') this.currentThoughtLevel = value
      else this.currentContextWindow = value
    }
  }
  async setModel(model: string): Promise<void> {
    if (this.closing) throw new Error(t('Agent 会话正在关闭'))
    if (this.waiting) throw new Error(t('Agent 正在处理另一条消息'))
    const choice = acpModelChoice(this.opened, model)
    const result = await this.process.request(choice.method, { sessionId: this.sessionId, ...choice.params })
    if (choice.method === 'session/set_config_option') {
      const updated = Array.isArray(result.configOptions)
        ? result.configOptions.find((option: Frame) => option.id === choice.params.configId && option.currentValue === choice.params.value)
        : undefined
      if (!updated) throw new Error(t('Agent 未确认所选模型，已停止发送任务。'))
      if (Array.isArray(result.configOptions)) this.mergeConfigOptions(result.configOptions)
      this.currentModelId = String(choice.params.value)
    } else {
      if (this.opened.models && typeof this.opened.models === 'object') {
        this.opened = { ...this.opened, models: { ...this.opened.models, currentModelId: choice.params.modelId } }
      }
      this.currentModelId = String(choice.params.modelId)
    }
    this.currentModel = model
    this.emit({ type: 'model', model: this.currentModelId })
  }
  override async models(): Promise<AgentModel[]> { return acpModels(this.opened) }
  prompt(text: string): Promise<void> {
    if (this.closing) return Promise.reject(new Error(t('Agent 会话正在关闭')))
    if (this.waiting) return Promise.reject(new Error(t('Agent 正在处理另一条消息')))
    this.expire(); this.requests.clear(); this.tools.clear(); this.stopping = false
    this.message = 0; this.messageKind = ''; this.content = ''
    this.streamAttempt = ''; this.streamRevision = -1
    return this.begin(() => {
      void this.process.request('session/prompt', { sessionId: this.sessionId, prompt: [{ type: 'text', text }] }, 'rpc', 3600000).then(result => {
        const turnTokens = acpTokens(result.usage)
        if (turnTokens) this.emit({ type: 'turn-usage', tokens: turnTokens, scope: 'all' })
        const reasons: Record<string, string> = { refusal: t('Agent 拒绝了请求'), max_tokens: t('达到模型输出上限，本次任务未完整结束。'), max_turn_requests: t('达到 Agent 的轮次请求上限，本次任务未完整结束。'), cancelled: t('Agent 已取消本次任务。') }
        const success = result.stopReason === 'end_turn' || result.stopReason === 'cancelled' && this.stopping
        this.finish(success ? undefined : new Error(reasons[result.stopReason] ?? t('Agent 返回了未知的结束状态，无法确认本次任务完成。')))
      }, error => this.finish(error))
    })
  }
  async stop(): Promise<void> { this.stopping = true; this.resetDecode(); this.expire(); this.process.send({ jsonrpc: '2.0', method: 'session/cancel', params: { sessionId: this.sessionId } }) }
  override dispose(): void {
    if (this.closing) return
    this.closing = true; this.stopping = true; this.resetDecode(); this.expire()
    if (this.supportsClose && this.sessionId && this.process.alive) {
      // The ACP close response is the native persistence barrier. Killing the
      // process first can lose a reply already delivered by session/prompt.
      void this.process.request('session/close', { sessionId: this.sessionId }, 'rpc', 3000).catch(() => {}).finally(() => this.process.kill())
    } else this.process.kill()
  }
  override expire(): void {
    for (const request of this.requests.values()) if (!request.response && !request.withdrawn) {
      request.withdrawn = true
      try { this.process.send({ jsonrpc: '2.0', id: request.id, result: { outcome: { outcome: 'cancelled' } } }) } catch {}
    }
    super.expire()
  }
  protected override finish(error?: Error): void { this.expire(); super.finish(error) }
  protected frame(frame: Frame): void {
    const params = record(frame.params)
    if (frame.method === 'kona/output-progress') {
      if (!this.options.streamMetrics || !this.waiting || this.stopping || params.sessionId !== this.sessionId
        || typeof params.attemptId !== 'string' || !params.attemptId
        || !Number.isSafeInteger(params.revision) || params.revision < 0) return
      if (params.phase === 'start') {
        if (params.attemptId === this.streamAttempt && params.revision <= this.streamRevision) return
        this.streamAttempt = params.attemptId; this.streamRevision = params.revision; this.resetDecode()
      } else if (params.attemptId === this.streamAttempt && params.revision > this.streamRevision) {
        this.streamRevision = params.revision
        if (params.phase === 'end') { this.streamAttempt = ''; this.streamRevision = -1; this.resetDecode() }
        else if (params.phase === 'progress') {
          const value = record(params.progress)
          this.observeDecode({ output: value.output, startedAt: value.startedAt, updatedAt: value.updatedAt })
        }
      }
      return
    }
    if (frame.method === '$/cancel_request' && frame.id === undefined) {
      const entry = this.requests.get(JSON.stringify(params.requestId))
      if (entry && !entry.response && !entry.withdrawn) { entry.withdrawn = true; this.withdraw(entry.localId); this.process.send({ jsonrpc: '2.0', id: entry.id, result: { outcome: { outcome: 'cancelled' } } }) }
      return
    }
    if (frame.id !== undefined && frame.method) {
      if (frame.method === 'session/request_permission') {
        if (!this.waiting || this.stopping || params.sessionId !== this.sessionId) { this.process.send({ jsonrpc: '2.0', id: frame.id, result: { outcome: { outcome: 'cancelled' } } }); return }
        const nativeKey = JSON.stringify(frame.id), signature = JSON.stringify(params), previous = this.requests.get(nativeKey)
        if (previous) {
          if (previous.signature !== signature) throw new Error(t('Agent 重复审批 ID 对应的参数已改变，已停止运行。'))
          if (previous.response) this.process.send(previous.response)
          return
        }
        if (this.requests.size >= 2000) throw new Error(t('Agent 单轮审批请求超过上限。'))
        const tool = record(params.toolCall), options: Frame[] = Array.isArray(params.options) ? params.options : []
        if (typeof tool.toolCallId !== 'string' || !tool.toolCallId || options.some(o => typeof o.optionId !== 'string') || new Set(options.map(o => o.optionId)).size !== options.length) throw new Error(t('Agent 审批请求的工具或选项标识无效。'))
        const once = options.find(o => o.kind === 'allow_once'), entry = { id: frame.id as string | number, localId: '', signature, response: undefined as Frame | undefined, withdrawn: false }
        this.requests.set(nativeKey, entry)
        const target = Array.isArray(tool.locations) && tool.locations.length === 1
          ? approvalPath(record(tool.locations[0]).path, this.cwd)
          : fileToolTarget(tool.title, tool.rawInput, this.cwd)
        entry.localId = this.ask({ key: '', kind: 'approval', title: String(tool.title ?? t('工具调用')), text: JSON.stringify(tool.rawInput ?? tool.content ?? {}, null, 2), state: 'pending', ...target }, answer => {
          if (!this.waiting || this.stopping || entry.withdrawn) throw new Error(t('请求已过期或已取消。'))
          if (answer.allowed && !once) throw new Error(t('Agent 未提供仅允许此次的选项，请拒绝或停止'))
          const reject = options.find(o => o.kind === 'reject_once')
          const option = answer.allowed ? once : reject
          entry.response = { jsonrpc: '2.0', id: frame.id, result: { outcome: option ? { outcome: 'selected', optionId: option.optionId } : { outcome: 'cancelled' } } }
          this.process.send(entry.response)
        })
      } else this.process.send({ jsonrpc: '2.0', id: frame.id, error: { code: -32601, message: t('Kona 不支持 {0}', { 0: String(frame.method) }) } })
      return
    }
    // A load-only server replays history. Preview handles it separately; do not
    // copy that replay into the new execution's persisted event stream.
    if (frame.method !== 'session/update') return
    if (this.sessionId && params.sessionId !== this.sessionId) return
    const update = record(params.update)
    if (update.sessionUpdate === 'config_option_update' && Array.isArray(update.configOptions)) {
      this.mergeConfigOptions(update.configOptions)
      return
    }
    if (update.sessionUpdate === 'session_info_update') {
      const title = normalizeNativeTitle(update.title)
      if (title) this.emit({ type: 'title', title })
      return
    }
    if (update.sessionUpdate === 'usage_update') {
      const value = context(update.used, update.size, 'agent')
      if (value && (value.used > 0 || value.limit !== null)) this.emit({ type: 'usage', usage: { context: value } })
      return
    }
    if (!this.waiting) return
    if (update.sessionUpdate === 'agent_message_chunk' || update.sessionUpdate === 'agent_thought_chunk') {
      const kind = update.sessionUpdate === 'agent_message_chunk' ? 'assistant' : 'thinking'
      const messageKind = `${kind}:${typeof update.messageId === 'string' ? update.messageId : ''}`
      if (this.messageKind !== messageKind) { this.message++; this.messageKind = messageKind; this.content = '' }
      this.content += textOf(record(update.content).text)
      this.item({ key: `message:${this.message}`, kind, title: '', text: this.content, state: 'running' })
    }
    if (update.sessionUpdate === 'tool_call' || update.sessionUpdate === 'tool_call_update') {
      this.messageKind = ''
      if (typeof update.toolCallId !== 'string' || !update.toolCallId) throw new Error(t('ACP 工具更新缺少标识。'))
      const key = `tool:${update.toolCallId}`, old = this.tools.get(key)
      const state = update.status === undefined ? old?.state ?? 'running' : ['failed', 'cancelled'].includes(update.status) ? 'error' : update.status === 'completed' ? 'done' : 'running'
      const text = update.rawOutput !== undefined ? printed(update.rawOutput) : update.rawInput !== undefined ? printed(update.rawInput) : Array.isArray(update.content) ? textOf(update.content.map((c: Frame) => c.content ?? c)) : old?.text ?? ''
      const tool = acpToolDetails(update, old?.tool)
      const item: DriverItem = { key, kind: 'tool', title: String(update.title ?? old?.title ?? t('工具调用')), text, state: toolItemState(tool, state), tool }
      this.tools.set(key, item); this.item(item)
    }
  }
}
