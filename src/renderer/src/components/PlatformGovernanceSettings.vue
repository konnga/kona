<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { Play, Plus, RefreshCw, Save, Send, Trash2 } from '@lucide/vue'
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

const props = defineProps<{
  mode: 'general' | 'projects' | 'budget'
  projects?: Project[]
  agents?: AgentInfo[]
  available: boolean
}>()

const toast = useAppToast()
const error = ref('')
const webhookStatus = ref('')
const testingWebhook = ref(false)

// Local drafts for list fields
const trustedText = ref('')
const blockedText = ref('')
const dailyLimitInput = ref('')
const monthlyLimitInput = ref('')

// New snippet form
const snippetName = ref('')
const snippetContent = ref('')

// Project-scoped state
const selectedProjectId = ref('')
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

function hydrateLocalFields() {
  const s = platformSettingsState.value
  trustedText.value = s.approvalPolicy.trustedCommands.join('\n')
  blockedText.value = s.approvalPolicy.blockedPatterns.join('\n')
  dailyLimitInput.value = s.budget.dailyLimitUsd !== null ? String(s.budget.dailyLimitUsd) : ''
  monthlyLimitInput.value = s.budget.monthlyLimitUsd !== null ? String(s.budget.monthlyLimitUsd) : ''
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
  if (!window.desktop?.platformTestWebhook) return
  testingWebhook.value = true
  webhookStatus.value = ''
  try {
    const res = await window.desktop.platformTestWebhook(platformSettingsState.value.webhook.url)
    webhookStatus.value = res.message
    toast.notify({ title: res.ok ? 'Webhook 测试成功' : 'Webhook 测试失败', description: res.message, tone: res.ok ? 'success' : 'error', duration: 4000 })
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
  if (!selectedProjectId.value || !window.desktop?.platformSyncRules) return
  const targets = (Object.keys(ruleTargets) as ProjectRuleTarget[]).filter(t => ruleTargets[t])
  if (!targets.length) return
  syncingRules.value = true
  error.value = ''
  try {
    ruleFiles.value = await window.desktop.platformSyncRules(selectedProjectId.value, ruleContent.value, targets)
    toast.notify({ title: `已同步到 ${targets.join('、')}`, tone: 'success', duration: 3500 })
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '同步项目规则失败。'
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
  try {
    await window.desktop.platformRunScheduledJob(id)
    toast.notify({ title: '已立即触发定时任务（独立 Worktree）', tone: 'success', duration: 3500 })
    await refreshPlatformSettings()
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '触发定时任务失败。'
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
  next.budget.dailyLimitUsd = parseNum(dailyLimitInput.value)
  next.budget.monthlyLimitUsd = parseNum(monthlyLimitInput.value)
  await persist(next, '费用预算护栏已保存')
  await refreshPlatformBudget()
}

watch(selectedProjectId, id => {
  if (props.mode === 'projects' && id) void loadRules()
})

onMounted(async () => {
  await refreshPlatformSettings()
  hydrateLocalFields()
  if (props.mode === 'budget') await refreshPlatformBudget()
  if (props.mode === 'projects' && selectedProjectId.value) await loadRules()
})
</script>

<template>
  <div class="platform-governance">
    <p v-if="error" role="alert" class="inspection-error">{{ error }}</p>

    <template v-if="mode === 'general'">
      <section class="settings-group" data-setting-id="general-approval-policy">
        <h2 class="settings-group-title">统一审批策略</h2>
        <div class="settings-card">
          <div class="settings-row">
            <div class="settings-row-copy">
              <span>审批信任模式</span>
              <p class="muted">严格模式逐次确认；只读模式自动放行只读命令；平衡模式自动放行下方信任命令（命高危阻断列表始终人工确认）</p>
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
              <BButton size="sm" variant="ghost" :disabled="!available || testingWebhook || !platformSettingsState.webhook.url.trim()" @click="testWebhook"><Send aria-hidden="true" />{{ testingWebhook ? '测试中…' : '测试发送' }}</BButton>
              <BButton size="sm" :disabled="!available || platformSettingsSaving" @click="saveWebhook"><Save aria-hidden="true" />保存</BButton>
            </div>
          </div>
        </div>
      </section>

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

    <template v-else-if="mode === 'projects'">
      <section v-if="projects?.length" class="settings-group">
        <header class="settings-group-heading">
          <h2 class="settings-group-title">项目治理（质量门禁 · 规则同步 · 定时巡检）</h2>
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
              <BButton size="sm" variant="ghost" :disabled="!available || loadingRules" @click="loadRules"><RefreshCw aria-hidden="true" />重新读取</BButton>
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
                <BButton size="sm" :disabled="!available || syncingRules" @click="syncRules"><Save aria-hidden="true" />{{ syncingRules ? '同步中…' : '同步到勾选文件' }}</BButton>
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
                <BButton size="sm" variant="ghost" :disabled="!available || runningJobId === job.id" @click="runJobNow(job.id)"><Play aria-hidden="true" />立即运行</BButton>
                <BButton size="sm" variant="ghost" :disabled="!available" @click="removeJob(job.id)"><Trash2 aria-hidden="true" /></BButton>
              </div>
            </div>
            <div class="settings-row gov-stack-row">
              <div class="gov-three-col">
                <BTextField v-model="jobName" label="任务名称" placeholder="如：依赖安全巡检" :disabled="!available" />
                <BSelectButton
                  v-model="jobAgentId"
                  label="执行 Agent"
                  :options="supportedAgents.map(a => ({ value: a.id, label: a.name }))"
                  :disabled="!available"
                />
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
            <div class="gov-two-col">
              <BTextField v-model="dailyLimitInput" label="每日费用预警上限（USD，留空不限）" inputmode="decimal" placeholder="如：10" :disabled="!available" />
              <BTextField v-model="monthlyLimitInput" label="30 日费用预警上限（USD，留空不限）" inputmode="decimal" placeholder="如：150" :disabled="!available" />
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
.gov-project-stack { display: grid; gap: 16px; }
.gov-stack-row { flex-direction: column; align-items: stretch; gap: 10px; }
.gov-two-col { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
.gov-three-col { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 160px) minmax(0, 120px); gap: 10px; }
.gov-checks { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; }
.gov-row-end { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 8px; }
.gov-row-between { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; }
.gov-inline-actions { display: flex; align-items: center; gap: 6px; flex: none; }
@media (max-width: 767px) {
  .gov-two-col, .gov-three-col { grid-template-columns: minmax(0, 1fr); }
}
</style>
