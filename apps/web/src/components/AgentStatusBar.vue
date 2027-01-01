<script setup lang="ts">
import { t, intlLocale } from '../i18n'
import ActionButton from './ActionButton.vue'
import { computed, onUnmounted, reactive, ref, watch } from 'vue'
import { Blocks, Check, File, FolderOpen, GitBranch, GitCompare, Globe, Image as ImageIcon, PictureInPicture2, PlugZap, Plus, RefreshCw, Settings, Sparkles, Terminal, X } from '@lucide/vue'
import { BButton, BMeter, BPopover, BScrollArea } from '@buddy-ui/vue'
import AgentIcon from './AgentIcon.vue'
import PortManagerPopover from './PortManagerPopover.vue'
import SortableList from './SortableList.vue'
import type { AgentId, AgentInfo, Project, Session } from '@kona/shared/protocol'
import type { RuntimeStatus } from '@kona/shared/runtime'
import type { FloatingWorkspaceTabSummary } from '../floating-workspace'
import type { WorkspaceTabKind } from '../workspace-tabs'
import { usageRemaining, type AgentCreditBucket, type AgentUsage, type AgentUsageWindow } from '@kona/shared/agent-usage'
import { agentUsageContext, formatCredits, primaryCreditBucket, usageHeadline, usageStateLabel, usageRequestFailure } from '../agent-usage'
import { nativeMoney } from '@kona/shared/currency'
import { moveNavigationItem } from '../session-navigation'
import { workbenchPreferences } from '../workbench-preferences'
import { platformSettingsState } from '../platform-governance'

const props = defineProps<{ activeView: string; settingsOpen?: boolean; updateAvailable?: boolean; dirtyCount?: number; floatingOpen?: boolean; floatingCount?: number; floatingTitle?: string; floatingItems?: readonly FloatingWorkspaceTabSummary[]; terminalOpen?: boolean; terminalCount?: number; agents: AgentInfo[]; ordered: boolean; activeAgentId?: AgentId | undefined; session: Session | null; projects?: readonly Project[]; activeProject?: Project | null; available: boolean; sessions: Session[]; runtime: RuntimeStatus }>()
const emit = defineEmits<{ settings: []; floating: []; selectFloating: [id: string]; git: []; terminal: []; capabilities: []; reorderAgents: [ids: readonly AgentId[]]; openPortBrowser: [url: string]; focusTerminalId: [terminalId: string]; launchWorktree: [payload: { workspaceId: string; cwd: string; command: string; reusableTerminalIds: string[] }] }>()
const floatingPopoverOpen = ref(false)
let floatingOpenOnPress = false
watch(() => props.floatingCount, count => {
  if ((count ?? 0) <= 1) floatingPopoverOpen.value = false
})
function floatingTabIcon(kind: WorkspaceTabKind) {
  return kind === 'files' ? FolderOpen
    : kind === 'image' ? ImageIcon
    : kind === 'browser' ? Globe
    : kind === 'terminal' ? Terminal
    : kind === 'skills' ? Sparkles
    : kind === 'mcp' ? PlugZap
    : kind === 'changes' ? GitCompare
    : kind === 'new' ? Plus
    : File
}
function onFloatingTriggerPointerDown() {
  floatingOpenOnPress = floatingPopoverOpen.value
}
function onFloatingTriggerClick() {
  if (!floatingOpenOnPress) return
  floatingOpenOnPress = false
  floatingPopoverOpen.value = false
  emit('floating')
}
function selectFloatingItem(id: string) {
  floatingPopoverOpen.value = false
  emit('selectFloating', id)
}
const entries = computed(() => {
  const disabled = new Set(platformSettingsState.value.disabledAgents)
  const agents = props.agents.filter(agent =>
    agent.supported
    && !disabled.has(agent.id)
    && (agent.installed || agent.id === props.activeAgentId),
  )
  return props.ordered ? agents : agents.sort((a, b) => Number(b.id === props.activeAgentId) - Number(a.id === props.activeAgentId))
})
function reorder(source: string, target: string, after: boolean) {
  const ids = entries.value.map(agent => agent.id)
  const from = ids.find(id => id === source), to = ids.find(id => id === target)
  if (!from || !to) return
  const next = moveNavigationItem(ids, from, to, after)
  if (next.some((id, index) => id !== ids[index])) emit('reorderAgents', next)
}
const states = reactive<Record<string, { context: string; usage?: AgentUsage; loading: boolean }>>({})
const opened = reactive<Record<string, boolean>>({})
const connectionLabel = computed(() => props.runtime.state === 'update-pending' ? t('等待更新') : props.runtime.state === 'updating' ? t('更新中') : props.runtime.state === 'legacy' ? t('需重启') : t('离线'))
let disposed = false, subscriptionId = ''
let subscriptionContexts = new Map<string, string>()
function state(agent: AgentInfo) { const value = states[agent.id]; return value?.context === agentUsageContext(agent, props.session) ? value : undefined }
function usage(agent: AgentInfo) { return state(agent)?.usage }
function loading(agent: AgentInfo) { return !!state(agent)?.loading }
function running(agent: AgentInfo) { return props.sessions.some(session => session.agentId === agent.id && ['starting', 'running', 'awaiting', 'stopping'].includes(session.state)) }
function headline(agent: AgentInfo) { return usageHeadline(usage(agent)?.windows ?? []) }
function groups(agent: AgentInfo) {
  const windows = usage(agent)?.windows ?? []
  return [...new Set(windows.map(window => window.group))].map(name => ({ name, windows: windows.filter(window => window.group === name).sort((a, b) => (a.durationMinutes ?? Infinity) - (b.durationMinutes ?? Infinity)) }))
}
function label(agent: AgentInfo) { return props.available ? usageStateLabel(usage(agent), loading(agent)) : connectionLabel.value }
function accountName(agent: AgentInfo) { return props.session?.agentId === agent.id ? props.session.profileName : agent.selectedProfile?.name }
function accountId(agent: AgentInfo) { return props.session?.agentId === agent.id ? props.session.profileId ?? '' : agent.selectedProfile?.id ?? '' }
function quotaPercent(window: AgentUsageWindow) {
  if (workbenchPreferences.usageDisplayMode === 'used') {
    return Math.round(Math.max(0, Math.min(100, window.usedPercent)))
  }
  return usageRemaining(window)
}
const quotaModeLabel = computed(() => workbenchPreferences.usageDisplayMode === 'used' ? t('已用') : t('剩余'))
function primaryCredit(agent: AgentInfo) { return primaryCreditBucket(usage(agent)?.credits) }
function creditUsedPercent(bucket: AgentCreditBucket) {
  if (!bucket.total || bucket.total <= 0) return 0
  return Math.max(0, Math.min(100, (bucket.used / bucket.total) * 100))
}
function creditLow(bucket: AgentCreditBucket) {
  return !!bucket.total && bucket.total > 0 && bucket.remaining / bucket.total <= 0.2
}
function creditSummaryValue(bucket: AgentCreditBucket) {
  if (bucket.total === null) return formatCredits(bucket.remaining)
  return workbenchPreferences.usageDisplayMode === 'used'
    ? `${formatCredits(bucket.used)}/${formatCredits(bucket.total)}`
    : formatCredits(bucket.remaining)
}
function creditDetailText(bucket: AgentCreditBucket) {
  if (bucket.total === null) return t('{0} 积分', { 0: formatCredits(bucket.remaining) })
  const value = workbenchPreferences.usageDisplayMode === 'used' ? bucket.used : bucket.remaining
  return `${quotaModeLabel.value} ${formatCredits(value)} / ${formatCredits(bucket.total)}`
}
function expiryText(bucket: AgentCreditBucket) {
  if (!bucket.expiresAt) return ''
  const date = new Date(bucket.expiresAt).toLocaleDateString(intlLocale(), { month: 'numeric', day: 'numeric' })
  return bucket.expiringAmount ? t('{0} 积分将于 {1} 过期', { 0: formatCredits(bucket.expiringAmount), 1: date }) : t('{0} 过期', { 0: date })
}
function buttonLabel(agent: AgentInfo) {
  const value = usage(agent), windows = headline(agent), credit = primaryCredit(agent)
  if (value?.balance) return t('{0}，{1}账号余额 {2}，查看详情', { 0: agent.name, 1: value.state === 'stale' ? t('上次') : '', 2: value.balance.amounts.map(amount => nativeMoney(amount.total, amount.currency)).join('，') })
  if (credit) return t('{0}，{1}{2}积分 {3}，查看详情', { 0: agent.name, 1: value?.state === 'stale' ? t('上次') : '', 2: quotaModeLabel.value, 3: creditSummaryValue(credit) })
  return t('{0}{1}{2}，{3}{4}额度{5}，查看详情', { 0: agent.name, 1: accountName(agent) ? ` · ${accountName(agent)}` : '', 2: running(agent) ? t('，执行中') : '', 3: value?.state === 'stale' ? t('上次') : '', 4: quotaModeLabel.value, 5: windows.length ? `，${windows.map(window => `${window.group} ${window.label} ${quotaPercent(window)}%`).join('，')}` : `，${label(agent)}` })
}
function time(value: number) { return new Date(value).toLocaleString([], { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) }
function compactReset(value: number | null) { return value === null ? '' : t('{0} 重置', { 0: new Date(value).toLocaleString([], { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) }) }
function reset(value: number | null) { return value === null ? t('未提供重置时间') : value <= Date.now() ? t('已到重置时间，请刷新') : t('{0} 重置', { 0: time(value) }) }
async function refresh(agent: AgentInfo, force = false) {
  if (!props.available || disposed || loading(agent)) return
  const context = agentUsageContext(agent, props.session)
  const previous = state(agent)?.usage
  const profileId = props.session?.agentId === agent.id ? props.session.profileId ?? '' : agent.selectedProfile?.id ?? ''
  if (typeof window.desktop?.agentUsage !== 'function') { states[agent.id] = { context, loading: false, usage: usageRequestFailure(agent.id, profileId, null, false) }; return }
  states[agent.id] = { context, loading: true, ...(previous ? { usage: previous } : {}) }
  try {
    const sessionId = props.session?.agentId === agent.id ? props.session.id : undefined
    const value = await window.desktop!.agentUsage(agent.id, sessionId, force)
    if (!disposed && props.available && states[agent.id]?.context === context && agentUsageContext(agent, props.session) === context && value.profileId === accountId(agent)) states[agent.id] = { context, usage: value, loading: false }
  } catch (error) {
    if (!disposed && props.available && states[agent.id]?.context === context) states[agent.id] = { context, loading: false, usage: usageRequestFailure(agent.id, profileId, error) }
  } finally { if (states[agent.id]?.context === context) states[agent.id]!.loading = false }
}
const unsubscribe = window.desktop?.onAgentUsage?.(update => {
  if (disposed || !props.available || update.subscriptionId !== subscriptionId) return
  const agent = entries.value.find(agent => agent.id === update.agentId)
  const context = subscriptionContexts.get(update.agentId)
  if (!agent || !context || context !== agentUsageContext(agent, props.session)) return
  if (update.usage && update.usage.profileId !== accountId(agent) && !['unavailable', 'update-required'].includes(update.usage.state)) return
  states[agent.id] = { context, loading: update.loading, ...(update.usage ? { usage: update.usage } : state(agent)?.usage ? { usage: state(agent)!.usage! } : {}) }
})
watch(() => JSON.stringify([props.available, entries.value.map(agent => agentUsageContext(agent, props.session)).sort()]), () => {
  const previous = subscriptionId
  subscriptionId = ''
  for (const agent of entries.value) if (states[agent.id]?.context !== agentUsageContext(agent, props.session)) { delete states[agent.id]; opened[agent.id] = false }
  if (!props.available) {
    for (const id of Object.keys(states)) delete states[id]
    if (previous) void window.desktop?.unwatchAgentUsage?.(previous).catch(() => {})
    return
  }
  const bridge = window.desktop
  if (!bridge?.watchAgentUsage || !bridge.onAgentUsage || !bridge.agentUsage) {
    for (const agent of entries.value) states[agent.id] = { context: agentUsageContext(agent, props.session), loading: false, usage: usageRequestFailure(agent.id, '', null, false) }
    return
  }
  const id = subscriptionId = crypto.randomUUID()
  subscriptionContexts = new Map(entries.value.map(agent => [agent.id, agentUsageContext(agent, props.session)]))
  void bridge.watchAgentUsage({ id, targets: entries.value.map(agent => ({ agentId: agent.id, ...(props.session?.agentId === agent.id ? { sessionId: props.session.id } : {}) })) }).catch(error => {
    if (disposed || subscriptionId !== id) return
    for (const agent of entries.value) states[agent.id] = { context: agentUsageContext(agent, props.session), loading: false, usage: usageRequestFailure(agent.id, '', error, false) }
  })
}, { immediate: true })
onUnmounted(() => { disposed = true; unsubscribe?.(); if (subscriptionId) void window.desktop?.unwatchAgentUsage?.(subscriptionId).catch(() => {}) })
</script>

<template>
  <footer class="agent-status-bar" :aria-label="t('Agent 状态栏')">
    <div class="agent-status-leading">
      <ActionButton variant="ghost" size="sm" icon-only class="agent-status-action agent-status-settings" :label="updateAvailable ? t('设置（有可用更新）') : t('设置')" :hint="updateAvailable ? t('有可用更新') : t('设置')" shortcut="settings" :aria-current="settingsOpen ? 'page' : undefined" @click="emit('settings')">
        <Settings aria-hidden="true" />
        <span v-if="updateAvailable" class="agent-status-update-dot" aria-hidden="true" />
      </ActionButton>
    </div>
    <BScrollArea class="agent-status-scroll" orientation="horizontal" :label="t('本机 Agent 额度')">
      <SortableList class="agent-status-items" horizontal keyboard @reorder="reorder">
        <template #default="{ draggedId }">
        <BPopover v-for="agent in entries" :key="agent.id" :open="opened[agent.id] ?? false" @update:open="opened[agent.id] = $event" :label="agent.name" :show-close="false" side="top" align="start" :width="320" class="agent-usage-popover">
          <template #trigger>
            <BButton variant="ghost" size="sm" class="agent-status-item" :data-current="agent.id === activeAgentId || undefined" :data-running="running(agent) || undefined" :data-stale="usage(agent)?.state === 'stale' || undefined" :data-agent="agent.id" :aria-label="buttonLabel(agent)"
              :data-sort-id="entries.length > 1 ? agent.id : undefined" :data-sort-group="entries.length > 1 ? 'agents' : undefined"
              :data-sort-source="draggedId === agent.id || undefined" :aria-keyshortcuts="entries.length > 1 ? 'Alt+ArrowLeft Alt+ArrowRight' : undefined">
              <AgentIcon :agent="agent.id" /><span class="agent-status-name">{{ agent.name }}</span><span v-if="accountName(agent)" class="agent-status-account">{{ accountName(agent) }}</span>
              <span v-if="running(agent)" class="agent-status-running" aria-hidden="true" />
              <template v-if="usage(agent)?.balance">
                <span class="agent-status-quota"><span>{{ t('余额') }}</span><span>{{ nativeMoney(usage(agent)!.balance!.amounts[0]!.total, usage(agent)!.balance!.amounts[0]!.currency) }}</span></span>
                <span v-if="usage(agent)?.state === 'stale'" class="agent-status-state">{{ t('上次') }}</span>
              </template>
              <template v-else-if="primaryCredit(agent)">
                <span class="agent-status-quota" :data-low="creditLow(primaryCredit(agent)!) || undefined"><span>{{ t('积分') }}</span><span>{{ creditSummaryValue(primaryCredit(agent)!) }}</span></span>
                <span v-if="usage(agent)?.state === 'stale'" class="agent-status-state">{{ t('上次') }}</span>
              </template>
              <template v-else-if="headline(agent).length">
                <span v-for="window in headline(agent)" :key="window.id" class="agent-status-quota" :data-low="usageRemaining(window) <= 20 || undefined"><span>{{ window.label }}</span><span>{{ quotaPercent(window) }}%</span><template v-if="agent.id === 'antigravity' && window.resetsAt !== null"><span class="agent-status-reset-separator" aria-hidden="true">·</span><span class="agent-status-reset">{{ compactReset(window.resetsAt) }}</span></template></span>
                <span v-if="usage(agent)?.state === 'stale'" class="agent-status-state">{{ t('上次') }}</span>
                <span v-if="groups(agent).length > 1" class="agent-status-state">+{{ groups(agent).length - 1 }}</span>
              </template>
              <span v-else class="agent-status-state">{{ props.available ? label(agent) : connectionLabel }}</span>
            </BButton>
          </template>
          <div class="agent-usage-content">
            <header class="agent-usage-header"><h2><AgentIcon :agent="agent.id" />{{ agent.name }}<span v-if="usage(agent)?.credits?.plan" class="agent-usage-plan">{{ usage(agent)!.credits!.plan }}</span></h2><div><ActionButton variant="ghost" size="sm" icon-only :label="loading(agent) ? t('正在读取额度') : t('刷新额度')" :disabled="!props.available || loading(agent)" @click="refresh(agent, true)"><RefreshCw aria-hidden="true" /></ActionButton><ActionButton variant="ghost" size="sm" icon-only :label="t('关闭')" @click="opened[agent.id] = false"><X aria-hidden="true" /></ActionButton></div></header>
            <p v-if="!props.available" class="agent-usage-message" role="status">{{ props.runtime.detail || t('后台离线，连接后可读取额度。') }}</p>
            <p v-else-if="usage(agent)?.state !== 'ready'" class="agent-usage-message" role="status">{{ loading(agent) && !usage(agent) ? t('正在读取原生账号额度…') : usage(agent)?.detail ?? t('尚未读取额度。') }}<span v-if="usage(agent)?.state === 'stale'"> {{ t('当前显示上次成功读取的额度。') }}</span></p>
            <div v-if="usage(agent)?.credits?.buckets.length" class="agent-usage-group">
              <div v-for="bucket in usage(agent)!.credits!.buckets" :key="bucket.id" class="agent-usage-window" :data-credit-kind="bucket.id">
                <div class="agent-usage-window-heading">
                  <span>{{ bucket.label }}</span>
                  <span class="agent-usage-window-value">{{ creditDetailText(bucket) }}</span>
                </div>
                <BMeter
                  v-if="bucket.total !== null"
                  :value="workbenchPreferences.usageDisplayMode === 'used' ? creditUsedPercent(bucket) : 100 - creditUsedPercent(bucket)"
                  :label="bucket.label"
                  :show-value="false"
                  :low="workbenchPreferences.usageDisplayMode === 'used' ? 50 : 20"
                  :high="workbenchPreferences.usageDisplayMode === 'used' ? 80 : 50"
                  :optimum="workbenchPreferences.usageDisplayMode === 'used' ? 0 : 100"
                />
                <div v-if="bucket.resetsAt !== null || bucket.expiresAt" class="agent-usage-credit-sub">
                  <span v-if="bucket.resetsAt !== null" class="agent-usage-reset">{{ reset(bucket.resetsAt) }}</span>
                  <span v-if="bucket.expiresAt" class="agent-usage-reset">{{ expiryText(bucket) }}</span>
                </div>
              </div>
            </div>
            <div v-for="group in groups(agent)" :key="group.name" class="agent-usage-group">
              <strong v-if="agent.id === 'antigravity' || groups(agent).length > 1">{{ group.name }}</strong>
              <div v-for="window in group.windows" :key="window.id" class="agent-usage-window">
                <div class="agent-usage-window-heading"><span>{{ window.label }}</span><span class="agent-usage-window-detail"><span class="agent-usage-window-value">{{ quotaModeLabel }} {{ quotaPercent(window) }}%</span><span class="agent-usage-reset-separator" aria-hidden="true">·</span><span class="agent-usage-reset">{{ reset(window.resetsAt) }}</span></span></div>
                <BMeter
                  :value="workbenchPreferences.usageDisplayMode === 'used' ? window.usedPercent : 100 - window.usedPercent"
                  :label="window.label"
                  :show-value="false"
                  :low="workbenchPreferences.usageDisplayMode === 'used' ? 50 : 20"
                  :high="workbenchPreferences.usageDisplayMode === 'used' ? 80 : 50"
                  :optimum="workbenchPreferences.usageDisplayMode === 'used' ? 0 : 100"
                />
              </div>
            </div>
            <dl v-for="amount in usage(agent)?.balance?.amounts ?? []" :key="amount.currency" class="agent-balance-amounts"><dt>{{ t('赠送余额') }}</dt><dd>{{ nativeMoney(amount.granted, amount.currency) }}</dd><dt>{{ t('充值余额') }}</dt><dd>{{ nativeMoney(amount.toppedUp, amount.currency) }}</dd></dl>
          </div>
        </BPopover>
        <span v-if="!entries.length" class="agent-status-empty">{{ props.available ? t('暂无本机 Agent') : t('正在连接后台…') }}</span>
        </template>
        <template #preview="{ id }">
          <AgentIcon :agent="id" /><span>{{ entries.find(agent => agent.id === id)?.name }}</span>
        </template>
      </SortableList>
    </BScrollArea>
    <div class="agent-status-actions" role="group" :aria-label="t('终端与扩展管理')">
      <span v-if="dirtyCount" class="agent-status-dirty">{{ dirtyCount }} {{ t('个文件未保存') }}</span>
      <BPopover
        v-if="(floatingCount ?? 0) > 1 && floatingItems?.length"
        v-model:open="floatingPopoverOpen"
        trigger-mode="hover"
        side="top"
        align="end"
        :show-close="false"
        :width="216"
        :label="t('悬浮窗')"
        class="agent-floating-popover"
        @open-auto-focus="$event.preventDefault()"
      >
        <template #trigger>
          <BButton
            variant="ghost"
            size="sm"
            class="agent-status-action agent-status-floating"
            :aria-pressed="floatingOpen || undefined"
            :aria-label="floatingTitle || t('悬浮窗')"
            @pointerdown="onFloatingTriggerPointerDown"
            @click="onFloatingTriggerClick"
          >
            <PictureInPicture2 aria-hidden="true" />
            <span class="agent-status-floating-title">{{ floatingTitle || t('悬浮窗') }}</span>
            <span class="agent-status-count">{{ floatingCount }}</span>
          </BButton>
        </template>
        <div class="agent-floating-list" role="listbox" :aria-label="t('悬浮窗')">
          <button
            v-for="item in floatingItems"
            :key="item.id"
            type="button"
            role="option"
            class="agent-floating-option"
            :aria-selected="item.active && floatingOpen"
            :data-active="(item.active && floatingOpen) || undefined"
            :aria-description="item.tooltip || item.title"
            @click="selectFloatingItem(item.id)"
          >
            <component :is="floatingTabIcon(item.kind)" class="agent-floating-option-icon" aria-hidden="true" />
            <span class="agent-floating-option-title">{{ item.title }}</span>
            <Check v-if="item.active && floatingOpen" class="agent-floating-option-check" aria-hidden="true" />
          </button>
        </div>
      </BPopover>
      <ActionButton
        v-else-if="floatingCount"
        variant="ghost"
        size="sm"
        class="agent-status-action agent-status-floating"
        :aria-pressed="floatingOpen || undefined"
        :label="floatingTitle || t('悬浮窗')"
        :hint="floatingOpen ? t('收起悬浮窗口') : t('展开悬浮窗口')"
        @click="emit('floating')"
      >
        <PictureInPicture2 aria-hidden="true" />
        <span class="agent-status-floating-title">{{ floatingTitle || t('悬浮窗') }}</span>
      </ActionButton>
      <ActionButton variant="ghost" size="sm" class="agent-status-action" :aria-current="activeView === 'history' ? 'page' : undefined" label="Git" :hint="t('提交历史')" @click="emit('git')"><GitBranch aria-hidden="true" /><span>Git</span></ActionButton>
      <PortManagerPopover
        :projects="projects ?? []"
        :active-project="activeProject ?? null"
        :active-session="session"
        :available="available"
        @open-browser="emit('openPortBrowser', $event)"
        @focus-terminal="emit('focusTerminalId', $event)"
        @launch-in-terminal="emit('launchWorktree', $event)"
      />
      <ActionButton variant="ghost" size="sm" class="agent-status-action" :aria-pressed="terminalOpen || undefined" :label="t('终端')" :hint="terminalOpen ? t('隐藏终端') : t('打开终端')" shortcut="toggleTerminal" @click="emit('terminal')"><Terminal aria-hidden="true" /><span>{{ t('终端') }}</span><span v-if="terminalCount" class="agent-status-count">{{ terminalCount }}</span></ActionButton>
      <ActionButton variant="ghost" size="sm" class="agent-status-action" :aria-current="activeView === 'skills' || activeView === 'mcp' ? 'page' : undefined" label="Skills & MCP" :hint="t('管理 Skills、MCP 与 AI 指令')" @click="emit('capabilities')"><Blocks aria-hidden="true" /><span>Skills &amp; MCP</span></ActionButton>
    </div>
  </footer>
</template>

<style>
.agent-status-bar { grid-column: 1 / -1; grid-row: 3; min-width: 0; display: flex; align-items: center; height: 34px; border-top: 1px solid var(--au-line); background: var(--au-bg); color: var(--au-text-secondary); }
.agent-status-leading { display: flex; align-items: center; flex: none; height: 100%; border-right: 1px solid var(--au-line); }
.agent-status-settings.au-button { position: relative; width: 38px; min-width: 38px; padding: 0; justify-content: center; }
.agent-status-update-dot { position: absolute; top: 6px; right: 9px; width: 6px; height: 6px; border-radius: 50%; background: var(--au-accent); box-shadow: 0 0 0 1.5px var(--au-bg); }
.agent-status-dirty { padding-inline: 6px; font-size: 12px; color: var(--au-text-tertiary); white-space: nowrap; }
.agent-status-scroll { flex: 1; height: 100%; min-width: 0; }
.agent-status-scroll > .au-scroll-area-viewport { height: 100%; }
.agent-status-scroll > .au-scroll-area-viewport > .au-scroll-area-content { height: 100%; }
.agent-status-items { display: flex; align-items: stretch; gap: 4px; width: max-content; min-width: 100%; height: 100%; padding-inline: 8px; }
.agent-status-item.au-button { height: 100%; min-height: 0; gap: 8px; padding: 0 8px; border-radius: 0; font-size: 12px; font-weight: 400; color: var(--au-text-secondary); white-space: nowrap; --au-icon-size: 14px; }
/* Keep the start-aligned popover anchored while the wide quota button is pressed. */
.agent-status-item.au-button:active:not(:disabled) { transform: none; }
.agent-status-items .agent-status-item[data-sort-id] { cursor: pointer; }
.agent-status-name { color: var(--au-text); }
.agent-status-account { max-width: 90px; overflow: hidden; text-overflow: ellipsis; }
.agent-status-quota { display: inline-flex; align-items: center; gap: 4px; font-variant-numeric: tabular-nums; }
.agent-status-quota > :nth-child(2) { color: var(--au-text); }
.agent-status-reset, .agent-status-reset-separator { color: var(--au-text-tertiary); font-size: 12px; }
.agent-status-quota[data-low] > :nth-child(2) { color: var(--au-danger); }
.agent-status-item[data-stale] .agent-status-quota { opacity: .65; }
.agent-status-state, .agent-status-empty { color: var(--au-text-tertiary); font-size: 12px; }
.agent-status-running { width: 5px; height: 5px; border-radius: 50%; background: var(--au-accent); }
.agent-status-actions { display: flex; align-items: center; flex: none; gap: 2px; height: 100%; }
.agent-status-action.au-button { height: 100%; min-height: 0; gap: 6px; padding: 0 8px; border-radius: 0; font-size: 12px; font-weight: 400; color: var(--au-text-secondary); white-space: nowrap; --au-icon-size: 14px; }
.agent-status-floating-title { max-width: 120px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.agent-status-count { padding: 0 5px; border-radius: 999px; background: var(--au-surface-muted); color: var(--au-text-secondary); font-size: 12px; line-height: 16px; font-variant-numeric: tabular-nums; }
.agent-usage-popover.au-popover { animation: none; max-height: min(460px, 65dvh, var(--reka-popper-available-height, 100dvh)); }
.agent-floating-popover.au-popover { animation: none; border-radius: var(--au-radius-menu); background: var(--au-menu-surface); max-height: min(280px, 50dvh, var(--reka-popper-available-height, 100dvh)); }
.agent-floating-popover.au-popover > .au-popover-scroll > .au-scroll-area-viewport { padding: var(--au-menu-padding, 5px); }
.agent-floating-popover.au-popover .au-popover-body { margin-top: 0; padding: 0; }
.agent-floating-list { display: flex; flex-direction: column; gap: var(--au-item-gap, 2px); }
.agent-floating-option { display: flex; align-items: center; gap: 8px; width: 100%; min-width: 0; height: 30px; padding: 0 9px; border: 0; border-radius: var(--au-radius-menu-item); background: transparent; color: var(--au-text); font: inherit; font-size: 12.5px; line-height: 1; text-align: left; cursor: pointer; transition: background-color var(--au-duration) var(--au-ease); }
.agent-floating-option:hover { background: var(--au-menu-hover); }
.agent-floating-option:focus-visible { outline: 3px solid var(--au-focus); outline-offset: -1px; }
.agent-floating-option[data-active] { background: var(--au-selection-surface); font-weight: 550; }
.agent-floating-option-icon { width: 14px; height: 14px; flex: none; color: var(--au-text-secondary); }
.agent-floating-option[data-active] .agent-floating-option-icon { color: var(--au-accent); }
.agent-floating-option-title { min-width: 0; flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.agent-floating-option-check { width: 13px; height: 13px; flex: none; color: var(--au-accent); }
.agent-usage-content { display: grid; gap: 16px; }
.agent-usage-header { display: flex; align-items: center; justify-content: space-between; }
.agent-usage-header h2 { display: flex; align-items: center; gap: 8px; margin: 0; color: var(--au-text); font-size: 18px; font-weight: 600; --au-icon-size: 20px; }
.agent-usage-plan { padding: 1px 7px; border-radius: 999px; background: var(--au-surface-muted); color: var(--au-text-secondary); font-size: 11.5px; font-weight: 500; line-height: 1.5; }
.agent-usage-credit-sub { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 4px 10px; }
.agent-usage-header > div { display: flex; align-items: center; gap: 4px; }
.agent-usage-reset { margin: 0; font-size: 12px; color: var(--au-text-secondary); line-height: 1.6; }
.agent-usage-message { margin: 0; font-size: 12px; line-height: 1.7; color: var(--au-text-secondary); }
.agent-usage-group { display: grid; gap: 12px; }
.agent-usage-group > strong { font-size: 12px; font-weight: 500; }
.agent-usage-window { display: grid; gap: 6px; }
.agent-usage-window-heading { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; font-size: 12px; }
.agent-usage-window-detail { display: inline-flex; align-items: baseline; gap: 6px; }
.agent-usage-window-value { justify-self: end; color: var(--au-text); font-variant-numeric: tabular-nums; }
.agent-usage-window .au-meter-heading { display: none; }
.agent-usage-window .au-meter-track { height: 4px; }
.agent-balance-amounts { display: grid; grid-template-columns: 1fr auto; gap: 12px; margin: 0; font-size: 13px; }
.agent-balance-amounts dt { color: var(--au-text-secondary); }
.agent-balance-amounts dd { margin: 0; font-variant-numeric: tabular-nums; color: var(--au-text); }
@media (max-width: 767px) {
  .agent-status-bar { height: 44px; }
  .agent-status-settings.au-button { width: 46px; min-width: 46px; }
  .agent-status-dirty { display: none; }
  .agent-status-floating-title { max-width: 72px; }
  .agent-status-item.au-button { height: 100%; min-height: 0; }
}
</style>
