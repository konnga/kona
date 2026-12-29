import { t } from '@kona/shared/i18n'
import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { Driver, type DriverEvent, type Launch } from './driver'
import { fileToolTarget } from './approval-target'
import { record, type Frame } from './json-process'
import { nodeExecPath } from '../node-exec'
import { ZcodeFrames } from './zcode-frames'
import { zcodeModels, zcodeModelSelection } from './model-catalog'
import { context, count, tokens } from '../session-usage'
import type { AgentModel } from '@kona/shared/agent-models'
import type { SessionUsageUpdate } from '@kona/shared/session-metrics'
import type { DesktopDiscoveryEnv } from './desktop-cli'

export function zcodeDesktopCliCandidates(options: DesktopDiscoveryEnv = {}): string[] {
  const platform = options.platform ?? process.platform
  const home = options.home ?? homedir()
  const env = options.env ?? process.env
  if (platform === 'darwin') {
    const suffix = 'Contents/Resources/glm/zcode.cjs'
    return [`/Applications/ZCode.app/${suffix}`, join(home, 'Applications', 'ZCode.app', suffix)]
  }
  if (platform === 'win32' && env.LOCALAPPDATA) {
    return [join(env.LOCALAPPDATA, 'Programs', 'ZCode', 'resources', 'glm', 'zcode.cjs')]
  }
  return []
}

export function zcodeBundledProviderConfig(command: string): string | null {
  try {
    const candidate = resolve(dirname(command), '../config/provider/zcode-builtin.json')
    return existsSync(candidate) ? candidate : null
  } catch {
    return null
  }
}

export function isZcodeDesktopCli(command: string): boolean {
  return zcodeBundledProviderConfig(command) !== null
}

function zcodePersonalProviderConfig(extraEnv: NodeJS.ProcessEnv): string {
  const baseDir = extraEnv.ZCODE_DATA_BASE_DIR?.trim()
    || process.env.ZCODE_DATA_BASE_DIR?.trim()
    || extraEnv.HOME?.trim()
    || homedir()
  return join(baseDir, '.zcode', 'v2', 'provider_config.json')
}

export function zcodeLaunchSpec(
  command: string,
  args: string[],
  extraEnv: NodeJS.ProcessEnv = {},
): { command: string; args: string[]; env: NodeJS.ProcessEnv } {
  const env: NodeJS.ProcessEnv = { ...extraEnv }
  const bundled = zcodeBundledProviderConfig(command)
  if (bundled && !env.ZCODE_BUILTIN_PROVIDER_CONFIG_FILE && !process.env.ZCODE_BUILTIN_PROVIDER_CONFIG_FILE) {
    env.ZCODE_BUILTIN_PROVIDER_CONFIG_FILE = bundled
  }
  if (
    (env.ZCODE_BUILTIN_PROVIDER_CONFIG_FILE || process.env.ZCODE_BUILTIN_PROVIDER_CONFIG_FILE)
    && !env.ZCODE_PERSONAL_PROVIDER_CONFIG_FILE
    && !process.env.ZCODE_PERSONAL_PROVIDER_CONFIG_FILE
  ) {
    env.ZCODE_PERSONAL_PROVIDER_CONFIG_FILE = zcodePersonalProviderConfig(env)
  }
  if (/\.(cjs|mjs|js)$/i.test(command)) {
    if (process.versions.electron) env.ELECTRON_RUN_AS_NODE = '1'
    return { command: nodeExecPath(), args: [command, ...args], env }
  }
  return { command, args, env }
}

interface ZcodeContextRule {
  regex: RegExp
  wildcard: boolean
  contextWindow: number
}
const builtinContextRulesCache = new Map<string, { mtimeMs: number; rules: ZcodeContextRule[] }>()

export function zcodeBuiltinContextWindow(command: string, modelId: string): number | null {
  const trimmed = modelId.trim()
  if (!trimmed) return null
  const configPath = zcodeBundledProviderConfig(command)
    ?? zcodeDesktopCliCandidates().map(zcodeBundledProviderConfig).find((candidate): candidate is string => Boolean(candidate))
    ?? null
  if (!configPath) return null
  try {
    const mtimeMs = statSync(configPath).mtimeMs
    let cached = builtinContextRulesCache.get(configPath)
    if (!cached || cached.mtimeMs !== mtimeMs) {
      const parsed = JSON.parse(readFileSync(configPath, 'utf8')) as {
        config?: { modelConfigRules?: { modelRules?: Array<{ modelMatch?: string; config?: { properties?: { contextWindow?: unknown } } }> } }
      }
      const rawRules = parsed?.config?.modelConfigRules?.modelRules
      const rules: ZcodeContextRule[] = []
      if (Array.isArray(rawRules)) {
        for (const entry of rawRules) {
          const match = typeof entry?.modelMatch === 'string' ? entry.modelMatch.trim() : ''
          const cw = entry?.config?.properties?.contextWindow
          if (!match || typeof cw !== 'number' || !Number.isSafeInteger(cw) || cw <= 0) continue
          try {
            rules.push({ regex: new RegExp(`^(?:${match})$`, 'i'), wildcard: match === '.*' || match === '.+', contextWindow: cw })
          } catch {}
        }
      }
      cached = { mtimeMs, rules }
      builtinContextRulesCache.set(configPath, cached)
    }
    let specific: number | null = null
    let fallback: number | null = null
    for (const rule of cached.rules) {
      if (!rule.regex.test(trimmed)) continue
      if (rule.wildcard) fallback = rule.contextWindow
      else specific = rule.contextWindow
    }
    return specific ?? fallback
  } catch {
    return null
  }
}

export function zcodeFrameUsage(raw: unknown): SessionUsageUpdate | null {
  const usage = record(raw)
  const cw = record(usage.contextWindow)
  const used = count(cw.usedTokens)
  const max = count(cw.maxTokens)
  const nextContext = used !== null && (used > 0 || (max !== null && max > 0))
    ? context(used, max, 'agent')
    : null
  const cum = record(usage.cumulative)
  const inp = count(cum.inputTokens)
  const out = count(cum.outputTokens)
  const cacheRead = count(cum.cacheReadTokens) ?? 0
  const cacheWrite = count(cum.cacheWriteTokens) ?? 0
  let nextTokens = null
  if (inp !== null && out !== null && (inp > 0 || out > 0)) {
    const disjoint = cacheRead + cacheWrite > inp
    nextTokens = tokens(inp, out, cacheRead, cacheWrite, disjoint)
  }
  if (!nextContext && !nextTokens) return null
  return {
    ...(nextTokens ? { tokens: nextTokens, scope: 'session' as const } : {}),
    ...(nextContext ? { context: nextContext } : {}),
  }
}

function formatZcodeFailure(rawMessage: unknown, modelSettings: unknown): string {
  const message = typeof rawMessage === 'string' && rawMessage.trim() ? rawMessage.trim() : ''
  const available = record(record(modelSettings).model).available
  if (message.includes('Select a model before continuing') && Array.isArray(available) && available.length === 0) {
    return t('ZCode 未返回可用模型。ZCode 桌面端内置 CLI 不会向外部协议暴露账号登录模型；请在「模型供应商」中为 ZCode 绑定 API Key，或在 ZCode 中配置 API Key 供应商。')
  }
  return message || t('ZCode 执行失败')
}

export class ZcodeDriver extends Driver {
  private sessionId = ''
  private connectionId = randomUUID()
  private frames = new ZcodeFrames()
  private sequence: number | null = null
  private config: Frame = {}
  private control: Frame = {}
  private rows = new Map<number, Frame>()
  private maxRow = 0
  private baseline = 0
  private turnRow: number | null = null
  private turnEnded: string | null = null
  private turnPhase: string | null = null
  private stopping = false
  private promptSequence = 0
  private sawRunning = false
  private snapshotReceived = false
  private startupError: Error | null = null
  private modelSettings: unknown

  constructor(private launch: Launch, emit: (event: DriverEvent) => void) {
    const spec = zcodeLaunchSpec(launch.command, ['app-server', '--stdio'], launch.env)
    super(spec.command, spec.args, launch.cwd, emit, spec.env)
  }
  private rpc(method: string, params: Frame, timeout?: number) { return this.process.request(method, params, 'zcode', timeout) }
  async ready(): Promise<void> {
    const workspace = { workspaceKey: this.launch.cwd, workspacePath: this.launch.cwd }
    let opened = await this.rpc(this.launch.nativeId ? 'session/resume' : 'session/create', {
      workspace, mcpServers: [], ...(this.launch.nativeId ? { sessionId: this.launch.nativeId } : { mode: 'build', persistence: this.launch.probe ? 'deferred' : 'immediate', titleGenerationEnabled: false }),
    })
    this.modelSettings = opened.settings
    this.sessionId = String(record(opened.session).sessionId ?? opened.sessionId ?? this.launch.nativeId ?? '')
    if (!this.sessionId) throw new Error(t('ZCode 未返回会话标识'))
    if (this.launch.nativeId && this.sessionId !== this.launch.nativeId) throw new Error(t('ZCode 返回了不同的原生会话，未发送新消息。'))
    if (this.launch.nativeId) {
      await this.rpc('session/setMode', { sessionId: this.sessionId, mode: 'build' })
    }
    if (this.launch.model) {
      opened = await this.applyModelSelection(this.launch.model, this.launch.effort)
    } else if (this.launch.nativeId) {
      opened = await this.rpc('session/read', { sessionId: this.sessionId })
      this.modelSettings = opened.settings
      if (this.launch.effort) await this.setThoughtLevel(this.launch.effort)
    } else if (this.launch.effort) {
      await this.setThoughtLevel(this.launch.effort)
    }
    const mode = record(record(opened.settings).mode).current ?? record(opened.session).mode
    if (mode !== 'build') throw new Error(t('ZCode 未进入逐项审批模式，已停止启动'))
    await this.rpc('v4/conversation/subscribe', { topic: `conversation/${this.sessionId}`, connectionId: this.connectionId, clientMode: 'desktop-continuous', workspace })
    const until = Date.now() + 10000
    while (!this.snapshotReceived) {
      if (this.startupError) throw this.startupError
      if (!this.process.alive) throw new Error(t('ZCode 在返回会话快照前退出'))
      if (Date.now() >= until) throw new Error(t('ZCode 会话快照超时'))
      await new Promise(resolve => setTimeout(resolve, 20))
    }
    if (this.config.mode !== 'build') throw new Error(t('ZCode 会话权限状态不匹配'))
    this.emit({ type: 'native', id: this.sessionId })
  }
  private async applyModelSelection(requestedModel: string, requestedEffort?: string | null): Promise<Frame> {
    const model = zcodeModelSelection(this.modelSettings, requestedModel, requestedEffort)
    await this.rpc('session/setModel', { sessionId: this.sessionId, model })
    const opened = await this.rpc('session/read', { sessionId: this.sessionId })
    this.modelSettings = opened.settings
    const confirmed = record(record(record(opened.settings).model).current)
    if (confirmed.providerId !== model.providerId || confirmed.modelId !== model.modelId || model.options?.reasoningLevel !== confirmed.options?.reasoningLevel) {
      throw new Error(t('ZCode 未确认模型与推理等级，已停止发送任务。'))
    }
    return opened
  }
  matchesModel(model: string): boolean {
    const current = record(record(record(this.modelSettings).model).current)
    return typeof current.providerId === 'string' && typeof current.modelId === 'string' && `${current.providerId}/${current.modelId}` === model
  }
  matchesEffort(effort: string): boolean {
    const current = record(record(record(this.modelSettings).model).current)
    const modelEffort = record(current.options).reasoningLevel
    const thoughtEffort = record(record(this.modelSettings).thoughtLevel).current
    return modelEffort === effort || thoughtEffort === effort
  }
  async setModel(model: string, effort?: string | null): Promise<void> {
    if (!this.sessionId) throw new Error(t('ZCode 会话尚未就绪'))
    await this.applyModelSelection(model, effort)
  }
  async setThoughtLevel(effort: string): Promise<void> {
    if (!this.sessionId) throw new Error(t('ZCode 会话尚未就绪'))
    const thought = record(record(this.modelSettings).thoughtLevel)
    const available = Array.isArray(thought.available) ? thought.available.map(record) : []
    if (available.length && !available.some(item => item.value === effort)) {
      throw new Error(t('ZCode 未提供该模型的有效默认推理等级，请在原客户端配置后重试。'))
    }
    await this.rpc('session/setThoughtLevel', { sessionId: this.sessionId, thoughtLevel: effort })
    const opened = await this.rpc('session/read', { sessionId: this.sessionId })
    this.modelSettings = opened.settings
  }
  override async models(): Promise<AgentModel[]> { return zcodeModels(this.modelSettings) }
  prompt(text: string): Promise<void> {
    if (this.waiting) return Promise.reject(new Error(t('ZCode 正在处理另一条消息')))
    this.baseline = this.maxRow; this.turnRow = null; this.turnEnded = null; this.turnPhase = null; this.sawRunning = false; this.stopping = false
    const sequence = ++this.promptSequence
    return this.begin(() => {
      void this.rpc('session/send', { sessionId: this.sessionId, content: text }).then(result => {
        if (sequence === this.promptSequence && result.accepted !== true) this.finish(new Error(t('ZCode 未接受消息')))
      }, error => { if (sequence === this.promptSequence) this.finish(error) })
    })
  }
  async stop(): Promise<void> { this.stopping = true; this.expire(); await this.rpc('session/stop', { sessionId: this.sessionId }, 5000) }
  protected override finish(error?: Error): void { this.expire(); super.finish(error) }
  protected frame(frame: Frame): void {
    try { this.receive(frame) } catch (error) { this.startupError = error instanceof Error ? error : new Error(String(error)); throw error }
  }
  private receive(frame: Frame): void {
    const params = record(frame.params)
    if (frame.id !== undefined && frame.method) {
      if (frame.method === 'session/requestRuntimePreferences') {
        this.process.send({ id: frame.id, result: { additionalDirectories: [], nativeSearchEnhancementsEnabled: false, toolSearchMode: 'off', memoryEnabled: false, askUserQuestionAutoResolutionEnabled: false } }); return
      }
      if (params.sessionId && this.sessionId && params.sessionId !== this.sessionId) {
        this.process.send({ id: frame.id, error: { code: -32602, message: 'Session mismatch' } }); return
      }
      if (frame.method === 'interaction/requestPermission') {
        if (!this.waiting || this.stopping || params.sessionId !== this.sessionId) { this.process.send({ id: frame.id, result: { decision: 'deny', reason: 'No active Kona turn' } }); return }
        const options = Array.isArray(params.options) ? params.options : []
        const allow = options.find((option: Frame) => option.kind === 'allow_once')
        this.ask({ key: '', kind: 'approval', title: String(params.toolName ?? t('工具调用')), text: JSON.stringify(params.input ?? {}, null, 2), state: 'pending', ...fileToolTarget(params.toolName, params.input, this.cwd) }, answer => {
          if (answer.allowed && (!allow?.response || record(allow.response).decision !== 'allow' || (record(allow.response).permissionUpdates?.length ?? 0) > 0)) throw new Error(t('ZCode 未提供仅允许此次的选项'))
          this.process.send({ id: frame.id, result: answer.allowed ? allow.response : { decision: 'deny', reason: t('用户拒绝了此次操作。') } })
        }); return
      }
      if (frame.method === 'interaction/requestUserInput') {
        if (!this.waiting || this.stopping || params.sessionId !== this.sessionId) { this.process.send({ id: frame.id, result: { action: 'cancel' } }); return }
        const plan = record(params.schema).interaction === 'plan_approval' || params.toolName === 'ExitPlanMode'
        const questions = (Array.isArray(params.questions) ? params.questions : []).map((q: Frame) => ({ id: String(q.question), text: String(q.question), options: Array.isArray(q.options) ? q.options.map((o: Frame) => String(o.label)) : [] }))
        if (!plan && !questions.length) { this.process.send({ id: frame.id, result: { action: 'cancel' } }); return }
        this.ask({ key: '', kind: plan ? 'approval' : 'question', title: plan ? t('确认计划') : t('需要你补充'), text: plan ? String(record(params.input).plan ?? params.prompt ?? '') : '', state: 'pending', ...(plan ? {} : { questions }) }, answer => this.process.send({ id: frame.id, result: answer.allowed ? { action: 'accept', content: plan ? { answer: 'approve' } : { answers: answer.answers ?? {} } } : { action: 'cancel' } })); return
      }
      this.process.send({ id: frame.id, error: { code: -32601, message: t('Kona 不支持 {0}', { 0: String(frame.method) }) } }); return
    }
    if (frame.method !== 'v4/conversation/frame' || params.topic !== `conversation/${this.sessionId}`) return
    const whole = this.frames.take(params)
    if (!whole) return
    if (whole.topic !== params.topic || !Number.isSafeInteger(whole.toSeq) || !Number.isSafeInteger(whole.fromSeq)) throw new Error(t('ZCode 会话帧结构无效'))
    const payload = record(whole.payload)
    if (payload.kind === 'snapshot') {
      const snapshot = record(payload.snapshot)
      if (snapshot.sessionId !== this.sessionId) throw new Error(t('ZCode 快照会话不匹配'))
      this.config = record(snapshot.config); this.control = record(snapshot.control)
      this.sequence = whole.toSeq; this.snapshotReceived = true
      const usage = zcodeFrameUsage(snapshot.usage)
      if (usage) this.emit({ type: 'usage', usage })
      const rows = record(snapshot.rows).window
      if (Array.isArray(rows)) rows.forEach(row => this.row(record(row)))
    } else if (payload.kind === 'deltas') {
      if (this.sequence === null || whole.fromSeq !== this.sequence) {
        if (this.sequence !== null && whole.toSeq <= this.sequence) return
        throw new Error(t('ZCode 会话事件不连续，请停止并重新连接'))
      }
      this.sequence = whole.toSeq
      if (!Array.isArray(payload.deltas)) throw new Error(t('ZCode 增量消息无效'))
      for (const raw of payload.deltas) {
        const delta = record(raw)
        if (delta.op === 'state.updated') {
          const patch = record(delta.patch)
          if (patch.config) this.config = { ...this.config, ...record(patch.config) }
          if (patch.control) {
            const control = record(patch.control)
            this.control = { ...this.control, ...control }
            if (this.waiting && typeof control.phase === 'string') this.turnPhase = control.phase
          }
          if (patch.usage) {
            const usage = zcodeFrameUsage(patch.usage)
            if (usage) this.emit({ type: 'usage', usage })
          }
        } else if (delta.op === 'row.appended' || delta.op === 'row.upserted') this.row(record(delta.row))
        else if (delta.op === 'row.delta') {
          const row = this.rows.get(delta.rowId)
          if (!row || typeof delta.append !== 'string') throw new Error(t('ZCode 文本增量缺少原始记录'))
          this.row({ ...row, text: String(row.text ?? '') + delta.append })
        }
      }
    }
    if (!this.waiting) return
    if (this.control.phase === 'running') this.sawRunning = true
    if (this.sawRunning && ['completedSuccess', 'completedInterrupted', 'error'].includes(this.turnPhase ?? '')) {
      const failed = this.turnEnded === 'failed' || this.turnPhase === 'error'
      const interrupted = this.turnEnded === 'completedInterrupted' || this.turnPhase === 'completedInterrupted'
      this.finish(failed ? new Error(formatZcodeFailure(record(this.control.lastError).message, this.modelSettings)) : interrupted && !this.stopping ? new Error(t('ZCode 中断了本次任务。')) : undefined)
    }
  }
  private row(row: Frame): void {
    if (!Number.isSafeInteger(row.rowId) || row.rowId < 0) throw new Error(t('ZCode 行标识无效'))
    this.maxRow = Math.max(this.maxRow, row.rowId); this.rows.set(row.rowId, row)
    if (!this.waiting || row.rowId <= this.baseline) return
    if (row.kind === 'turnHeader') {
      if (!['running', 'completedSuccess', 'failed', 'completedInterrupted'].includes(row.state)) throw new Error(t('ZCode 返回了未知的轮次状态，无法确认任务完成。'))
      if (this.turnRow === null) this.turnRow = row.rowId
      if (row.rowId === this.turnRow) { if (row.state === 'running') this.sawRunning = true; else if (['completedSuccess', 'failed', 'completedInterrupted'].includes(row.state)) this.turnEnded = row.state }
    } else if (row.kind === 'assistantText' || row.kind === 'reasoning') this.item({ key: `row:${row.rowId}`, kind: row.kind === 'assistantText' ? 'assistant' : 'thinking', title: '', text: String(row.text ?? ''), state: row.state === 'streaming' ? 'running' : ['failed', 'interrupted'].includes(row.state) ? 'error' : 'done' })
    else if (row.kind === 'toolCall') this.item({ key: `tool:${row.toolCallId ?? row.rowId}`, kind: 'tool', title: String(row.toolName ?? t('工具')), text: String(record(row.output).text ?? record(row.error).message ?? row.inputText ?? JSON.stringify(row.input ?? {}, null, 2)), state: row.status === 'success' ? 'done' : ['error', 'cancelled'].includes(row.status) ? 'error' : 'running', tool: { id: String(row.toolCallId ?? row.rowId), phase: 'complete', ...(row.inputText !== undefined || row.input !== undefined ? { input: String(row.inputText ?? JSON.stringify(row.input, null, 2)) } : {}), ...(row.output !== undefined || row.error !== undefined ? { output: String(record(row.output).text ?? record(row.error).message ?? JSON.stringify(row.output ?? row.error, null, 2)) } : {}), status: row.status === 'success' ? 'done' : row.status === 'cancelled' ? 'cancelled' : row.status === 'error' ? 'error' : 'running' } })
  }
}
