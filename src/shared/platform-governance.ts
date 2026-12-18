import { t } from './i18n'
import type { AgentId, AgentInfo, SessionState } from './protocol'
import { MODEL_CATALOG_AGENTS } from './agent-models'
import { NATIVE_HISTORY_AGENTS } from './native-history'

export type ApprovalPolicyMode = 'strict' | 'balanced' | 'readonly'

export interface ProjectApprovalOverride {
  mode?: ApprovalPolicyMode | undefined
  trustedCommands?: string[] | undefined
}

export interface ApprovalPolicy {
  mode: ApprovalPolicyMode
  trustedCommands: string[]
  blockedPatterns: string[]
  perProject: Record<string, ProjectApprovalOverride>
}

export interface VerificationGate {
  id: string
  projectId: string
  name: string
  command: string
  autoRunOnComplete: boolean
  maxAutoFixRounds: number
}

export interface VerificationGateRun {
  gateId: string
  name: string
  command: string
  exitCode: number | null
  passed: boolean
  output: string
  durationMs: number
  ranAt: number
}

export interface PromptSnippet {
  id: string
  name: string
  content: string
  tags: string[]
}

export interface BudgetSettings {
  dailyLimitUsd: number | null
  monthlyLimitUsd: number | null
  sessionLimitUsd: number | null
  pauseQueueOnExceed: boolean
}

export interface BudgetStatus {
  dailySpendUsd: number
  monthlySpendUsd: number
  dailyLimitUsd: number | null
  monthlyLimitUsd: number | null
  dailyExceeded: boolean
  monthlyExceeded: boolean
  shouldPauseQueue: boolean
}

export interface WebhookSettings {
  enabled: boolean
  url: string
  notifyOnComplete: boolean
  notifyOnAwaiting: boolean
  notifyOnError: boolean
}

export interface ScheduledJob {
  id: string
  name: string
  projectId: string
  agentId: AgentId
  model: string
  prompt: string
  isolated: boolean
  intervalMinutes: number
  enabled: boolean
  lastRunAt: number | null
  lastSessionId: string | null
  lastStatus: 'idle' | 'running' | 'completed' | 'failed'
  nextRunAt: number | null
}

export interface ProjectWorktreeConfig {
  includePatterns: string[]
  setupCommand: string
  setupEnabled: boolean
}

export interface AutoReviewConfig {
  enabled: boolean
  reviewerAgentId: AgentId | ''
  onlyWhenGatesPass: boolean
}

export interface ContextBundle {
  sessionId: string
  branch: string
  changedFiles: string[]
  diffStat: string
  gateSummary: string
  markdown: string
}

export interface AgentBenchmarkRow {
  agentId: AgentId
  sessions: number
  completedRuns: number
  failedRuns: number
  avgDurationSec: number
  gatesPassed: number
  gatesTotal: number
  compareWins: number
  compareParticipations: number
  totalSpendUsd: number
}

export interface ProxySettings {
  mode: 'system' | 'custom'
  url: string
  noProxy: string
}

export interface PlatformSettings {
  approvalPolicy: ApprovalPolicy
  verificationGates: VerificationGate[]
  promptSnippets: PromptSnippet[]
  budget: BudgetSettings
  webhook: WebhookSettings
  scheduledJobs: ScheduledJob[]
  worktreeConfigs: Record<string, ProjectWorktreeConfig>
  autoReview: AutoReviewConfig
  autoInjectOrchestrationMcp: boolean
  autoFailoverProfile: boolean
  proxy: ProxySettings
  autoArchiveDays: number | null
  disabledAgents: AgentId[]
  isolateNativeMemory: boolean
  terminalShell: string
  worktreeBranchPrefix: string
}

export interface WorktreeRecord {
  path: string
  branch: string
  commit: string
  projectId: string
  projectName: string
  sessionId: string | null
  sessionTitle: string | null
  sessionArchived: boolean
  sessionState: SessionState | null
  dirty: boolean
  dirtyCount: number
  isMain: boolean
  prunable: boolean
}

export interface WorktreeCleanupResult {
  removed: boolean
  branchDeleted: boolean
  message: string
}

export interface IntegrateSubtaskResult {
  status: 'merged' | 'conflicts' | 'noop'
  commitsApplied: number
  message: string
}

export type ProjectRuleTarget = 'AGENTS.md' | 'CLAUDE.md' | '.cursorrules' | '.codex/instructions.md'

export interface ProjectRuleFile {
  target: ProjectRuleTarget
  exists: boolean
  content: string
  updatedAt: number | null
}

export interface CompareCandidate {
  sessionId: string
  agentId: AgentId
  model: string
  label: string
}

export interface CompareRun {
  id: string
  projectId: string
  title: string
  prompt: string
  createdAt: number
  candidates: CompareCandidate[]
  winnerSessionId: string | null
}

export interface CreateCompareInput {
  projectId: string
  title: string
  prompt: string
  candidates: { agentId: AgentId; model?: string | undefined }[]
}

export interface GlobalSearchHit {
  sessionId: string
  sessionTitle: string
  projectId: string
  projectName: string
  agentId: AgentId
  itemId: string
  kind: string
  excerpt: string
  createdAt: number
}

export type AuditKind = 'approval' | 'tool' | 'gate' | 'worktree' | 'handoff' | 'compare' | 'schedule' | 'rules'

export interface AuditEntry {
  id: string
  timestamp: number
  sessionId: string | null
  sessionTitle: string | null
  projectId: string | null
  agentId: AgentId | null
  kind: AuditKind
  action: string
  target: string
  outcome: 'allowed' | 'denied' | 'auto-allowed' | 'passed' | 'failed' | 'info'
  detail: string
}

export interface AgentCapabilitySummary {
  nativeHistory: boolean
  modelCatalog: boolean
  granularApproval: boolean
  worktreeParallel: boolean
  mcpSupport: boolean
  badges: string[]
}

export interface AgentHealthDiagnosis {
  status: 'ready' | 'missing' | 'login-required' | 'probe-failed' | 'model-failed' | 'unsupported'
  label: string
  hint: string
}

export const DEFAULT_APPROVAL_POLICY: ApprovalPolicy = {
  mode: 'strict',
  trustedCommands: [
    'git status',
    'git diff',
    'git log',
    'pnpm typecheck',
    'pnpm test',
    'npm test',
    'pytest',
    'cargo test',
    'go test',
  ],
  blockedPatterns: [
    'git push',
    'rm -rf',
    'sudo ',
    'chmod 777',
    'curl ',
    'wget ',
  ],
  perProject: {},
}

export const DEFAULT_PLATFORM_SETTINGS: PlatformSettings = {
  approvalPolicy: structuredClone(DEFAULT_APPROVAL_POLICY),
  verificationGates: [],
  promptSnippets: [
    {
      id: 'snippet-review',
      name: t('深度代码审阅'),
      content: t('请聚焦边界条件、并发竞态、错误处理和回归风险，逐条给出文件路径与行号及最小修复建议。'),
      tags: ['review'],
    },
    {
      id: 'snippet-minimal-fix',
      name: t('最小侵入修复'),
      content: t('请定位根因后做最小范围修改，避免顺带重构无关代码，并在完成后说明验证方式。'),
      tags: ['fix'],
    },
  ],
  budget: {
    dailyLimitUsd: null,
    monthlyLimitUsd: null,
    sessionLimitUsd: null,
    pauseQueueOnExceed: false,
  },
  webhook: {
    enabled: false,
    url: '',
    notifyOnComplete: true,
    notifyOnAwaiting: true,
    notifyOnError: true,
  },
  scheduledJobs: [],
  worktreeConfigs: {},
  autoReview: {
    enabled: false,
    reviewerAgentId: '',
    onlyWhenGatesPass: true,
  },
  autoInjectOrchestrationMcp: false,
  autoFailoverProfile: false,
  proxy: {
    mode: 'system',
    url: '',
    noProxy: 'localhost,127.0.0.1,::1',
  },
  autoArchiveDays: null,
  disabledAgents: [],
  isolateNativeMemory: false,
  terminalShell: '',
  worktreeBranchPrefix: 'kona',
}

const READONLY_COMMAND_PREFIXES = [
  'ls', 'cat ', 'head ', 'tail ', 'pwd', 'rg ', 'grep ', 'find ',
  'git status', 'git diff', 'git log', 'git show', 'git branch',
]

export function evaluateApprovalPolicy(
  policy: ApprovalPolicy,
  projectId: string,
  title: string,
  target: string,
): 'auto-allow' | 'ask' {
  const override = policy.perProject[projectId]
  const mode = override?.mode ?? policy.mode
  if (mode === 'strict') return 'ask'

  const combined = `${title} ${target}`.trim()
  const lower = combined.toLowerCase()
  for (const blocked of policy.blockedPatterns) {
    const token = blocked.trim().toLowerCase()
    if (token && lower.includes(token)) return 'ask'
  }

  if (mode === 'readonly') {
    const normalizedTarget = target.trim().toLowerCase()
    if (!normalizedTarget) return 'ask'
    if (READONLY_COMMAND_PREFIXES.some(prefix => normalizedTarget.startsWith(prefix))) {
      return 'auto-allow'
    }
    return 'ask'
  }

  // balanced mode: auto-allow explicitly trusted command prefixes / patterns
  const trusted = [...policy.trustedCommands, ...(override?.trustedCommands ?? [])]
  const normalizedTarget = target.trim().toLowerCase()
  const candidates = [normalizedTarget, lower].filter(Boolean)
  for (const rule of trusted) {
    const token = rule.trim().toLowerCase()
    if (!token) continue
    if (candidates.some(value => value === token || value.startsWith(token + ' ') || value.startsWith(token))) {
      return 'auto-allow'
    }
  }
  return 'ask'
}

const NATIVE_HISTORY_SET = new Set<AgentId>(NATIVE_HISTORY_AGENTS)
const MODEL_CATALOG_SET = new Set<AgentId>(MODEL_CATALOG_AGENTS)
const GRANULAR_APPROVAL_SET = new Set<AgentId>(['codex', 'claude', 'pi', 'zcode', 'dsh'])
const MCP_SUPPORT_SET = new Set<AgentId>(['codex', 'claude', 'antigravity', 'zcode', 'dsh', 'cursor', 'opencode', 'gemini', 'kimi', 'codebuddy', 'trae', 'omp', 'qwen-code', 'copilot'])

export function agentCapabilitySummary(agent: AgentInfo): AgentCapabilitySummary {
  const nativeHistory = NATIVE_HISTORY_SET.has(agent.id)
  const modelCatalog = MODEL_CATALOG_SET.has(agent.id)
  const granularApproval = GRANULAR_APPROVAL_SET.has(agent.id)
  const worktreeParallel = agent.transport !== 'application'
  const mcpSupport = MCP_SUPPORT_SET.has(agent.id)
  const badges: string[] = []
  if (nativeHistory) badges.push(t('原生历史'))
  if (granularApproval) badges.push(t('细粒度审批'))
  if (modelCatalog) badges.push(t('模型目录'))
  if (worktreeParallel) badges.push(t('Worktree 并行'))
  if (mcpSupport) badges.push('MCP')
  return { nativeHistory, modelCatalog, granularApproval, worktreeParallel, mcpSupport, badges }
}

export function diagnoseAgentHealth(agent: AgentInfo): AgentHealthDiagnosis {
  if (!agent.supported) {
    return { status: 'unsupported', label: t('开发中'), hint: agent.detail || t('此 Agent 仍在适配中') }
  }
  if (!agent.installed) {
    return { status: 'missing', label: t('未安装'), hint: t('请先安装 CLI 或在设置中指定可执行路径') }
  }
  if (agent.accountConnected === false || agent.nativeAccount && agent.selectedProfile?.kind !== 'api' && ['signed-out', 'signing-in'].includes(agent.nativeAccount.state)) {
    return { status: 'login-required', label: t('需登录'), hint: agent.nativeAccount?.detail || t('请先完成账号登录') }
  }
  if (agent.probe?.status === 'failed') {
    return { status: 'probe-failed', label: t('连接异常'), hint: agent.probe.detail || t('协议握手失败，请检查程序路径或版本') }
  }
  if (agent.modelCheck?.status === 'failed') {
    return { status: 'model-failed', label: t('模型异常'), hint: agent.modelCheck.detail || t('默认模型验证失败，请核对账号额度或网络') }
  }
  return { status: 'ready', label: t('就绪'), hint: agent.version ? t('版本 {0}', { 0: agent.version }) : t('已检测到可执行程序') }
}

export interface PlatformBridge {
  platformSettings(): Promise<PlatformSettings>
  savePlatformSettings(settings: PlatformSettings): Promise<PlatformSettings>
  platformBudgetStatus(): Promise<BudgetStatus>
  platformTestWebhook(url: string): Promise<{ ok: boolean; message: string }>
  platformRunGates(sessionId: string): Promise<VerificationGateRun[]>
  platformGateRuns(sessionId: string): Promise<VerificationGateRun[]>
  platformWorktrees(): Promise<WorktreeRecord[]>
  platformPruneWorktree(projectId: string, path: string, deleteBranch: boolean): Promise<WorktreeCleanupResult>
  platformIntegrateSubtask(parentTaskId: string, childTaskId: string, mode: 'cherry-pick' | 'merge'): Promise<IntegrateSubtaskResult>
  platformReadRules(projectId: string): Promise<ProjectRuleFile[]>
  platformSyncRules(projectId: string, content: string, targets: ProjectRuleTarget[]): Promise<ProjectRuleFile[]>
  platformCompares(): Promise<CompareRun[]>
  platformCreateCompare(input: CreateCompareInput): Promise<CompareRun>
  platformPickCompareWinner(compareId: string, sessionId: string, archiveOthers: boolean): Promise<CompareRun>
  platformGlobalSearch(query: string, projectId?: string, agentId?: AgentId): Promise<GlobalSearchHit[]>
  platformAuditList(limit?: number, kind?: AuditKind, sessionId?: string): Promise<AuditEntry[]>
  platformRunScheduledJob(jobId: string): Promise<{ sessionId: string }>
  platformPromoteSession(sessionId: string, title: string, goal: string): Promise<import('./tasks').Task>
  platformContextBundle(sessionId: string): Promise<ContextBundle>
  platformBenchmarks(): Promise<AgentBenchmarkRow[]>
}
