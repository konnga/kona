import { t } from '../shared/i18n'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import type { AgentId, CreateSession, Session } from '../shared/protocol'
import {
  DEFAULT_APPROVAL_POLICY,
  DEFAULT_PLATFORM_SETTINGS,
  evaluateApprovalPolicy,
  type AgentBenchmarkRow,
  type ApprovalPolicy,
  type AuditEntry,
  type AuditKind,
  type AutoReviewConfig,
  type BudgetSettings,
  type BudgetStatus,
  type CompareRun,
  type ContextBundle,
  type CreateCompareInput,
  type GlobalSearchHit,
  type IntegrateSubtaskResult,
  type PlatformSettings,
  type ProjectRuleFile,
  type ProjectRuleTarget,
  type ProjectWorktreeConfig,
  type PromptSnippet,
  type ScheduledJob,
  type VerificationGate,
  type VerificationGateRun,
  type WebhookSettings,
  type WorktreeCleanupResult,
  type WorktreeRecord,
} from '../shared/platform-governance'
import { git } from './git-command'
import { changes } from './workspace'
import { parseWorktreeInclude, prepareWorktreeEnvironment, type WorktreeSetupOutcome } from './worktree-setup'
import type { Store } from './store'

const SETTINGS_KEY = 'platform.governance.v1'
const AUDIT_KEY = 'platform.audit.v1'
const COMPARES_KEY = 'platform.compares.v1'
const GATE_RUNS_KEY = 'platform.gate-runs.v1'

const RULE_TARGETS: readonly ProjectRuleTarget[] = [
  'AGENTS.md',
  'CLAUDE.md',
  '.cursorrules',
  '.codex/instructions.md',
]

export interface PlatformManagerHooks {
  createSession(input: CreateSession): Promise<Session>
  send(id: string, text: string): Promise<void>
  archive(id: string, archived: boolean): void
  isSessionBusy(id: string): boolean
  hasActiveTerminal(cwd: string): boolean
  dailyAndMonthlySpend(): Promise<{ dailyUsd: number; monthlyUsd: number }>
  agentSpend30d(): Promise<Record<string, number>>
  dispatchAutoReview(parentSessionId: string, reviewerAgentId: AgentId, title: string, goal: string): Promise<void>
  isWorkerOrReviewSession(sessionId: string): boolean
  attachedProjectsMarkdown(sessionId: string): string
  notifyChanged(sessionId?: string): void
}

function sanitizeStringList(input: unknown, fallback: string[], max = 60): string[] {
  if (!Array.isArray(input)) return [...fallback]
  const out: string[] = []
  for (const item of input) {
    if (typeof item !== 'string') continue
    const trimmed = item.trim().slice(0, 240)
    if (trimmed && !out.includes(trimmed)) out.push(trimmed)
    if (out.length >= max) break
  }
  return out
}

function sanitizeApprovalPolicy(raw: unknown): ApprovalPolicy {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return structuredClone(DEFAULT_APPROVAL_POLICY)
  const record = raw as Record<string, unknown>
  const mode = record.mode === 'balanced' || record.mode === 'readonly' ? record.mode : 'strict'
  const perProject: ApprovalPolicy['perProject'] = {}
  if (record.perProject && typeof record.perProject === 'object' && !Array.isArray(record.perProject)) {
    for (const [projectId, value] of Object.entries(record.perProject as Record<string, unknown>)) {
      if (!value || typeof value !== 'object' || Array.isArray(value)) continue
      const entry = value as Record<string, unknown>
      const projectMode = entry.mode === 'strict' || entry.mode === 'balanced' || entry.mode === 'readonly' ? entry.mode : undefined
      const trustedCommands = Array.isArray(entry.trustedCommands) ? sanitizeStringList(entry.trustedCommands, [], 30) : undefined
      perProject[projectId] = { ...(projectMode ? { mode: projectMode } : {}), ...(trustedCommands ? { trustedCommands } : {}) }
    }
  }
  return {
    mode,
    trustedCommands: sanitizeStringList(record.trustedCommands, DEFAULT_APPROVAL_POLICY.trustedCommands),
    blockedPatterns: sanitizeStringList(record.blockedPatterns, DEFAULT_APPROVAL_POLICY.blockedPatterns),
    perProject,
  }
}

function sanitizeGates(raw: unknown): VerificationGate[] {
  if (!Array.isArray(raw)) return []
  const result: VerificationGate[] = []
  const seen = new Set<string>()
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const r = item as Record<string, unknown>
    const id = typeof r.id === 'string' && r.id.trim() ? r.id.trim().slice(0, 64) : randomUUID()
    const projectId = typeof r.projectId === 'string' ? r.projectId.trim() : ''
    const name = typeof r.name === 'string' ? r.name.trim().slice(0, 80) : ''
    const command = typeof r.command === 'string' ? r.command.trim().slice(0, 1000) : ''
    if (!projectId || !name || !command || seen.has(id)) continue
    seen.add(id)
    result.push({
      id,
      projectId,
      name,
      command,
      autoRunOnComplete: Boolean(r.autoRunOnComplete),
      maxAutoFixRounds: typeof r.maxAutoFixRounds === 'number' && Number.isFinite(r.maxAutoFixRounds)
        ? Math.min(3, Math.max(0, Math.round(r.maxAutoFixRounds)))
        : 0,
    })
    if (result.length >= 60) break
  }
  return result
}

function sanitizeSnippets(raw: unknown): PromptSnippet[] {
  if (!Array.isArray(raw)) return structuredClone(DEFAULT_PLATFORM_SETTINGS.promptSnippets)
  const result: PromptSnippet[] = []
  const seen = new Set<string>()
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const r = item as Record<string, unknown>
    const id = typeof r.id === 'string' && r.id.trim() ? r.id.trim().slice(0, 64) : randomUUID()
    const name = typeof r.name === 'string' ? r.name.trim().slice(0, 80) : ''
    const content = typeof r.content === 'string' ? r.content.trim().slice(0, 8000) : ''
    if (!name || !content || seen.has(id)) continue
    seen.add(id)
    result.push({ id, name, content, tags: sanitizeStringList(r.tags, [], 8) })
    if (result.length >= 60) break
  }
  return result
}

function sanitizeBudget(raw: unknown): BudgetSettings {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ...DEFAULT_PLATFORM_SETTINGS.budget }
  const r = raw as Record<string, unknown>
  const numOrNull = (val: unknown) => typeof val === 'number' && Number.isFinite(val) && val > 0 ? Math.min(100000, Math.round(val * 100) / 100) : null
  return {
    dailyLimitUsd: numOrNull(r.dailyLimitUsd),
    monthlyLimitUsd: numOrNull(r.monthlyLimitUsd),
    sessionLimitUsd: numOrNull(r.sessionLimitUsd),
    pauseQueueOnExceed: Boolean(r.pauseQueueOnExceed),
  }
}

function sanitizeWebhook(raw: unknown): WebhookSettings {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ...DEFAULT_PLATFORM_SETTINGS.webhook }
  const r = raw as Record<string, unknown>
  const url = typeof r.url === 'string' ? r.url.trim().slice(0, 2000) : ''
  return {
    enabled: Boolean(r.enabled) && /^https?:\/\//i.test(url),
    url,
    notifyOnComplete: r.notifyOnComplete !== false,
    notifyOnAwaiting: r.notifyOnAwaiting !== false,
    notifyOnError: r.notifyOnError !== false,
  }
}

function sanitizeJobs(raw: unknown): ScheduledJob[] {
  if (!Array.isArray(raw)) return []
  const result: ScheduledJob[] = []
  const seen = new Set<string>()
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const r = item as Record<string, unknown>
    const id = typeof r.id === 'string' && r.id.trim() ? r.id.trim().slice(0, 64) : randomUUID()
    const name = typeof r.name === 'string' ? r.name.trim().slice(0, 100) : ''
    const projectId = typeof r.projectId === 'string' ? r.projectId.trim() : ''
    const agentId = typeof r.agentId === 'string' ? r.agentId.trim() as AgentId : 'codex'
    const prompt = typeof r.prompt === 'string' ? r.prompt.trim().slice(0, 8000) : ''
    if (!name || !projectId || !prompt || seen.has(id)) continue
    seen.add(id)
    const intervalMinutes = typeof r.intervalMinutes === 'number' && Number.isFinite(r.intervalMinutes)
      ? Math.min(10080, Math.max(5, Math.round(r.intervalMinutes)))
      : 60
    const enabled = Boolean(r.enabled)
    const lastRunAt = typeof r.lastRunAt === 'number' && Number.isFinite(r.lastRunAt) ? r.lastRunAt : null
    const nextRunAt = enabled
      ? (typeof r.nextRunAt === 'number' && Number.isFinite(r.nextRunAt) ? r.nextRunAt : (lastRunAt ?? Date.now()) + intervalMinutes * 60_000)
      : null
    result.push({
      id,
      name,
      projectId,
      agentId,
      model: typeof r.model === 'string' ? r.model.trim().slice(0, 240) : '',
      prompt,
      isolated: r.isolated !== false,
      intervalMinutes,
      enabled,
      lastRunAt,
      lastSessionId: typeof r.lastSessionId === 'string' ? r.lastSessionId : null,
      lastStatus: r.lastStatus === 'running' || r.lastStatus === 'completed' || r.lastStatus === 'failed' ? r.lastStatus : 'idle',
      nextRunAt,
    })
    if (result.length >= 40) break
  }
  return result
}

function sanitizeWorktreeConfigs(raw: unknown): Record<string, ProjectWorktreeConfig> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const out: Record<string, ProjectWorktreeConfig> = {}
  for (const [projectId, val] of Object.entries(raw as Record<string, unknown>)) {
    if (!val || typeof val !== 'object' || Array.isArray(val)) continue
    const r = val as Record<string, unknown>
    out[projectId] = {
      includePatterns: parseWorktreeInclude(Array.isArray(r.includePatterns) ? r.includePatterns.map(String).join('\n') : ''),
      setupCommand: typeof r.setupCommand === 'string' ? r.setupCommand.trim().slice(0, 1000) : '',
      setupEnabled: Boolean(r.setupEnabled),
    }
  }
  return out
}

function sanitizeAutoReview(raw: unknown): AutoReviewConfig {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ...DEFAULT_PLATFORM_SETTINGS.autoReview }
  const r = raw as Record<string, unknown>
  const reviewerAgentId = typeof r.reviewerAgentId === 'string' ? r.reviewerAgentId.trim() as AgentId | '' : ''
  return {
    enabled: Boolean(r.enabled) && Boolean(reviewerAgentId),
    reviewerAgentId,
    onlyWhenGatesPass: r.onlyWhenGatesPass !== false,
  }
}

function sanitizeProxy(raw: unknown): PlatformSettings['proxy'] {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ...DEFAULT_PLATFORM_SETTINGS.proxy }
  const r = raw as Record<string, unknown>
  const url = typeof r.url === 'string' ? r.url.trim().slice(0, 500) : ''
  const noProxy = typeof r.noProxy === 'string' ? r.noProxy.trim().slice(0, 500) : DEFAULT_PLATFORM_SETTINGS.proxy.noProxy
  return {
    mode: r.mode === 'custom' && /^(?:https?|socks5h?):\/\//i.test(url) ? 'custom' : 'system',
    url,
    noProxy,
  }
}

function sanitizeBranchPrefix(raw: unknown): string {
  if (typeof raw !== 'string') return 'kona'
  const clean = raw.trim().replace(/[^a-zA-Z0-9._/-]/g, '').replace(/^\/+|\/+$/g, '').replace(/\.\./g, '')
  return clean ? clean.slice(0, 40) : 'kona'
}

function sanitizeSettings(raw: unknown): PlatformSettings {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return structuredClone(DEFAULT_PLATFORM_SETTINGS)
  const record = raw as Record<string, unknown>
  const autoArchiveDays = typeof record.autoArchiveDays === 'number' && Number.isFinite(record.autoArchiveDays) && record.autoArchiveDays >= 1
    ? Math.min(365, Math.round(record.autoArchiveDays))
    : null
  const disabledAgents = Array.isArray(record.disabledAgents)
    ? [...new Set(record.disabledAgents.filter((v): v is AgentId => typeof v === 'string' && v.trim().length > 0))]
    : []
  const terminalShell = typeof record.terminalShell === 'string' ? record.terminalShell.trim().slice(0, 240) : ''
  return {
    approvalPolicy: sanitizeApprovalPolicy(record.approvalPolicy),
    verificationGates: sanitizeGates(record.verificationGates),
    promptSnippets: sanitizeSnippets(record.promptSnippets),
    budget: sanitizeBudget(record.budget),
    webhook: sanitizeWebhook(record.webhook),
    scheduledJobs: sanitizeJobs(record.scheduledJobs),
    worktreeConfigs: sanitizeWorktreeConfigs(record.worktreeConfigs),
    autoReview: sanitizeAutoReview(record.autoReview),
    autoInjectOrchestrationMcp: Boolean(record.autoInjectOrchestrationMcp),
    autoFailoverProfile: Boolean(record.autoFailoverProfile),
    proxy: sanitizeProxy(record.proxy),
    autoArchiveDays,
    disabledAgents,
    isolateNativeMemory: Boolean(record.isolateNativeMemory),
    terminalShell,
    worktreeBranchPrefix: sanitizeBranchPrefix(record.worktreeBranchPrefix),
  }
}

async function runShellCommand(cwd: string, command: string, timeoutMs = 60000): Promise<{ exitCode: number | null; output: string; durationMs: number }> {
  const started = Date.now()
  return new Promise(resolvePromise => {
    const shell = process.platform === 'win32' ? 'cmd.exe' : '/bin/sh'
    const args = process.platform === 'win32' ? ['/c', command] : ['-lc', command]
    const child = spawn(shell, args, {
      cwd,
      env: { ...process.env, CI: 'true' },
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: process.platform !== 'win32',
      windowsHide: true,
    })
    let output = ''
    let timedOut = false
    const append = (chunk: Buffer) => {
      output = (output + chunk.toString()).slice(-16000)
    }
    child.stdout.on('data', append)
    child.stderr.on('data', append)
    const timer = setTimeout(() => {
      timedOut = true
      try {
        if (process.platform !== 'win32' && child.pid) process.kill(-child.pid, 'SIGTERM')
        else child.kill('SIGTERM')
      } catch {}
    }, timeoutMs)
    child.on('error', err => {
      clearTimeout(timer)
      resolvePromise({ exitCode: -1, output: err.message, durationMs: Date.now() - started })
    })
    child.on('close', code => {
      clearTimeout(timer)
      const text = timedOut ? t('{0}\n[超时已终止（{1}s）]', { 0: output, 1: Math.round(timeoutMs / 1000) }) : output
      resolvePromise({ exitCode: timedOut ? -1 : code, output: text.trim(), durationMs: Date.now() - started })
    })
  })
}

function parseWorktreePorcelain(raw: string): { path: string; commit: string; branch: string; prunable: boolean }[] {
  const entries: { path: string; commit: string; branch: string; prunable: boolean }[] = []
  let current: { path: string; commit: string; branch: string; prunable: boolean } | null = null
  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim()) {
      if (current) { entries.push(current); current = null }
      continue
    }
    if (line.startsWith('worktree ')) {
      if (current) entries.push(current)
      current = { path: line.slice(9).trim(), commit: '', branch: '', prunable: false }
    } else if (current && line.startsWith('HEAD ')) {
      current.commit = line.slice(5).trim()
    } else if (current && line.startsWith('branch ')) {
      current.branch = line.slice(7).trim().replace(/^refs\/heads\//, '')
    } else if (current && line.startsWith('prunable')) {
      current.prunable = true
    }
  }
  if (current) entries.push(current)
  return entries
}

export class PlatformGovernanceService {
  private settingsCache: PlatformSettings
  private auditCache: AuditEntry[]
  private comparesCache: CompareRun[]
  private gateRunsCache: Record<string, VerificationGateRun[]>
  private autoFixCounts = new Map<string, number>()
  private schedulerTimer: NodeJS.Timeout | undefined
  private closed = false

  constructor(
    private readonly store: Store,
    private readonly hooks: PlatformManagerHooks,
  ) {
    this.settingsCache = this.loadSettings()
    this.auditCache = this.loadJson<AuditEntry[]>(AUDIT_KEY, [])
    this.comparesCache = this.loadJson<CompareRun[]>(COMPARES_KEY, [])
    this.gateRunsCache = this.loadJson<Record<string, VerificationGateRun[]>>(GATE_RUNS_KEY, {})

    if (process.env.KONA_TEST_MODE !== '1') {
      this.schedulerTimer = setInterval(() => {
        void this.tickScheduler()
      }, 60_000)
      this.schedulerTimer.unref()
    }
  }

  private loadJson<T>(key: string, fallback: T): T {
    try {
      const raw = this.store.setting(key)
      return raw ? JSON.parse(raw) as T : fallback
    } catch {
      return fallback
    }
  }

  private loadSettings(): PlatformSettings {
    try {
      const raw = this.store.setting(SETTINGS_KEY)
      return raw ? sanitizeSettings(JSON.parse(raw)) : structuredClone(DEFAULT_PLATFORM_SETTINGS)
    } catch {
      return structuredClone(DEFAULT_PLATFORM_SETTINGS)
    }
  }

  getSettings(): PlatformSettings {
    return structuredClone(this.settingsCache)
  }

  saveSettings(input: unknown): PlatformSettings {
    const next = sanitizeSettings(input)
    this.settingsCache = next
    this.store.setSetting(SETTINGS_KEY, JSON.stringify(next))
    this.hooks.notifyChanged()
    return structuredClone(next)
  }

  recordAudit(entry: Omit<AuditEntry, 'id' | 'timestamp'>): AuditEntry {
    const full: AuditEntry = {
      id: randomUUID(),
      timestamp: Date.now(),
      ...entry,
    }
    this.auditCache.unshift(full)
    if (this.auditCache.length > 500) this.auditCache.length = 500
    try {
      this.store.setSetting(AUDIT_KEY, JSON.stringify(this.auditCache))
    } catch {
      // Ignore storage persistence errors for audit ring buffer
    }
    return full
  }

  listAudit(limit = 120, kind?: AuditKind, sessionId?: string): AuditEntry[] {
    const bounded = Math.min(500, Math.max(1, limit))
    return this.auditCache
      .filter(entry => (!kind || entry.kind === kind) && (!sessionId || entry.sessionId === sessionId))
      .slice(0, bounded)
  }

  shouldAutoApprove(session: Session, title: string, target: string): boolean {
    const decision = evaluateApprovalPolicy(this.settingsCache.approvalPolicy, session.projectId, title, target)
    return decision === 'auto-allow'
  }

  getGateRuns(sessionId: string): VerificationGateRun[] {
    this.store.session(sessionId)
    return [...(this.gateRunsCache[sessionId] ?? [])]
  }

  async runGates(sessionId: string, onlyAuto = false): Promise<VerificationGateRun[]> {
    const session = this.store.session(sessionId)
    const gates = this.settingsCache.verificationGates.filter(
      gate => gate.projectId === session.projectId && (!onlyAuto || gate.autoRunOnComplete),
    )
    if (!gates.length) return []
    const runs: VerificationGateRun[] = []
    for (const gate of gates) {
      const exec = await runShellCommand(session.cwd, gate.command, 60_000)
      const passed = exec.exitCode === 0
      const record: VerificationGateRun = {
        gateId: gate.id,
        name: gate.name,
        command: gate.command,
        exitCode: exec.exitCode,
        passed,
        output: exec.output,
        durationMs: exec.durationMs,
        ranAt: Date.now(),
      }
      runs.push(record)
      this.recordAudit({
        sessionId: session.id,
        sessionTitle: session.title,
        projectId: session.projectId,
        agentId: session.agentId,
        kind: 'gate',
        action: t('质量门禁：{0}', { 0: gate.name }),
        target: gate.command,
        outcome: passed ? 'passed' : 'failed',
        detail: passed ? t('通过（{0}ms）', { 0: exec.durationMs }) : t('退出码 {0}：{1}', { 0: exec.exitCode, 1: exec.output.slice(0, 240) }),
      })
    }
    this.gateRunsCache[sessionId] = runs
    const keys = Object.keys(this.gateRunsCache)
    if (keys.length > 80) delete this.gateRunsCache[keys[0]!]
    this.store.setSetting(GATE_RUNS_KEY, JSON.stringify(this.gateRunsCache))
    this.hooks.notifyChanged(sessionId)

    // Bounded automatic feedback on failed auto-run gate if configured
    if (onlyAuto && !this.closed && !this.hooks.isSessionBusy(sessionId)) {
      const failed = runs.find(r => !r.passed)
      const gate = failed ? gates.find(g => g.id === failed.gateId) : undefined
      if (failed && gate && gate.maxAutoFixRounds > 0) {
        const count = this.autoFixCounts.get(sessionId) ?? 0
        if (count < gate.maxAutoFixRounds) {
          this.autoFixCounts.set(sessionId, count + 1)
          const feedback = t('自动质量门禁「{0}」（`{1}`）未通过（退出码 {2}，第 {3}/{4} 轮自动修复）：\n\n```\n{5}\n```\n\n请根据上述输出修复问题。', { 0: failed.name, 1: failed.command, 2: failed.exitCode, 3: count + 1, 4: gate.maxAutoFixRounds, 5: failed.output.slice(0, 4000) })
          void this.hooks.send(sessionId, feedback).catch(() => {})
        }
      } else if (runs.every(r => r.passed)) {
        this.autoFixCounts.delete(sessionId)
      }
    }
    return runs
  }

  async listWorktrees(): Promise<WorktreeRecord[]> {
    const projects = this.store.projects()
    const sessions = this.store.sessions()
    const sessionsByCwd = new Map<string, Session>()
    for (const s of sessions) {
      const normalized = resolve(s.cwd)
      if (!sessionsByCwd.has(normalized) || (!s.archived && sessionsByCwd.get(normalized)?.archived)) {
        sessionsByCwd.set(normalized, s)
      }
    }
    const records: WorktreeRecord[] = []
    for (const project of projects) {
      let raw: string
      try {
        raw = (await git(project.path, ['worktree', 'list', '--porcelain'], undefined, 8000)).toString('utf8')
      } catch {
        continue
      }
      const parsed = parseWorktreePorcelain(raw)
      const mainPath = resolve(project.path)
      for (const entry of parsed) {
        const entryPath = resolve(entry.path)
        const isMain = entryPath === mainPath
        const matched = sessionsByCwd.get(entryPath) ?? null
        let dirtyCount = 0
        if (!entry.prunable) {
          try {
            const status = (await git(entryPath, ['status', '--porcelain'], undefined, 6000)).toString('utf8').trim()
            dirtyCount = status ? status.split(/\r?\n/).filter(Boolean).length : 0
          } catch {
            dirtyCount = 0
          }
        }
        records.push({
          path: entryPath,
          branch: entry.branch || '(detached)',
          commit: entry.commit.slice(0, 8),
          projectId: project.id,
          projectName: project.name,
          sessionId: matched?.id ?? null,
          sessionTitle: matched?.title ?? null,
          sessionArchived: matched?.archived ?? false,
          sessionState: matched?.state ?? null,
          dirty: dirtyCount > 0,
          dirtyCount,
          isMain,
          prunable: entry.prunable,
        })
      }
    }
    return records
  }

  async pruneWorktree(projectId: string, targetPath: string, deleteBranch: boolean): Promise<WorktreeCleanupResult> {
    const project = this.store.project(projectId)
    const normalized = resolve(targetPath)
    if (normalized === resolve(project.path)) {
      throw new Error(t('不能删除项目主工作目录。'))
    }
    const all = await this.listWorktrees()
    const entry = all.find(item => item.projectId === projectId && resolve(item.path) === normalized)
    if (!entry) throw new Error(t('未找到对应的 Worktree。'))
    if (entry.sessionId && this.hooks.isSessionBusy(entry.sessionId)) {
      throw new Error(t('该 Worktree 关联的会话仍在运行，请先停止。'))
    }
    if (this.hooks.hasActiveTerminal(normalized)) {
      throw new Error(t('该 Worktree 仍有活动终端，请先关闭终端。'))
    }
    if (entry.dirty) {
      throw new Error(t('该 Worktree 包含未提交改动，请先处理或提交后再清理。'))
    }

    if (entry.prunable) {
      await git(project.path, ['worktree', 'prune'], undefined, 10000, undefined, true)
    } else {
      await git(project.path, ['worktree', 'remove', normalized], undefined, 15000, undefined, true)
    }

    let branchDeleted = false
    if (deleteBranch && entry.branch && entry.branch !== '(detached)') {
      try {
        await git(project.path, ['branch', '-d', entry.branch], undefined, 10000, undefined, true)
        branchDeleted = true
      } catch {
        // Branch may contain unmerged commits; keep branch safe.
      }
    }

    this.recordAudit({
      sessionId: entry.sessionId,
      sessionTitle: entry.sessionTitle,
      projectId: project.id,
      agentId: null,
      kind: 'worktree',
      action: t('清理 Worktree'),
      target: normalized,
      outcome: 'info',
      detail: branchDeleted ? t('已移除目录并删除已合入分支 {0}', { 0: entry.branch }) : t('已移除 Worktree 目录'),
    })
    this.hooks.notifyChanged()
    return {
      removed: true,
      branchDeleted,
      message: branchDeleted ? t('已清理 Worktree 并删除分支 {0}。', { 0: entry.branch }) : t('已清理 Worktree 目录。'),
    }
  }

  async integrateSubtask(parentTaskId: string, childTaskId: string, mode: 'cherry-pick' | 'merge'): Promise<IntegrateSubtaskResult> {
    const parentTask = this.store.tasks.get(parentTaskId)
    const childTask = this.store.tasks.get(childTaskId)
    if (childTask.status !== 'accepted') {
      throw new Error(t('请先验收子任务后再集成代码到父任务分支。'))
    }
    const parentSession = this.store.session(parentTask.currentSessionId)
    const childSession = this.store.session(childTask.currentSessionId)
    if (this.hooks.isSessionBusy(parentSession.id) || this.hooks.isSessionBusy(childSession.id)) {
      throw new Error(t('父任务或子任务正在运行中，请等待结束后再集成。'))
    }
    const parentStatus = (await git(parentSession.cwd, ['status', '--porcelain'], undefined, 8000)).toString('utf8').trim()
    if (parentStatus) {
      throw new Error(t('父任务工作区存在未提交改动，请先提交或暂存后再集成子任务代码。'))
    }
    const childHead = (await git(childSession.cwd, ['rev-parse', 'HEAD'], undefined, 8000)).toString('utf8').trim()
    const base = childSession.baseCommit || (await git(parentSession.cwd, ['merge-base', 'HEAD', childHead], undefined, 8000)).toString('utf8').trim()
    const commitsRaw = (await git(childSession.cwd, ['rev-list', '--reverse', `${base}..${childHead}`], undefined, 8000)).toString('utf8').trim()
    const commits = commitsRaw ? commitsRaw.split(/\r?\n/).filter(Boolean) : []
    if (!commits.length) {
      return { status: 'noop', commitsApplied: 0, message: t('子任务分支相比基线没有新提交可集成。') }
    }

    try {
      if (mode === 'merge') {
        await git(parentSession.cwd, ['merge', '--no-ff', '-m', `Integrate subtask: ${childTask.title}`, childHead], undefined, 20000, undefined, true)
      } else {
        await git(parentSession.cwd, ['cherry-pick', ...commits], undefined, 20000, undefined, true)
      }
      this.recordAudit({
        sessionId: parentSession.id,
        sessionTitle: parentSession.title,
        projectId: parentSession.projectId,
        agentId: parentSession.agentId,
        kind: 'worktree',
        action: mode === 'merge' ? t('合并子任务分支') : t('Cherry-pick 子任务提交'),
        target: t('{0} ({1} 个提交)', { 0: childTask.title, 1: commits.length }),
        outcome: 'passed',
        detail: t('已将 {0} 个提交集成到 {1}', { 0: commits.length, 1: parentSession.cwd }),
      })
      this.hooks.notifyChanged(parentSession.id)
      return { status: 'merged', commitsApplied: commits.length, message: t('已成功集成 {0} 个子任务提交到父任务分支。', { 0: commits.length }) }
    } catch {
      // Check if conflict markers exist in parent workspace
      const unmerged = (await git(parentSession.cwd, ['diff', '--name-only', '--diff-filter=U'], undefined, 8000).catch(() => Buffer.alloc(0))).toString('utf8').trim()
      if (unmerged) {
        this.recordAudit({
          sessionId: parentSession.id,
          sessionTitle: parentSession.title,
          projectId: parentSession.projectId,
          agentId: parentSession.agentId,
          kind: 'worktree',
          action: t('集成子任务存在冲突'),
          target: childTask.title,
          outcome: 'info',
          detail: t('冲突文件：{0}', { 0: unmerged.split(/\r?\n/).join(', ') }),
        })
        this.hooks.notifyChanged(parentSession.id)
        return {
          status: 'conflicts',
          commitsApplied: 0,
          message: t('集成时出现冲突（{0} 个文件），请前往父会话「工作区 → 变更」使用三方冲突编辑器解决并继续。', { 0: unmerged.split(/\r?\n/).length }),
        }
      }
      throw new Error(t('集成子任务提交失败，请检查父任务与子任务的 Git 状态。'))
    }
  }

  async readProjectRules(projectId: string): Promise<ProjectRuleFile[]> {
    const project = this.store.project(projectId)
    const files: ProjectRuleFile[] = []
    for (const target of RULE_TARGETS) {
      const fullPath = join(project.path, target)
      try {
        const info = await stat(fullPath)
        const content = await readFile(fullPath, 'utf8')
        files.push({ target, exists: true, content: content.slice(0, 64_000), updatedAt: info.mtimeMs })
      } catch {
        files.push({ target, exists: false, content: '', updatedAt: null })
      }
    }
    return files
  }

  async syncProjectRules(projectId: string, content: string, targets: ProjectRuleTarget[]): Promise<ProjectRuleFile[]> {
    const project = this.store.project(projectId)
    const validTargets = targets.filter(t => RULE_TARGETS.includes(t))
    if (!validTargets.length) throw new Error(t('请至少选择一个目标规则文件。'))
    const normalized = content.slice(0, 64_000)
    for (const target of validTargets) {
      const fullPath = join(project.path, target)
      await mkdir(dirname(fullPath), { recursive: true })
      await writeFile(fullPath, normalized, 'utf8')
    }
    this.recordAudit({
      sessionId: null,
      sessionTitle: null,
      projectId: project.id,
      agentId: null,
      kind: 'rules',
      action: t('同步项目规则文件'),
      target: validTargets.join(', '),
      outcome: 'passed',
      detail: t('已同步 {0} 字符到 {1} 个规则文件', { 0: normalized.length, 1: validTargets.length }),
    })
    return this.readProjectRules(projectId)
  }

  listCompares(): CompareRun[] {
    return structuredClone(this.comparesCache)
  }

  async createCompare(input: CreateCompareInput): Promise<CompareRun> {
    const project = this.store.project(input.projectId)
    const prompt = input.prompt.trim()
    if (!prompt) throw new Error(t('请输入要并行对比的任务描述。'))
    if (input.candidates.length < 2 || input.candidates.length > 4) {
      throw new Error(t('并行对比需要选择 2 到 4 个 Agent。'))
    }
    const title = input.title.trim().slice(0, 120) || prompt.replace(/\s+/g, ' ').slice(0, 48)
    const createdCandidates: CompareRun['candidates'] = []

    for (const candidate of input.candidates) {
      const session = await this.hooks.createSession({
        projectId: project.id,
        agentId: candidate.agentId,
        ...(candidate.model ? { model: candidate.model } : {}),
        isolated: true,
        historyMode: 'local',
      })
      this.store.rename(session.id, t('[对比] {0} · {1}', { 0: title, 1: candidate.agentId }))
      createdCandidates.push({
        sessionId: session.id,
        agentId: candidate.agentId,
        model: candidate.model || session.model || '',
        label: candidate.model ? `${candidate.agentId} (${candidate.model})` : candidate.agentId,
      })
    }

    const compare: CompareRun = {
      id: randomUUID(),
      projectId: project.id,
      title,
      prompt,
      createdAt: Date.now(),
      candidates: createdCandidates,
      winnerSessionId: null,
    }
    this.comparesCache.unshift(compare)
    if (this.comparesCache.length > 40) this.comparesCache.length = 40
    this.store.setSetting(COMPARES_KEY, JSON.stringify(this.comparesCache))

    // Launch all candidate sessions in parallel
    await Promise.allSettled(createdCandidates.map(c => this.hooks.send(c.sessionId, prompt)))

    this.recordAudit({
      sessionId: null,
      sessionTitle: title,
      projectId: project.id,
      agentId: null,
      kind: 'compare',
      action: t('启动多 Agent 并行对比'),
      target: createdCandidates.map(c => c.label).join(' vs '),
      outcome: 'info',
      detail: t('已在独立 Worktree 中启动 {0} 个候选会话', { 0: createdCandidates.length }),
    })
    this.hooks.notifyChanged()
    return structuredClone(compare)
  }

  pickCompareWinner(compareId: string, sessionId: string, archiveOthers: boolean): CompareRun {
    const compare = this.comparesCache.find(item => item.id === compareId)
    if (!compare) throw new Error(t('对比记录不存在。'))
    if (!compare.candidates.some(c => c.sessionId === sessionId)) {
      throw new Error(t('所选会话不属于该对比组。'))
    }
    compare.winnerSessionId = sessionId
    if (archiveOthers) {
      for (const candidate of compare.candidates) {
        if (candidate.sessionId === sessionId) continue
        if (!this.hooks.isSessionBusy(candidate.sessionId)) {
          try { this.hooks.archive(candidate.sessionId, true) } catch {}
        }
      }
    }
    this.store.setSetting(COMPARES_KEY, JSON.stringify(this.comparesCache))
    this.recordAudit({
      sessionId,
      sessionTitle: compare.title,
      projectId: compare.projectId,
      agentId: compare.candidates.find(c => c.sessionId === sessionId)?.agentId ?? null,
      kind: 'compare',
      action: t('采纳对比胜出方案'),
      target: compare.title,
      outcome: 'passed',
      detail: archiveOthers ? t('已采纳胜出会话并归档其余候选会话') : t('已标记胜出会话'),
    })
    this.hooks.notifyChanged()
    return structuredClone(compare)
  }

  globalSearch(query: string, projectId?: string, agentId?: AgentId): GlobalSearchHit[] {
    const trimmed = query.trim()
    if (!trimmed) return []
    const lower = trimmed.toLowerCase()
    return this.store.searchItems(trimmed, projectId, agentId, 60).map(({ session, projectName, item }) => {
      const source = item.text || item.title || item.tool?.summary || ''
      const index = source.toLowerCase().indexOf(lower)
      const start = Math.max(0, index - 48)
      const end = Math.min(source.length, (index >= 0 ? index : 0) + trimmed.length + 96)
      const excerpt = (start > 0 ? '…' : '') + source.slice(start, end).replace(/\s+/g, ' ') + (end < source.length ? '…' : '')
      return {
        sessionId: session.id,
        sessionTitle: session.title,
        projectId: session.projectId,
        projectName,
        agentId: session.agentId,
        itemId: item.id,
        kind: item.kind,
        excerpt: excerpt || item.title || t('(无文本摘要)'),
        createdAt: item.createdAt,
      }
    })
  }

  async budgetStatus(): Promise<BudgetStatus> {
    const spend = await this.hooks.dailyAndMonthlySpend()
    const { dailyLimitUsd, monthlyLimitUsd, pauseQueueOnExceed } = this.settingsCache.budget
    const dailyExceeded = dailyLimitUsd !== null && spend.dailyUsd >= dailyLimitUsd
    const monthlyExceeded = monthlyLimitUsd !== null && spend.monthlyUsd >= monthlyLimitUsd
    return {
      dailySpendUsd: Math.round(spend.dailyUsd * 10000) / 10000,
      monthlySpendUsd: Math.round(spend.monthlyUsd * 10000) / 10000,
      dailyLimitUsd,
      monthlyLimitUsd,
      dailyExceeded,
      monthlyExceeded,
      shouldPauseQueue: pauseQueueOnExceed && (dailyExceeded || monthlyExceeded),
    }
  }

  async dispatchWebhook(event: 'completed' | 'awaiting' | 'failed', session: Session, detail = ''): Promise<void> {
    const cfg = this.settingsCache.webhook
    if (!cfg.enabled || !cfg.url) return
    if (event === 'completed' && !cfg.notifyOnComplete) return
    if (event === 'awaiting' && !cfg.notifyOnAwaiting) return
    if (event === 'failed' && !cfg.notifyOnError) return
    const label = event === 'completed' ? t('会话已完成') : event === 'awaiting' ? t('会话等待确认') : t('会话运行失败')
    const text = `[Kona] ${label} · ${session.title} (${session.agentId})${detail ? `\n${detail.slice(0, 300)}` : ''}`
    try {
      await fetch(cfg.url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          msg_type: 'text',
          text,
          content: { text },
          kona: { event, sessionId: session.id, title: session.title, agentId: session.agentId, projectId: session.projectId, detail },
        }),
        signal: AbortSignal.timeout(8000),
      })
    } catch {
      // Never block or fail agent runs due to external webhook timeouts
    }
  }

  async testWebhook(url: string): Promise<{ ok: boolean; message: string }> {
    const trimmed = url.trim()
    if (!/^https?:\/\//i.test(trimmed)) return { ok: false, message: t('请输入有效的 http:// 或 https:// Webhook 地址。') }
    try {
      const response = await fetch(trimmed, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          msg_type: 'text',
          text: t('[Kona] Webhook 连通性测试消息'),
          content: { text: t('[Kona] Webhook 连通性测试消息') },
          kona: { event: 'test', timestamp: Date.now() },
        }),
        signal: AbortSignal.timeout(8000),
      })
      return response.ok
        ? { ok: true, message: t('发送成功（HTTP {0}）。', { 0: response.status }) }
        : { ok: false, message: t('目标返回 HTTP {0}。', { 0: response.status }) }
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : t('网络请求失败。') }
    }
  }

  async runScheduledJob(jobId: string): Promise<{ sessionId: string }> {
    const job = this.settingsCache.scheduledJobs.find(item => item.id === jobId)
    if (!job) throw new Error(t('定时任务不存在。'))
    const session = await this.hooks.createSession({
      projectId: job.projectId,
      agentId: job.agentId,
      ...(job.model ? { model: job.model } : {}),
      isolated: job.isolated,
      historyMode: 'local',
    })
    this.store.rename(session.id, t('[定时] {0}', { 0: job.name }))
    const now = Date.now()
    job.lastRunAt = now
    job.lastSessionId = session.id
    job.lastStatus = 'running'
    job.nextRunAt = job.enabled ? now + job.intervalMinutes * 60_000 : null
    this.store.setSetting(SETTINGS_KEY, JSON.stringify(this.settingsCache))
    this.recordAudit({
      sessionId: session.id,
      sessionTitle: t('[定时] {0}', { 0: job.name }),
      projectId: job.projectId,
      agentId: job.agentId,
      kind: 'schedule',
      action: t('触发定时巡检任务'),
      target: job.name,
      outcome: 'info',
      detail: t('周期每 {0} 分钟', { 0: job.intervalMinutes }),
    })
    void this.hooks.send(session.id, job.prompt).then(
      () => {
        job.lastStatus = 'completed'
        this.store.setSetting(SETTINGS_KEY, JSON.stringify(this.settingsCache))
        this.hooks.notifyChanged()
      },
      () => {
        job.lastStatus = 'failed'
        this.store.setSetting(SETTINGS_KEY, JSON.stringify(this.settingsCache))
        this.hooks.notifyChanged()
      },
    )
    this.hooks.notifyChanged()
    return { sessionId: session.id }
  }

  private async tickScheduler(): Promise<void> {
    if (this.closed) return
    const now = Date.now()
    // Auto-archive stale idle sessions if configured
    const archiveDays = this.settingsCache.autoArchiveDays
    if (archiveDays && archiveDays >= 1) {
      const cutoff = now - archiveDays * 86_400_000
      for (const s of this.store.sessions()) {
        if (!s.archived && s.state === 'idle' && s.updatedAt < cutoff && !this.hooks.isSessionBusy(s.id)) {
          try {
            this.hooks.archive(s.id, true)
            this.recordAudit({
              sessionId: s.id, sessionTitle: s.title, projectId: s.projectId, agentId: s.agentId,
              kind: 'tool', action: t('闲置超 {0} 天自动归档', { 0: archiveDays }), target: s.title, outcome: 'info', detail: t('可随时在归档列表恢复'),
            })
          } catch {}
        }
      }
    }
    const visibleProjects = new Set(this.store.projects().map(project => project.id))
    const due = this.settingsCache.scheduledJobs.filter(job => job.enabled && visibleProjects.has(job.projectId) && job.nextRunAt !== null && job.nextRunAt <= now && job.lastStatus !== 'running')
    for (const job of due) {
      try {
        await this.runScheduledJob(job.id)
      } catch {
        job.lastStatus = 'failed'
        job.nextRunAt = now + job.intervalMinutes * 60_000
        this.store.setSetting(SETTINGS_KEY, JSON.stringify(this.settingsCache))
      }
    }
  }

  promoteSessionToTask(sessionId: string, title: string, goal: string) {
    const session = this.store.session(sessionId)
    if (session.archived) throw new Error(t('请先恢复归档会话再转为任务。'))
    const existing = this.store.tasks.forSession(sessionId)
    if (existing) return existing
    const safeTitle = (title.trim() || session.title || t('任务')).slice(0, 200)
    const safeGoal = (goal.trim() || safeTitle).slice(0, 20000)
    const task = this.store.tasks.insert(session.projectId, session.id, { title: safeTitle, goal: safeGoal, plan: '' })
    this.recordAudit({
      sessionId: session.id,
      sessionTitle: session.title,
      projectId: session.projectId,
      agentId: session.agentId,
      kind: 'tool',
      action: t('普通会话升级为任务'),
      target: safeTitle,
      outcome: 'passed',
      detail: t('已关联当前会话与工作目录'),
    })
    this.hooks.notifyChanged(session.id)
    return task
  }

  async runWorktreeSetup(projectId: string, projectRoot: string, worktreePath: string): Promise<WorktreeSetupOutcome> {
    const config = this.settingsCache.worktreeConfigs[projectId]
    const outcome = await prepareWorktreeEnvironment(projectRoot, worktreePath, config)
    if (outcome.copiedFiles.length || outcome.setupRan) {
      this.recordAudit({
        sessionId: null,
        sessionTitle: null,
        projectId,
        agentId: null,
        kind: 'worktree',
        action: t('Worktree 环境初始化'),
        target: worktreePath,
        outcome: outcome.setupRan && outcome.setupPassed === false ? 'failed' : 'passed',
        detail: [
          outcome.copiedFiles.length ? t('复制 {0} 项配置（{1}）', { 0: outcome.copiedFiles.length, 1: outcome.copiedFiles.slice(0, 4).join(', ') }) : '',
          outcome.setupRan ? t('setup 脚本{0}', { 0: outcome.setupPassed ? t('成功') : t('失败') }) : '',
        ].filter(Boolean).join(' · '),
      })
    }
    return outcome
  }

  async buildContextBundle(sessionId: string): Promise<ContextBundle> {
    const session = this.store.session(sessionId)
    const ws = await changes(session).catch(() => null)
    const branch = ws?.isGit ? (ws.branch || '(detached)') : ''
    const changedFiles = ws?.isGit ? ws.files.slice(0, 30).map(f => `${f.status} ${f.path}`) : []
    let diffStat = ''
    if (ws?.isGit) {
      try {
        diffStat = (await git(session.cwd, ['diff', '--stat', session.baseCommit ?? 'HEAD'], undefined, 6000)).toString('utf8').trim().slice(0, 1800)
      } catch {}
    }
    const gates = this.gateRunsCache[sessionId] ?? []
    const gateSummary = gates.length
      ? gates.map(g => `- ${g.name} (\`${g.command}\`): ${g.passed ? t('通过 ({0}ms)', { 0: g.durationMs }) : t('失败 (退出码 {0})', { 0: g.exitCode })}`).join('\n')
      : ''
    const attachedMd = this.hooks.attachedProjectsMarkdown(sessionId)
    const parts = [
      t('### 结构化工作区上下文（{0}）', { 0: session.title }),
      t('- 工作目录：`{0}`{1}', { 0: session.cwd, 1: branch ? t(' · 分支：`{0}`', { 0: branch }) : '' }),
      changedFiles.length ? t('- 已变更文件（{0}）：\n{1}', { 0: ws?.files.length ?? changedFiles.length, 1: changedFiles.map(f => `  - ${f}`).join('\n') }) : t('- 当前工作区无未提交变更'),
      ...(diffStat ? [t('- Diff 统计：\n```\n{0}\n```', { 0: diffStat })] : []),
      ...(gateSummary ? [t('- 最近质量门禁：\n{0}', { 0: gateSummary })] : []),
      ...(attachedMd ? ['', attachedMd] : []),
    ]
    return {
      sessionId,
      branch,
      changedFiles,
      diffStat,
      gateSummary,
      markdown: parts.join('\n').slice(0, 6000),
    }
  }

  async computeBenchmarks(): Promise<AgentBenchmarkRow[]> {
    const sessions = this.store.sessions()
    const spendMap = await this.hooks.agentSpend30d().catch(() => ({} as Record<string, number>))
    const byAgent = new Map<AgentId, AgentBenchmarkRow>()

    const ensure = (agentId: AgentId): AgentBenchmarkRow => {
      let row = byAgent.get(agentId)
      if (!row) {
        row = {
          agentId,
          sessions: 0,
          completedRuns: 0,
          failedRuns: 0,
          avgDurationSec: 0,
          gatesPassed: 0,
          gatesTotal: 0,
          compareWins: 0,
          compareParticipations: 0,
          totalSpendUsd: Math.round((spendMap[agentId] ?? 0) * 10000) / 10000,
        }
        byAgent.set(agentId, row)
      }
      return row
    }

    const durationTotals = new Map<AgentId, { ms: number; count: number }>()
    for (const session of sessions) {
      const row = ensure(session.agentId)
      row.sessions += 1
      const runs = this.store.sessionRuns(session.id)
      for (const run of runs) {
        if (run.status === 'completed') row.completedRuns += 1
        else if (run.status === 'failed') row.failedRuns += 1
        if (run.endedAt && run.endedAt >= run.startedAt) {
          const d = durationTotals.get(session.agentId) ?? { ms: 0, count: 0 }
          d.ms += run.endedAt - run.startedAt
          d.count += 1
          durationTotals.set(session.agentId, d)
        }
      }
      const gates = this.gateRunsCache[session.id] ?? []
      for (const gate of gates) {
        row.gatesTotal += 1
        if (gate.passed) row.gatesPassed += 1
      }
    }

    for (const compare of this.comparesCache) {
      for (const candidate of compare.candidates) {
        const row = ensure(candidate.agentId)
        row.compareParticipations += 1
        if (compare.winnerSessionId === candidate.sessionId) row.compareWins += 1
      }
    }

    for (const [agentId, total] of durationTotals.entries()) {
      const row = byAgent.get(agentId)
      if (row && total.count) row.avgDurationSec = Math.round(total.ms / total.count / 1000)
    }

    return [...byAgent.values()].sort((a, b) => (b.completedRuns + b.sessions) - (a.completedRuns + a.sessions))
  }

  async maybeTriggerAutoReview(session: Session, gatesPassed: boolean): Promise<void> {
    const cfg = this.settingsCache.autoReview
    if (!cfg.enabled || !cfg.reviewerAgentId || cfg.reviewerAgentId === session.agentId) return
    if (cfg.onlyWhenGatesPass && !gatesPassed) return
    if (this.hooks.isWorkerOrReviewSession(session.id)) return
    const bundle = await this.buildContextBundle(session.id).catch(() => null)
    if (!bundle || !bundle.changedFiles.length) return
    const goal = [
      t('请作为独立的异构只读代码评审员，对 {0} 刚刚完成的改动进行严格 Code Review。', { 0: session.agentId }),
      t('请聚焦：逻辑缺陷、边界条件、并发安全、类型与错误处理、以及潜在回归风险，按「文件路径 + 问题说明 + 最小修复建议」列出。若无阻断问题，请明确说明「结论：通过」。'),
      '',
      bundle.markdown,
    ].join('\n')
    await this.hooks.dispatchAutoReview(session.id, cfg.reviewerAgentId, t('自动交叉评审 · {0}', { 0: session.title }), goal)
  }

  close(): void {
    this.closed = true
    if (this.schedulerTimer) {
      clearInterval(this.schedulerTimer)
      this.schedulerTimer = undefined
    }
  }
}
