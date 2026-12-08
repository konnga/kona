import { readCodexRolloutUsage } from './codex-rollout-usage'
import { codexUsage, tokenDifference, tokens } from '../session-usage'
import { Driver, type DriverEvent, type DriverItem, type Launch } from './driver'
import { record, type Frame } from './json-process'
import { modelCatalog } from './model-catalog'
import type { SessionTokens } from '../../shared/session-metrics'
import type { AgentModel } from '../../shared/agent-models'
import { codexExtraPermissions } from './codex-permissions'
import { parseMcpForm, mcpFormAnswers } from './mcp-form'
import { codexQuestions, codexQuestionAnswers } from './codex-questions'
import { evidencePaths } from './evidence'
import { codexToolDetails, toolItemState } from './tool-presentation'

export class CodexDriver extends Driver {
  private thread = ''
  private totalTokens: SessionTokens | null = null
  private turnBaseline: SessionTokens | null = null
  private turn = ''
  private texts = new Map<string, string>()
  private sequence = 0
  private starting = false
  private stopping = false
  private closing = false
  private buffered: Frame[] = []
  private bufferedBytes = 0
  private interrupting: Promise<void> | null = null
  private requests = new Map<string, { localId: string; signature: string; reply?: Frame; cancel: Frame; resolved: boolean }>()
  private resolvedRequests = new Set<string>()
  constructor(private launch: Launch, emit: (event: DriverEvent) => void) { super(launch.command, ['app-server'], launch.cwd, emit, launch.env) }
  async ready(): Promise<void> {
    await this.process.request('initialize', { clientInfo: { name: 'kona', title: 'Kona', version: '0.1.0' }, capabilities: { experimentalApi: true } })
    this.process.send({ jsonrpc: '2.0', method: 'initialized', params: {} })
    const result = await this.process.request(this.launch.nativeId ? 'thread/resume' : 'thread/start', { ...(this.launch.nativeId ? { threadId: this.launch.nativeId } : {}), ...(this.launch.probe ? { ephemeral: true } : {}), cwd: this.launch.cwd, approvalPolicy: 'untrusted', sandbox: 'workspace-write', ...(this.launch.model ? { model: this.launch.model } : {}) })
    this.thread = String(record(result.thread).id ?? '')
    if (!this.thread) throw new Error('Codex 未返回 thread ID')
    if (this.launch.nativeId && this.thread !== this.launch.nativeId) throw new Error('Codex 返回了不同的原生会话，已停止恢复，未发送新消息。')
    if (!this.launch.nativeId) this.totalTokens = tokens(0, 0, 0, 0)
    this.emit({ type: 'native', id: this.thread })
    if (this.launch.nativeId) {
      try {
        const saved = await readCodexRolloutUsage(record(result.thread).path, this.thread, this.cwd, this.launch.env)
        if (saved?.usage.tokens) { this.totalTokens = saved.usage.tokens; this.emit({ type: 'usage', usage: saved.usage }) }
      } catch { /* Optional local statistics must not prevent a native thread from resuming. */ }
    }
  }
  async capabilityInventory() {
    const safe = (value: unknown) => String(value ?? '').replace(/[\x00-\x1f\x7f]/g, '').slice(0, 200)
    const skillResult = await this.process.request('skills/list', { cwds: [this.launch.cwd], forceReload: true }, 'rpc', 15000)
    if (!Array.isArray(skillResult.data) || skillResult.data.some((entry: Frame) => entry.cwd === this.launch.cwd && Array.isArray(entry.errors) && entry.errors.length)) throw new Error('原生 Skill 清单不完整。')
    const skills = (Array.isArray(skillResult.data) ? skillResult.data : []).filter((entry: Frame) => entry.cwd === this.launch.cwd).flatMap((entry: Frame) => Array.isArray(entry.skills) ? entry.skills : []).slice(0, 1000).map((s: Frame) => ({ name: safe(s.name), path: String(s.path ?? '').slice(0,4096), enabled: s.enabled === true }))
    const servers: import('../../shared/capability-management').CapabilityRuntimeReport['servers'] = [], cursors = new Set<string>()
    let cursor: string | null = null
    do {
      const result = await this.process.request('mcpServerStatus/list', { threadId: this.thread, detail: 'full', limit: 100, cursor }, 'rpc', 20000)
      if (!Array.isArray(result.data)) throw new Error('原生 MCP 清单格式不兼容。')
      for (const s of result.data) servers.push({ name: safe(s.name), status: typeof s.runtimeStatus === 'string' ? safe(s.runtimeStatus) : safe(s.runtimeStatus?.state ?? 'unknown'), auth: safe(s.authStatus), tools: Object.keys(record(s.tools)).slice(0,200).map(safe) })
      cursor = typeof result.nextCursor === 'string' ? result.nextCursor : null
      if (cursor && cursors.has(cursor) || servers.length > 500 || cursors.size >= 5) throw new Error('原生分页超过限制。')
      if (cursor) cursors.add(cursor)
    } while (cursor)
    return { skills, servers }
  }
  override async models(): Promise<AgentModel[]> {
    const models: AgentModel[] = [], cursors = new Set<string>()
    let cursor: string | undefined
    do {
      const result = await this.process.request('model/list', { limit: 100, includeHidden: false, ...(cursor ? { cursor } : {}) })
      if (!Array.isArray(result.data)) throw new Error('Codex 模型目录格式不兼容。')
      models.push(...modelCatalog(result.data.filter((value: Frame) => !value.hidden).map((value: Frame) => ({ id: value.model, name: value.displayName }))))
      if (models.length > 500) throw new Error('Codex 模型目录超过 500 个模型。')
      if (result.nextCursor !== null && result.nextCursor !== undefined && typeof result.nextCursor !== 'string') throw new Error('Codex 模型分页位置无效。')
      cursor = result.nextCursor || undefined
      if (cursor && cursors.has(cursor)) throw new Error('Codex 模型目录返回重复分页位置。')
      if (cursor) cursors.add(cursor)
    } while (cursor)
    return modelCatalog(models)
  }
  prompt(text: string): Promise<void> {
    if (this.closing) return Promise.reject(new Error('Codex 会话正在关闭'))
    if (this.waiting) return Promise.reject(new Error('Codex 正在处理另一条消息'))
    this.expire(); this.requests.clear(); this.resolvedRequests.clear()
    this.turnBaseline = this.totalTokens
    this.texts.clear(); this.turn = ''; this.starting = true; this.stopping = false; this.interrupting = null
    this.buffered = []; this.bufferedBytes = 0
    const sequence = ++this.sequence
    return this.begin(() => {
      void this.process.request('turn/start', { threadId: this.thread, input: [{ type: 'text', text, text_elements: [] }] }).then(result => {
        if (sequence !== this.sequence || !this.waiting) return
        const id = record(result.turn).id
        if (typeof id !== 'string' || !id) throw new Error('Codex 未返回有效的轮次标识。')
        this.turn = id; this.starting = false
        this.emit({ type: 'turn', id })
        const buffered = this.buffered; this.buffered = []; this.bufferedBytes = 0
        if (this.stopping) void this.interruptTurn().catch(error => { if (sequence === this.sequence && this.waiting) { this.finish(error); this.dispose() } })
        for (const frame of buffered) { if (sequence !== this.sequence) break; this.frame(frame) }
      }).catch(error => { if (sequence === this.sequence && this.waiting) { this.finish(error instanceof Error ? error : new Error(String(error))); this.dispose() } })
    })
  }
  async stop(): Promise<void> { this.stopping = true; this.expire(); await this.interruptTurn() }
  private interruptTurn(): Promise<void> {
    if (!this.waiting || !this.turn) return Promise.resolve()
    this.interrupting ??= this.process.request('turn/interrupt', { threadId: this.thread, turnId: this.turn }, 'rpc', 5000).then(() => {})
    return this.interrupting
  }
  override expire(): void {
    for (const request of this.requests.values()) if (!request.resolved && !request.reply) {
      request.resolved = true
      try { this.process.send(request.cancel) } catch {}
    }
    super.expire()
  }
  override dispose(): void { this.closing = true; this.stopping = true; super.dispose() }
  protected override finish(error?: Error): void {
    this.starting = false; this.buffered = []; this.bufferedBytes = 0
    this.expire(); super.finish(error)
  }
  protected override item(item: DriverItem): void { super.item({ ...item, ...(this.turn ? { turnId: this.turn, nativeItemId: item.key } : {}) }) }
  private refused(frame: Frame): Frame {
    if (frame.method === 'mcpServer/elicitation/request') return { jsonrpc: '2.0', id: frame.id, result: { action: 'cancel', content: null, _meta: null } }
    return { jsonrpc: '2.0', id: frame.id, result: frame.method === 'item/tool/requestUserInput' ? { answers: {} } : frame.method === 'item/permissions/requestApproval' ? { permissions: {}, scope: 'turn' } : { decision: 'cancel' } }
  }
  protected frame(frame: Frame): void {
    const p = record(frame.params), method = String(frame.method ?? '')
    const supportedRequest = ['item/commandExecution/requestApproval', 'item/fileChange/requestApproval', 'item/tool/requestUserInput', 'item/permissions/requestApproval', 'mcpServer/elicitation/request'].includes(method)
    const notification = ['thread/tokenUsage/updated', 'turn/started', 'turn/completed', 'item/started', 'item/completed', 'item/agentMessage/delta', 'item/commandExecution/outputDelta', 'error', 'serverRequest/resolved'].includes(method)
    // A turn may publish events before its start response. Keep them bounded,
    // then accept only the thread/turn named by the actual response, never by
    // an unsolicited (or delayed previous-turn) notification.
    if (this.waiting && this.starting && p.threadId === this.thread && (notification || supportedRequest) && !(supportedRequest && this.stopping)) {
      this.bufferedBytes += Buffer.byteLength(JSON.stringify(frame))
      if (this.buffered.length >= 2000 || this.bufferedBytes > 8 * 1024 * 1024) throw new Error('Codex 启动期间的事件超过读取上限。')
      this.buffered.push(frame); return
    }
    if (method === 'serverRequest/resolved') {
      if (p.threadId !== this.thread || !this.waiting || !['string', 'number'].includes(typeof p.requestId)) return
      const key = JSON.stringify(p.requestId)
      if (this.resolvedRequests.size >= 2000) throw new Error('Codex 单轮审批通知超过上限。')
      this.resolvedRequests.add(key)
      const request = this.requests.get(key)
      if (request) { request.resolved = true; delete request.reply; this.withdraw(request.localId) }
      return
    }
    if (frame.id !== undefined && method) {
      if (!supportedRequest) { this.process.send({ jsonrpc: '2.0', id: frame.id, error: { code: -32601, message: `Kona 不支持 ${method}` } }); return }
      if (!this.waiting || this.stopping || p.threadId !== this.thread || !this.turn || p.turnId !== this.turn) { this.process.send(this.refused(frame)); return }
      if (!['string', 'number'].includes(typeof frame.id) || method !== 'mcpServer/elicitation/request' && (typeof p.itemId !== 'string' || !p.itemId)) throw new Error('Codex 请求缺少有效标识。')
      const key = JSON.stringify(frame.id), signature = JSON.stringify({ method, params: p }), previous = this.requests.get(key)
      if (this.resolvedRequests.has(key)) return
      if (previous) {
        if (previous.signature !== signature) throw new Error('Codex 重复请求 ID 对应的参数已改变，已停止运行。')
        if (previous.reply && !previous.resolved) this.process.send(previous.reply)
        return
      }
      if (this.requests.size >= 2000) throw new Error('Codex 单轮审批请求超过上限。')
      const entry: { localId: string; signature: string; reply?: Frame; cancel: Frame; resolved: boolean } = { localId: '', signature, cancel: this.refused(frame), resolved: false }
      this.requests.set(key, entry)
      const send = (result: Frame, retain = true) => {
        if (!this.waiting || this.stopping || entry.resolved || p.turnId !== this.turn) throw new Error('请求已过期或已取消。')
        const reply = { jsonrpc: '2.0', id: frame.id, result }
        this.process.send(reply)
        if (retain) entry.reply = reply
        else entry.resolved = true // Private answers are single-use and never cached for replay.
      }
      if (method === 'mcpServer/elicitation/request') {
        let form
        try {
          if (p.mode !== 'form' || typeof p.message !== 'string' || p.message.length > 10000) throw new Error('此 MCP 交互类型暂不支持，已取消；需要在原客户端处理。')
          form = parseMcpForm(p.serverName, p.requestedSchema)
        } catch (error) {
          send({ action: 'cancel', content: null, _meta: null })
          this.item({ key: `unsupported-form:${key}`, kind: 'notice', title: 'MCP 请求未提交', text: error instanceof Error ? error.message : '表单无法识别。', state: 'error' }); return
        }
        entry.localId = this.ask({ key: '', kind: 'question', title: `补充信息 · ${form.server}`, text: p.message, form, state: 'pending' }, answer => send(answer.allowed ? { action: 'accept', content: mcpFormAnswers(form, answer.formValues ?? {}), _meta: null } : { action: 'decline', content: null, _meta: null }))
      } else if (method === 'item/permissions/requestApproval') {
        let grant
        try { grant = codexExtraPermissions(p.permissions) }
        catch (error) {
          send({ permissions: {}, scope: 'turn' })
          this.item({ key: `unsupported-permissions:${key}`, kind: 'notice', title: '额外权限未授予', text: error instanceof Error ? error.message : '权限范围无法识别。', state: 'error' }); return
        }
        const details = [typeof p.reason === 'string' ? p.reason : '', typeof p.cwd === 'string' ? `工作目录：${JSON.stringify(p.cwd)}` : '', typeof p.environmentId === 'string' ? `运行环境：${JSON.stringify(p.environmentId)}` : ''].filter(Boolean).join('\n')
        entry.localId = this.ask({ key: '', kind: 'approval', title: '额外访问权限', text: details, approval: { duration: 'turn', permissions: grant.description }, state: 'pending' }, answer => send({ permissions: answer.allowed ? grant.permissions : {}, scope: 'turn' }))
      } else if (method !== 'item/tool/requestUserInput') {
        const details = [p.command, p.cwd ? `工作目录：${p.cwd}` : '', p.reason, p.grantRoot ? `请求目录：${p.grantRoot}` : '', p.additionalPermissions ? JSON.stringify(p.additionalPermissions, null, 2) : '', p.networkApprovalContext ? JSON.stringify(p.networkApprovalContext, null, 2) : ''].filter(value => typeof value === 'string' && value).join('\n')
        entry.localId = this.ask({ key: '', kind: 'approval', title: method.includes('commandExecution') ? '执行命令' : '修改文件', text: details || JSON.stringify(p, null, 2), state: 'pending' }, answer => {
          if (answer.allowed && Array.isArray(p.availableDecisions) && !p.availableDecisions.includes('accept')) throw new Error('Codex 未提供仅允许此次的选项，请拒绝或停止。')
          send({ decision: answer.allowed ? 'accept' : 'decline' })
        })
      } else {
        const questions = codexQuestions(p.questions), secret = questions.some(question => question.secret)
        entry.localId = this.ask({ key: '', kind: 'question', title: secret ? '需要私密输入' : '需要你补充', text: '', questions, state: 'pending' }, answer => send({ answers: codexQuestionAnswers(questions, answer.allowed, answer.answers) }, !secret))
      }
      return
    }
    if (!notification || !this.waiting || p.threadId !== this.thread || !this.turn) return
    const turnId = method.startsWith('turn/') ? record(p.turn).id : p.turnId
    if (turnId !== this.turn) return
    if (method === 'thread/tokenUsage/updated') {
      const usage = codexUsage(p.tokenUsage)
      this.emit({ type: 'usage', usage })
      if (usage.tokens) {
        this.totalTokens = usage.tokens
        const value = this.turnBaseline && tokenDifference(usage.tokens, this.turnBaseline)
        this.emit({ type: 'turn-usage', tokens: value, scope: 'all' })
      }
    }
    if (method === 'item/agentMessage/delta') {
      const key = String(p.itemId), text = (this.texts.get(key) ?? '') + String(p.delta ?? '')
      this.texts.set(key, text); this.item({ key, kind: 'assistant', title: '', text, state: 'running' })
    }
    if (method === 'item/commandExecution/outputDelta') {
      const key = String(p.itemId), previous = this.previousItem(key)
      const output = (previous?.tool?.output ?? '') + String(p.delta ?? '')
      this.item({ key, kind: 'tool', title: previous?.title ?? '执行命令', text: output, state: 'running', tool: { ...previous?.tool, id: key, phase: 'complete', output, status: 'running' } })
    }
    if (method === 'item/started' || method === 'item/completed') {
      const item = record(p.item), key = String(item.id), state = method === 'item/started' ? 'running' : 'done'
      if (item.type === 'agentMessage') this.item({ key, kind: 'assistant', title: '', text: String(item.text ?? this.texts.get(key) ?? ''), state })
      else if (['commandExecution', 'fileChange', 'mcpToolCall', 'dynamicToolCall'].includes(item.type)) {
        const previous = this.previousItem(key), tool = codexToolDetails(item, previous?.tool)
        if (method === 'item/completed' && (tool.status === 'running' || tool.status === undefined)) tool.status = 'done'
        this.item({ key, kind: 'tool', title: String(item.command ?? item.tool ?? previous?.title ?? (item.type === 'fileChange' ? '文件改动' : '工具调用')), text: tool.output ?? tool.input ?? '', state: toolItemState(tool, state), tool })
        this.evidence({ key, kind: item.type === 'commandExecution' ? 'command' : item.type === 'fileChange' ? 'file' : 'tool',
          tool: item.type === 'commandExecution' ? 'command' : item.type === 'fileChange' ? 'file_change' : String(item.tool ?? 'mcp'),
          state: ['failed', 'declined'].includes(item.status) ? 'failed' : state === 'done' ? 'completed' : 'running',
          exitCode: item.type === 'commandExecution' && Number.isSafeInteger(item.exitCode) ? item.exitCode : null,
          durationMs: typeof item.durationMs === 'number' ? item.durationMs : null,
          paths: item.type === 'fileChange' && Array.isArray(item.changes) ? evidencePaths(item.changes.map((file: Frame) => file.path), this.cwd) : [],
          nativeTurnId: this.turn, nativeItemId: key,
        })
      }
    }
    if (method === 'error' && !p.willRetry) this.finish(new Error(String(record(p.error).message ?? p.message ?? 'Codex 执行失败')))
    if (method === 'turn/completed') {
      const turn = record(p.turn)
      const success = turn.status === 'completed' || turn.status === 'interrupted' && this.stopping
      this.finish(success ? undefined : new Error(turn.status === 'failed' ? String(record(turn.error).message ?? 'Codex 执行失败') : turn.status === 'interrupted' ? 'Codex 中断了本次任务。' : 'Codex 返回了未知的结束状态，无法确认任务完成。'))
    }
  }
}
