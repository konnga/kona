<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { Copy, Play, Plus, RefreshCw, Save, Send, Server, Smartphone, Trash2 } from '@lucide/vue'
import {
  BButton,
  BCheckbox,
  BSegmentedControl,
  BSelectButton,
  BSwitch,
  BTextArea,
  BTextField,
} from '@buddy-ui/vue'
import type { AgentId, AgentInfo, Project } from '../../../shared/protocol'
import type { CompanionStatus, RemoteHost, RemoteRepoInfo } from '../../../shared/phase3'
import type {
  ApprovalPolicyMode,
  ProjectRuleFile,
  ProjectRuleTarget,
  ScheduledJob,
  VerificationGate,
} from '../../../shared/platform-governance'
import {
  platformBudgetState,
  platformSettingsSaving,
  platformSettingsState,
  refreshPlatformBudget,
  refreshPlatformSettings,
  savePlatformSettings,
} from '../platform-governance'
import { useAppToast } from '../toast'
import { useAppMessage } from '../message'

const props = defineProps<{
  mode: 'general' | 'notifications' | 'terminal' | 'projects' | 'governance' | 'security' | 'network' | 'budget'
  standalone?: boolean
  projects?: Project[]
  agents?: AgentInfo[]
  available: boolean
}>()

const toast = useAppToast()
const message = useAppMessage()
const error = ref('')
const webhookStatus = ref('')
const testingWebhook = ref(false)

// Local drafts for list fields
const trustedText = ref('')
const blockedText = ref('')
const sessionLimitInput = ref('')
const dailyLimitInput = ref('')
const monthlyLimitInput = ref('')
const proxyUrlInput = ref('')
const proxyNoProxyInput = ref('')
const terminalShellInput = ref('')
const worktreePrefixInput = ref('')

// New snippet form
const snippetName = ref('')
const snippetContent = ref('')

// Project-scoped state
const selectedProjectId = ref('')
const worktreeIncludeText = ref('')
const worktreeSetupCmd = ref('')
const worktreeSetupEnabled = ref(false)
const gateName = ref('')
const gateCommand = ref('')
const gateAutoRun = ref(false)
const gateMaxFix = ref('0')

const RULE_TARGETS: ProjectRuleTarget[] = ['AGENTS.md', 'CLAUDE.md', '.cursorrules', '.codex/instructions.md']
const ruleFiles = ref<ProjectRuleFile[]>([])
const ruleContent = ref('')
const ruleTargets = reactive<Record<ProjectRuleTarget, boolean>>({
  'AGENTS.md': true,
  'CLAUDE.md': true,
  '.cursorrules': false,
  '.codex/instructions.md': false,
})
function isRuleTargetSelected(target: ProjectRuleTarget): boolean {
  return ruleTargets[target]
}
function setRuleTarget(target: ProjectRuleTarget, enabled: boolean) {
  ruleTargets[target] = enabled
}
const loadingRules = ref(false)
const syncingRules = ref(false)

// New scheduled job form
const jobName = ref('')
const jobAgentId = ref<AgentId>('codex')
const jobInterval = ref('60')
const jobPrompt = ref('')
const runningJobId = ref('')

function hydrateWorktreeConfig() {
  const cfg = platformSettingsState.value.worktreeConfigs[selectedProjectId.value]
  worktreeIncludeText.value = cfg?.includePatterns.join('\n') ?? '.env\n.env.local'
  worktreeSetupCmd.value = cfg?.setupCommand ?? ''
  worktreeSetupEnabled.value = cfg?.setupEnabled ?? false
}

function hydrateLocalFields() {
  const s = platformSettingsState.value
  trustedText.value = s.approvalPolicy.trustedCommands.join('\n')
  blockedText.value = s.approvalPolicy.blockedPatterns.join('\n')
  sessionLimitInput.value = s.budget.sessionLimitUsd !== null ? String(s.budget.sessionLimitUsd) : ''
  dailyLimitInput.value = s.budget.dailyLimitUsd !== null ? String(s.budget.dailyLimitUsd) : ''
  monthlyLimitInput.value = s.budget.monthlyLimitUsd !== null ? String(s.budget.monthlyLimitUsd) : ''
  proxyUrlInput.value = s.proxy.url
  proxyNoProxyInput.value = s.proxy.noProxy
  terminalShellInput.value = s.terminalShell
  worktreePrefixInput.value = s.worktreeBranchPrefix
  hydrateWorktreeConfig()
}

const projectApprovalMode = computed<string>(() =>
  platformSettingsState.value.approvalPolicy.perProject[selectedProjectId.value]?.mode ?? 'inherit',
)

async function setProjectApprovalMode(value: string) {
  if (!selectedProjectId.value) return
  const next = structuredClone(platformSettingsState.value)
  if (value === 'inherit') {
    const existing = next.approvalPolicy.perProject[selectedProjectId.value]
    if (existing?.trustedCommands?.length) {
      delete existing.mode
    } else {
      delete next.approvalPolicy.perProject[selectedProjectId.value]
    }
  } else if (value === 'strict' || value === 'readonly' || value === 'balanced') {
    next.approvalPolicy.perProject[selectedProjectId.value] = {
      ...next.approvalPolicy.perProject[selectedProjectId.value],
      mode: value,
    }
  }
  await persist(next, '项目级审批策略已更新')
}

async function setProxyMode(mode: string) {
  const next = structuredClone(platformSettingsState.value)
  next.proxy.mode = mode === 'custom' ? 'custom' : 'system'
  next.proxy.url = proxyUrlInput.value.trim()
  next.proxy.noProxy = proxyNoProxyInput.value.trim()
  await persist(next, '网络代理模式已更新')
}

async function saveProxyAndMaintenance() {
  const next = structuredClone(platformSettingsState.value)
  next.proxy.url = proxyUrlInput.value.trim()
  next.proxy.noProxy = proxyNoProxyInput.value.trim()
  await persist(next, '网络代理配置已保存')
}

async function saveWorkspaceRuntime() {
  const next = structuredClone(platformSettingsState.value)
  next.terminalShell = terminalShellInput.value.trim()
  next.worktreeBranchPrefix = worktreePrefixInput.value.trim()
  await persist(next, '终端与 Worktree 运行设置已保存')
}

async function saveWorktreeConfig() {
  if (!selectedProjectId.value) return
  const next = structuredClone(platformSettingsState.value)
  next.worktreeConfigs[selectedProjectId.value] = {
    includePatterns: worktreeIncludeText.value.split(/\r?\n/).map(l => l.trim()).filter(Boolean),
    setupCommand: worktreeSetupCmd.value.trim(),
    setupEnabled: worktreeSetupEnabled.value,
  }
  await persist(next, 'Worktree 环境初始化配置已保存')
}

async function saveAutomation() {
  const next = structuredClone(platformSettingsState.value)
  await persist(next, '多 Agent 协作自动化设置已保存')
}

watch(platformSettingsState, hydrateLocalFields, { immediate: true })

watch(() => props.projects, list => {
  if (!selectedProjectId.value && list?.length) selectedProjectId.value = list[0]!.id
}, { immediate: true })

const projectGates = computed(() =>
  platformSettingsState.value.verificationGates.filter(g => g.projectId === selectedProjectId.value),
)
const projectJobs = computed(() =>
  platformSettingsState.value.scheduledJobs.filter(j => j.projectId === selectedProjectId.value),
)
const supportedAgents = computed(() => (props.agents ?? []).filter(a => a.supported))

async function persist(next = platformSettingsState.value, successTitle = '平台设置已保存') {
  error.value = ''
  try {
    await savePlatformSettings(structuredClone(next))
    toast.notify({ title: successTitle, tone: 'success', duration: 2500 })
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '保存失败。'
  }
}

async function setApprovalMode(mode: ApprovalPolicyMode) {
  const next = structuredClone(platformSettingsState.value)
  next.approvalPolicy.mode = mode
  await persist(next, '审批策略已更新')
}

async function saveApprovalRules() {
  const next = structuredClone(platformSettingsState.value)
  next.approvalPolicy.trustedCommands = trustedText.value.split(/\r?\n/).map(l => l.trim()).filter(Boolean)
  next.approvalPolicy.blockedPatterns = blockedText.value.split(/\r?\n/).map(l => l.trim()).filter(Boolean)
  await persist(next, '审批命令规则已保存')
}

async function saveWebhook() {
  const next = structuredClone(platformSettingsState.value)
  await persist(next, '外部通知配置已保存')
}

async function testWebhook() {
  if (!window.desktop?.platformTestWebhook || testingWebhook.value) return
  testingWebhook.value = true
  webhookStatus.value = ''
  const msgId = 'platform:webhook-test'
  message.loading('正在测试 Webhook 发送…', { id: msgId })
  try {
    const res = await window.desktop.platformTestWebhook(platformSettingsState.value.webhook.url)
    webhookStatus.value = res.message
    if (res.ok) message.success(`Webhook 测试成功：${res.message}`, { id: msgId, duration: 3500 })
    else message.error(`Webhook 测试失败：${res.message}`, { id: msgId, duration: 5000, closable: true })
  } catch (cause) {
    message.error(cause instanceof Error ? cause.message : 'Webhook 测试失败', { id: msgId, duration: 5000, closable: true })
  } finally {
    testingWebhook.value = false
  }
}

async function addSnippet() {
  if (!snippetName.value.trim() || !snippetContent.value.trim()) return
  const next = structuredClone(platformSettingsState.value)
  next.promptSnippets.push({
    id: `snippet-${Date.now().toString(36)}`,
    name: snippetName.value.trim().slice(0, 80),
    content: snippetContent.value.trim().slice(0, 8000),
    tags: [],
  })
  snippetName.value = ''
  snippetContent.value = ''
  await persist(next, '提示词片段已添加')
}

async function removeSnippet(id: string) {
  const next = structuredClone(platformSettingsState.value)
  next.promptSnippets = next.promptSnippets.filter(item => item.id !== id)
  await persist(next, '提示词片段已删除')
}

async function addGate() {
  if (!selectedProjectId.value || !gateName.value.trim() || !gateCommand.value.trim()) return
  const next = structuredClone(platformSettingsState.value)
  const gate: VerificationGate = {
    id: `gate-${Date.now().toString(36)}`,
    projectId: selectedProjectId.value,
    name: gateName.value.trim(),
    command: gateCommand.value.trim(),
    autoRunOnComplete: gateAutoRun.value,
    maxAutoFixRounds: Number(gateMaxFix.value) || 0,
  }
  next.verificationGates.push(gate)
  gateName.value = ''
  gateCommand.value = ''
  gateAutoRun.value = false
  gateMaxFix.value = '0'
  await persist(next, '质量门禁已添加')
}

async function removeGate(id: string) {
  const next = structuredClone(platformSettingsState.value)
  next.verificationGates = next.verificationGates.filter(g => g.id !== id)
  await persist(next, '质量门禁已移除')
}

async function loadRules() {
  if (!selectedProjectId.value || !window.desktop?.platformReadRules) return
  loadingRules.value = true
  try {
    ruleFiles.value = await window.desktop.platformReadRules(selectedProjectId.value)
    const firstExisting = ruleFiles.value.find(f => f.exists && f.content.trim())
    ruleContent.value = firstExisting?.content ?? ''
    for (const file of ruleFiles.value) {
      if (file.exists) ruleTargets[file.target] = true
    }
  } finally {
    loadingRules.value = false
  }
}

async function syncRules() {
  if (!selectedProjectId.value || !window.desktop?.platformSyncRules || syncingRules.value) return
  const targets = (Object.keys(ruleTargets) as ProjectRuleTarget[]).filter(t => ruleTargets[t])
  if (!targets.length) return
  syncingRules.value = true
  error.value = ''
  const msgId = 'platform:rules-sync'
  message.loading('正在同步项目规则…', { id: msgId })
  try {
    ruleFiles.value = await window.desktop.platformSyncRules(selectedProjectId.value, ruleContent.value, targets)
    message.success(`已同步到 ${targets.join('、')}`, { id: msgId, duration: 3500 })
  } catch (cause) {
    const detail = cause instanceof Error ? cause.message : '同步项目规则失败。'
    error.value = detail
    message.error(detail, { id: msgId, duration: 5000, closable: true })
  } finally {
    syncingRules.value = false
  }
}

async function addJob() {
  if (!selectedProjectId.value || !jobName.value.trim() || !jobPrompt.value.trim()) return
  const minutes = Math.min(10080, Math.max(5, Number(jobInterval.value) || 60))
  const next = structuredClone(platformSettingsState.value)
  const job: ScheduledJob = {
    id: `job-${Date.now().toString(36)}`,
    name: jobName.value.trim(),
    projectId: selectedProjectId.value,
    agentId: jobAgentId.value,
    model: '',
    prompt: jobPrompt.value.trim(),
    isolated: true,
    intervalMinutes: minutes,
    enabled: true,
    lastRunAt: null,
    lastSessionId: null,
    lastStatus: 'idle',
    nextRunAt: Date.now() + minutes * 60_000,
  }
  next.scheduledJobs.push(job)
  jobName.value = ''
  jobPrompt.value = ''
  await persist(next, '定时巡检任务已创建')
}

async function toggleJob(id: string, enabled: boolean) {
  const next = structuredClone(platformSettingsState.value)
  const target = next.scheduledJobs.find(j => j.id === id)
  if (!target) return
  target.enabled = enabled
  target.nextRunAt = enabled ? Date.now() + target.intervalMinutes * 60_000 : null
  await persist(next, enabled ? '定时任务已启用' : '定时任务已暂停')
}

async function removeJob(id: string) {
  const next = structuredClone(platformSettingsState.value)
  next.scheduledJobs = next.scheduledJobs.filter(j => j.id !== id)
  await persist(next, '定时任务已删除')
}

async function runJobNow(id: string) {
  if (!window.desktop?.platformRunScheduledJob || runningJobId.value) return
  runningJobId.value = id
  error.value = ''
  const msgId = `platform:job-run:${id}`
  message.loading('正在触发定时任务…', { id: msgId })
  try {
    await window.desktop.platformRunScheduledJob(id)
    message.success('已立即触发定时任务（独立 Worktree）', { id: msgId, duration: 3500 })
    await refreshPlatformSettings()
  } catch (cause) {
    const detail = cause instanceof Error ? cause.message : '触发定时任务失败。'
    error.value = detail
    message.error(detail, { id: msgId, duration: 5000, closable: true })
  } finally {
    runningJobId.value = ''
  }
}

async function saveBudget() {
  const parseNum = (val: string) => {
    const n = Number(val.trim())
    return val.trim() && Number.isFinite(n) && n > 0 ? n : null
  }
  const next = structuredClone(platformSettingsState.value)
  next.budget.sessionLimitUsd = parseNum(sessionLimitInput.value)
  next.budget.dailyLimitUsd = parseNum(dailyLimitInput.value)
  next.budget.monthlyLimitUsd = parseNum(monthlyLimitInput.value)
  await persist(next, '费用预算护栏已保存')
  await refreshPlatformBudget()
}

watch(selectedProjectId, id => {
  hydrateWorktreeConfig()
  if (props.mode === 'governance' && id) void loadRules()
})

// Companion & Remote SSH state
const companion = ref<CompanionStatus>({ enabled: false, port: null, token: '', urls: [], startedAt: null })
const remoteHosts = ref<RemoteHost[]>([])
const hostName = ref('')
const hostAddress = ref('')
const hostUser = ref('')
const hostPort = ref('22')
const hostPath = ref('')
const probingHostId = ref('')
const remoteInspections = ref<Record<string, RemoteRepoInfo>>({})
const remoteWtName = ref<Record<string, string>>({})
const inspectingHostId = ref('')

async function inspectRemote(host: RemoteHost) {
  if (!window.desktop?.remoteInspectRepo || inspectingHostId.value) return
  inspectingHostId.value = host.id
  error.value = ''
  const msgId = `platform:ssh-inspect:${host.id}`
  message.loading(`正在读取远端仓库（${host.name}）…`, { id: msgId })
  try {
    const info = await window.desktop.remoteInspectRepo(host.id, host.defaultPath || undefined)
    remoteInspections.value[host.id] = info
    message.success(`已读取 ${host.name} 远端仓库状态`, { id: msgId, duration: 3000 })
  } catch (cause) {
    const detail = cause instanceof Error ? cause.message : '读取远端 Git 仓库失败。'
    error.value = detail
    message.error(detail, { id: msgId, duration: 5000, closable: true })
  } finally {
    inspectingHostId.value = ''
  }
}

async function createRemoteWt(host: RemoteHost) {
  const name = (remoteWtName.value[host.id] ?? '').trim()
  if (!name || !window.desktop?.remoteCreateWorktree) return
  error.value = ''
  try {
    const res = await window.desktop.remoteCreateWorktree(host.id, host.defaultPath || '.', name)
    remoteWtName.value[host.id] = ''
    toast.notify({ title: `已在 ${host.name} 创建远端 Worktree`, description: `${res.branch} · ${res.path}`, tone: 'success', duration: 4500 })
    await inspectRemote(host)
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '创建远端 Worktree 失败。'
  }
}

async function loadPhase3() {
  if (!window.desktop) return
  if (props.mode === 'network') {
    void window.desktop.companionStatus?.().then(s => { companion.value = s }).catch(() => {})
    void window.desktop.remoteHosts?.().then(list => { remoteHosts.value = list }).catch(() => {})
  }
}

async function toggleCompanion(enabled: boolean, rotateToken = false) {
  if (!window.desktop?.companionConfigure) return
  try {
    companion.value = await window.desktop.companionConfigure(enabled, rotateToken)
    toast.notify({
      title: enabled ? (rotateToken ? '已轮换审批伴侣访问令牌' : '移动 / Web 审批伴侣已启动') : '移动 / Web 审批伴侣已关闭',
      tone: 'success',
      duration: 3000,
    })
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '操作审批伴侣失败。'
  }
}

async function copyCompanionUrl(url: string) {
  try {
    await navigator.clipboard.writeText(url)
    toast.notify({ title: '已复制伴侣访问地址', tone: 'success', duration: 2500 })
  } catch {}
}

async function addRemoteHost() {
  if (!window.desktop?.saveRemoteHost || !hostName.value.trim() || !hostAddress.value.trim()) return
  error.value = ''
  try {
    remoteHosts.value = await window.desktop.saveRemoteHost({
      name: hostName.value.trim(),
      host: hostAddress.value.trim(),
      user: hostUser.value.trim(),
      port: Number(hostPort.value) || 22,
      defaultPath: hostPath.value.trim(),
    })
    hostName.value = ''
    hostAddress.value = ''
    hostUser.value = ''
    hostPort.value = '22'
    hostPath.value = ''
    toast.notify({ title: '远程 SSH 主机已保存', tone: 'success', duration: 2500 })
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '保存远程主机失败。'
  }
}

async function probeHost(id: string) {
  if (!window.desktop?.probeRemoteHost || probingHostId.value) return
  probingHostId.value = id
  const target = remoteHosts.value.find(h => h.id === id)
  const msgId = `platform:ssh-probe:${id}`
  message.loading(`正在测试 SSH 连通（${target?.name ?? id}）…`, { id: msgId })
  try {
    const updated = await window.desktop.probeRemoteHost(id)
    remoteHosts.value = remoteHosts.value.map(h => h.id === updated.id ? updated : h)
    if (updated.lastProbe?.ok) {
      message.success(`SSH 连通成功：${updated.name}${updated.lastProbe.detail ? ` · ${updated.lastProbe.detail}` : ''}`, { id: msgId, duration: 3500 })
    } else {
      message.error(`SSH 连接失败：${updated.name}${updated.lastProbe?.detail ? ` · ${updated.lastProbe.detail}` : ''}`, { id: msgId, duration: 5000, closable: true })
    }
  } catch (cause) {
    message.error(cause instanceof Error ? cause.message : 'SSH 连通检测失败', { id: msgId, duration: 5000, closable: true })
  } finally {
    probingHostId.value = ''
  }
}

async function deleteHost(id: string) {
  if (!window.desktop?.removeRemoteHost) return
  remoteHosts.value = await window.desktop.removeRemoteHost(id)
}

async function syncModeData(mode: typeof props.mode) {
  if (mode === 'network') await loadPhase3()
  if (mode === 'budget') await refreshPlatformBudget()
  if (mode === 'governance' && selectedProjectId.value) await loadRules()
}

watch(() => props.mode, mode => {
  void syncModeData(mode)
})

onMounted(async () => {
  await refreshPlatformSettings()
  hydrateLocalFields()
  await syncModeData(props.mode)
})
</script>

<template>
  <div class="platform-governance" :class="{ 'is-standalone': standalone }">
    <p v-if="error" role="alert" class="inspection-error">{{ error }}</p>

    <template v-if="mode === 'general'">
      <section class="settings-group" data-setting-id="general-snippets">
        <h2 class="settings-group-title">常用提示词片段</h2>
        <div class="settings-card">
          <div v-for="snippet in platformSettingsState.promptSnippets" :key="snippet.id" class="settings-row">
            <div class="settings-row-copy">
              <span>{{ snippet.name }}</span>
              <p class="muted">{{ snippet.content.slice(0, 120) }}</p>
            </div>
            <BButton size="sm" variant="ghost" :disabled="!available" @click="removeSnippet(snippet.id)"><Trash2 aria-hidden="true" /></BButton>
          </div>
          <div class="settings-row gov-stack-row">
            <BTextField v-model="snippetName" label="新片段名称" placeholder="如：性能剖析 / PR 摘要" :disabled="!available" />
            <BTextArea v-model="snippetContent" label="片段正文" placeholder="输入可一键插入对话草稿的常用指令…" :rows="2" :disabled="!available" />
            <div class="gov-row-end">
              <BButton size="sm" :disabled="!available || !snippetName.trim() || !snippetContent.trim()" @click="addSnippet"><Plus aria-hidden="true" />添加片段</BButton>
            </div>
          </div>
        </div>
      </section>
    </template>

    <template v-else-if="mode === 'notifications'">
      <section class="settings-group" data-setting-id="general-webhook">
        <h2 class="settings-group-title">外部通知（Webhook）</h2>
        <div class="settings-card">
          <div class="settings-row">
            <div class="settings-row-copy">
              <span>启用 Webhook 通知</span>
              <p class="muted">兼容飞书、Slack 或自定义 JSON Webhook，后台任务完成、等待审批或失败时推送</p>
            </div>
            <BSwitch v-model="platformSettingsState.webhook.enabled" label="启用 Webhook 通知" @update:model-value="saveWebhook" />
          </div>
          <div class="settings-row gov-stack-row">
            <BTextField v-model="platformSettingsState.webhook.url" label="Webhook URL" placeholder="https://open.feishu.cn/open-apis/bot/v2/hook/..." :disabled="!available" />
            <div class="gov-checks">
              <BCheckbox v-model="platformSettingsState.webhook.notifyOnComplete" label="会话完成" />
              <BCheckbox v-model="platformSettingsState.webhook.notifyOnAwaiting" label="等待确认" />
              <BCheckbox v-model="platformSettingsState.webhook.notifyOnError" label="运行失败" />
            </div>
            <div class="gov-row-end">
              <span v-if="webhookStatus" class="muted">{{ webhookStatus }}</span>
              <BButton size="sm" variant="ghost" :loading="testingWebhook" :disabled="!available || !platformSettingsState.webhook.url.trim()" @click="testWebhook"><Send v-if="!testingWebhook" aria-hidden="true" />{{ testingWebhook ? '测试中…' : '测试发送' }}</BButton>
              <BButton size="sm" :loading="platformSettingsSaving" :disabled="!available" @click="saveWebhook"><Save v-if="!platformSettingsSaving" aria-hidden="true" />保存</BButton>
            </div>
          </div>
        </div>
      </section>
    </template>

    <template v-else-if="mode === 'security'">
      <section class="settings-group" data-setting-id="general-approval-policy">
        <h2 class="settings-group-title">统一审批策略</h2>
        <div class="settings-card">
          <div class="settings-row gov-stack-row">
            <div class="settings-row-copy">
              <span>审批信任模式</span>
              <p class="muted">严格模式逐次确认；只读模式自动放行只读命令；平衡模式自动放行下方信任命令（命中高危阻断列表始终人工确认）</p>
            </div>
            <BSegmentedControl
              :model-value="platformSettingsState.approvalPolicy.mode"
              label="审批信任模式"
              :options="[
                { value: 'strict', label: '严格确认' },
                { value: 'readonly', label: '只读放行' },
                { value: 'balanced', label: '平衡模式' },
              ]"
              @update:model-value="setApprovalMode($event as ApprovalPolicyMode)"
            />
          </div>
          <div class="settings-row gov-stack-row">
            <div class="gov-two-col">
              <BTextArea v-model="trustedText" label="信任命令前缀（每行一条）" :rows="4" :disabled="!available" />
              <BTextArea v-model="blockedText" label="高危阻断词（永不自动放行）" :rows="4" :disabled="!available" />
            </div>
            <div class="gov-row-end">
              <BButton size="sm" :disabled="!available || platformSettingsSaving" @click="saveApprovalRules"><Save aria-hidden="true" />保存命令规则</BButton>
            </div>
          </div>
        </div>
      </section>

      <section class="settings-group" data-setting-id="general-orchestration-automation">
        <h2 class="settings-group-title">多 Agent 协作自动化</h2>
        <div class="settings-card">
          <div class="settings-row">
            <div class="settings-row-copy">
              <span>自动注入 Kona 编排 MCP</span>
              <p class="muted">启动 Claude Code / Codex 会话时自动挂载内置 kona-orchestration MCP，主 Agent 可直接自主派发子 Agent</p>
            </div>
            <BSwitch v-model="platformSettingsState.autoInjectOrchestrationMcp" label="自动注入 Kona 编排 MCP" @update:model-value="saveAutomation" />
          </div>
          <div class="settings-row">
            <div class="settings-row-copy">
              <span>限流 / 额度耗尽自动切换备用账号</span>
              <p class="muted">检测到 429 / Rate Limit / 余额不足错误时，自动切换到该 Agent 的下一个已配置备用 Profile</p>
            </div>
            <BSwitch v-model="platformSettingsState.autoFailoverProfile" label="限流自动切换备用账号" @update:model-value="saveAutomation" />
          </div>
          <div class="settings-row">
            <div class="settings-row-copy">
              <span>异构自动 Code Review 闭环</span>
              <p class="muted">会话产生代码改动并完成本轮后，自动派发另一个只读 Agent 进行交叉评审并将意见回传</p>
            </div>
            <BSwitch v-model="platformSettingsState.autoReview.enabled" label="异构自动 Code Review" @update:model-value="saveAutomation" />
          </div>
          <div class="settings-row gov-stack-row">
            <div class="gov-two-col gov-align-end">
              <div class="gov-field">
                <span class="gov-field-label">评审 Agent（自动避开同源 Agent）</span>
                <BSelectButton
                  v-model="platformSettingsState.autoReview.reviewerAgentId"
                  label="评审 Agent（自动避开同源 Agent）"
                  placeholder="选择只读评审 Agent"
                  :options="supportedAgents.map(a => ({ value: a.id, label: a.name }))"
                  :disabled="!available"
                />
              </div>
              <div class="gov-checks gov-field-check">
                <BCheckbox v-model="platformSettingsState.autoReview.onlyWhenGatesPass" label="仅在质量门禁全部通过后触发" />
              </div>
            </div>
            <div class="gov-row-end">
              <BButton size="sm" :disabled="!available || platformSettingsSaving" @click="saveAutomation"><Save aria-hidden="true" />保存协作设置</BButton>
            </div>
          </div>
        </div>
      </section>
    </template>

    <template v-else-if="mode === 'network'">
      <section class="settings-group" data-setting-id="general-proxy">
        <h2 class="settings-group-title">Agent 网络代理</h2>
        <div class="settings-card">
          <div class="settings-row">
            <div class="settings-row-copy">
              <span>代理模式</span>
              <p class="muted">自定义模式将自动向新建 Agent 子进程注入 HTTP_PROXY / HTTPS_PROXY / ALL_PROXY 与 NO_PROXY</p>
            </div>
            <BSegmentedControl
              :model-value="platformSettingsState.proxy.mode"
              label="Agent 网络代理"
              :options="[
                { value: 'system', label: '跟随系统' },
                { value: 'custom', label: '自定义代理' },
              ]"
              @update:model-value="setProxyMode"
            />
          </div>
          <div v-if="platformSettingsState.proxy.mode === 'custom'" class="settings-row gov-stack-row">
            <div class="gov-two-col">
              <BTextField v-model="proxyUrlInput" label="代理地址" placeholder="http://127.0.0.1:7890 或 socks5://127.0.0.1:7891" :disabled="!available" />
              <BTextField v-model="proxyNoProxyInput" label="NO_PROXY 例外列表" placeholder="localhost,127.0.0.1,.local" :disabled="!available" />
            </div>
            <div class="gov-row-end">
              <BButton size="sm" :disabled="!available || platformSettingsSaving" @click="saveProxyAndMaintenance"><Save aria-hidden="true" />保存代理配置</BButton>
            </div>
          </div>
        </div>
      </section>

      <section class="settings-group" data-setting-id="general-companion">
        <h2 class="settings-group-title">移动 / Web 审批伴侣（局域网）</h2>
        <div class="settings-card">
          <div class="settings-row">
            <div class="settings-row-copy">
              <span><Smartphone aria-hidden="true" class="gov-inline-icon" />启用移动审批伴侣服务</span>
              <p class="muted">默认关闭。开启后在同一 Wi-Fi / Tailscale 的手机浏览器打开下方配对链接，可远程查看进度、一键批审批与发追问</p>
            </div>
            <BSwitch :model-value="companion.enabled" label="启用移动审批伴侣" @update:model-value="toggleCompanion($event)" />
          </div>
          <div v-if="companion.enabled && companion.urls.length" class="settings-row gov-stack-row">
            <div v-for="url in companion.urls" :key="url" class="gov-row-between">
              <code class="gov-companion-url">{{ url }}</code>
              <BButton size="sm" variant="ghost" @click="copyCompanionUrl(url)"><Copy aria-hidden="true" />复制</BButton>
            </div>
            <div class="gov-row-end">
              <BButton size="sm" variant="ghost" @click="toggleCompanion(true, true)"><RefreshCw aria-hidden="true" />轮换令牌</BButton>
            </div>
          </div>
        </div>
      </section>

      <section class="settings-group" data-setting-id="general-remote-hosts">
        <h2 class="settings-group-title">远程执行主机（SSH）</h2>
        <div class="settings-card">
          <div v-for="host in remoteHosts" :key="host.id" class="settings-row gov-stack-row">
            <div class="gov-row-between">
              <div class="settings-row-copy">
                <span><Server aria-hidden="true" class="gov-inline-icon" />{{ host.name }} · <code>{{ host.user ? `${host.user}@` : '' }}{{ host.host }}:{{ host.port }}</code></span>
                <p class="muted">
                  <template v-if="host.defaultPath">默认目录 {{ host.defaultPath }} · </template>
                  <template v-if="host.lastProbe">{{ host.lastProbe.ok ? '已连通' : '失败' }}：{{ host.lastProbe.detail }}</template>
                  <template v-else>尚未测试连通性</template>
                </p>
              </div>
              <div class="gov-inline-actions">
                <BButton size="sm" variant="ghost" :loading="probingHostId === host.id" :disabled="!available" @click="probeHost(host.id)">{{ probingHostId === host.id ? '检测中…' : '测试连通' }}</BButton>
                <BButton v-if="host.defaultPath" size="sm" variant="ghost" :loading="inspectingHostId === host.id" :disabled="!available" @click="inspectRemote(host)">{{ inspectingHostId === host.id ? '读取中…' : '检查远端仓库' }}</BButton>
                <BButton size="sm" variant="ghost" :disabled="!available" @click="deleteHost(host.id)"><Trash2 aria-hidden="true" /></BButton>
              </div>
            </div>
            <div v-if="remoteInspections[host.id]" class="gov-remote-repo">
              <p class="muted">
                远端分支 <code>{{ remoteInspections[host.id]!.branch }}</code> ({{ remoteInspections[host.id]!.commit }}) ·
                {{ remoteInspections[host.id]!.dirtyCount }} 处未提交 ·
                {{ remoteInspections[host.id]!.worktrees.length }} 个 Worktree
              </p>
              <div class="gov-row-between">
                <BTextField
                  :model-value="remoteWtName[host.id] ?? ''"
                  label="新远端 Worktree 名称"
                  hidden-label
                  placeholder="输入名称在远端创建独立 Worktree（如 fix-ci）"
                  @update:model-value="remoteWtName[host.id] = $event"
                />
                <BButton size="sm" :disabled="!available || !(remoteWtName[host.id] ?? '').trim()" @click="createRemoteWt(host)">远端建 Worktree</BButton>
              </div>
            </div>
          </div>
          <div class="settings-row gov-stack-row">
            <div class="gov-three-col">
              <BTextField v-model="hostName" label="主机别名" placeholder="如：Linux 算力机" :disabled="!available" />
              <BTextField v-model="hostAddress" label="域名或 IP" placeholder="192.168.1.20" :disabled="!available" />
              <BTextField v-model="hostPort" label="端口" inputmode="numeric" placeholder="22" :disabled="!available" />
            </div>
            <div class="gov-two-col">
              <BTextField v-model="hostUser" label="SSH 用户名（可选）" placeholder="ubuntu" :disabled="!available" />
              <BTextField v-model="hostPath" label="远程默认项目路径（可选）" placeholder="/home/ubuntu/workspace" :disabled="!available" />
            </div>
            <div class="gov-row-end">
              <BButton size="sm" :disabled="!available || !hostName.trim() || !hostAddress.trim()" @click="addRemoteHost"><Plus aria-hidden="true" />添加 SSH 主机</BButton>
            </div>
          </div>
        </div>
      </section>
    </template>

    <template v-else-if="mode === 'terminal'">
      <section class="settings-group">
        <h2 class="settings-group-title">Shell 与 Worktree 命名</h2>
        <div class="settings-card">
          <div class="settings-row gov-stack-row" data-setting-id="workspace-terminal-shell">
            <div class="gov-two-col">
              <BTextField
                v-model="terminalShellInput"
                label="自定义默认 Shell 路径（留空跟随系统）"
                placeholder="/bin/zsh 或 /opt/homebrew/bin/fish"
                :disabled="!available"
              />
              <BTextField
                v-model="worktreePrefixInput"
                label="Worktree 默认分支前缀（可选）"
                placeholder="如：kona/ 或 feat/（留空为默认命名）"
                data-setting-id="workspace-worktree-prefix"
                :disabled="!available"
              />
            </div>
            <div class="gov-row-end">
              <BButton size="sm" :disabled="!available || platformSettingsSaving" @click="saveWorkspaceRuntime"><Save aria-hidden="true" />保存运行设置</BButton>
            </div>
          </div>
        </div>
      </section>
    </template>

    <template v-else-if="mode === 'projects'">
      <section v-if="projects?.length" class="settings-group">
        <header class="settings-group-heading">
          <h2 class="settings-group-title">项目运行配置</h2>
          <BSelectButton
            v-model="selectedProjectId"
            label="选择配置项目"
            :options="projects.map(p => ({ value: p.id, label: p.name }))"
          />
        </header>

        <div class="gov-project-stack">
          <div class="settings-card" data-setting-id="projects-approval-override">
            <div class="settings-row gov-stack-row">
              <div class="settings-row-copy">
                <span>项目级审批策略覆盖</span>
                <p class="muted">为当前项目单独指定审批信任模式，覆盖全局默认策略（高危阻断词仍然生效）</p>
              </div>
              <BSegmentedControl
                :model-value="projectApprovalMode"
                label="项目级审批策略覆盖"
                :options="[
                  { value: 'inherit', label: '跟随全局' },
                  { value: 'strict', label: '严格确认' },
                  { value: 'readonly', label: '只读放行' },
                  { value: 'balanced', label: '平衡模式' },
                ]"
                @update:model-value="setProjectApprovalMode"
              />
            </div>
          </div>

          <div class="settings-card" data-setting-id="projects-worktree-setup">
            <div class="settings-row">
              <div class="settings-row-copy">
                <span>Worktree 环境初始化（.worktreeinclude + setup 脚本）</span>
                <p class="muted">创建独立 Worktree 时自动合并项目 .worktreeinclude 与下方列表复制忽略文件，并按需执行环境初始化脚本</p>
              </div>
            </div>
            <div class="settings-row gov-stack-row">
              <BTextField v-model="worktreeSetupCmd" label="初始化脚本命令（可选）" placeholder="如：pnpm install --prefer-offline" :disabled="!available" />
              <BTextArea v-model="worktreeIncludeText" label="自动复制的本地忽略文件（每行一个相对路径）" placeholder=".env&#10;.env.local" :rows="3" :disabled="!available" />
              <div class="gov-row-between">
                <BCheckbox v-model="worktreeSetupEnabled" label="创建独立 Worktree 时自动执行初始化脚本" />
                <BButton size="sm" :disabled="!available || platformSettingsSaving" @click="saveWorktreeConfig"><Save aria-hidden="true" />保存 Worktree 配置</BButton>
              </div>
            </div>
          </div>
        </div>
      </section>
    </template>

    <template v-else-if="mode === 'governance'">
      <section v-if="projects?.length" class="settings-group">
        <header class="settings-group-heading">
          <h2 class="settings-group-title">项目治理</h2>
          <BSelectButton
            v-model="selectedProjectId"
            label="选择治理项目"
            :options="projects.map(p => ({ value: p.id, label: p.name }))"
          />
        </header>

        <div class="gov-project-stack">
          <div class="settings-card" data-setting-id="projects-gates">
            <div class="settings-row">
              <div class="settings-row-copy">
                <span>质量门禁（Verification Gates）</span>
                <p class="muted">在结果面板一键校验，或每轮完成后自动在对应 Worktree 中执行验证命令</p>
              </div>
            </div>
            <div v-for="gate in projectGates" :key="gate.id" class="settings-row">
              <div class="settings-row-copy">
                <span>{{ gate.name }}</span>
                <p class="muted"><code>{{ gate.command }}</code> · {{ gate.autoRunOnComplete ? '完成后自动运行' : '手动触发' }}<template v-if="gate.maxAutoFixRounds"> · 失败自动反馈修复 ≤{{ gate.maxAutoFixRounds }} 轮</template></p>
              </div>
              <BButton size="sm" variant="ghost" :disabled="!available" @click="removeGate(gate.id)"><Trash2 aria-hidden="true" /></BButton>
            </div>
            <div class="settings-row gov-stack-row">
              <div class="gov-two-col">
                <BTextField v-model="gateName" label="门禁名称" placeholder="如：Typecheck / 单元测试" :disabled="!available" />
                <BTextField v-model="gateCommand" label="执行命令" placeholder="如：pnpm typecheck" :disabled="!available" />
              </div>
              <div class="gov-checks">
                <BCheckbox v-model="gateAutoRun" label="每轮完成后自动运行" />
                <BSelectButton
                  v-model="gateMaxFix"
                  label="自动修复轮次"
                  :options="[
                    { value: '0', label: '失败不自动修复' },
                    { value: '1', label: '失败自动反馈 1 轮' },
                    { value: '2', label: '失败自动反馈 2 轮' },
                    { value: '3', label: '失败自动反馈 3 轮' },
                  ]"
                />
                <BButton size="sm" :disabled="!available || !gateName.trim() || !gateCommand.trim()" @click="addGate"><Plus aria-hidden="true" />添加门禁</BButton>
              </div>
            </div>
          </div>

          <div class="settings-card" data-setting-id="projects-rules">
            <div class="settings-row">
              <div class="settings-row-copy">
                <span>跨 Agent 项目规则同步</span>
                <p class="muted">将统一项目规范同步写入 AGENTS.md、CLAUDE.md、.cursorrules 等文件</p>
              </div>
              <BButton size="sm" variant="ghost" :loading="loadingRules" :disabled="!available" @click="loadRules"><RefreshCw v-if="!loadingRules" aria-hidden="true" />重新读取</BButton>
            </div>
            <div class="settings-row gov-stack-row">
              <div class="gov-checks">
                <BCheckbox
                  v-for="target in RULE_TARGETS"
                  :key="target"
                  :model-value="isRuleTargetSelected(target)"
                  :label="`${target}${ruleFiles.find(f => f.target === target)?.exists ? ' (已存在)' : ''}`"
                  @update:model-value="setRuleTarget(target, $event)"
                />
              </div>
              <BTextArea v-model="ruleContent" label="统一项目规则内容" placeholder="在此编辑项目开发规范、架构边界和验证约定…" :rows="6" :disabled="!available" />
              <div class="gov-row-end">
                <BButton size="sm" :loading="syncingRules" :disabled="!available" @click="syncRules"><Save v-if="!syncingRules" aria-hidden="true" />{{ syncingRules ? '同步中…' : '同步到勾选文件' }}</BButton>
              </div>
            </div>
          </div>

          <div class="settings-card" data-setting-id="projects-schedules">
            <div class="settings-row">
              <div class="settings-row-copy">
                <span>定时巡检任务</span>
                <p class="muted">按固定周期在独立 Worktree 自动创建会话并执行指定巡检任务</p>
              </div>
            </div>
            <div v-for="job in projectJobs" :key="job.id" class="settings-row">
              <div class="settings-row-copy">
                <span>{{ job.name }} · {{ job.agentId }} · 每 {{ job.intervalMinutes }} 分钟</span>
                <p class="muted">{{ job.prompt.slice(0, 110) }}<template v-if="job.lastRunAt"> · 上次：{{ new Date(job.lastRunAt).toLocaleString('zh-CN') }} ({{ job.lastStatus }})</template></p>
              </div>
              <div class="gov-inline-actions">
                <BSwitch :model-value="job.enabled" :label="`启用 ${job.name}`" @update:model-value="toggleJob(job.id, $event)" />
                <BButton size="sm" variant="ghost" :loading="runningJobId === job.id" :disabled="!available" @click="runJobNow(job.id)"><Play v-if="runningJobId !== job.id" aria-hidden="true" />{{ runningJobId === job.id ? '运行中…' : '立即运行' }}</BButton>
                <BButton size="sm" variant="ghost" :disabled="!available" @click="removeJob(job.id)"><Trash2 aria-hidden="true" /></BButton>
              </div>
            </div>
            <div class="settings-row gov-stack-row">
              <div class="gov-three-col gov-align-end">
                <BTextField v-model="jobName" label="任务名称" placeholder="如：依赖安全巡检" :disabled="!available" />
                <div class="gov-field">
                  <span class="gov-field-label">执行 Agent</span>
                  <BSelectButton
                    v-model="jobAgentId"
                    label="执行 Agent"
                    :options="supportedAgents.map(a => ({ value: a.id, label: a.name }))"
                    :disabled="!available"
                  />
                </div>
                <BTextField v-model="jobInterval" label="间隔（分钟）" inputmode="numeric" placeholder="60" :disabled="!available" />
              </div>
              <BTextArea v-model="jobPrompt" label="巡检指令" placeholder="输入定时执行的任务提示词…" :rows="2" :disabled="!available" />
              <div class="gov-row-end">
                <BButton size="sm" :disabled="!available || !jobName.trim() || !jobPrompt.trim()" @click="addJob"><Plus aria-hidden="true" />添加定时任务</BButton>
              </div>
            </div>
          </div>
        </div>
      </section>
    </template>

    <template v-else-if="mode === 'budget'">
      <section class="settings-group" data-setting-id="usage-budget">
        <h2 class="settings-group-title">费用预算护栏</h2>
        <div class="settings-card">
          <div v-if="platformBudgetState" class="settings-row">
            <div class="settings-row-copy">
              <span>当前统计消耗</span>
              <p class="muted">今日 ${{ platformBudgetState.dailySpendUsd.toFixed(2) }} · 近 30 日 ${{ platformBudgetState.monthlySpendUsd.toFixed(2) }}</p>
            </div>
            <BButton size="sm" variant="ghost" @click="refreshPlatformBudget"><RefreshCw aria-hidden="true" />刷新</BButton>
          </div>
          <div class="settings-row gov-stack-row">
            <div class="gov-three-equal">
              <BTextField v-model="sessionLimitInput" label="单会话预警上限（USD）" inputmode="decimal" placeholder="如：2" :disabled="!available" />
              <BTextField v-model="dailyLimitInput" label="每日预警上限（USD）" inputmode="decimal" placeholder="如：10" :disabled="!available" />
              <BTextField v-model="monthlyLimitInput" label="30 日预警上限（USD）" inputmode="decimal" placeholder="如：150" :disabled="!available" />
            </div>
            <div class="gov-row-between">
              <BCheckbox v-model="platformSettingsState.budget.pauseQueueOnExceed" label="超出预算上限时标记暂停新队列调度" />
              <BButton size="sm" :disabled="!available || platformSettingsSaving" @click="saveBudget"><Save aria-hidden="true" />保存预算护栏</BButton>
            </div>
          </div>
        </div>
      </section>
    </template>
  </div>
</template>

<style scoped>
.platform-governance { display: grid; gap: 20px; margin-top: 24px; }
.platform-governance.is-standalone { margin-top: 0; }
.gov-project-stack { display: grid; gap: 16px; }
.gov-stack-row { flex-direction: column; align-items: stretch; gap: 10px; }
.gov-stack-row > :deep(.au-segmented) { align-self: flex-start; max-width: 100%; }
.gov-two-col { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
.gov-three-col { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 170px) minmax(0, 120px); gap: 10px; }
.gov-align-end { align-items: end; }
.gov-field { display: grid; gap: 6px; min-width: 0; }
.gov-field-label { font-size: 12px; font-weight: 500; color: var(--au-text-secondary); line-height: 1.4; }
.gov-field :deep(.au-select-button) { width: 100%; }
.gov-field-check { min-height: 36px; }
.gov-three-equal { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
.gov-checks { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; }
.gov-row-end { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 8px; }
.gov-row-between { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; }
.gov-inline-actions { display: flex; align-items: center; gap: 6px; flex: none; }
.gov-inline-icon { width: 14px; height: 14px; margin-right: 5px; vertical-align: -2px; }
.gov-companion-url { font: 12px var(--au-font-mono); overflow-wrap: anywhere; flex: 1; min-width: 0; }
.gov-remote-repo { display: grid; gap: 8px; padding: 10px; border-radius: 8px; background: var(--au-bg); }
.gov-remote-repo p { margin: 0; font-size: 12px; }
.gov-remote-repo .gov-row-between > :first-child { flex: 1; min-width: 0; }
@media (max-width: 767px) {
  .gov-two-col, .gov-three-col, .gov-three-equal { grid-template-columns: minmax(0, 1fr); }
}
</style>
