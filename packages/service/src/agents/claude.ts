import { t } from '@kona/shared/i18n'
import { claudeModelTokens, claudeTokens, context, count, inferClaudeContextLimit } from '../session-usage'
import { randomUUID } from 'node:crypto'
import { Driver, type DriverEvent, type Launch } from './driver'
import type { PromptImage } from '../attachments'
import { record, textOf, type Frame } from './json-process'
import { ClaudeContent, claudeRetryDetail } from './claude-content'
import { claudeModels } from './model-catalog'
import { fileToolTarget } from './approval-target'
import type { AgentModel } from '@kona/shared/agent-models'

export class ClaudeDriver extends Driver {
  private content = new ClaudeContent(item => this.item(item))
  private requests = new Map<string, { localId: string; signature: string; response?: Frame; withdrawn?: boolean }>()
  private nativeId: string | null
  private modelOptions: unknown
  private launchModel: string
  private envModel: string
  private lastInput: number | null = null
  private turnModel = ''
  private responseModel = ''
  private contextWindow: number | null = null
  constructor(launch: Launch, emit: (event: DriverEvent) => void) {
    const mcpArgs = launch.mcpServer && !launch.probe
      ? ['--mcp-config', JSON.stringify({ mcpServers: { kona_orchestration: launch.mcpServer } })]
      : []
    const dirArgs = !launch.probe && launch.extraDirs?.length
      ? launch.extraDirs.flatMap(dir => ['--add-dir', dir])
      : []
    const env = launch.isolateNativeMemory && !launch.probe
      ? { ...launch.env, CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1' }
      : launch.env
    const permissionMode = launch.executionMode === 'plan'
      ? 'plan'
      : launch.executionMode === 'full-access'
        ? 'bypassPermissions'
        : 'default'
    const permissionArgs = permissionMode === 'bypassPermissions'
      ? ['--permission-mode', 'bypassPermissions', '--allow-dangerously-skip-permissions']
      : ['--permission-mode', permissionMode]
    super(launch.command, ['-p', '--verbose', '--input-format', 'stream-json', '--output-format', 'stream-json', '--include-partial-messages', '--permission-prompt-tool', 'stdio', ...permissionArgs, ...(launch.probe ? ['--no-session-persistence'] : []), ...(launch.nativeId ? ['--resume', launch.nativeId] : ['--session-id', randomUUID()]), ...(launch.model ? ['--model', launch.model] : []), ...mcpArgs, ...dirArgs], launch.cwd, emit, env)
    this.nativeId = launch.nativeId
    this.launchModel = launch.model
    this.envModel = typeof launch.env?.ANTHROPIC_MODEL === 'string' ? launch.env.ANTHROPIC_MODEL : ''
  }
  private inferredContextWindow(): number | null {
    return inferClaudeContextLimit(this.responseModel, this.turnModel || this.launchModel || this.envModel)
  }
  async ready(): Promise<void> { const result = await this.process.request('initialize', {}, 'claude'); this.modelOptions = result.models }
  override async models(): Promise<AgentModel[]> {
    if (!Array.isArray(this.modelOptions)) throw new Error(t('此 Claude Code 未返回模型目录，可手动填写或沿用默认模型。'))
    return claudeModels(this.modelOptions, this.envModel || undefined)
  }
  prompt(text: string, images?: readonly PromptImage[]): Promise<void> {
    if (this.waiting) return Promise.reject(new Error(t('Claude 正在处理另一条消息')))
    this.expire(); this.requests.clear(); this.content = new ClaudeContent(item => this.item(item))
    this.lastInput = null
    const content = images?.length
      ? [
          ...images.map(image => ({
            type: 'image',
            source: { type: 'base64', media_type: image.mime, data: image.data },
          })),
          { type: 'text', text },
        ]
      : text
    return this.begin(() => this.process.send({ type: 'user', message: { role: 'user', content }, parent_tool_use_id: null }))
  }
  override async steer(text: string): Promise<void> {
    if (!this.waiting) throw new Error(t('当前没有正在进行的 Claude 轮次。'))
    this.process.send({ type: 'user', message: { role: 'user', content: text }, parent_tool_use_id: null })
  }
  async stop(): Promise<void> { await this.process.request('interrupt', {}, 'claude', 5000) }
  protected frame(frame: Frame): void {
    if (typeof frame.session_id === 'string' && !frame.parent_tool_use_id) {
      if (this.nativeId && this.nativeId !== frame.session_id) throw new Error(t('Claude 返回了不同的原生会话，已停止运行并保留原关联。'))
      this.nativeId = frame.session_id; this.emit({ type: 'native', id: frame.session_id })
    }
    if (frame.type === 'system' && this.waiting) {
      if (frame.subtype === 'init' && !frame.parent_tool_use_id && typeof frame.model === 'string') {
        if (frame.model !== this.turnModel) this.contextWindow = null
        this.turnModel = frame.model
      }
      if (frame.subtype === 'api_retry') this.item({ key: 'api-retry', kind: 'notice', title: t('正在重试模型请求'), text: claudeRetryDetail(frame), state: 'done' })
      else this.content.system(frame)
    }
    if (frame.type === 'control_cancel_request') {
      const pending = this.requests.get(String(frame.request_id))
      if (pending) { this.withdraw(pending.localId); pending.withdrawn = true; delete pending.response }
      return
    }
    if (frame.type === 'control_request') {
      const request = record(frame.request), input = record(request.input)
      const nativeId = String(frame.request_id ?? '')
      if (!nativeId) throw new Error(t('Claude 审批请求缺少标识'))
      const previous = this.requests.get(nativeId), signature = JSON.stringify(request)
      if (previous) {
        if (previous.withdrawn) return
        if (previous.signature !== signature) { this.withdraw(previous.localId); this.requests.delete(nativeId); throw new Error(t('Claude 重复审批 ID 对应的参数已改变，已停止运行。')) }
        if (previous.response) this.process.send(previous.response)
        return
      }
      if (!this.waiting) {
        this.process.send({ type: 'control_response', response: { subtype: 'error', request_id: nativeId, error: 'No active Kona turn' } }); return
      }
      if (request.subtype !== 'can_use_tool') {
        this.process.send({ type: 'control_response', response: { subtype: 'error', request_id: frame.request_id, error: 'Kona does not support this control request' } }); return
      }
      const questions = request.tool_name === 'AskUserQuestion' && Array.isArray(input.questions) ? input.questions.map((q: Frame) => ({ id: String(q.question), text: String(q.question), options: Array.isArray(q.options) ? q.options.map((o: Frame) => String(o.label)) : [] })) : undefined
      const entry: { localId: string; signature: string; response?: Frame; withdrawn?: boolean } = { localId: '', signature }
      this.requests.set(nativeId, entry)
      entry.localId = this.ask({ key: '', kind: questions ? 'question' : 'approval', title: questions ? t('需要你补充') : String(request.tool_name ?? t('工具调用')), text: JSON.stringify(input, null, 2), state: 'pending', ...(questions ? { questions } : fileToolTarget(request.tool_name, input, this.cwd)) }, answer => {
        const response = answer.allowed ? { behavior: 'allow', updatedInput: questions ? { ...input, answers: answer.answers ?? {} } : input } : { behavior: 'deny', message: t('用户拒绝了此次操作。') }
        const reply = { type: 'control_response', response: { subtype: 'success', request_id: frame.request_id, response } }
        this.process.send(reply)
        const saved = this.requests.get(nativeId)
        if (saved) saved.response = reply
      })
      return
    }
    if (!this.waiting) return
    if (frame.type === 'stream_event') {
      if (!frame.parent_tool_use_id) {
        const event = record(frame.event), delta = record(event.delta), block = record(event.content_block)
        if (event.type === 'message_start' || event.type === 'message_stop') this.resetDecode()
        if (event.type === 'content_block_start') this.startDecode(block.type === 'tool_use' ? block.name : block.text ?? block.thinking)
        if (event.type === 'content_block_delta') this.startDecode(delta.text ?? delta.thinking ?? delta.partial_json)
        if (event.type === 'message_delta' && event.usage?.output_tokens != null) this.finishDecode(event.usage.output_tokens)
      }
      this.content.stream(frame)
    }
    if (frame.type === 'assistant') {
      this.content.assistant(frame)
      if (!frame.parent_tool_use_id) {
        const usage = claudeTokens(frame.message?.usage)
        if (usage) {
          const model = typeof frame.message?.model === 'string' ? frame.message.model : ''
          if (model !== this.responseModel) this.contextWindow = null
          this.responseModel = model
          this.lastInput = usage.input
          const value = context(usage.input, this.contextWindow ?? this.inferredContextWindow(), 'last-input')
          if (value) this.emit({ type: 'usage', usage: { context: value } })
        }
      }
    }
    if (frame.type === 'user' && Array.isArray(frame.message?.content)) {
      for (const block of frame.message.content) if (block.type === 'tool_result') this.content.toolResult(String(block.tool_use_id), block.content, block.is_error === true, frame.tool_use_result ?? frame.toolUseResult)
    }
    if (frame.type === 'result') {
      const turnTokens = claudeTokens(frame.usage)
      if (turnTokens) this.emit({ type: 'turn-usage', tokens: turnTokens, scope: 'main' })
      const measured = claudeModelTokens(frame.modelUsage), usage = frame.is_error && measured?.total === 0 ? null : measured
      if (this.lastInput !== null) {
        const models = record(frame.modelUsage)
        const reportedWindows = Object.values(models)
          .map(entry => count(record(entry).contextWindow))
          .filter((value): value is number => value !== null && value > 0)
        const singleModelWindow = reportedWindows.length === 1 ? reportedWindows[0]! : null
        // Claude keys usage by the turn model, which can include [1m] or a gateway alias.
        this.contextWindow = count(record(models[this.turnModel]).contextWindow)
          || count(record(models[this.responseModel]).contextWindow)
          || singleModelWindow
          || this.contextWindow
      }
      const value = context(this.lastInput, this.contextWindow ?? this.inferredContextWindow(), 'last-input')
      this.emit({ type: 'usage', usage: { ...(usage ? { tokens: usage, scope: 'session' as const } : {}), ...(value ? { context: value } : {}) } })
      if (!this.content.sawText && frame.result) this.item({ key: 'result', kind: 'assistant', title: '', text: String(frame.result), state: frame.is_error ? 'error' : 'done' })
      this.expire(); this.requests.clear()
      this.finish(frame.is_error ? new Error(textOf(frame.result) || (Array.isArray(frame.errors) ? frame.errors.join('\n') : String(frame.subtype ?? t('Claude 执行失败')))) : undefined)
    }
  }
}
