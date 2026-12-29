import { t } from '@kona/shared/i18n'
import { codexHistoryItem } from './codex-presentation'
import { readCodexRolloutUsage } from './codex-rollout-usage'
import { codexUsage, count, tokenDifference, tokens } from '../session-usage'
import { Driver, type DriverEvent, type DriverItem, type Launch } from './driver'
import type { PromptImage } from '../attachments'
import { record, type AgentConnection, type Frame } from './json-process'
import { codexModels, modelCatalog } from './model-catalog'
import type { SessionTokens } from '@kona/shared/session-metrics'
import type { AgentModel, CodexModelSelection } from '@kona/shared/agent-models'
import { codexExtraPermissions } from './codex-permissions'
import { parseMcpForm, mcpFormAnswers } from './mcp-form'
import { codexQuestions, codexQuestionAnswers } from './codex-questions'
import { evidencePaths } from './evidence'
import { codexToolDetails, toolItemState } from './tool-presentation'
import { randomUUID } from 'node:crypto'
import type { PermissionAnswer } from '@kona/shared/protocol'
import { applyCodexQuestionReplies, codexQuestionReplyText } from './codex-async-questions'
import { codexGoal, readCodexGoal } from './codex-goal'
import type { CodexThreadState } from '@kona/shared/native-history'
import { activeCodexTurn, codexControlThread, initializeCodex } from './codex-control'
import { CodexResumeBlocked, resumeCodexThread } from './codex-resume'

export class CodexDriver extends Driver {
  private thread = ''
  private threadMetadata?: CodexThreadState
  private goalRevision = 0
  get threadState(): CodexThreadState | undefined { return this.threadMetadata }
  private totalTokens: SessionTokens | null = null
  private turnBaseline: SessionTokens | null = null
  private turn = ''
  private texts = new Map<string, string>()
  private sequence = 0
  private starting = false
  private stopping = false
  private closing = false
  private buffered: { frame: Frame; at: number }[] = []
  private bufferedBytes = 0
  private interrupting: Promise<void> | null = null
  private requests = new Map<string, { localId: string; signature: string; reply?: Frame; cancel: Frame; resolved: boolean }>()
  private resolvedRequests = new Set<string>()
  private asyncQuestions = new Map<string, { requestId: string; item: DriverItem; turnId: string; sending: boolean }>()
  private replyEchoes = new Map<string, string>()
  private attached = false
  private readonly shared: boolean
  constructor(private launch: Launch, emit: (event: DriverEvent) => void, connection?: AgentConnection, options?: { externalControl?: boolean }) {
    const mcpArgs = launch.mcpServer && !launch.probe
      ? ['-c', `mcp_servers.kona_orchestration=${JSON.stringify({ command: launch.mcpServer.command, args: launch.mcpServer.args, env: launch.mcpServer.env })}`]
      : []
    const memArgs = launch.isolateNativeMemory && !launch.probe
      ? ['-c', 'features.memories=false', '-c', 'memories.generate_memories=false', '-c', 'memories.use_memories=false']
      : []
    super(launch.command, [...mcpArgs, ...memArgs, 'app-server'], launch.cwd, emit, launch.env, connection)
    this.shared = options?.externalControl ?? !!connection
  }
  async ready(): Promise<void> {
    await initializeCodex(this.process)
    const { nativeId, cwd, model, probe, executionMode } = this.launch
    const sandbox = executionMode === 'plan'
      ? 'read-only'
      : executionMode === 'full-access'
        ? 'danger-full-access'
        : 'workspace-write'
    const approvalPolicy = executionMode === 'full-access' ? 'never' : 'untrusted'
    const params = { cwd, approvalPolicy, sandbox, ...(model ? { model } : {}) }
    const result = nativeId
      ? await this.resume(nativeId, params)
      : await this.process.request('thread/start', { ...params, ...(probe ? { ephemeral: true } : {}) })
    await this.bindThread(result)
  }
  private resume(threadId: string, overrides: Frame = {}): Promise<Frame> {
    return resumeCodexThread(threadId,
      () => this.process.request('thread/resume', { threadId, excludeTurns: true, ...overrides }),
      () => this.closing || this.stopping || !this.process.alive)
  }
  async resumeSharedThread(): Promise<boolean> {
    const id = this.launch.nativeId
    if (!id) return false
    try { await initializeCodex(this.process) } catch { return false }
    const existing = await codexControlThread(this.process, id, this.cwd).catch(() => null)
    if (!existing) return false
    const status = record(existing?.status).type
    if (status === 'active') throw new CodexResumeBlocked('active')
    if (status !== 'idle') return false
    const result = await this.resume(id)
    const thread = record(result.thread)
    if (thread.id !== id || thread.cwd !== existing.cwd || record(thread.status).type !== 'idle') throw new Error(t('Codex 会话的执行状态已变化，请刷新后再试。'))
    await this.bindThread(result)
    return true
  }
  private async bindThread(result: Frame): Promise<void> {
    this.thread = String(record(result.thread).id ?? '')
    if (!this.thread) throw new Error(t('Codex 未返回 thread ID'))
    if (this.launch.nativeId && this.thread !== this.launch.nativeId) throw new Error(t('Codex 返回了不同的原生会话，已停止恢复，未发送新消息。'))
    if (!this.launch.nativeId) this.totalTokens = tokens(0, 0, 0, 0)
    const model = result.model ?? record(result.thread).model
    const effort = result.reasoningEffort ?? record(result.thread).reasoningEffort
    this.threadMetadata = { id: this.thread, model: typeof model === 'string' ? model : null,
      reasoningEffort: typeof effort === 'string' ? effort : null, ...(this.launch.nativeId ? {} : { goal: null }) }
    this.emit({ type: 'native', id: this.thread })
    if (this.launch.nativeId) {
      const revision = this.goalRevision
      void readCodexGoal(this.process, this.thread).then(goal => {
        if (this.closing || !this.threadMetadata || revision !== this.goalRevision || goal === undefined) return
        this.threadMetadata = { ...this.threadMetadata, goal }
        this.emit({ type: 'codex-thread-updated' })
      })
      try {
        const saved = await readCodexRolloutUsage(record(result.thread).path, this.thread, this.cwd, this.launch.env)
        if (saved?.usage.tokens) { this.totalTokens = saved.usage.tokens; this.emit({ type: 'usage', usage: saved.usage }) }
      } catch { /* Optional local statistics must not prevent a native thread from resuming. */ }
    }
  }
  async capabilityInventory() {
    const safe = (value: unknown) => String(value ?? '').replace(/[\x00-\x1f\x7f]/g, '').slice(0, 200)
    const skillResult = await this.process.request('skills/list', { cwds: [this.launch.cwd], forceReload: true }, 'rpc', 15000)
    if (!Array.isArray(skillResult.data) || skillResult.data.some((entry: Frame) => entry.cwd === this.launch.cwd && Array.isArray(entry.errors) && entry.errors.length)) throw new Error(t('原生 Skill 清单不完整。'))
    const skills = (Array.isArray(skillResult.data) ? skillResult.data : []).filter((entry: Frame) => entry.cwd === this.launch.cwd).flatMap((entry: Frame) => Array.isArray(entry.skills) ? entry.skills : []).slice(0, 1000).map((s: Frame) => ({ name: safe(s.name), path: String(s.path ?? '').slice(0,4096), enabled: s.enabled === true }))
    const servers: import('@kona/shared/capability-management').CapabilityRuntimeReport['servers'] = [], cursors = new Set<string>()
    let cursor: string | null = null
    do {
      const result = await this.process.request('mcpServerStatus/list', { threadId: this.thread, detail: 'full', limit: 100, cursor }, 'rpc', 20000)
      if (!Array.isArray(result.data)) throw new Error(t('原生 MCP 清单格式不兼容。'))
      for (const s of result.data) servers.push({ name: safe(s.name), status: typeof s.runtimeStatus === 'string' ? safe(s.runtimeStatus) : safe(s.runtimeStatus?.state ?? 'unknown'), auth: safe(s.authStatus), tools: Object.keys(record(s.tools)).slice(0,200).map(safe) })
      cursor = typeof result.nextCursor === 'string' ? result.nextCursor : null
      if (cursor && cursors.has(cursor) || servers.length > 500 || cursors.size >= 5) throw new Error(t('原生分页超过限制。'))
      if (cursor) cursors.add(cursor)
    } while (cursor)
    return { skills, servers }
  }
  override async models(): Promise<AgentModel[]> {
    const models: AgentModel[] = [], cursors = new Set<string>()
    let cursor: string | undefined
    do {
      const result = await this.process.request('model/list', { limit: 100, includeHidden: false, ...(cursor ? { cursor } : {}) })
      if (!Array.isArray(result.data)) throw new Error(t('Codex 模型目录格式不兼容。'))
      models.push(...codexModels(result.data, this.threadMetadata?.model ?? undefined))
      if (models.length > 500) throw new Error(t('Codex 模型目录超过 500 个模型。'))
      if (result.nextCursor !== null && result.nextCursor !== undefined && typeof result.nextCursor !== 'string') throw new Error(t('Codex 模型分页位置无效。'))
      cursor = result.nextCursor || undefined
      if (cursor && cursors.has(cursor)) throw new Error(t('Codex 模型目录返回重复分页位置。'))
      if (cursor) cursors.add(cursor)
    } while (cursor)
    return modelCatalog(models)
  }
  async attachTurn(turnId: string): Promise<{ done: Promise<void> }> {
    this.attached = true
    await initializeCodex(this.process)
    const threadId = this.launch.nativeId
    const current = threadId ? await activeCodexTurn(this.process, threadId, this.cwd) : null
    if (!threadId || current?.id !== turnId) throw new Error(t('原轮次已结束或无法连接原 App Server。'))
    this.thread = threadId
    this.turn = turnId
    this.starting = true
    const done = this.begin(() => {})
    void done.catch(() => {})
    const result = await this.process.request('thread/resume', { threadId, excludeTurns: true, initialTurnsPage: { limit: 1, sortDirection: 'desc', itemsView: 'full' } })
    const thread = record(result.thread), page = record(result.initialTurnsPage)
    const turn = record(Array.isArray(page.data) ? page.data[0] : null)
    if (thread.id !== threadId || thread.cwd !== current.cwd || record(thread.status).type !== 'active' || turn.id !== turnId || turn.status !== 'inProgress' || !this.waiting) {
      throw new Error(t('Codex 当前轮次已变化，请刷新后再试。'))
    }
    this.starting = false
    const completed = new Set<string>()
    for (const raw of Array.isArray(turn.items) ? turn.items : []) {
      const item = record(raw)
      if (typeof item.id !== 'string' || !item.id) continue
      if (item.type === 'agentMessage' && typeof item.text === 'string') this.texts.set(item.id, item.text)
      const active = item.status === 'inProgress'
      if (!active) completed.add(item.id)
      this.frame({ method: active ? 'item/started' : 'item/completed', params: { threadId, turnId, item } })
    }
    const buffered = this.buffered
    this.buffered = []; this.bufferedBytes = 0
    for (const { frame, at } of buffered) {
      const params = record(frame.params)
      if ((String(frame.method).endsWith('Delta') || String(frame.method).endsWith('/delta')) && completed.has(params.itemId)) continue
      if (frame.method === 'item/started' && completed.has(record(params.item).id)) continue
      this.frame(frame, at)
    }
    if (!this.waiting) throw new Error(t('Codex 当前轮次已结束。'))
    return { done }
  }

  override async steer(text: string): Promise<void> {
    if (!this.waiting || !this.thread || !this.turn || this.stopping) {
      throw new Error(t('当前没有可插话的 Codex 活跃轮次。'))
    }
    await this.process.request('turn/steer', {
      threadId: this.thread,
      expectedTurnId: this.turn,
      input: [{ type: 'text', text, text_elements: [] }],
    })
  }

  prompt(text: string, selection?: CodexModelSelection, images?: readonly PromptImage[]): Promise<void> {
    if (this.attached) return Promise.reject(new Error(t('此连接只接手已运行的 Codex 轮次。')))
    if (this.closing) return Promise.reject(new Error(t('Codex 会话正在关闭')))
    if (this.waiting) return Promise.reject(new Error(t('Codex 正在处理另一条消息')))
    this.expire(); this.requests.clear(); this.resolvedRequests.clear()
    this.replyEchoes.clear()
    this.turnBaseline = this.totalTokens
    this.texts.clear(); this.turn = ''; this.starting = true; this.stopping = false; this.interrupting = null
    this.buffered = []; this.bufferedBytes = 0
    const sequence = ++this.sequence
    const input: Frame[] = [
      { type: 'text', text, text_elements: [] },
      ...(images ?? []).map(image => ({ type: 'localImage', path: image.path })),
    ]
    return this.begin(() => {
      const submit = async () => {
        if (this.shared) {
          const existing = await codexControlThread(this.process, this.thread, this.cwd)
          if (record(existing?.status).type === 'active') throw new CodexResumeBlocked('active')
          if (record(existing?.status).type !== 'idle') throw new Error(t('原 Codex 会话已关闭，或共享连接已断开。'))
        }
        if (this.stopping || this.closing) throw new Error(t('已停止发送。'))
        return this.process.request('turn/start', {
          threadId: this.thread, input,
          ...(selection ? { model: selection.model, effort: selection.effort } : {}),
        })
      }
      void submit().then(result => {
        if (sequence !== this.sequence || !this.waiting) return
        const id = record(result.turn).id
        if (typeof id !== 'string' || !id) throw new Error(t('Codex 未返回有效的轮次标识。'))
        this.turn = id; this.starting = false
        this.emit({ type: 'turn', id })
        const buffered = this.buffered; this.buffered = []; this.bufferedBytes = 0
        if (this.stopping) void this.interruptTurn().catch(error => { if (sequence === this.sequence && this.waiting) { this.finish(error); this.dispose() } })
        for (const { frame, at } of buffered) { if (sequence !== this.sequence) break; this.frame(frame, at) }
      }).catch(error => { if (sequence === this.sequence && this.waiting) { this.finish(error instanceof Error ? error : new Error(String(error))); this.dispose() } })
    })
  }
  async stop(): Promise<void> {
    this.stopping = true
    if (!this.attached) this.expire()
    try { await this.interruptTurn() }
    catch (error) {
      if (this.attached) { this.stopping = false; this.interrupting = null }
      throw error
    }
  }
  override answer(input: PermissionAnswer): void | Promise<void> {
    const entry = [...this.asyncQuestions.values()].find(value => value.requestId === input.requestId)
    if (!entry) return super.answer(input)
    if (!this.waiting || this.stopping || entry.turnId !== this.turn || entry.sending || entry.item.questionSet?.resolution !== 'pending') throw new Error(t('请求已过期或正在提交。'))
    const questions = entry.item.questionSet.questions
    if (Object.keys(input.answers ?? {}).some(id => !questions.some(q => q.id === id))) throw new Error(t('回答包含未请求的问题。'))
    const replies = questions.map(q => ({ questionId: q.id, question: q.title, answer: input.answers?.[q.id] ?? '' }))
    if (input.allowed && (replies.some(r => typeof r.answer !== 'string' || !r.answer.trim() || r.answer.length > 20000)
      || replies.reduce((sum, r) => sum + r.answer.length, 0) > 100000)) throw new Error(t('请填写每个问题的回答，且不要超过长度限制。'))
    if (!input.allowed) {
      entry.item = { ...entry.item, state: 'denied', questionSet: { ...entry.item.questionSet, resolution: 'skipped' } }
      this.item(entry.item); return
    }
    entry.sending = true
    entry.item = { ...entry.item, questionSet: { ...entry.item.questionSet, resolution: 'sending' } }
    this.item(entry.item)
    const clientId = randomUUID(), text = codexQuestionReplyText(replies)
    this.replyEchoes.set(clientId, clientId)
    return this.process.request('turn/steer', { threadId: this.thread, expectedTurnId: entry.turnId, clientUserMessageId: clientId,
      input: [{ type: 'text', text, text_elements: [] }] }, 'rpc', 15000).then(result => {
      if (this.asyncQuestions.get(entry.item.key) !== entry) return
      if (result.turnId !== entry.turnId) throw new Error(t('回答送达的轮次尚未确认。'))
      entry.item = { ...entry.item, state: 'approved', questionSet: { ...entry.item.questionSet!, resolution: 'answered',
        questions: questions.map((q, index) => ({ ...q, answer: replies[index]!.answer })) } }
      this.item(entry.item)
      if (!this.previousItem(clientId)) this.item({ key: clientId, nativeType: 'userMessage', kind: 'user', title: '', text, questionReplies: replies, state: 'done' })
    }).catch(error => {
      if (this.asyncQuestions.get(entry.item.key) !== entry) return
      // Only a structured RPC error proves rejection. A lost acknowledgement is not permission to resend.
      const rejected = error instanceof Error && /^\{"code":/.test(error.message)
      entry.item = { ...entry.item, state: rejected ? 'pending' : 'error', questionSet: { ...entry.item.questionSet!,
        resolution: rejected ? 'pending' : 'delivery-unknown', error: rejected ? t('Codex 未接受此次回答，可重试或在后续消息中补充。') : undefined } }
      this.item(entry.item)
      throw error
    }).finally(() => { entry.sending = false })
  }
  private interruptTurn(): Promise<void> {
    if (!this.waiting || !this.turn) return Promise.resolve()
    this.interrupting ??= this.process.request('turn/interrupt', { threadId: this.thread, turnId: this.turn }, 'rpc', 5000).then(() => {})
    return this.interrupting
  }
  override expire(): void {
    for (const entry of this.asyncQuestions.values()) if (['pending', 'sending'].includes(entry.item.questionSet!.resolution)) {
      this.item({ ...entry.item, state: 'expired', questionSet: { ...entry.item.questionSet!, resolution: entry.sending ? 'delivery-unknown' : 'expired' } })
    }
    this.asyncQuestions.clear()
    for (const request of this.requests.values()) if (!request.resolved && !request.reply) {
      request.resolved = true
      if (!this.shared) { try { this.process.send(request.cancel) } catch {} }
    }
    super.expire()
  }
  override dispose(): void { this.closing = true; this.stopping = true; super.dispose() }
  protected override finish(error?: Error): void {
    this.starting = false; this.buffered = []; this.bufferedBytes = 0
    this.expire(); super.finish(error)
  }
  protected override item(item: DriverItem): void { super.item({ ...item, ...(this.turn ? { turnId: this.turn, nativeItemId: item.nativeItemId ?? item.key } : {}) }) }
  private refused(frame: Frame): Frame {
    if (frame.method === 'mcpServer/elicitation/request') return { jsonrpc: '2.0', id: frame.id, result: { action: 'cancel', content: null, _meta: null } }
    return { jsonrpc: '2.0', id: frame.id, result: frame.method === 'item/tool/requestUserInput' ? { answers: {} } : frame.method === 'item/permissions/requestApproval' ? { permissions: {}, scope: 'turn' } : { decision: 'cancel' } }
  }
  protected frame(frame: Frame, at = Date.now()): void {
    const p = record(frame.params), method = String(frame.method ?? '')
    if (frame.id === undefined && this.threadMetadata && p.threadId === this.thread &&
      (method === 'thread/goal/updated' || method === 'thread/goal/cleared')) {
      const goal = method === 'thread/goal/cleared' ? null : codexGoal(p.goal, this.thread)
      if (goal !== undefined) {
        this.goalRevision++
        this.threadMetadata = { ...this.threadMetadata, goal }
        this.emit({ type: 'codex-thread-updated' })
      }
      return
    }
    const supportedRequest = ['item/commandExecution/requestApproval', 'item/fileChange/requestApproval', 'item/tool/requestUserInput', 'item/permissions/requestApproval', 'mcpServer/elicitation/request'].includes(method)
    const notification = ['thread/tokenUsage/updated', 'turn/started', 'turn/completed', 'item/started', 'item/completed', 'item/agentMessage/delta', 'item/commandExecution/outputDelta', 'item/reasoning/summaryTextDelta', 'item/reasoning/textDelta', 'item/plan/delta', 'turn/plan/updated', 'error', 'serverRequest/resolved'].includes(method)
    // A turn may publish events before its start response. Keep them bounded,
    // then accept only the thread/turn named by the actual response, never by
    // an unsolicited (or delayed previous-turn) notification.
    if (this.waiting && this.starting && p.threadId === this.thread && (notification || supportedRequest) && !(supportedRequest && this.stopping)) {
      this.bufferedBytes += Buffer.byteLength(JSON.stringify(frame))
      if (this.buffered.length >= 2000 || this.bufferedBytes > 8 * 1024 * 1024) throw new Error(t('Codex 启动期间的事件超过读取上限。'))
      this.buffered.push({ frame, at }); return
    }
    if (method === 'serverRequest/resolved') {
      if (p.threadId !== this.thread || !this.waiting || !['string', 'number'].includes(typeof p.requestId)) return
      const key = JSON.stringify(p.requestId)
      if (this.resolvedRequests.size >= 2000) throw new Error(t('Codex 单轮审批通知超过上限。'))
      this.resolvedRequests.add(key)
      const request = this.requests.get(key)
      if (request) { request.resolved = true; delete request.reply; this.withdraw(request.localId) }
      return
    }
    if (frame.id !== undefined && method) {
      if (!supportedRequest) { if (!this.shared) this.process.send({ jsonrpc: '2.0', id: frame.id, error: { code: -32601, message: t('Kona 不支持 {0}', { 0: method }) } }); return }
      if (!this.waiting || this.stopping || p.threadId !== this.thread || !this.turn || p.turnId !== this.turn) { if (!this.shared) this.process.send(this.refused(frame)); return }
      if (!['string', 'number'].includes(typeof frame.id) || method !== 'mcpServer/elicitation/request' && (typeof p.itemId !== 'string' || !p.itemId)) throw new Error(t('Codex 请求缺少有效标识。'))
      this.resetDecode()
      const key = JSON.stringify(frame.id), signature = JSON.stringify({ method, params: p }), previous = this.requests.get(key)
      if (this.resolvedRequests.has(key)) return
      if (previous) {
        if (previous.signature !== signature) throw new Error(t('Codex 重复请求 ID 对应的参数已改变，已停止运行。'))
        if (!this.shared && previous.reply && !previous.resolved) this.process.send(previous.reply)
        return
      }
      if (this.requests.size >= 2000) throw new Error(t('Codex 单轮审批请求超过上限。'))
      const entry: { localId: string; signature: string; reply?: Frame; cancel: Frame; resolved: boolean } = { localId: '', signature, cancel: this.refused(frame), resolved: false }
      this.requests.set(key, entry)
      const send = (result: Frame, retain = true) => {
        if (!this.waiting || this.stopping || entry.resolved || p.turnId !== this.turn) throw new Error(t('请求已过期或已取消。'))
        const reply = { jsonrpc: '2.0', id: frame.id, result }
        this.process.send(reply)
        if (retain) entry.reply = reply
        else entry.resolved = true // Private answers are single-use and never cached for replay.
      }
      if (method === 'mcpServer/elicitation/request') {
        let form
        try {
          if (p.mode !== 'form' || typeof p.message !== 'string' || p.message.length > 10000) throw new Error(t('此 MCP 交互类型暂不支持，已取消；需要在原客户端处理。'))
          form = parseMcpForm(p.serverName, p.requestedSchema)
        } catch (error) {
          if (this.shared) return
          send({ action: 'cancel', content: null, _meta: null })
          this.item({ key: `unsupported-form:${key}`, kind: 'notice', title: t('MCP 请求未提交'), text: error instanceof Error ? error.message : t('表单无法识别。'), state: 'error' }); return
        }
        entry.localId = this.ask({ key: '', kind: 'question', title: t('补充信息 · {0}', { 0: form.server }), text: p.message, form, state: 'pending' }, answer => send(answer.allowed ? { action: 'accept', content: mcpFormAnswers(form, answer.formValues ?? {}), _meta: null } : { action: 'decline', content: null, _meta: null }))
      } else if (method === 'item/permissions/requestApproval') {
        let grant
        try { grant = codexExtraPermissions(p.permissions) }
        catch (error) {
          if (this.shared) return
          send({ permissions: {}, scope: 'turn' })
          this.item({ key: `unsupported-permissions:${key}`, kind: 'notice', title: t('额外权限未授予'), text: error instanceof Error ? error.message : t('权限范围无法识别。'), state: 'error' }); return
        }
        const details = [typeof p.reason === 'string' ? p.reason : '', typeof p.cwd === 'string' ? t('工作目录：{0}', { 0: JSON.stringify(p.cwd) }) : '', typeof p.environmentId === 'string' ? t('运行环境：{0}', { 0: JSON.stringify(p.environmentId) }) : ''].filter(Boolean).join('\n')
        entry.localId = this.ask({ key: '', kind: 'approval', title: t('额外访问权限'), text: details, approval: { duration: 'turn', permissions: grant.description }, state: 'pending' }, answer => send({ permissions: answer.allowed ? grant.permissions : {}, scope: 'turn' }))
      } else if (method !== 'item/tool/requestUserInput') {
        const details = [p.command, p.cwd ? t('工作目录：{0}', { 0: p.cwd }) : '', p.reason, p.grantRoot ? t('请求目录：{0}', { 0: p.grantRoot }) : '', p.additionalPermissions ? JSON.stringify(p.additionalPermissions, null, 2) : '', p.networkApprovalContext ? JSON.stringify(p.networkApprovalContext, null, 2) : ''].filter(value => typeof value === 'string' && value).join('\n')
        entry.localId = this.ask({ key: '', kind: 'approval', title: method.includes('commandExecution') ? t('执行命令') : t('修改文件'), text: details || JSON.stringify(p, null, 2), state: 'pending' }, answer => {
          if (answer.allowed && Array.isArray(p.availableDecisions) && !p.availableDecisions.includes('accept')) throw new Error(t('Codex 未提供仅允许此次的选项，请拒绝或停止。'))
          send({ decision: answer.allowed ? 'accept' : 'decline' })
        })
      } else {
        const questions = codexQuestions(p.questions), secret = questions.some(question => question.secret)
        entry.localId = this.ask({ key: '', kind: 'question', title: secret ? t('需要私密输入') : t('需要你补充'), text: '', questions, state: 'pending' }, answer => send({ answers: codexQuestionAnswers(questions, answer.allowed, answer.answers) }, !secret))
      }
      return
    }
    if (!notification || !this.waiting || p.threadId !== this.thread || !this.turn) return
    const turnId = ['turn/started', 'turn/completed'].includes(method) ? record(p.turn).id : p.turnId
    if (turnId !== this.turn) return
    if (method === 'item/agentMessage/delta' || method === 'item/plan/delta') this.startDecode(p.delta, at)
    // Never span a tool or approval if a usage frame arrives late or goes missing.
    if (method === 'item/started' && !['agentMessage', 'reasoning', 'plan'].includes(p.item?.type)) this.resetDecode()
    if (method === 'thread/tokenUsage/updated') {
      const usage = codexUsage(p.tokenUsage)
      const delta = usage.tokens && this.totalTokens && tokenDifference(usage.tokens, this.totalTokens)
      const last = record(p.tokenUsage?.last)
      // Reasoning summaries can't time hidden tokens. Pair only visible output with its stream.
      const reasoning = count(last.reasoningOutputTokens ?? 0)
      this.finishDecode(delta && delta.output === last.outputTokens && reasoning !== null ? delta.output - reasoning : undefined, at)
      this.emit({ type: 'usage', usage })
      if (usage.tokens) {
        this.totalTokens = usage.tokens
        const value = this.turnBaseline && tokenDifference(usage.tokens, this.turnBaseline)
        this.emit({ type: 'turn-usage', tokens: value, scope: 'all' })
      }
    }
    if (method === 'item/agentMessage/delta') {
      const key = String(p.itemId), text = (this.texts.get(key) ?? '') + String(p.delta ?? '')
      if (this.asyncQuestions.has(key)) return
      this.texts.set(key, text); this.item({ ...this.previousItem(key), key, kind: 'assistant', title: '', text, state: 'running' })
    }
    if (method === 'item/commandExecution/outputDelta') {
      const key = String(p.itemId), previous = this.previousItem(key)
      const output = (previous?.tool?.output ?? '') + String(p.delta ?? '')
      this.item({ key, kind: 'tool', title: previous?.title ?? t('执行命令'), text: output, state: 'running', tool: { ...previous?.tool, id: key, phase: 'complete', output, status: 'running' } })
    }
    if (method === 'item/started' || method === 'item/completed') {
      const item = record(p.item), key = item.type === 'userMessage' && typeof item.clientId === 'string' && this.replyEchoes.has(item.clientId)
        ? this.replyEchoes.get(item.clientId)! : String(item.id), state = method === 'item/started' ? 'running' : 'done'
      const projected = codexHistoryItem(this.thread!, this.turn, item, Date.now())
      const { id: _id, sessionId: _session, runId: _run, createdAt: _created, ...fields } = projected
      if (this.shared && projected.questionReplies && item.type === 'userMessage' && state === 'done') {
        for (const entry of this.asyncQuestions.values()) {
          const updated = applyCodexQuestionReplies(entry.item, projected.questionReplies)
          if (updated.questionSet?.resolution !== 'answered') continue
          entry.item = { ...updated, state: 'approved' }
          this.item(entry.item)
        }
      }
      if (item.type === 'agentMessage') {
        if (fields.questionSet && state === 'done') {
          const previous = this.asyncQuestions.get(key)
          if (previous) {
            if (JSON.stringify(previous.item.questionSet!.questions.map(({ answer: _answer, ...q }) => q)) !== JSON.stringify(fields.questionSet.questions)) throw new Error(t('Codex 的同一问题内容发生变化，已停止运行。'))
          } else {
            if (this.asyncQuestions.size >= 100) throw new Error(t('本轮异步问题超过上限。'))
            const requestId = randomUUID()
            const question: DriverItem = { ...fields, key, kind: 'question', state: 'pending', requestId, nonBlocking: true,
              questionSet: { ...fields.questionSet, resolution: 'pending' } }
            this.asyncQuestions.set(key, { requestId, item: question, turnId: this.turn, sending: false }); this.item(question)
          }
        } else this.item({ ...fields, key, text: String(item.text ?? this.texts.get(key) ?? ''), state })
      } else if (projected.kind === 'tool') {
        const previous = this.previousItem(key)
        const tool = ['commandExecution', 'fileChange', 'mcpToolCall', 'dynamicToolCall'].includes(item.type)
          ? codexToolDetails(item, previous?.tool) : projected.tool!
        if (method === 'item/completed' && (tool.status === 'running' || tool.status === undefined)) tool.status = 'done'
        this.item({ ...fields, key, state: toolItemState(tool, state), tool, text: tool.output ?? projected.text })
        this.evidence({ key, kind: item.type === 'commandExecution' ? 'command' : item.type === 'fileChange' ? 'file' : 'tool',
          tool: item.type === 'commandExecution' ? 'command' : item.type === 'fileChange' ? 'file_change' : String(item.tool ?? item.type),
          state: ['failed', 'declined'].includes(item.status) ? 'failed' : state === 'done' ? 'completed' : 'running',
          exitCode: item.type === 'commandExecution' && Number.isSafeInteger(item.exitCode) ? item.exitCode : null,
          durationMs: typeof item.durationMs === 'number' ? item.durationMs : null,
          paths: item.type === 'fileChange' && Array.isArray(item.changes) ? evidencePaths(item.changes.map((file: Frame) => file.path), this.cwd) : [],
          nativeTurnId: this.turn, nativeItemId: key,
        })
      } else this.item({ ...fields, key, text: fields.text || this.previousItem(key)?.text || '', state })
    }
    if (method === 'item/reasoning/summaryTextDelta' || method === 'item/reasoning/textDelta' || method === 'item/plan/delta') {
      const key = String(p.itemId), previous = this.previousItem(key)
      const text = (previous?.text ?? '') + String(p.delta ?? '')
      this.item({ ...previous, key, kind: method === 'item/plan/delta' ? 'notice' : 'thinking', title: method === 'item/plan/delta' ? t('计划') : t('思考过程'), text, state: 'running',
        ...(method === 'item/plan/delta' ? { details: { type: 'plan' as const } } : {}) })
    }
    if (method === 'turn/plan/updated') {
      this.item({ key: 'turn-plan', kind: 'notice', title: t('计划'), text: String(p.explanation ?? ''), state: 'running', details: { type: 'plan',
        steps: (Array.isArray(p.plan) ? p.plan : []).map((entry: Frame) => ({ text: String(entry.step ?? ''), status: String(entry.status ?? '') })) } })
    }
    if (method === 'error') {
      this.resetDecode()
      if (!p.willRetry) this.finish(new Error(String(record(p.error).message ?? p.message ?? t('Codex 执行失败'))))
    }
    if (method === 'turn/completed') {
      const turn = record(p.turn)
      const plan = this.previousItem('turn-plan')
      if (plan) this.item({ ...plan, state: turn.status === 'completed' ? 'done' : 'error' })
      const success = turn.status === 'completed' || turn.status === 'interrupted' && this.stopping
      this.finish(success ? undefined : new Error(turn.status === 'failed' ? String(record(turn.error).message ?? t('Codex 执行失败')) : turn.status === 'interrupted' ? t('Codex 中断了本次任务。') : t('Codex 返回了未知的结束状态，无法确认任务完成。')))
    }
  }
}
