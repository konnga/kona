<script setup lang="ts">
import { t, liveI18n } from '../i18n'
import ActionButton from './ActionButton.vue'
import SessionUsageChart from './SessionUsageChart.vue'
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { BButton, BPopover, BScrollArea, BSearchField, BSpinner } from '@buddy-ui/vue'
import { Check, ChevronDown, ChevronLeft, Clock3, Coins, Download, ExternalLink, Folder, GitBranch, GitCompare, Lock, RefreshCw, X, Zap } from '@lucide/vue'
import type { AgentInfo, Project, Session } from '@kona/shared/protocol'
import type { GitEnvironment } from '@kona/shared/desktop'
import type { SessionGit, SessionGitCounts, SessionMetrics } from '@kona/shared/session-metrics'
import type { GitBranch as GitBranchInfo, GitRepository } from '@kona/shared/git-history'
import type { GitBranchPlan } from '@kona/shared/git-branches'
import { liveOutputSpeed, outputSpeed } from '../conversation-format'
import { readSessionGit } from '../session-status-read'
import { runtimeUpdateRequired, type RuntimeStatus } from '@kona/shared/runtime'
import { isScratchProject, projectWorkspace, type WorkspaceContext } from '@kona/shared/workspace'
import type { NativeTurnActivity } from '@kona/shared/native-history'
import type { TaskRun } from '@kona/shared/tasks'
import { invalidateWorkspaceFiles, workspaceDirtyFiles } from '../file-drafts'
import { useAppToast } from '../toast'
const props = defineProps<{ nativeActivity?: NativeTurnActivity | null; session?: Session | null; project?: Project | null; sessions?: WorkspaceContext[]; agent: AgentInfo | undefined; available: boolean; runtime: RuntimeStatus; active: boolean; latestRun?: TaskRun | undefined }>()
const emit = defineEmits<{ changes: [] }>()
const toast = useAppToast()
const metrics = ref<SessionMetrics | null>(null), git = ref<SessionGit | null>(null), now = ref(Date.now()), metricError = ref('')
const metricsWaiting = ref(false), gitWaiting = ref(false), gitCompatibility = ref(false)
const metricsBusy = ref(false)
const usageOpen = ref(false), timeOpen = ref(false), gitOpen = ref(false), branchOpen = ref(false)
const usageHeading = ref<HTMLHeadingElement>()
const gitHeading = ref<HTMLHeadingElement>()
const branchHeading = ref<HTMLHeadingElement>()
const timeHeading = ref<HTMLHeadingElement>()
const repository = ref<GitRepository | null>(null)
const branchSearch = ref('')
const branchLoading = ref(false)
const branchLoadError = ref('')
const switchTarget = ref<GitBranchInfo | null>(null)
const switchPlan = ref<GitBranchPlan | null>(null)
const switchError = ref('')
const switchBusy = ref(false)
const switchApplying = ref(false)
const gitEnv = ref<GitEnvironment | null>(null)
const gitEnvLoading = ref(false)
const installingGitClt = ref(false)
const gitInitializing = ref(false)
const gitInitError = ref('')
const gitGuideNotice = ref('')
const gitGuideError = ref('')
const isMac = window.desktop?.isMac ?? navigator.platform.startsWith('Mac')
const workspaceId = computed(() => props.session?.id ?? (props.project && !isScratchProject(props.project.id) ? projectWorkspace(props.project).id : ''))
const workspaceCwd = computed(() => props.session?.cwd ?? props.project?.path ?? '')
const showGit = computed(() => props.session ? !isScratchProject(props.session.projectId) : Boolean(props.project && !isScratchProject(props.project.id)))
const running = computed(() => props.session ? ['starting', 'running', 'awaiting', 'stopping'].includes(props.session.state) : false)
const external = computed(() => !running.value ? props.nativeActivity ?? null : null)
const externalConfirmed = computed(() => external.value?.state === 'running' && now.value - external.value.updatedAt < 120000)
const externalTurnMs = computed(() => external.value ? Math.max(0, (external.value.endedAt ?? (externalConfirmed.value ? now.value : external.value.updatedAt)) - external.value.startedAt) : 0)
const externalSessionMs = computed(() => {
  const act = external.value
  if (!act) return 0
  const base = act.sessionExecutionMs ?? 0
  return act.endedAt ? Math.max(base, externalTurnMs.value) : base + externalTurnMs.value
})
const usage = computed(() => metrics.value?.usage)
const liveRate = computed(() => props.session?.state === 'running' && !stale.value
  && (!props.latestRun || metrics.value?.timing.latest?.id === props.latestRun.id)
  ? liveOutputSpeed(metrics.value?.live, sampledNow.value) : null)
const outputRate = computed(() => liveRate.value ?? outputSpeed(usage.value?.decode,
  running.value || external.value ? undefined : metrics.value?.timing.latestAverage, 'session'))
const context = computed(() => usage.value?.context)
const percentage = computed(() => context.value?.limit ? Math.round(context.value.used / context.value.limit * 100) : null)
const contextProgress = computed(() => context.value?.limit ? Math.min(100, Math.max(0, context.value.used / context.value.limit * 100)) : null)
const usageTitle = computed(() => t('{0} · 会话用量', { 0: props.agent?.name ?? props.session?.agentId ?? '' }))
const agentLabel = computed(() => props.agent?.name ?? props.session?.agentId ?? '')
const tokenCount = (value: number | null | undefined) => value == null ? '—' : value >= 1e6 ? `${(value / 1e6).toFixed(1)}M` : value >= 1e3 ? `${(value / 1e3).toFixed(1)}k` : String(value)
function duration(ms: number) { const seconds = Math.max(0, Math.ceil(ms / 1000)); return seconds >= 3600 ? `${Math.floor(seconds / 3600)}h ${Math.floor(seconds % 3600 / 60)}m` : seconds >= 60 ? `${Math.floor(seconds / 60)}m ${seconds % 60}s` : `${seconds}s` }
const sampledNow = computed(() => metrics.value ? metrics.value.sampledAt + Math.max(0, now.value - receivedAt) : now.value)
const executionMs = computed(() => { const timing = metrics.value?.timing; return timing ? timing.executionMs + (running.value && timing.activeStartedAt ? Math.max(0, sampledNow.value - timing.activeStartedAt) : 0) : null })
const turnMs = computed(() => { const latest = props.latestRun ?? metrics.value?.timing.latest; return latest ? Math.max(0, (latest.endedAt ?? sampledNow.value) - latest.startedAt) : null })
const gitMissing = computed(() => git.value?.state === 'no-git' || (git.value?.state !== 'ready' && gitEnv.value?.installed === false))
const gitNotRepo = computed(() => !gitMissing.value && git.value?.state === 'not-git')
const gitLabel = computed(() =>
  gitMissing.value ? t('未安装 Git')
    : gitWaiting.value && !git.value ? t('Git 等待更新')
      : !props.available && !git.value ? props.runtime.state === 'updating' ? t('Git 更新中') : t('Git 离线')
        : !git.value ? 'Git —'
          : git.value.state === 'not-git' ? t('初始化 Git')
            : git.value.state === 'unavailable' ? t('Git 待更新')
              : git.value.branch || 'Git',
)
const gitAttention = computed<'missing' | 'init' | undefined>(() =>
  gitMissing.value ? 'missing' : gitNotRepo.value ? 'init' : undefined,
)
const initBlockReason = computed(() => {
  if (running.value || externalConfirmed.value) return t('Agent 正在运行，请等待当前轮次结束后再初始化仓库。')
  if (props.session?.archived) return t('已归档会话不支持初始化 Git 仓库。')
  return ''
})
const gitKinds: { key: keyof SessionGitCounts; mark: string; label: string }[] = liveI18n(() => ([
  { key: 'modified', mark: 'M', label: t('修改') }, { key: 'added', mark: 'A', label: t('新增') },
  { key: 'deleted', mark: 'D', label: t('删除') }, { key: 'renamed', mark: 'R', label: t('重命名') },
  { key: 'copied', mark: 'C', label: t('复制') }, { key: 'typeChanged', mark: 'T', label: t('类型变化') },
  { key: 'untracked', mark: '?', label: t('未跟踪') }, { key: 'conflicted', mark: '!', label: t('冲突') },
]))
const gitChanges = computed(() => gitKinds.map(kind => ({ ...kind, count: git.value?.counts?.[kind.key] ?? 0 })).filter(kind => kind.count > 0))
const gitChangeSum = computed(() => Math.max(1, gitChanges.value.reduce((sum, kind) => sum + kind.count, 0)))
const gitSummary = computed(() =>
  gitMissing.value ? t('未检测到 Git，点击安装')
    : gitNotRepo.value ? t('当前目录不是 Git 仓库，点击初始化')
      : git.value?.state !== 'ready' ? gitLabel.value
        : `${git.value.branch} · ${git.value.changed ? gitChanges.value.length ? gitChanges.value.map(kind => `${kind.label} ${kind.count}`).join('，') : t('{0} 项改动', { 0: git.value.changed }) : t('工作目录干净')}`,
)
const hasGitStats = computed(() => git.value?.state === 'ready' && (git.value.changed > 0 || git.value.ahead > 0 || git.value.behind > 0))
const allSessions = computed<WorkspaceContext[]>(() => {
  const list: WorkspaceContext[] = props.sessions?.length ? [...props.sessions] : (props.session ? [props.session] : [])
  if (props.project && !isScratchProject(props.project.id)) {
    const projectCtx = projectWorkspace(props.project)
    if (!list.some(item => item.id === projectCtx.id)) list.push(projectCtx)
  }
  return list
})
const unsaved = computed(() => workspaceCwd.value ? workspaceDirtyFiles(repository.value?.root || workspaceCwd.value, allSessions.value) : [])
const localBranches = computed(() => {
  const repo = repository.value
  if (!repo?.isGit) return []
  const current = repo.currentRef
  return repo.branches
    .filter(branch => !branch.remote)
    .slice()
    .sort((a, b) => (a.ref === current ? -1 : b.ref === current ? 1 : 0))
})
const filteredBranches = computed(() => {
  const q = branchSearch.value.trim().toLowerCase()
  if (!q) return localBranches.value
  return localBranches.value.filter(branch => branch.name.toLowerCase().includes(q))
})
const switchBlockReason = computed(() => {
  if (running.value || externalConfirmed.value) return t('Agent 正在运行，请等待当前轮次结束后再切换分支。')
  if (props.session?.archived) return t('已归档会话不支持切换分支。')
  if (unsaved.value.length) return t('有未保存的文件，请先保存或放弃修改：{0}', { 0: unsaved.value.map(file => file.path).join('、') })
  return ''
})
const hasDirtyChanges = computed(() => git.value?.state === 'ready' && git.value.changed > 0)
function branchItemDisabled(item: GitBranchInfo) {
  if (item.ref === repository.value?.currentRef) return true
  if (item.worktrees.length > 0) return true
  if (switchBlockReason.value || hasDirtyChanges.value) return true
  return false
}
function branchItemTitle(item: GitBranchInfo) {
  if (item.ref === repository.value?.currentRef) return item.name
  if (item.worktrees.length > 0) return t('目标分支已被其他工作副本使用：{0}', { 0: item.worktrees.join('、') })
  if (switchBlockReason.value) return switchBlockReason.value
  if (hasDirtyChanges.value) return t('有未提交改动，暂不可切换')
  return item.name
}
const stale = computed(() => !props.available || !!metricError.value || !!metrics.value?.usageError)
let generation = 0, branchGeneration = 0, disposed = false, gitBusy = false, metricsAt = 0, gitAt = 0, receivedAt = Date.now()
let timer: ReturnType<typeof setInterval> | undefined
function failure(cause: unknown, fallback: string) {
  return cause instanceof Error ? cause.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : fallback
}
function resetSwitchState() {
  branchGeneration++
  switchTarget.value = null
  switchPlan.value = null
  switchError.value = ''
  switchBusy.value = false
  switchApplying.value = false
}
async function loadBranches(): Promise<GitRepository | null> {
  const id = workspaceId.value
  if (!id || !props.available || !window.desktop?.gitRepository) {
    branchLoadError.value = !props.available ? t('后台未连接，无法读取分支列表。') : t('当前后台暂不支持切换分支。')
    return null
  }
  const seq = ++branchGeneration
  branchLoading.value = true
  branchLoadError.value = ''
  try {
    const repo = await window.desktop.gitRepository(id)
    if (seq !== branchGeneration || id !== workspaceId.value) return null
    repository.value = repo
    if (!repo.isGit) branchLoadError.value = t('当前目录不属于 Git 仓库。')
    return repo
  } catch (cause) {
    if (seq === branchGeneration && id === workspaceId.value) {
      branchLoadError.value = failure(cause, t('无法读取分支列表。'))
    }
    return null
  } finally {
    if (seq === branchGeneration) branchLoading.value = false
  }
}
async function refreshBranchPopover() {
  await Promise.all([loadBranches(), loadGit(true)])
}
async function prepareSwitch(target: GitBranchInfo, repoOverride?: GitRepository | null) {
  if (branchItemDisabled(target) && !repoOverride) return
  const id = workspaceId.value
  if (!id) return
  switchTarget.value = target
  switchPlan.value = null
  switchError.value = ''
  if (switchBlockReason.value) {
    switchError.value = switchBlockReason.value
    return
  }
  if (!window.desktop?.prepareGitBranch) {
    switchError.value = t('当前后台暂不支持切换分支。')
    return
  }
  const repo = repoOverride ?? repository.value
  if (!repo?.isGit) {
    switchError.value = t('当前目录不属于 Git 仓库。')
    return
  }
  const seq = ++branchGeneration
  switchBusy.value = true
  try {
    const plan = await window.desktop.prepareGitBranch(id, { kind: 'switch', ref: target.ref }, repo.revision)
    if (seq !== branchGeneration || id !== workspaceId.value) return
    switchPlan.value = plan
  } catch (cause) {
    if (seq === branchGeneration && id === workspaceId.value) {
      switchError.value = failure(cause, t('切换分支校验失败。'))
      void loadGit(true)
    }
  } finally {
    if (seq === branchGeneration) switchBusy.value = false
  }
}
async function recheckSwitch() {
  const target = switchTarget.value
  if (!target || switchBusy.value) return
  switchError.value = ''
  switchPlan.value = null
  const repo = await loadBranches()
  if (!repo?.isGit) {
    switchError.value = branchLoadError.value || t('无法读取分支列表。')
    return
  }
  const refreshed = repo.branches.find(item => !item.remote && item.ref === target.ref)
  if (!refreshed) {
    switchError.value = t('目标本地分支已不存在，请返回重新选择。')
    return
  }
  await prepareSwitch(refreshed, repo)
}
async function confirmSwitch() {
  const plan = switchPlan.value, id = workspaceId.value
  if (!plan || !id || switchBusy.value) return
  if (running.value || externalConfirmed.value) {
    switchError.value = t('Agent 正在运行，请等待当前轮次结束后再切换分支。')
    switchPlan.value = null
    return
  }
  if (unsaved.value.length) {
    switchError.value = t('出现了未保存文件，请先保存或放弃修改，再重新检查。')
    switchPlan.value = null
    return
  }
  if (!window.desktop?.applyGitBranch) {
    switchError.value = t('当前后台暂不支持切换分支。')
    return
  }
  const seq = ++branchGeneration
  switchBusy.value = true
  switchApplying.value = true
  switchError.value = ''
  switchPlan.value = null
  try {
    const result = await window.desktop.applyGitBranch(id, plan.id)
    invalidateWorkspaceFiles(plan.root, allSessions.value)
    void loadGit(true)
    if (seq !== branchGeneration || id !== workspaceId.value) return
    const nextName = result.ref.replace(/^refs\/heads\//, '')
    branchOpen.value = false
    toast.notify({ title: t('已切换到分支 {0}', { 0: nextName }), duration: 2400 })
  } catch (cause) {
    invalidateWorkspaceFiles(plan.root, allSessions.value)
    void loadGit(true)
    if (seq === branchGeneration && id === workspaceId.value) {
      switchError.value = failure(cause, t('切换分支失败。'))
    }
  } finally {
    if (seq === branchGeneration) {
      switchBusy.value = false
      switchApplying.value = false
    }
  }
}
function visible() { return props.active && props.available && !document.hidden && !disposed }
async function loadMetrics(force = false) {
  const id = props.session?.id
  if (!id || !visible() || metricsBusy.value || metricsWaiting.value && !force) return
  const seq = generation; metricsBusy.value = true; metricsAt = Date.now()
  try {
    if (!window.desktop?.sessionMetrics) { metricsWaiting.value = true; metricError.value = t('当前应用尚未提供统计接口，更新后自动读取。'); return }
    const value = await window.desktop.sessionMetrics(id, force)
    if (seq === generation && value.sessionId === props.session?.id) { metrics.value = value; metricsWaiting.value = false; metricError.value = ''; receivedAt = Date.now(); now.value = Date.now() }
  } catch (error) { if (seq === generation) { metricsWaiting.value = runtimeUpdateRequired(error); metricError.value = metricsWaiting.value ? t('旧后台尚不支持此统计接口，更新后自动读取。') : t('会话状态暂时无法读取，请稍后刷新。') } }
  finally { if (seq === generation) metricsBusy.value = false }
}
async function loadGitEnv(force = false) {
  if (gitEnvLoading.value || (!force && gitEnv.value) || !window.desktop?.gitEnvironment) return
  gitEnvLoading.value = true
  try {
    gitEnv.value = await window.desktop.gitEnvironment()
  } catch {
    if (!gitEnv.value) gitEnv.value = { installed: false, version: null, path: null, canInstallClt: isMac }
  } finally {
    gitEnvLoading.value = false
  }
}
async function recheckGitEnvironment() {
  gitGuideNotice.value = ''
  gitGuideError.value = ''
  gitInitError.value = ''
  await loadGitEnv(true)
  await loadGit(true)
  if (gitEnv.value?.installed && git.value?.state === 'ready') {
    gitOpen.value = false
    toast.notify({ title: t('已检测到 Git{0}', { 0: gitEnv.value.version ? ` ${gitEnv.value.version}` : '' }), duration: 2400 })
  } else if (gitEnv.value?.installed) {
    gitGuideNotice.value = t('已检测到 Git{0}，可以初始化当前目录。', { 0: gitEnv.value.version ? ` ${gitEnv.value.version}` : '' })
  } else {
    gitGuideNotice.value = gitEnv.value?.custom ? t('无法验证 Git，请检查可执行文件路径。') : t('仍未检测到 Git，安装完成后请再次检测。')
  }
}
async function installGitClt() {
  if (installingGitClt.value || !window.desktop?.installGitClt) return
  installingGitClt.value = true
  gitGuideNotice.value = ''
  gitGuideError.value = ''
  try {
    const result = await window.desktop.installGitClt()
    if (result.ok) gitGuideNotice.value = result.message
    else gitGuideError.value = result.message
  } catch (cause) {
    gitGuideError.value = failure(cause, t('无法唤起命令行工具安装向导。'))
  } finally {
    installingGitClt.value = false
  }
}
function openGitDownload() {
  void window.desktop?.openExternal?.('https://git-scm.com/downloads')
}
async function initRepository() {
  const id = workspaceId.value
  if (!id || gitInitializing.value || !props.available || initBlockReason.value) return
  if (!window.desktop?.gitInit) {
    gitInitError.value = t('当前后台暂不支持初始化仓库，更新或重启后台后即可使用。')
    return
  }
  gitInitializing.value = true
  gitInitError.value = ''
  try {
    const result = await window.desktop.gitInit(id)
    if (disposed || id !== workspaceId.value) return
    await loadGit(true)
    if (disposed || id !== workspaceId.value) return
    gitOpen.value = false
    toast.notify({
      title: result.alreadyInitialized
        ? t('当前目录已是 Git 仓库')
        : t('已初始化 Git 仓库（分支 {0}）', { 0: result.branch }),
      duration: 2800,
    })
  } catch (cause) {
    if (disposed || id !== workspaceId.value) return
    gitInitError.value = runtimeUpdateRequired(cause)
      ? t('当前后台暂不支持初始化仓库，更新或重启后台后即可使用。')
      : failure(cause, t('初始化 Git 仓库失败。'))
  } finally {
    gitInitializing.value = false
  }
}
async function loadGit(force = false) {
  const id = workspaceId.value
  if (!showGit.value || !id || !visible() || gitBusy || gitWaiting.value && !force) return
  const seq = generation; gitBusy = true; gitAt = Date.now()
  try {
    const result = await readSessionGit(window.desktop!, id, force, gitCompatibility.value)
    if (seq === generation) {
      git.value = result.value
      gitCompatibility.value = result.compatibility
      gitWaiting.value = false
      if (result.value.state === 'no-git' || result.value.state === 'not-git' || result.value.state === 'unavailable') void loadGitEnv()
      else if (result.value.state === 'ready' && gitEnv.value && !gitEnv.value.installed) void loadGitEnv(true)
    }
  } catch (error) {
    if (seq === generation) {
      gitWaiting.value = runtimeUpdateRequired(error)
      if (!gitWaiting.value) {
        git.value = { ...(git.value ?? { branch: '', changed: 0, staged: 0, unstaged: 0, untracked: 0, conflicts: 0, ahead: 0, behind: 0, updatedAt: Date.now() }), state: 'unavailable', error: t('Git 状态暂时无法读取。') }
        void loadGitEnv()
      }
    }
  }
  finally { if (seq === generation) gitBusy = false }
}
function refresh() { metricsAt = 0; gitAt = 0; tick() }
function tick() {
  if (!visible()) return
  now.value = Date.now()
  const trackSpeed = props.session?.state === 'running' && ['claude', 'codex', 'pi', 'dsh'].includes(props.session?.agentId ?? '')
  if (now.value - metricsAt >= (trackSpeed ? 900 : running.value ? 5000 : 30000)) void loadMetrics()
  if (now.value - gitAt >= (gitCompatibility.value ? 30000 : running.value ? 5000 : 15000)) void loadGit()
}
watch(branchOpen, open => {
  if (open) {
    branchSearch.value = ''
    resetSwitchState()
    void refreshBranchPopover()
  } else if (!switchApplying.value) {
    resetSwitchState()
  }
})
watch(gitOpen, open => {
  if (open) {
    gitInitError.value = ''
    gitGuideNotice.value = ''
    gitGuideError.value = ''
    if (git.value?.state !== 'ready') void loadGitEnv()
  }
})
watch(() => [workspaceId.value, props.runtime.state] as const, ([id], previous) => {
  generation++; branchGeneration++; metricsWaiting.value = false; gitWaiting.value = false; gitCompatibility.value = false; metricsBusy.value = false; gitBusy = false; metricError.value = ''; if (!previous || id !== previous[0]) { metrics.value = null; git.value = null; repository.value = null; branchSearch.value = ''; branchLoadError.value = ''; gitInitError.value = ''; gitGuideNotice.value = ''; gitGuideError.value = ''; gitInitializing.value = false; resetSwitchState(); usageOpen.value = false; timeOpen.value = false; gitOpen.value = false; branchOpen.value = false }; refresh()
}, { immediate: true })
watch(() => props.active, active => { if (active) gitEnv.value = null })
watch(() => [props.session?.state, props.latestRun?.id, props.latestRun?.endedAt, props.active, props.available], refresh)
function activate() { if (!document.hidden) refresh() }
onMounted(() => { timer = setInterval(tick, 1000); window.addEventListener('focus', activate); document.addEventListener('visibilitychange', activate) })
onUnmounted(() => { disposed = true; generation++; branchGeneration++; clearInterval(timer); window.removeEventListener('focus', activate); document.removeEventListener('visibilitychange', activate) })
</script>
<template>
  <div class="session-status-bar" role="group" :aria-label="t('会话状态栏')" :data-agent="session?.agentId">
    <div v-if="showGit" class="session-status-git-group">
      <BPopover v-if="git?.state === 'ready'" v-model:open="branchOpen" class="session-status-popover session-branch-popover" :label="t('切换分支')" side="top" align="start" :width="320" @open-auto-focus.prevent="branchHeading?.focus({ preventScroll: true })">
        <template #trigger>
          <BButton variant="ghost" size="sm" class="session-status-git session-status-branch-trigger" :aria-label="t('切换分支')" :aria-description="gitSummary">
            <GitBranch aria-hidden="true" />
            <span class="session-status-branch" data-ready>{{ gitLabel }}<span v-if="git.changed" :aria-label="t('有未提交改动')">*</span></span>
            <ChevronDown class="session-branch-chevron" aria-hidden="true" />
          </BButton>
        </template>
        <header class="session-usage-header session-branch-header">
          <div class="session-branch-title">
            <ActionButton v-if="switchTarget" size="sm" variant="ghost" icon-only :label="t('返回分支列表')" :disabled="switchApplying" @click="resetSwitchState"><ChevronLeft aria-hidden="true" /></ActionButton>
            <h2 ref="branchHeading" tabindex="-1">{{ t('切换分支') }}</h2>
          </div>
          <div class="session-usage-actions">
            <ActionButton v-if="!switchTarget" size="sm" variant="ghost" icon-only :label="t('刷新')" :hint="t('刷新')" :disabled="!available || branchLoading" :aria-busy="branchLoading" @click="refreshBranchPopover()"><RefreshCw aria-hidden="true" /></ActionButton>
            <ActionButton size="sm" variant="ghost" icon-only :label="t('关闭')" :disabled="switchApplying" @click="branchOpen = false"><X aria-hidden="true" /></ActionButton>
          </div>
        </header>
        <div class="session-status-details session-branch-body">
          <template v-if="!switchTarget">
            <div v-if="branchLoading && !repository" class="session-branch-loading">
              <BSpinner size="sm" :label="t('读取分支列表')" />
              <span>{{ t('读取分支列表…') }}</span>
            </div>
            <p v-else-if="branchLoadError" role="alert" class="session-branch-error">{{ branchLoadError }}</p>
            <template v-else-if="repository?.isGit">
              <p v-if="switchBlockReason" role="status" class="session-branch-warn">{{ switchBlockReason }}</p>
              <BSearchField v-if="localBranches.length > 5" v-model="branchSearch" :label="t('搜索本地分支')" hidden-label :placeholder="t('搜索本地分支')" />
              <BScrollArea v-if="filteredBranches.length || (!repository.currentRef && git.changed)" :label="t('本地分支')" class="session-branch-scroll">
                <div class="session-branch-list" role="listbox" :aria-label="t('本地分支')">
                  <div v-if="!repository.currentRef && git.changed" class="session-branch-entry" data-current>
                    <div class="session-branch-item" data-current>
                      <span class="session-branch-check" aria-hidden="true"><Check /></span>
                      <span class="session-branch-name">{{ t('分离 HEAD') }}</span>
                      <code v-if="repository.head" class="session-branch-oid">{{ repository.head.slice(0, 7) }}</code>
                    </div>
                    <div class="session-branch-dirty">
                      <span class="session-branch-chips">
                        <span v-for="kind in gitChanges" :key="kind.key" class="session-branch-chip" :data-kind="kind.key" :aria-label="`${kind.label} ${kind.count}`">{{ kind.mark }}{{ kind.count }}</span>
                        <span v-if="!gitChanges.length" class="session-branch-chip">{{ t('{0} 项改动', { 0: git.changed }) }}</span>
                      </span>
                      <span class="session-branch-dirty-hint"><Lock aria-hidden="true" />{{ t('暂不可切换') }}</span>
                    </div>
                  </div>
                  <div
                    v-for="item in filteredBranches"
                    :key="item.ref"
                    class="session-branch-entry"
                    :data-current="item.ref === repository.currentRef || undefined"
                  >
                    <button
                      type="button"
                      class="session-branch-item"
                      :data-current="item.ref === repository.currentRef || undefined"
                      :data-locked="(item.ref !== repository.currentRef && branchItemDisabled(item)) || undefined"
                      :aria-current="item.ref === repository.currentRef ? 'true' : undefined"
                      :disabled="branchItemDisabled(item)"
                      :aria-description="branchItemTitle(item)"
                      @click="prepareSwitch(item)"
                    >
                      <span class="session-branch-check" aria-hidden="true">
                        <Check v-if="item.ref === repository.currentRef" />
                      </span>
                      <span class="session-branch-name">{{ item.name }}</span>
                      <span v-if="item.worktrees.length && item.ref !== repository.currentRef" class="session-branch-tag">worktree</span>
                      <code v-else class="session-branch-oid">{{ item.oid.slice(0, 7) }}</code>
                    </button>
                    <div v-if="item.ref === repository.currentRef && git.changed" class="session-branch-dirty">
                      <span class="session-branch-chips">
                        <span v-for="kind in gitChanges" :key="kind.key" class="session-branch-chip" :data-kind="kind.key" :aria-label="`${kind.label} ${kind.count}`">{{ kind.mark }}{{ kind.count }}</span>
                        <span v-if="!gitChanges.length" class="session-branch-chip">{{ t('{0} 项改动', { 0: git.changed }) }}</span>
                      </span>
                      <span class="session-branch-dirty-hint"><Lock aria-hidden="true" />{{ t('暂不可切换') }}</span>
                    </div>
                  </div>
                </div>
              </BScrollArea>
              <p v-else class="session-status-note">{{ branchSearch.trim() ? t('没有匹配的本地分支。') : t('暂无本地分支。') }}</p>
              <div class="session-git-footer session-branch-footer">
                <span class="session-branch-count">{{ t('{0} 个本地分支', { 0: localBranches.length }) }}</span>
                <BButton size="sm" variant="secondary" class="session-popover-btn" @click="branchOpen = false; emit('changes')"><GitCompare aria-hidden="true" />{{ t('查看改动') }}</BButton>
              </div>
            </template>
          </template>
          <template v-else>
            <div class="session-branch-route">
              <span class="session-branch-route-from">{{ repository?.currentRef?.replace(/^refs\/heads\//, '') || t('分离 HEAD') }}</span>
              <span class="session-branch-route-arrow" aria-hidden="true">→</span>
              <strong class="session-branch-route-to">{{ switchTarget.name }}</strong>
            </div>
            <div v-if="switchBusy" class="session-branch-loading">
              <BSpinner size="sm" :label="switchApplying ? t('正在切换分支') : t('正在校验切换条件')" />
              <span>{{ switchApplying ? t('正在切换分支…') : t('正在校验切换条件…') }}</span>
            </div>
            <template v-else-if="switchError">
              <p role="alert" class="session-branch-error">{{ switchError }}</p>
              <div class="session-git-footer session-branch-confirm-actions">
                <BButton v-if="git.changed" size="sm" variant="secondary" @click="branchOpen = false; emit('changes')">{{ t('查看改动') }}</BButton>
                <BButton size="sm" variant="primary" @click="recheckSwitch">{{ t('重新检查') }}</BButton>
              </div>
            </template>
            <template v-else-if="switchPlan">
              <p role="status" class="session-branch-ok">
                {{ switchPlan.files.length ? t('校验通过，将更新 {0} 个文件。', { 0: switchPlan.files.length }) : t('校验通过，两个分支文件完全一致。') }}
              </p>
              <BScrollArea v-if="switchPlan.files.length" :label="t('分支切换文件')" class="session-branch-files">
                <div v-for="file in switchPlan.files" :key="file.path" class="session-branch-file-row">
                  <code>{{ file.path }}</code>
                  <span class="session-branch-file-status">{{ file.status }}</span>
                </div>
              </BScrollArea>
              <p v-if="unsaved.length" role="alert" class="session-branch-error">{{ t('出现了未保存文件，请先保存或放弃修改，再重新检查。') }}</p>
              <div class="session-git-footer session-branch-confirm-actions">
                <BButton size="sm" variant="primary" :disabled="switchBusy || !!unsaved.length || running || externalConfirmed" @click="confirmSwitch">{{ t('确认切换') }}</BButton>
              </div>
            </template>
          </template>
        </div>
      </BPopover>
      <BPopover v-if="git?.state !== 'ready' || hasGitStats" v-model:open="gitOpen" class="session-status-popover session-git-popover" :label="t('工作目录 Git')" side="top" align="start" :width="320" @open-auto-focus.prevent="gitHeading?.focus({ preventScroll: true })">
        <template #trigger>
          <BButton variant="ghost" size="sm" class="session-status-git" :data-attention="gitAttention" :aria-label="t('查看 Git 状态')" :aria-description="gitSummary">
            <template v-if="git?.state !== 'ready'">
              <GitBranch aria-hidden="true" />
              <span class="session-status-branch" :data-attention="gitAttention">{{ gitLabel }}</span>
            </template>
            <template v-else>
              <span v-if="gitChanges.length || (git.changed && !git.counts)" class="session-status-changes"><span v-for="kind in gitChanges" :key="kind.key" class="session-status-change" :data-kind="kind.key" :aria-label="`${kind.label} ${kind.count}`">{{ kind.mark }}{{ kind.count }}</span><span v-if="git.changed && !git.counts" :aria-description="t('重启后台后可查看改动分类')">{{ git.changed }} {{ t('项') }}</span></span>
              <span v-if="git.ahead || git.behind" class="session-status-ahead">↑{{ git.ahead }} ↓{{ git.behind }}</span>
            </template>
          </BButton>
        </template>
        <header class="session-usage-header session-branch-header">
          <h2 ref="gitHeading" tabindex="-1">{{ t('工作目录 Git') }}</h2>
          <div class="session-usage-actions">
            <ActionButton size="sm" variant="ghost" icon-only :label="t('刷新')" :hint="t('刷新')" :disabled="!available || gitBusy || gitEnvLoading" :aria-busy="gitBusy || gitEnvLoading" @click="gitMissing ? recheckGitEnvironment() : loadGit(true)"><RefreshCw aria-hidden="true" /></ActionButton>
            <ActionButton size="sm" variant="ghost" icon-only :label="t('关闭')" @click="gitOpen = false"><X aria-hidden="true" /></ActionButton>
          </div>
        </header>
        <div class="session-status-details session-git-body">
          <p v-if="!gitMissing && (!available || gitWaiting || git?.error)" role="status" class="session-branch-warn">{{ !available ? runtime.state === 'updating' ? t('正在更新后台，显示上次状态。') : t('后台未连接，显示上次状态。') : gitWaiting ? t('旧后台尚不支持 Git 状态接口，更新后自动读取。') : git?.error }}</p>
          <template v-if="git?.state === 'ready'">
            <section class="session-git-hero">
              <div class="session-git-hero-row">
                <span class="session-git-hero-branch">
                  <GitBranch aria-hidden="true" />
                  <strong>{{ git.branch || 'Git' }}</strong>
                </span>
                <span v-if="git.ahead || git.behind" class="session-git-sync-pill">↑{{ git.ahead }} ↓{{ git.behind }}</span>
                <span v-else-if="!git.changed" class="session-git-clean-pill">{{ t('工作目录干净') }}</span>
              </div>
              <div class="session-git-hero-cwd">
                <Folder aria-hidden="true" />
                <span>{{ workspaceCwd }}</span>
              </div>
            </section>
            <section v-if="git.changed" class="session-git-section">
              <div class="session-git-section-head">
                <span class="session-git-section-title">{{ t('工作区改动') }}</span>
                <span class="session-git-stage-pill">{{ t('已暂存') }} {{ git.staged }} · {{ t('未暂存') }} {{ git.unstaged }}</span>
              </div>
              <div class="session-git-total">
                <strong>{{ git.changed }}</strong>
                <span>{{ t('项改动') }}</span>
              </div>
              <div v-if="gitChanges.length" class="session-git-seg-bar" aria-hidden="true">
                <span
                  v-for="kind in gitChanges"
                  :key="kind.key"
                  class="session-git-seg-slice"
                  :data-kind="kind.key"
                  :style="{ flexGrow: kind.count }"
                />
              </div>
              <ul v-if="gitChanges.length" class="session-git-breakdown">
                <li v-for="kind in gitChanges" :key="kind.key" class="session-git-breakdown-row">
                  <span class="session-git-mark" :data-kind="kind.key" aria-hidden="true">{{ kind.mark }}</span>
                  <span class="session-git-kind-label">{{ kind.label }}</span>
                  <span class="session-git-kind-bar" aria-hidden="true">
                    <i :data-kind="kind.key" :style="{ width: `${Math.max(4, (kind.count / gitChangeSum) * 100)}%` }" />
                  </span>
                  <span class="session-git-kind-val">{{ kind.count }}</span>
                </li>
              </ul>
            </section>
            <p v-if="gitCompatibility" class="session-status-note">{{ t('正在使用旧后台的 Git 读取接口，重命名可能分别计为新增和删除。') }}</p>
            <div class="session-git-footer session-git-popover-footer">
              <BButton size="sm" variant="ghost" class="session-popover-btn" @click="gitOpen = false; branchOpen = true"><GitBranch aria-hidden="true" />{{ t('切换分支') }}</BButton>
              <BButton size="sm" variant="primary" class="session-popover-btn" @click="gitOpen = false; emit('changes')"><GitCompare aria-hidden="true" />{{ t('查看改动') }}</BButton>
            </div>
          </template>
          <template v-else>
            <div class="session-git-hero-cwd">
              <Folder aria-hidden="true" />
              <span>{{ workspaceCwd }}</span>
            </div>
            <template v-if="gitMissing">
              <section class="session-git-guide">
                <strong>{{ t('未检测到 Git') }}</strong>
                <p class="session-status-note">{{ gitEnv?.custom ? t('请在「设置 → 终端与 Git」中检查 Git 路径。') : t('安装 Git 后可启用分支切换、代码差异查看、提交与独立副本。') }}</p>
              </section>
              <p v-if="gitGuideNotice" role="status" class="session-branch-warn">{{ gitGuideNotice }}</p>
              <p v-if="gitGuideError" role="alert" class="session-branch-error">{{ gitGuideError }}</p>
              <div class="session-git-footer session-git-guide-actions">
                <BButton size="sm" variant="ghost" class="session-popover-btn" :loading="gitEnvLoading || gitBusy" @click="recheckGitEnvironment">{{ t('重新检测') }}</BButton>
                <div v-if="!gitEnv?.custom" class="session-git-guide-primary">
                  <BButton v-if="gitEnv?.canInstallClt ?? isMac" size="sm" variant="ghost" class="session-popover-btn" @click="openGitDownload"><ExternalLink aria-hidden="true" />{{ t('下载 Git') }}</BButton>
                  <BButton v-if="gitEnv?.canInstallClt ?? isMac" size="sm" variant="primary" class="session-popover-btn" :loading="installingGitClt" @click="installGitClt"><Download aria-hidden="true" />{{ t('安装命令行工具') }}</BButton>
                  <BButton v-else size="sm" variant="primary" class="session-popover-btn" @click="openGitDownload"><Download aria-hidden="true" />{{ t('下载 Git') }}</BButton>
                </div>
              </div>
            </template>
            <template v-else-if="gitNotRepo">
              <section class="session-git-guide">
                <strong>{{ t('当前目录不属于 Git 仓库') }}</strong>
                <p class="session-status-note">{{ t('初始化 Git 仓库后可追踪文件改动、切换分支、审阅差异并提交。') }}</p>
              </section>
              <p v-if="gitGuideNotice" role="status" class="session-branch-ok">{{ gitGuideNotice }}</p>
              <p v-if="initBlockReason" role="status" class="session-branch-warn">{{ initBlockReason }}</p>
              <p v-if="gitInitError" role="alert" class="session-branch-error">{{ gitInitError }}</p>
              <div class="session-git-footer session-git-guide-actions">
                <BButton size="sm" variant="primary" class="session-popover-btn" :loading="gitInitializing" :disabled="!available || !!initBlockReason || gitInitializing" @click="initRepository">
                  <GitBranch aria-hidden="true" />{{ t('初始化 Git 仓库') }}
                </BButton>
              </div>
            </template>
            <div v-else-if="gitEnvLoading" class="session-branch-loading">
              <BSpinner size="sm" :label="t('正在检测 Git 环境')" />
              <span>{{ t('正在检测 Git 环境…') }}</span>
            </div>
          </template>
        </div>
      </BPopover>
    </div>
    <BPopover v-if="session" v-model:open="usageOpen" class="session-status-popover" :label="usageTitle" side="top" align="center" :width="340" @open-auto-focus.prevent="usageHeading?.focus({ preventScroll: true })">
      <template #trigger>
        <BButton variant="ghost" size="sm" class="session-status-usage" :aria-description="outputRate ? outputRate.label + ' ' + outputRate.value : undefined" :aria-label="t('查看上下文与 token 用量')" :data-stale="stale || undefined">
          <span class="session-status-metric">
            <span class="session-context-label">{{ t('上下文') }}</span>
            <svg class="session-context-ring" viewBox="0 0 16 16" aria-hidden="true"><circle class="session-context-track" cx="8" cy="8" r="6" /><circle v-if="contextProgress !== null && contextProgress > 0" class="session-context-fill" cx="8" cy="8" r="6" pathLength="100" :stroke-dasharray="`${contextProgress} 100`" transform="rotate(-90 8 8)" /></svg>
            <span class="session-context-value">{{ percentage === null ? context ? tokenCount(context.used) : metricsWaiting ? t('待更新') : '—' : `${percentage}%` }}</span>
          </span>
          <span class="session-status-metric"><Coins aria-hidden="true" /><span>{{ tokenCount(usage?.tokens?.total) }} tok</span></span>
          <span v-if="outputRate" class="session-status-metric session-output-rate" :data-live="liveRate ? true : undefined"><Zap v-if="liveRate || outputRate.precise" aria-hidden="true" />{{ outputRate.compact }}</span>
        </BButton>
      </template>
      <header class="session-usage-header">
        <h2 ref="usageHeading" tabindex="-1">{{ usageTitle }}</h2>
        <div class="session-usage-actions">
          <ActionButton size="sm" variant="ghost" icon-only :label="t('刷新会话用量')" :hint="t('刷新')" :disabled="!available || metricsBusy" :aria-busy="metricsBusy" @click="loadMetrics(true)"><RefreshCw aria-hidden="true" /></ActionButton>
          <ActionButton size="sm" variant="ghost" icon-only :label="t('关闭')" @click="usageOpen = false"><X aria-hidden="true" /></ActionButton>
        </div>
      </header>
      <div class="session-status-details">
        <p v-if="stale" role="status">{{ !available ? runtime.state === 'updating' ? t('正在更新后台，显示上次读数。') : t('后台未连接，显示上次读数。') : metricError || metrics?.usageError }}</p>
        <SessionUsageChart :output-rate="outputRate" :tokens="usage?.tokens" :context="context" show-context :total-label="t('累计 Token')" />
        <p v-if="usage?.updatedAt" class="session-status-note">{{ new Date(usage.updatedAt).toLocaleTimeString() }} {{ t('更新') }}</p>
      </div>
    </BPopover>
    <BPopover v-if="session" v-model:open="timeOpen" class="session-status-popover" :label="t('运行时长')" side="top" align="end" :width="300" @open-auto-focus.prevent="timeHeading?.focus({ preventScroll: true })">
      <template #trigger><BButton variant="ghost" size="sm" class="session-status-time" :aria-label="t('查看运行时长')" :data-running="running || externalConfirmed || undefined"><Clock3 aria-hidden="true" /><span v-if="external">{{ externalConfirmed ? t('{0} 运行中', { 0: agentLabel }) : external.state === 'unconfirmed' ? t('{0} 待确认', { 0: agentLabel }) : t('已运行') }} {{ duration(externalSessionMs) }}</span><span v-else><span class="session-time-label">{{ running ? t('运行中') : t('已运行') }} </span>{{ executionMs === null ? '—' : duration(executionMs) }}</span></BButton></template>
      <header class="session-usage-header">
        <h2 ref="timeHeading" tabindex="-1">{{ t('运行时长') }}</h2>
        <div class="session-usage-actions">
          <ActionButton size="sm" variant="ghost" icon-only :label="t('关闭')" @click="timeOpen = false"><X aria-hidden="true" /></ActionButton>
        </div>
      </header>
      <div class="session-status-details"><p v-if="external" class="session-status-note">{{ t('当前轮次由') }} {{ agentLabel }} {{ t('客户端执行，') }}{{ external.endedAt ? t('已读取原生结束记录') : externalConfirmed ? t('已读取原生开始记录') : t('尚未读取到结束记录') }}。<template v-if="!external.endedAt">{{ t('如需停止，请在原客户端操作。') }}</template></p><dl><template v-if="external"><dt>{{ t('会话累计运行') }}</dt><dd>{{ duration(externalSessionMs) }}</dd><dt>{{ external.endedAt ? t('原生最近一轮') : t('当前一轮') }}</dt><dd>{{ duration(externalTurnMs) }}</dd><template v-if="external.completedTurns"><dt>{{ t('原生已完成轮数') }}</dt><dd>{{ external.completedTurns }}</dd></template></template><dt>{{ external ? t('Kona 累计执行') : t('累计运行') }}</dt><dd>{{ executionMs === null ? t('未提供') : duration(executionMs) }}</dd><dt>{{ external ? t('Kona 最近一轮') : running ? t('当前一轮') : t('最近一轮') }}</dt><dd>{{ turnMs === null ? t('尚未运行') : duration(turnMs) }}</dd><dt>{{ t('Kona 运行轮数') }}</dt><dd>{{ metrics?.timing.runs ?? 0 }}</dd></dl></div>
    </BPopover>
  </div>
</template>
<style>
.session-status-bar { display: flex; align-items: center; flex-wrap: wrap; gap: 0 6px; min-width: 0; padding: 0 2px 6px; color: var(--au-text-secondary); }
.workspace .session-status-bar > .au-button,
.workspace .session-status-git-group > .au-button { min-height: 28px; padding: 4px 6px; border-radius: var(--au-radius-small); font-size: 12px; font-weight: 400; color: var(--au-text-secondary); gap: 6px; }
.session-status-git-group { display: inline-flex; align-items: center; flex-wrap: wrap; gap: 2px; max-width: 100%; min-width: 0; }
.session-status-branch-trigger { gap: 4px !important; }
.session-branch-chevron { width: 12px !important; height: 12px !important; opacity: .65; margin-left: -1px; }
.session-status-bar .lucide { width: 13px; height: 13px; flex: none; stroke-width: 1.6; }
.session-status-git { max-width: 100%; min-width: 0; flex-wrap: wrap; justify-content: flex-start; }
.session-status-branch { max-width: 150px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.session-status-branch[data-ready] { color: var(--au-accent); font-weight: 600; }
.session-status-git[data-attention='init'] .lucide,
.session-status-branch[data-attention='init'] { color: var(--au-accent); }
.session-status-git[data-attention='missing'] .lucide,
.session-status-branch[data-attention='missing'] { color: var(--au-warning); }
.session-status-changes { display: inline-flex; flex-wrap: wrap; gap: 6px; min-width: 0; font-variant-numeric: tabular-nums; }
.session-status-change, .session-status-ahead { white-space: nowrap; }
.session-status-change[data-kind='modified'], .session-status-change[data-kind='typeChanged'] { color: var(--au-warning); }
.session-status-change[data-kind='added'] { color: var(--au-success); }
.session-status-change[data-kind='deleted'], .session-status-change[data-kind='conflicted'] { color: var(--au-danger); }
.session-status-change[data-kind='renamed'], .session-status-change[data-kind='copied'] { color: var(--au-accent); }
.session-status-metric { display: inline-flex; align-items: center; gap: 5px; white-space: nowrap; }
.session-context-ring { width: 14px; height: 14px; flex: none; fill: none; stroke: currentColor; stroke-width: 2; }
.session-context-track { opacity: .25; }
.session-context-fill { stroke-linecap: round; }
.session-context-value { font-variant-numeric: tabular-nums; }
.session-usage-header { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 14px; }
.session-branch-header { margin-bottom: 10px; }
.session-branch-title { display: flex; align-items: center; gap: 4px; min-width: 0; }
.session-branch-title .au-button { color: var(--au-text-secondary); margin-left: -4px; width: 26px; min-width: 26px; height: 26px; min-height: 26px; --au-icon-size: 14px; }
.session-status-popover.au-popover {
  animation: none;
  -webkit-backdrop-filter: none;
  backdrop-filter: none;
  background: var(--au-surface);
}
.session-usage-header h2 { margin: 0; font-size: 13.5px; font-weight: 600; color: var(--au-text); outline: none; }
.session-usage-actions { display: flex; align-items: center; flex: none; gap: 2px; }
.session-usage-actions .au-button { color: var(--au-text-secondary); width: 26px; min-width: 26px; height: 26px; min-height: 26px; --au-icon-size: 14px; }
.workspace .session-status-bar > .session-status-usage { gap: 4px 14px; flex-wrap: wrap; height: auto; max-width: 100%; }
.session-output-rate { font-variant-numeric: tabular-nums; }
.session-output-rate .lucide { color: var(--au-accent); }
@media (max-width: 480px) {
  .workspace .session-status-bar:has(.session-output-rate) { column-gap: 0; }
  .workspace .session-status-bar > .session-status-usage:has(.session-output-rate) { column-gap: 8px; }
  .session-status-usage:has(.session-output-rate) .session-context-label,
  .session-status-bar:has(.session-output-rate) .session-time-label { display: none; }
}
.session-status-time { margin-left: auto; font-variant-numeric: tabular-nums; }
.session-status-time[data-running] .lucide { color: var(--au-accent); }
.session-status-usage[data-stale] { opacity: .65; }
.session-status-details { display: grid; gap: 12px; font-size: 12px; }
.session-status-details dl { display: grid; grid-template-columns: 1fr auto; gap: 8px 20px; margin: 0; }
.session-status-details dt { color: var(--au-text-secondary); }
.session-status-details dd { margin: 0; text-align: right; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.session-status-details p { margin: 0; line-height: 1.6; }
.session-status-note { color: var(--au-text-secondary); font-size: 12px; overflow-wrap: anywhere; }
.session-status-cwd { color: var(--au-text-secondary); font: 12px/1.5 var(--au-font-mono); overflow-wrap: anywhere; }
.session-git-footer { display: flex; justify-content: flex-end; align-items: center; gap: 8px; padding-top: 10px; border-top: 1px solid var(--au-line); }
.session-popover-btn.au-button { min-height: 28px; height: 28px; padding-inline: 10px; font-size: 12px; gap: 5px; }
.session-popover-btn .lucide { width: 13px; height: 13px; flex: none; }
.session-branch-body { gap: 10px; }
.session-branch-loading { display: flex; align-items: center; gap: 8px; color: var(--au-text-secondary); padding: 8px 0; }
.session-branch-warn { padding: 8px 10px; border-radius: var(--au-radius-control, 10px); background: color-mix(in srgb, var(--au-warning) 10%, var(--au-surface-muted)); color: var(--au-text); font-size: 12px; line-height: 1.5; }
.session-branch-popover .session-git-footer .au-button,
.session-git-popover .session-git-footer .au-button { font-size: 12px; }
.session-branch-error { padding: 8px 10px; border-radius: var(--au-radius-control, 10px); background: color-mix(in srgb, var(--au-danger) 10%, var(--au-surface-muted)); color: var(--au-danger); font-size: 12px; line-height: 1.5; overflow-wrap: anywhere; }
.session-branch-ok { padding: 8px 10px; border-radius: var(--au-radius-control, 10px); background: color-mix(in srgb, var(--au-success) 10%, var(--au-surface-muted)); color: var(--au-success); font-size: 12px; line-height: 1.5; }
.session-branch-scroll { max-height: 240px; margin-inline: -2px; }
.session-branch-list { display: grid; gap: 4px; padding: 1px 2px; }
.session-branch-entry { border-radius: var(--au-radius-control, 10px); transition: background-color var(--au-duration); }
.session-branch-entry[data-current] { background: var(--au-surface-muted); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--au-accent) 24%, var(--au-line)); }
.session-branch-item { display: flex; align-items: center; gap: 7px; width: 100%; min-height: 32px; padding: 6px 10px; border: 0; border-radius: var(--au-radius-control, 10px); background: transparent; color: var(--au-text); font: inherit; text-align: left; cursor: pointer; transition: background-color var(--au-duration), opacity var(--au-duration); }
.session-branch-item:hover:not(:disabled) { background: var(--au-item-hover); }
.session-branch-item:focus-visible { outline: 2px solid var(--au-accent); outline-offset: -2px; }
.session-branch-item[data-current] { color: var(--au-text); font-weight: 600; cursor: default; }
.session-branch-item[data-current] .session-branch-check { color: var(--au-accent); }
.session-branch-item[data-locked] { opacity: .52; cursor: not-allowed; }
.session-branch-dirty { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 6px 8px; padding: 0 10px 8px 31px; }
.session-branch-chips { display: inline-flex; align-items: center; flex-wrap: wrap; gap: 4px; font-variant-numeric: tabular-nums; }
.session-branch-chip { display: inline-flex; align-items: center; padding: 1px 6px; border-radius: 999px; background: color-mix(in srgb, var(--au-text) 7%, transparent); color: var(--au-text-secondary); font-size: 11px; font-weight: 550; line-height: 1.4; }
.session-branch-chip[data-kind='modified'], .session-branch-chip[data-kind='typeChanged'] { background: color-mix(in srgb, var(--au-warning) 14%, transparent); color: var(--au-warning); }
.session-branch-chip[data-kind='added'] { background: color-mix(in srgb, var(--au-success) 14%, transparent); color: var(--au-success); }
.session-branch-chip[data-kind='deleted'], .session-branch-chip[data-kind='conflicted'] { background: color-mix(in srgb, var(--au-danger) 13%, transparent); color: var(--au-danger); }
.session-branch-chip[data-kind='renamed'], .session-branch-chip[data-kind='copied'] { background: color-mix(in srgb, var(--au-accent) 14%, transparent); color: var(--au-accent); }
.session-branch-dirty-hint { display: inline-flex; align-items: center; gap: 3px; color: var(--au-text-tertiary); font-size: 11px; white-space: nowrap; }
.session-branch-dirty-hint .lucide { width: 11px; height: 11px; flex: none; }
.session-branch-check { display: inline-flex; align-items: center; justify-content: center; width: 14px; height: 14px; flex: none; }
.session-branch-check .lucide { width: 13px; height: 13px; stroke-width: 2.2; }
.session-branch-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.session-branch-oid { flex: none; color: var(--au-text-tertiary); font: 11px/1.2 var(--au-font-mono); }
.session-branch-tag { flex: none; padding: 1px 6px; border-radius: 999px; background: var(--au-fill-quaternary); color: var(--au-text-secondary); font-size: 11px; }
.session-branch-footer { justify-content: space-between; }
.session-branch-count { color: var(--au-text-tertiary); font-size: 11.5px; }
.session-branch-route { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; padding: 8px 10px; border-radius: var(--au-radius-control, 10px); background: var(--au-surface-muted); font-size: 12px; }
.session-branch-route-from { color: var(--au-text-secondary); }
.session-branch-route-arrow { color: var(--au-text-tertiary); }
.session-branch-route-to { color: var(--au-text); overflow-wrap: anywhere; }
.session-branch-files { max-height: 136px; border: 1px solid var(--au-line); border-radius: var(--au-radius-small); }
.session-branch-file-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 4px 8px; font-size: 11px; }
.session-branch-file-row + .session-branch-file-row { border-top: 1px solid var(--au-line); }
.session-branch-file-row code { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-family: var(--au-font-mono); color: var(--au-text); }
.session-branch-file-status { flex: none; color: var(--au-text-secondary); font-family: var(--au-font-mono); font-weight: 600; }
.session-branch-confirm-actions { justify-content: flex-end; }
.session-git-body { gap: 12px; }
.session-git-hero { display: grid; gap: 6px; padding: 10px 12px; border-radius: var(--au-radius-control, 10px); background: var(--au-surface-muted); min-width: 0; }
.session-git-hero-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-width: 0; }
.session-git-hero-branch { display: inline-flex; align-items: center; gap: 6px; min-width: 0; }
.session-git-hero-branch .lucide { width: 14px; height: 14px; color: var(--au-accent); flex: none; }
.session-git-hero-branch strong { font-size: 13px; font-weight: 600; color: var(--au-text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.session-git-sync-pill,
.session-git-clean-pill,
.session-git-stage-pill { flex: none; padding: 1px 7px; border-radius: 999px; font-size: 11px; font-variant-numeric: tabular-nums; white-space: nowrap; }
.session-git-sync-pill { background: var(--au-surface); color: var(--au-text-secondary); }
.session-git-clean-pill { background: color-mix(in srgb, var(--au-success) 14%, transparent); color: var(--au-success); font-weight: 550; }
.session-git-stage-pill { background: var(--au-surface-muted); color: var(--au-text-secondary); }
.session-git-hero-cwd { display: flex; align-items: center; gap: 6px; min-width: 0; color: var(--au-text-tertiary); font: 11px/1.4 var(--au-font-mono); }
.session-git-hero-cwd .lucide { width: 12px; height: 12px; flex: none; opacity: .75; }
.session-git-hero-cwd span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.session-git-section { display: grid; gap: 8px; min-width: 0; }
.session-git-section-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.session-git-section-title { font-size: 12px; font-weight: 500; color: var(--au-text-secondary); }
.session-git-total { display: flex; align-items: baseline; gap: 5px; font-variant-numeric: tabular-nums; }
.session-git-total strong { font-size: 22px; line-height: 1.1; font-weight: 650; letter-spacing: -0.025em; color: var(--au-text); }
.session-git-total span { font-size: 12px; color: var(--au-text-secondary); }
.session-git-seg-bar { display: flex; align-items: center; gap: 2px; height: 7px; border-radius: 999px; overflow: hidden; }
.session-git-seg-slice { flex: 0 1 0%; min-width: 4px; height: 100%; border-radius: 2px; background: var(--au-text-tertiary); }
.session-git-seg-slice:first-child { border-start-start-radius: 999px; border-end-start-radius: 999px; }
.session-git-seg-slice:last-child { border-start-end-radius: 999px; border-end-end-radius: 999px; }
.session-git-breakdown { display: grid; gap: 5px; margin: 2px 0 0; padding: 0; list-style: none; }
.session-git-breakdown-row { display: grid; grid-template-columns: 18px minmax(42px, auto) minmax(40px, 1fr) auto; align-items: center; gap: 8px; font-size: 12px; }
.session-git-mark { display: inline-flex; align-items: center; justify-content: center; width: 18px; height: 18px; border-radius: 5px; background: color-mix(in srgb, var(--au-text) 8%, transparent); color: var(--au-text-secondary); font: 600 10.5px/1 var(--au-font-mono); }
.session-git-mark[data-kind='modified'], .session-git-mark[data-kind='typeChanged'] { background: color-mix(in srgb, var(--au-warning) 15%, transparent); color: var(--au-warning); }
.session-git-mark[data-kind='added'] { background: color-mix(in srgb, var(--au-success) 15%, transparent); color: var(--au-success); }
.session-git-mark[data-kind='deleted'], .session-git-mark[data-kind='conflicted'] { background: color-mix(in srgb, var(--au-danger) 14%, transparent); color: var(--au-danger); }
.session-git-mark[data-kind='renamed'], .session-git-mark[data-kind='copied'] { background: color-mix(in srgb, var(--au-accent) 15%, transparent); color: var(--au-accent); }
.session-git-kind-label { color: var(--au-text-secondary); white-space: nowrap; }
.session-git-kind-bar { display: block; height: 5px; border-radius: 3px; background: var(--au-surface-muted); overflow: hidden; }
.session-git-kind-bar > i { display: block; height: 100%; border-radius: 3px; background: var(--au-text-tertiary); }
.session-git-seg-slice[data-kind='modified'], .session-git-seg-slice[data-kind='typeChanged'],
.session-git-kind-bar > i[data-kind='modified'], .session-git-kind-bar > i[data-kind='typeChanged'] { background: var(--au-warning); }
.session-git-seg-slice[data-kind='added'],
.session-git-kind-bar > i[data-kind='added'] { background: var(--au-success); }
.session-git-seg-slice[data-kind='deleted'], .session-git-seg-slice[data-kind='conflicted'],
.session-git-kind-bar > i[data-kind='deleted'], .session-git-kind-bar > i[data-kind='conflicted'] { background: var(--au-danger); }
.session-git-seg-slice[data-kind='renamed'], .session-git-seg-slice[data-kind='copied'],
.session-git-kind-bar > i[data-kind='renamed'], .session-git-kind-bar > i[data-kind='copied'] { background: var(--au-accent); }
.session-git-kind-val { text-align: right; font-variant-numeric: tabular-nums; font-weight: 550; color: var(--au-text); min-width: 24px; }
.session-git-popover-footer { justify-content: space-between; }
.session-git-guide { display: grid; gap: 4px; padding: 10px 12px; border-radius: var(--au-radius-control, 10px); background: var(--au-surface-muted); }
.session-git-guide strong { font-size: 12.5px; font-weight: 600; color: var(--au-text); }
.session-git-guide-actions { justify-content: space-between; flex-wrap: wrap; }
.session-git-guide-actions:has(> :only-child) { justify-content: flex-end; }
.session-git-guide-primary { display: inline-flex; align-items: center; gap: 6px; margin-left: auto; }
@media (max-width: 767px) { .workspace .session-status-bar > .au-button, .workspace .session-status-git-group > .au-button { min-height: 44px; } .session-status-git { max-width: 100%; } .session-branch-item { min-height: 38px; } }
</style>
