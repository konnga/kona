<script setup lang="ts">
import { t, liveI18n } from '../i18n'
import ActionButton from './ActionButton.vue'
import SessionUsageChart from './SessionUsageChart.vue'
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { BButton, BPopover } from '@buddy-ui/vue'
import { Clock3, Coins, GitBranch, RefreshCw, X } from '@lucide/vue'
import type { AgentInfo, Session } from '../../../shared/protocol'
import type { SessionGit, SessionGitCounts, SessionMetrics } from '../../../shared/session-metrics'
import { readSessionGit } from '../session-status-read'
import { runtimeUpdateRequired, type RuntimeStatus } from '../../../shared/runtime'
import { isScratchProject } from '../../../shared/workspace'
import type { NativeTurnActivity } from '../../../shared/native-history'
import type { TaskRun } from '../../../shared/tasks'
const props = defineProps<{ nativeActivity?: NativeTurnActivity | null; session: Session; agent: AgentInfo | undefined; available: boolean; runtime: RuntimeStatus; active: boolean; latestRun: TaskRun | undefined }>()
const emit = defineEmits<{ changes: [] }>()
const metrics = ref<SessionMetrics | null>(null), git = ref<SessionGit | null>(null), now = ref(Date.now()), metricError = ref('')
const metricsWaiting = ref(false), gitWaiting = ref(false), gitCompatibility = ref(false)
const metricsBusy = ref(false)
const usageOpen = ref(false), timeOpen = ref(false), gitOpen = ref(false)
const usageHeading = ref<HTMLHeadingElement>()
const gitHeading = ref<HTMLHeadingElement>()
const timeHeading = ref<HTMLHeadingElement>()
const running = computed(() => ['starting', 'running', 'awaiting', 'stopping'].includes(props.session.state))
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
const context = computed(() => usage.value?.context)
const percentage = computed(() => context.value?.limit ? Math.round(context.value.used / context.value.limit * 100) : null)
const contextProgress = computed(() => context.value?.limit ? Math.min(100, Math.max(0, context.value.used / context.value.limit * 100)) : null)
const usageTitle = computed(() => t('{0} · 会话用量', { 0: props.agent?.name ?? props.session.agentId }))
const agentLabel = computed(() => props.agent?.name ?? props.session.agentId)
const tokenCount = (value: number | null | undefined) => value == null ? '—' : value >= 1e6 ? `${(value / 1e6).toFixed(1)}M` : value >= 1e3 ? `${(value / 1e3).toFixed(1)}k` : String(value)
function duration(ms: number) { const seconds = Math.max(0, Math.ceil(ms / 1000)); return seconds >= 3600 ? `${Math.floor(seconds / 3600)}h ${Math.floor(seconds % 3600 / 60)}m` : seconds >= 60 ? `${Math.floor(seconds / 60)}m ${seconds % 60}s` : `${seconds}s` }
const sampledNow = computed(() => metrics.value ? metrics.value.sampledAt + Math.max(0, now.value - receivedAt) : now.value)
const executionMs = computed(() => { const timing = metrics.value?.timing; return timing ? timing.executionMs + (running.value && timing.activeStartedAt ? Math.max(0, sampledNow.value - timing.activeStartedAt) : 0) : null })
const turnMs = computed(() => { const latest = props.latestRun ?? metrics.value?.timing.latest; return latest ? Math.max(0, (latest.endedAt ?? sampledNow.value) - latest.startedAt) : null })
const gitLabel = computed(() => gitWaiting.value && !git.value ? t('Git 等待更新') : !props.available && !git.value ? props.runtime.state === 'updating' ? t('Git 更新中') : t('Git 离线') : !git.value ? 'Git —' : git.value.state === 'not-git' ? t('非 Git') : git.value.state === 'unavailable' ? t('Git 待更新') : git.value.branch || 'Git')
const gitKinds: { key: keyof SessionGitCounts; mark: string; label: string }[] = liveI18n(() => ([
  { key: 'modified', mark: 'M', label: t('修改') }, { key: 'added', mark: 'A', label: t('新增') },
  { key: 'deleted', mark: 'D', label: t('删除') }, { key: 'renamed', mark: 'R', label: t('重命名') },
  { key: 'copied', mark: 'C', label: t('复制') }, { key: 'typeChanged', mark: 'T', label: t('类型变化') },
  { key: 'untracked', mark: '?', label: t('未跟踪') }, { key: 'conflicted', mark: '!', label: t('冲突') },
]))
const gitChanges = computed(() => gitKinds.map(kind => ({ ...kind, count: git.value?.counts?.[kind.key] ?? 0 })).filter(kind => kind.count > 0))
const gitSummary = computed(() => git.value?.state !== 'ready' ? gitLabel.value : `${git.value.branch} · ${git.value.changed ? gitChanges.value.length ? gitChanges.value.map(kind => `${kind.label} ${kind.count}`).join('，') : t('{0} 项改动', { 0: git.value.changed }) : t('工作目录干净')}`)
const stale = computed(() => !props.available || !!metricError.value || !!metrics.value?.usageError)
let generation = 0, disposed = false, gitBusy = false, metricsAt = 0, gitAt = 0, receivedAt = Date.now()
let timer: ReturnType<typeof setInterval> | undefined
function visible() { return props.active && props.available && !document.hidden && !disposed }
async function loadMetrics(force = false) {
  if (!visible() || metricsBusy.value || metricsWaiting.value && !force) return
  const seq = generation, id = props.session.id; metricsBusy.value = true; metricsAt = Date.now()
  try {
    if (!window.desktop?.sessionMetrics) { metricsWaiting.value = true; metricError.value = t('当前应用尚未提供统计接口，更新后自动读取。'); return }
    const value = await window.desktop.sessionMetrics(id, force)
    if (seq === generation && value.sessionId === props.session.id) { metrics.value = value; metricsWaiting.value = false; metricError.value = ''; receivedAt = Date.now(); now.value = Date.now() }
  } catch (error) { if (seq === generation) { metricsWaiting.value = runtimeUpdateRequired(error); metricError.value = metricsWaiting.value ? t('旧后台尚不支持此统计接口，更新后自动读取。') : t('会话状态暂时无法读取，请稍后刷新。') } }
  finally { if (seq === generation) metricsBusy.value = false }
}
async function loadGit(force = false) {
  if (isScratchProject(props.session.projectId) || !visible() || gitBusy || gitWaiting.value && !force) return
  const seq = generation, id = props.session.id; gitBusy = true; gitAt = Date.now()
  try {
    const result = await readSessionGit(window.desktop!, id, force, gitCompatibility.value)
    if (seq === generation) { git.value = result.value; gitCompatibility.value = result.compatibility; gitWaiting.value = false }
  } catch (error) {
    if (seq === generation) {
      gitWaiting.value = runtimeUpdateRequired(error)
      if (!gitWaiting.value) git.value = { ...(git.value ?? { branch: '', changed: 0, staged: 0, unstaged: 0, untracked: 0, conflicts: 0, ahead: 0, behind: 0, updatedAt: Date.now() }), state: 'unavailable', error: t('Git 状态暂时无法读取。') }
    }
  }
  finally { if (seq === generation) gitBusy = false }
}
function refresh() { metricsAt = 0; gitAt = 0; tick() }
function tick() {
  if (!visible()) return
  now.value = Date.now()
  if (now.value - metricsAt >= (running.value ? 5000 : 30000)) void loadMetrics()
  if (now.value - gitAt >= (gitCompatibility.value ? 30000 : running.value ? 5000 : 15000)) void loadGit()
}
watch(() => [props.session.id, props.runtime.state] as const, ([id], previous) => {
  generation++; metricsWaiting.value = false; gitWaiting.value = false; gitCompatibility.value = false; metricsBusy.value = false; gitBusy = false; metricError.value = ''; if (!previous || id !== previous[0]) { metrics.value = null; git.value = null; usageOpen.value = false; timeOpen.value = false; gitOpen.value = false }; refresh()
}, { immediate: true })
watch(() => [props.session.state, props.latestRun?.id, props.latestRun?.endedAt, props.active, props.available], refresh)
function activate() { if (!document.hidden) refresh() }
onMounted(() => { timer = setInterval(tick, 1000); window.addEventListener('focus', activate); document.addEventListener('visibilitychange', activate) })
onUnmounted(() => { disposed = true; generation++; clearInterval(timer); window.removeEventListener('focus', activate); document.removeEventListener('visibilitychange', activate) })
</script>
<template>
  <div class="session-status-bar" role="group" :aria-label="t('会话状态栏')" :data-agent="session.agentId">
    <BPopover v-if="!isScratchProject(session.projectId)" v-model:open="gitOpen" class="session-status-popover" :label="t('工作目录 Git')" side="top" align="start" :width="300" @open-auto-focus.prevent="gitHeading?.focus({ preventScroll: true })">
      <template #trigger>
        <BButton variant="ghost" size="sm" class="session-status-git" :aria-label="t('查看 Git 状态')" :aria-description="gitSummary" :title="gitSummary">
          <GitBranch aria-hidden="true" />
          <span class="session-status-branch" :data-ready="(git?.state === 'ready' && !!git.branch) || undefined">{{ gitLabel }}<span v-if="git?.state === 'ready' && git.changed" :aria-label="t('有未提交改动')">*</span></span>
          <span v-if="git?.state === 'ready'" class="session-status-changes"><span v-for="kind in gitChanges" :key="kind.key" class="session-status-change" :data-kind="kind.key" :title="`${kind.label} ${kind.count}`" :aria-label="`${kind.label} ${kind.count}`">{{ kind.mark }}{{ kind.count }}</span><span v-if="git.changed && !git.counts" :title="t('重启后台后可查看改动分类')">{{ git.changed }} {{ t('项') }}</span></span>
          <span v-if="git?.state === 'ready' && (git.ahead || git.behind)" class="session-status-ahead">↑{{ git.ahead }} ↓{{ git.behind }}</span>
        </BButton>
      </template>
      <header class="session-usage-header">
        <h2 ref="gitHeading" tabindex="-1">{{ t('工作目录 Git') }}</h2>
        <div class="session-usage-actions">
          <ActionButton size="sm" variant="ghost" icon-only :label="t('刷新')" :hint="t('刷新')" :disabled="!available || gitBusy" :aria-busy="gitBusy" @click="loadGit(true)"><RefreshCw aria-hidden="true" /></ActionButton>
          <ActionButton size="sm" variant="ghost" icon-only :label="t('关闭')" @click="gitOpen = false"><X aria-hidden="true" /></ActionButton>
        </div>
      </header>
      <div class="session-status-details">
        <p class="session-status-cwd">{{ session.cwd }}</p>
        <p v-if="!available || gitWaiting || git?.error" role="status">{{ !available ? runtime.state === 'updating' ? t('正在更新后台，显示上次状态。') : t('后台未连接，显示上次状态。') : gitWaiting ? t('旧后台尚不支持 Git 状态接口，更新后自动读取。') : git?.error }}</p>
        <template v-if="git?.state === 'ready'">
          <dl><dt>{{ t('分支') }}</dt><dd>{{ git.branch }}</dd><dt>{{ t('改动总数') }}</dt><dd>{{ git.changed }} {{ t('项') }}</dd><template v-for="kind in gitChanges" :key="kind.key"><dt>{{ kind.mark }} · {{ kind.label }}</dt><dd>{{ kind.count }}</dd></template><dt>{{ t('已暂存') }}</dt><dd>{{ git.staged }}</dd><dt>{{ t('未暂存') }}</dt><dd>{{ git.unstaged }}</dd></dl>
          <p v-if="gitCompatibility" class="session-status-note">{{ t('正在使用旧后台的 Git 读取接口，重命名可能分别计为新增和删除。') }}</p>
          <div class="session-git-footer">
            <BButton size="sm" variant="primary" @click="gitOpen = false; emit('changes')">{{ t('查看改动') }}</BButton>
          </div>
        </template>
        <p v-else-if="git?.state === 'not-git'" class="session-status-note">{{ t('当前目录不属于 Git 仓库。') }}</p>
      </div>
    </BPopover>
    <BPopover v-model:open="usageOpen" class="session-status-popover" :label="usageTitle" side="top" align="center" :width="340" @open-auto-focus.prevent="usageHeading?.focus({ preventScroll: true })">
      <template #trigger><BButton variant="ghost" size="sm" class="session-status-usage" :aria-label="t('查看上下文与 token 用量')" :data-stale="stale || undefined"><span class="session-status-metric" :title="t('上下文占用')"><span>{{ t('上下文') }}</span><svg class="session-context-ring" viewBox="0 0 16 16" aria-hidden="true"><circle class="session-context-track" cx="8" cy="8" r="6" /><circle v-if="contextProgress !== null && contextProgress > 0" class="session-context-fill" cx="8" cy="8" r="6" pathLength="100" :stroke-dasharray="`${contextProgress} 100`" transform="rotate(-90 8 8)" /></svg><span class="session-context-value">{{ percentage === null ? context ? tokenCount(context.used) : metricsWaiting ? t('待更新') : '—' : `${percentage}%` }}</span></span><span class="session-status-metric"><Coins aria-hidden="true" /><span>{{ tokenCount(usage?.tokens?.total) }} tok</span></span></BButton></template>
      <header class="session-usage-header">
        <h2 ref="usageHeading" tabindex="-1">{{ usageTitle }}</h2>
        <div class="session-usage-actions">
          <ActionButton size="sm" variant="ghost" icon-only :label="t('刷新会话用量')" :hint="t('刷新')" :disabled="!available || metricsBusy" :aria-busy="metricsBusy" @click="loadMetrics(true)"><RefreshCw aria-hidden="true" /></ActionButton>
          <ActionButton size="sm" variant="ghost" icon-only :label="t('关闭')" @click="usageOpen = false"><X aria-hidden="true" /></ActionButton>
        </div>
      </header>
      <div class="session-status-details">
        <p v-if="stale" role="status">{{ !available ? runtime.state === 'updating' ? t('正在更新后台，显示上次读数。') : t('后台未连接，显示上次读数。') : metricError || metrics?.usageError }}</p>
        <SessionUsageChart :tokens="usage?.tokens" :context="context" show-context :total-label="t('累计 Token')" />
        <p v-if="usage?.updatedAt" class="session-status-note">{{ new Date(usage.updatedAt).toLocaleTimeString() }} {{ t('更新') }}</p>
      </div>
    </BPopover>
    <BPopover v-model:open="timeOpen" class="session-status-popover" :label="t('运行时长')" side="top" align="end" :width="300" @open-auto-focus.prevent="timeHeading?.focus({ preventScroll: true })">
      <template #trigger><BButton variant="ghost" size="sm" class="session-status-time" :aria-label="t('查看运行时长')" :data-running="running || externalConfirmed || undefined"><Clock3 aria-hidden="true" /><span v-if="external">{{ externalConfirmed ? t('{0} 运行中', { 0: agentLabel }) : external.state === 'unconfirmed' ? t('{0} 待确认', { 0: agentLabel }) : t('已运行') }} {{ duration(externalSessionMs) }}</span><span v-else>{{ running ? t('运行中') : t('已运行') }} {{ executionMs === null ? '—' : duration(executionMs) }}</span></BButton></template>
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
.workspace .session-status-bar > .au-button { min-height: 28px; padding: 4px 6px; border-radius: var(--au-radius-small); font-size: 12px; font-weight: 400; color: var(--au-text-secondary); gap: 6px; }
.session-status-bar .lucide { width: 13px; height: 13px; flex: none; stroke-width: 1.6; }
.session-status-git { max-width: 100%; min-width: 0; flex-wrap: wrap; justify-content: flex-start; }
.session-status-branch { max-width: 150px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.session-status-branch[data-ready] { color: var(--au-accent); font-weight: 600; }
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
.session-usage-header { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 16px; }
.session-status-popover.au-popover {
  animation: none;
  -webkit-backdrop-filter: none;
  backdrop-filter: none;
  background: var(--au-surface);
}
.session-usage-header h2 { margin: 0; font-size: 14px; font-weight: 600; color: var(--au-text); outline: none; }
.session-usage-actions { display: flex; align-items: center; flex: none; gap: 2px; }
.session-usage-actions .au-button { color: var(--au-text-secondary); --au-icon-size: 16px; }
.workspace .session-status-bar > .session-status-usage { gap: 14px; }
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
.session-git-footer { display: flex; justify-content: flex-end; padding-top: 10px; border-top: 1px solid var(--au-line); }
@media (max-width: 767px) { .workspace .session-status-bar > .au-button { min-height: 44px; } .session-status-git { max-width: 100%; } }
</style>
