<script setup lang="ts">
import { t } from '../i18n'
import { computed, onUnmounted, ref, watch } from 'vue'
import { BButton, BSpinner, BTextField } from '@buddy-ui/vue'
import type { AgentId, AgentInfo, AgentProbe } from '../../../shared/protocol'
import { agentCanStart, agentSetupStep, nativeAccountAgent } from '../../../shared/agent-setup'
import AgentIcon from './AgentIcon.vue'
import AgentProfiles from './AgentProfiles.vue'
import { PROFILE_AGENTS } from '../../../shared/agent-profiles'
import { INSTALLABLE_AGENTS, type AgentInstallPlan } from '../../../shared/agent-install'
import WorkbuddyAccountPanel from './WorkbuddyAccountPanel.vue'
import { useAppMessage } from '../message'

type PendingAction =
  | ''
  | 'probe'
  | 'model-check'
  | 'cancel-model-check'
  | 'refresh'
  | 'status'
  | 'signin'
  | 'cancel-signin'
  | 'open-login'
  | 'choose'
  | 'save-path'
  | 'prepare-install'
  | 'install'
  | 'cancel-install'

const props = defineProps<{ agent: AgentInfo | undefined; available: boolean; open: boolean; inSettings?: boolean }>()
const emit = defineEmits<{ changed: []; openProviders: [] }>()
const message = useAppMessage()
const pendingAction = ref<PendingAction>('')
const busy = computed(() => pendingAction.value !== '')
const error = ref(''), path = ref(''), advanced = ref(false), loginRequested = ref(false)
defineExpose({ busy })
const installPlan = ref<AgentInstallPlan | null>(null)
const step = computed(() => agentSetupStep(props.agent))
const workbuddy = computed(() => props.agent?.id === 'workbuddy' || props.agent?.id === 'workbuddy-ai')
let generation = 0
let trackedModelCheckAgent: AgentId | null = null
const api = () => { if (!window.desktop) throw new Error(t('请在桌面应用中连接 Agent。')); return window.desktop }
const clean = (cause: unknown) => cause instanceof Error ? cause.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : t('操作未完成，请重试。')
const messageKey = (kind: string, id: AgentId) => `agent-setup:${id}:${kind}`

watch(() => props.agent?.command, command => { path.value = command ?? '' }, { immediate: true })
watch([() => props.open, () => props.agent?.id, () => props.agent?.installed, () => props.agent?.selectedProfile?.id], async ([shown, id], previous) => {
  const seq = ++generation
  pendingAction.value = ''; error.value = ''; installPlan.value = null; loginRequested.value = false
  if (!shown || id !== previous?.[1]) advanced.value = false
  if (!shown || !props.agent?.installed || !nativeAccountAgent(props.agent.id) || props.agent.selectedProfile?.kind === 'api' || !props.available) return
  try { await api().nativeAccountStatus(props.agent.id); if (seq === generation) emit('changed') }
  catch (cause) { if (seq === generation) error.value = clean(cause) }
}, { immediate: true })

watch(() => props.agent?.modelCheckRunning, (running, previous) => {
  const current = props.agent
  if (!current || !previous || running || trackedModelCheckAgent !== current.id) return
  trackedModelCheckAgent = null
  const id = messageKey('model-check', current.id)
  const check = current.modelCheck
  if (!check) { message.dismiss(id); return }
  if (check.status === 'passed') message.success(t('{0} 默认模型验证通过', { 0: current.name }), { id, duration: 3500 })
  else if (check.status === 'cancelled') message.info(t('已取消 {0} 模型验证', { 0: current.name }), { id, duration: 2600 })
  else message.error(t('{0} 模型验证失败：{1}', { 0: current.name, 1: check.detail }), { id, duration: 5000, closable: true })
})

onUnmounted(() => { generation++; trackedModelCheckAgent = null })

async function runAction<T>(
  kind: Exclude<PendingAction, ''>,
  fn: (desktop: NonNullable<Window['desktop']>, id: AgentId, agent: AgentInfo) => Promise<T>,
  feedback?: {
    loading?: (agent: AgentInfo) => string
    onSuccess?: (result: T, agent: AgentInfo, msgId: string) => void
    errorPrefix?: (agent: AgentInfo) => string
  },
): Promise<T | undefined> {
  if (busy.value || !props.agent || !props.available) return
  const seq = generation, current = props.agent, id = current.id
  const msgId = messageKey(kind, id)
  pendingAction.value = kind
  error.value = ''
  if (feedback?.loading) message.loading(feedback.loading(current), { id: msgId })
  try {
    const result = await fn(api(), id, current)
    emit('changed')
    if (seq === generation) feedback?.onSuccess?.(result, current, msgId)
    else if (feedback?.loading) message.dismiss(msgId)
    return result
  } catch (cause) {
    const detail = clean(cause)
    if (seq === generation) {
      error.value = detail
      const prefix = feedback?.errorPrefix?.(current)
      message.error(prefix ? `${prefix}：${detail}` : detail, { id: msgId, duration: 5000, closable: true })
    } else if (feedback?.loading) {
      message.dismiss(msgId)
    }
    return undefined
  } finally {
    if (seq === generation) pendingAction.value = ''
  }
}

function probeConnection() {
  return runAction<AgentProbe>(
    'probe',
    (desktop, id) => desktop.probeAgent(id),
    {
      loading: agent => t('正在检查 {0} 连接…', { 0: agent.name }),
      onSuccess: (probe, agent, msgId) => {
        if (probe.status === 'connected') message.success(t('{0} 连接正常：{1}', { 0: agent.name, 1: probe.detail }), { id: msgId, duration: 3500 })
        else message.error(t('{0} 连接失败：{1}', { 0: agent.name, 1: probe.detail }), { id: msgId, duration: 5000, closable: true })
      },
      errorPrefix: agent => t('{0} 连接检查失败', { 0: agent.name }),
    },
  )
}

function startModelCheck() {
  return runAction(
    'model-check',
    async (desktop, id) => {
      trackedModelCheckAgent = id
      await desktop.checkAgentModel(id)
    },
    {
      loading: agent => t('正在验证 {0} 默认模型…', { 0: agent.name }),
      errorPrefix: agent => t('{0} 模型验证失败', { 0: agent.name }),
    },
  )
}

function cancelModelCheck() {
  return runAction(
    'cancel-model-check',
    (desktop, id) => desktop.cancelAgentModelCheck(id),
    {
      onSuccess: (_res, agent) => {
        trackedModelCheckAgent = null
        message.info(t('已取消 {0} 模型验证', { 0: agent.name }), { id: messageKey('model-check', agent.id), duration: 2600 })
      },
    },
  )
}

function refreshDetected() {
  return runAction(
    'refresh',
    desktop => desktop.refreshAgents(),
    {
      loading: () => t('正在检测本机 Agent…'),
      onSuccess: (agents, agent, msgId) => {
        const found = agents.find(item => item.id === agent.id)
        const count = agents.filter(item => item.supported && item.installed).length
        if (found?.installed) message.success(t('已检测到 {0}{1}', { 0: agent.name, 1: found.version ? ` (${found.version})` : '' }), { id: msgId, duration: 3200 })
        else if (count > 0) message.info(t('检测完成，找到 {0} 个本机 Agent（未检测到 {1}）', { 0: count, 1: agent.name }), { id: msgId, duration: 3200 })
        else message.info(t('检测完成，未找到本机 Agent 程序'), { id: msgId, duration: 3200 })
      },
    },
  )
}

function checkAccountStatus() {
  return runAction(
    'status',
    (desktop, id) => desktop.nativeAccountStatus(id as 'codex' | 'claude'),
    {
      loading: agent => t('正在检查 {0} 登录状态…', { 0: agent.name }),
      onSuccess: (status, agent, msgId) => {
        if (status?.state === 'signed-in') message.success(t('{0} 已登录', { 0: agent.name }), { id: msgId, duration: 2800 })
        else message.info(status?.detail || t('{0} 状态已刷新', { 0: agent.name }), { id: msgId, duration: 3000 })
      },
    },
  )
}

function savePath() {
  const value = path.value.trim()
  return runAction(
    'save-path',
    (desktop, id) => desktop.configureAgent(id, value),
    {
      loading: agent => t('正在保存 {0} 执行路径…', { 0: agent.name }),
      onSuccess: (agents, agent, msgId) => {
        const updated = agents.find(item => item.id === agent.id)
        advanced.value = false
        if (!value) message.success(t('已恢复 {0} 自动检测', { 0: agent.name }), { id: msgId, duration: 2800 })
        else if (updated?.installed) message.success(t('已保存 {0} 执行路径', { 0: agent.name }), { id: msgId, duration: 2800 })
        else message.warning(t('路径已保存，但未找到可执行程序'), { id: msgId, duration: 3800 })
      },
    },
  )
}

function choose() {
  return runAction(
    'choose',
    async (desktop, id) => {
      const selected = await desktop.chooseAgentExecutable()
      if (!selected) return null
      const agents = await desktop.configureAgent(id, selected)
      if (props.agent?.id === id) path.value = selected
      return { selected, agents }
    },
    {
      onSuccess: (res, agent, msgId) => {
        if (!res) return
        const updated = res.agents.find(item => item.id === agent.id)
        if (updated?.installed) message.success(t('已指定 {0} 程序路径', { 0: agent.name }), { id: msgId, duration: 2800 })
        else message.warning(t('已保存所选路径，但程序不可执行'), { id: msgId, duration: 3800 })
      },
    },
  )
}

function signin() {
  loginRequested.value = true
  return runAction(
    'signin',
    (desktop, id) => nativeAccountAgent(id) ? desktop.signInNativeAccount(id) : Promise.resolve(),
    { loading: agent => t('正在启动 {0} 登录…', { 0: agent.name }), onSuccess: (_r, _a, msgId) => message.dismiss(msgId) },
  )
}

function cancelSignin() {
  return runAction(
    'cancel-signin',
    (desktop, id) => desktop.cancelNativeAccountSignIn(id as 'codex' | 'claude'),
    { onSuccess: (_r, agent, msgId) => message.info(t('已取消 {0} 登录', { 0: agent.name }), { id: msgId, duration: 2400 }) },
  )
}

function prepareInstall() {
  return runAction(
    'prepare-install',
    async (desktop, id) => { installPlan.value = await desktop.prepareAgentInstall(id) },
    { loading: agent => t('正在获取 {0} 安装信息…', { 0: agent.name }), onSuccess: (_r, _a, msgId) => message.dismiss(msgId) },
  )
}

function confirmInstall() {
  const planId = installPlan.value?.id
  if (!planId) return
  installPlan.value = null
  return runAction(
    'install',
    (desktop, id) => desktop.installAgent(id, planId),
    { loading: agent => t('正在启动 {0} 安装…', { 0: agent.name }), onSuccess: (_r, agent, msgId) => message.info(t('已开始安装 {0}', { 0: agent.name }), { id: msgId, duration: 2800 }) },
  )
}

function cancelInstall() {
  return runAction(
    'cancel-install',
    (desktop, id) => desktop.cancelAgentInstall(id),
    { onSuccess: (_r, agent, msgId) => message.info(t('已取消 {0} 安装', { 0: agent.name }), { id: msgId, duration: 2400 }) },
  )
}

// Open only the URL of the explicitly requested, still-current login.
watch(() => props.agent?.nativeAccount?.url, url => {
  if (props.open && loginRequested.value && url && props.agent?.nativeAccount?.state === 'signing-in') {
    loginRequested.value = false
    if (props.agent?.id === 'claude') return
    void api().openExternal(url).catch(cause => { error.value = clean(cause) })
  }
})
</script>
<template>
  <div v-if="agent" class="agent-setup" :class="{ 'agent-setup-settings': inSettings }" :data-agent="agent.id">
    <p v-if="error" class="inspection-error agent-setup-banner" role="alert">{{ error }}</p>
    <div v-if="!inSettings" class="agent-setup-summary" role="status">
      <div class="agent-setup-identity">
        <AgentIcon :agent="agent.id" />
        <strong>{{ agent.name }}</strong>
      </div>
      <span class="agent-setup-pill" :data-tone="step.kind === 'ready' ? 'success' : step.kind === 'unsupported' ? 'neutral' : 'warning'">{{ step.label }}</span>
    </div>
    <div v-if="agent.installation" class="agent-setup-row">
      <div class="agent-setup-copy">
        <p role="status">{{ agent.installation.detail }}</p>
      </div>
      <div v-if="agent.installation.state === 'installing'" class="agent-setup-actions">
        <BButton size="sm" :loading="pendingAction === 'cancel-install'" :disabled="busy" @click="cancelInstall">{{ t('取消安装') }}</BButton>
      </div>
    </div>
    <div v-if="!agent.supported" class="agent-setup-row">
      <p class="agent-setup-hint">{{ agent.detail }}{{ t('。暂不能从此入口执行任务。') }}</p>
    </div>
    <div v-else-if="!agent.installed" class="agent-setup-row">
      <template v-if="installPlan">
        <div class="agent-setup-copy">
          <h4>{{ installPlan.packageName }} · {{ installPlan.version }}</h4>
          <p class="agent-setup-hint">{{ t('从 npm 官方注册表安装到 Kona 独立目录') }}{{ agent.id === 'claude' ? t('，并运行发布包的安装脚本') : '' }}。</p>
        </div>
        <div class="agent-setup-actions">
          <BButton variant="primary" size="sm" :loading="pendingAction === 'install'" :disabled="busy || !available" @click="confirmInstall">{{ t('安装此版本') }}</BButton>
          <BButton variant="ghost" size="sm" :disabled="busy" @click="installPlan = null">{{ t('取消') }}</BButton>
        </div>
      </template>
      <template v-else>
        <div class="agent-setup-copy">
          <h4>{{ t('安装或指定程序') }}</h4>
          <p class="agent-setup-hint">{{ agent.detail }}</p>
        </div>
        <div class="agent-setup-actions">
          <BButton v-if="INSTALLABLE_AGENTS.includes(agent.id) && agent.installation?.state !== 'installing'" variant="primary" size="sm" :loading="pendingAction === 'prepare-install'" :disabled="busy || !available" @click="prepareInstall">{{ t('安装 Agent') }}</BButton>
          <BButton size="sm" :loading="pendingAction === 'choose'" :disabled="busy || !available || agent.installation?.state === 'installing'" @click="choose">{{ t('选择已有程序') }}</BButton>
          <BButton v-if="!inSettings" size="sm" variant="ghost" :loading="pendingAction === 'refresh'" :disabled="busy || !available" @click="refreshDetected">{{ t('重新检测') }}</BButton>
        </div>
      </template>
    </div>
    <template v-else>
      <div v-if="PROFILE_AGENTS.includes(agent.id)" class="agent-setup-block">
        <AgentProfiles :agent="agent" :available="available" @changed="emit('changed')" @open-providers="emit('openProviders')" />
      </div>
      <div v-if="workbuddy && agent.selectedProfile?.kind !== 'api'" class="agent-setup-block">
        <WorkbuddyAccountPanel :key="agent.selectedProfile?.id ?? 'default'" :open="open" :agent-id="agent.id as 'workbuddy' | 'workbuddy-ai'" embedded @changed="emit('changed')" />
      </div>
      <section v-else-if="nativeAccountAgent(agent.id) && agent.selectedProfile?.kind !== 'api'" class="agent-setup-row" :aria-label="t('原生账号')">
        <div class="agent-setup-copy">
          <h4>{{ t('原生账号') }}</h4>
          <p class="agent-setup-hint">{{ agent.nativeAccount?.detail || t('沿用本机原生登录与接口配置。') }}</p>
        </div>
        <div v-if="agent.nativeAccount?.state === 'signing-in'" class="agent-setup-actions">
          <BSpinner size="sm" :label="t('等待登录完成')" />
          <BButton v-if="agent.nativeAccount.url" size="sm" :loading="pendingAction === 'open-login'" :disabled="busy" @click="runAction('open-login', desktop => desktop.openExternal(agent!.nativeAccount!.url!))">{{ t('打开登录页面') }}</BButton>
          <BButton size="sm" variant="ghost" :loading="pendingAction === 'cancel-signin'" :disabled="busy" @click="cancelSignin">{{ t('取消登录') }}</BButton>
        </div>
        <div v-else class="agent-setup-actions">
          <BButton :variant="step.kind === 'login' ? 'primary' : 'secondary'" size="sm" :loading="pendingAction === 'signin'" :disabled="busy || !available" @click="signin">{{ agent.nativeAccount?.state === 'signed-in' ? t('重新登录') : t('登录账号') }}</BButton>
          <BButton size="sm" :loading="pendingAction === 'status'" :disabled="busy || !available" @click="checkAccountStatus">{{ t('检查状态') }}</BButton>
        </div>
      </section>
      <div v-else-if="!agent.selectedProfile && !inSettings" class="agent-setup-note">
        <p class="agent-setup-hint">{{ t('沿用原生 Agent 的登录与模型配置。') }}</p>
      </div>
      <section v-if="agentCanStart(agent)" class="agent-setup-row agent-setup-check" :aria-label="t('连接与模型检查')">
        <div class="agent-setup-copy">
          <h4>{{ t('连接与模型检查') }}</h4>
          <p class="agent-setup-hint">{{ t('验证会发送一条测试消息，可能消耗模型额度。') }}</p>
          <div v-if="agent.modelCheck || agent.probe" class="agent-setup-feedback">
            <p v-if="agent.modelCheck && !agent.modelCheckRunning" :class="agent.modelCheck.status === 'failed' ? 'inspection-error' : 'agent-setup-hint'" role="status">{{ agent.modelCheck.detail }} <time>{{ new Date(agent.modelCheck.checkedAt).toLocaleString() }}</time></p>
            <p v-if="agent.probe" :class="agent.probe.status === 'failed' ? 'inspection-error' : 'agent-setup-hint'">{{ agent.probe.detail }}</p>
          </div>
        </div>
        <div class="agent-setup-actions">
          <BButton size="sm" :loading="pendingAction === 'probe'" :disabled="busy || !available || !!agent.modelCheckRunning" @click="probeConnection">{{ pendingAction === 'probe' ? t('检查中…') : t('检查连接') }}</BButton>
          <template v-if="agent.modelCheckRunning">
            <BButton size="sm" :loading="true">{{ t('验证中…') }}</BButton>
            <BButton size="sm" variant="ghost" :loading="pendingAction === 'cancel-model-check'" :disabled="busy" @click="cancelModelCheck">{{ t('取消验证') }}</BButton>
          </template>
          <BButton v-else size="sm" :loading="pendingAction === 'model-check'" :disabled="busy || !available" @click="startModelCheck">{{ t('验证默认模型') }}</BButton>
        </div>
      </section>
    </template>
    <section v-if="agent.supported && (inSettings || !agent.installed)" class="agent-setup-row agent-setup-path-row" :data-editing="advanced || undefined" :aria-label="t('执行路径')">
      <template v-if="!advanced">
        <div class="agent-setup-copy">
          <h4>{{ t('执行路径') }}</h4>
          <code class="agent-path-preview" :title="agent.command ?? t('自动检测')">{{ agent.command || t('自动检测') }}</code>
        </div>
        <div class="agent-setup-actions">
          <BButton size="sm" variant="ghost" :disabled="busy || !available" @click="advanced = true">{{ t('修改') }}</BButton>
        </div>
      </template>
      <div v-else class="agent-path-edit-wrap">
        <div class="agent-path-edit-head">
          <h4>{{ t('执行路径') }}</h4>
          <BButton size="sm" variant="ghost" :disabled="busy" @click="advanced = false; path = agent.command ?? ''">{{ t('取消') }}</BButton>
        </div>
        <div class="agent-path-editor">
          <BTextField v-model="path" class="agent-path-input" :label="t('{0} 可执行路径', { 0: agent.name })" hidden-label :placeholder="t('留空自动检测')" :disabled="busy" />
          <div class="agent-setup-actions">
            <BButton v-if="!inSettings || agent.installed" size="sm" :loading="pendingAction === 'choose'" :disabled="busy || !available" @click="choose">{{ t('选择程序') }}</BButton>
            <BButton variant="primary" size="sm" :loading="pendingAction === 'save-path'" :disabled="busy || !available" @click="savePath">{{ t('保存') }}</BButton>
          </div>
        </div>
      </div>
    </section>
  </div>
</template>
<style>
.agent-setup {
  display: flex;
  flex-direction: column;
  gap: 0;
  container: agent-setup / inline-size;
}
.agent-setup:not(.agent-setup-settings) {
  gap: 10px;
}
.agent-setup h4 {
  margin: 0;
  font-size: 13px;
  font-weight: 550;
  line-height: 1.4;
  color: var(--au-text);
}
.agent-setup-hint {
  margin: 0;
  font-size: 12px;
  line-height: 1.55;
  color: var(--au-text-secondary);
  overflow-wrap: anywhere;
}
.agent-setup-summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 14px;
  border: 1px solid var(--au-line);
  border-radius: var(--au-radius-card);
  background: var(--au-surface-muted);
}
.agent-setup-identity {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  --au-icon-size: 18px;
}
.agent-setup-identity strong {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--au-text);
}
.agent-setup-pill {
  flex: none;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 500;
  line-height: 1.4;
  background: var(--au-surface);
  color: var(--au-text-secondary);
}
.agent-setup-pill[data-tone='warning'] {
  background: color-mix(in srgb, var(--au-warning) 16%, transparent);
  color: color-mix(in srgb, var(--au-warning) 82%, var(--au-text));
}
.agent-setup-pill[data-tone='success'] {
  background: color-mix(in srgb, var(--au-success-text) 14%, transparent);
  color: var(--au-success-text);
}
.agent-setup-banner {
  margin: 0;
  font-size: 12px;
}
.agent-setup-settings .agent-setup-banner {
  margin: 10px var(--agent-pad, 14px) 0;
}
.agent-setup-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px 16px;
  padding: 11px 0;
}
.agent-setup-block {
  padding: 11px 0;
}
.agent-setup-note {
  padding: 10px 0;
}
.agent-setup:not(.agent-setup-settings) > :is(.agent-setup-row, .agent-setup-block, .agent-setup-note) {
  padding: 13px 14px;
  border: 1px solid var(--au-line);
  border-radius: var(--au-radius-card);
  background: var(--au-surface);
}
.agent-setup-settings :is(.agent-setup-row, .agent-setup-block, .agent-setup-note) {
  padding-inline: var(--agent-pad, 14px);
}
.agent-setup-settings > :is(.agent-setup-row, .agent-setup-block, .agent-setup-note) + :is(.agent-setup-row, .agent-setup-block, .agent-setup-note) {
  border-top: 1px solid color-mix(in srgb, var(--au-line) 72%, transparent);
}
.agent-setup-copy {
  display: flex;
  flex-direction: column;
  gap: 3px;
  flex: 1 1 180px;
  min-width: 0;
}
.agent-setup-copy > p {
  margin: 0;
}
.agent-setup-feedback {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-top: 6px;
}
.agent-setup-feedback p {
  margin: 0;
  font-size: 12px;
}
.agent-setup-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}
.agent-setup-path-row[data-editing] {
  display: block;
}
.agent-path-edit-wrap {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.agent-path-edit-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.agent-path-preview {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-family: var(--au-font-mono);
  font-size: 12px;
  line-height: 1.5;
  color: var(--au-text-secondary);
}
.agent-path-editor {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
}
.agent-path-editor > .au-field {
  flex: 1 1 0;
  min-width: 0;
}
.agent-path-editor .au-field-input {
  width: 100%;
  font-family: var(--au-font-mono);
  font-size: 12px;
}
.agent-setup .panel-frame {
  height: auto;
  min-height: 0;
}
@container agent-setup (max-width: 380px) {
  .agent-setup-row {
    flex-direction: column;
    align-items: stretch;
    gap: 10px;
  }
  .agent-setup-copy {
    flex-basis: auto;
  }
  .agent-path-editor {
    flex-direction: column;
    align-items: stretch;
  }
  .agent-path-editor > .au-field {
    flex-basis: auto;
  }
}
</style>
