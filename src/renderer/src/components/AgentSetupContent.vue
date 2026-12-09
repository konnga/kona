<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import { BButton, BDisclosureGroup, BSpinner, BTextField } from '@buddy-ui/vue'
import type { AgentId, AgentInfo } from '../../../shared/protocol'
import { agentCanStart, agentSetupStep, nativeAccountAgent } from '../../../shared/agent-setup'
import AgentProfiles from './AgentProfiles.vue'
import { PROFILE_AGENTS } from '../../../shared/agent-profiles'
import { INSTALLABLE_AGENTS, type AgentInstallPlan } from '../../../shared/agent-install'
import WorkbuddyAccountPanel from './WorkbuddyAccountPanel.vue'
const props = defineProps<{ agent: AgentInfo | undefined; available: boolean; open: boolean; inSettings?: boolean }>()
const emit = defineEmits<{ changed: [] }>()
const busy = ref(false), error = ref(''), path = ref(''), advanced = ref(false), loginRequested = ref(false)
defineExpose({ busy })
const installPlan = ref<AgentInstallPlan | null>(null)
const step = computed(() => agentSetupStep(props.agent))
const workbuddy = computed(() => props.agent?.id === 'workbuddy' || props.agent?.id === 'workbuddy-ai')
let generation = 0
const api = () => { if (!window.desktop) throw new Error('请在桌面应用中连接 Agent。'); return window.desktop }
const clean = (cause: unknown) => cause instanceof Error ? cause.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : '操作未完成，请重试。'
watch(() => props.agent?.command, command => { path.value = command ?? '' }, { immediate: true })
watch([() => props.open, () => props.agent?.id, () => props.agent?.installed, () => props.agent?.selectedProfile?.id], async ([shown, id], previous) => {
  const seq = ++generation
  busy.value = false; error.value = ''; installPlan.value = null; loginRequested.value = false
  if (!shown || id !== previous?.[1]) advanced.value = false
  if (!shown || !props.agent?.installed || !nativeAccountAgent(props.agent.id) || props.agent.selectedProfile?.kind === 'api' || !props.available) return
  busy.value = true
  try { await api().nativeAccountStatus(props.agent.id); emit('changed') }
  catch (cause) { if (seq === generation) error.value = clean(cause) }
  finally { if (seq === generation) busy.value = false }
}, { immediate: true })
onUnmounted(() => generation++)
async function action(fn: (desktop: NonNullable<Window['desktop']>, id: AgentId) => Promise<unknown>) {
  if (busy.value || !props.agent || !props.available) return
  const seq = generation, id = props.agent.id
  busy.value = true; error.value = ''
  try { await fn(api(), id); emit('changed') }
  catch (cause) { if (seq === generation) error.value = clean(cause) }
  finally { if (seq === generation) busy.value = false }
}
function choose() { return action(async (desktop, id) => { const selected = await desktop.chooseAgentExecutable(); if (selected) { await desktop.configureAgent(id, selected); if (props.agent?.id === id) path.value = selected } }) }
function signin() { loginRequested.value = true; return action((desktop, id) => nativeAccountAgent(id) ? desktop.signInNativeAccount(id) : Promise.resolve()) }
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
  <div v-if="agent" class="agent-setup" :data-agent="agent.id">
    <p v-if="error" class="inspection-error" role="alert">{{ error }}</p>
    <p v-if="!inSettings" role="status">{{ step.label }}</p>
    <p v-if="agent.installation" role="status">{{ agent.installation.detail }}</p>
    <BButton v-if="agent.installation?.state === 'installing'" @click="action((desktop, id) => desktop.cancelAgentInstall(id))">取消安装</BButton>
    <template v-if="!agent.supported"><p class="muted">{{ agent.detail }}。暂不能从此入口执行任务。</p></template>
    <template v-else-if="!agent.installed">
      <div v-if="installPlan" class="agent-setup-section">
        <p>{{ installPlan.packageName }} · {{ installPlan.version }}</p>
        <p class="muted">从 npm 官方注册表安装到 Kona 独立目录{{ agent.id === 'claude' ? '，并运行发布包的安装脚本' : '' }}。</p>
        <div class="agent-setup-actions">
          <BButton variant="primary" :disabled="busy || !available" @click="action((desktop, id) => desktop.installAgent(id, installPlan!.id)); installPlan = null">安装此版本</BButton>
          <BButton variant="ghost" @click="installPlan = null">取消</BButton>
        </div>
      </div>
      <div v-else class="agent-setup-actions">
        <BButton v-if="INSTALLABLE_AGENTS.includes(agent.id) && agent.installation?.state !== 'installing'" variant="primary" :disabled="busy || !available" @click="action(async (desktop, id) => { installPlan = await desktop.prepareAgentInstall(id) })">安装 Agent</BButton>
        <BButton :disabled="busy || !available || agent.installation?.state === 'installing'" @click="choose">选择已有程序</BButton>
        <BButton v-if="!inSettings" :disabled="busy || !available" @click="action(desktop => desktop.refreshAgents())">重新检测</BButton>
      </div>
    </template>
    <template v-else>
      <h4 v-if="inSettings && PROFILE_AGENTS.includes(agent.id)">账号与模型服务</h4>
      <AgentProfiles v-if="PROFILE_AGENTS.includes(agent.id)" :agent="agent" :available="available" @changed="emit('changed')" />
      <WorkbuddyAccountPanel :key="agent.selectedProfile?.id ?? 'default'" v-if="workbuddy" :open="open" :agent-id="agent.id as 'workbuddy' | 'workbuddy-ai'" embedded @changed="emit('changed')" />
      <section v-else-if="nativeAccountAgent(agent.id) && agent.selectedProfile?.kind !== 'api'" class="agent-setup-section" aria-label="原生账号">
        <p v-if="agent.nativeAccount" class="muted">{{ agent.nativeAccount.detail }}</p>
        <div v-if="agent.nativeAccount?.state === 'signing-in'" class="agent-setup-actions">
          <BSpinner size="sm" label="等待登录完成" />
          <BButton v-if="agent.nativeAccount.url" :disabled="busy" @click="action(desktop => desktop.openExternal(agent!.nativeAccount!.url!))">打开登录页面</BButton>
          <BButton :disabled="busy" @click="action((desktop, id) => desktop.cancelNativeAccountSignIn(id as 'codex' | 'claude'))">取消登录</BButton>
        </div>
        <div v-else class="agent-setup-actions">
          <BButton :variant="step.kind === 'login' ? 'primary' : 'secondary'" :disabled="busy || !available" @click="signin">{{ agent.nativeAccount?.state === 'signed-in' ? '重新登录' : '登录账号' }}</BButton>
          <BButton variant="ghost" :disabled="busy || !available" @click="action((desktop, id) => desktop.nativeAccountStatus(id as 'codex' | 'claude'))">检查原生账号</BButton>
        </div>
        <p v-if="!inSettings" class="muted">沿用此 Agent 的本机登录与接口配置。重新登录会更新原生账号，已有运行需先结束。</p>
      </section>
      <p v-else-if="!agent.selectedProfile" class="muted">沿用原生 Agent 的登录与模型配置。需要变更时，在原客户端完成后返回这里检查。</p>
      <section v-if="agentCanStart(agent)" class="agent-setup-section" aria-label="连接与模型检查">
        <h4 v-if="inSettings">连接与模型检查</h4>
        <div class="agent-setup-actions">
          <BButton :disabled="busy || !available || !!agent.modelCheckRunning" @click="action((desktop, id) => desktop.probeAgent(id))">检查连接</BButton>
          <BButton v-if="agent.modelCheckRunning" :disabled="busy" @click="action((desktop, id) => desktop.cancelAgentModelCheck(id))">取消模型验证</BButton>
          <BButton v-else :disabled="busy || !available" @click="action((desktop, id) => desktop.checkAgentModel(id))">验证默认模型</BButton>
        </div>
        <BSpinner v-if="agent.modelCheckRunning" size="sm" label="正在验证模型" />
        <p v-else-if="agent.modelCheck" :class="agent.modelCheck.status === 'failed' ? 'inspection-error' : 'muted'" role="status">{{ agent.modelCheck.detail }} <time>{{ new Date(agent.modelCheck.checkedAt).toLocaleString() }}</time></p>
        <p v-if="agent.probe" :class="agent.probe.status === 'failed' ? 'inspection-error' : 'muted'">{{ agent.probe.detail }}</p>
        <p class="muted">验证会发送一条测试消息，可能消耗模型额度。{{ inSettings ? '' : '也可直接返回开始任务。' }}</p>
      </section>
    </template>
    <BDisclosureGroup v-if="agent.supported" v-model:open="advanced" label="执行路径" variant="plain">
      <BTextField v-model="path" :label="`${agent.name} 可执行路径`" placeholder="留空自动检测" :disabled="busy" />
      <div class="agent-setup-actions"><BButton :disabled="busy || !available" @click="action((desktop, id) => desktop.configureAgent(id, path))">保存路径</BButton><BButton v-if="!inSettings || agent.installed" :disabled="busy || !available" @click="choose">选择程序</BButton></div>
    </BDisclosureGroup>
    <BSpinner v-if="busy" size="sm" label="正在处理" />
  </div>
</template>
<style>
.agent-setup { display: flex; flex-direction: column; gap: 16px; }
.agent-setup h4 { margin: 0; font-size: 13px; font-weight: 600; }
.agent-setup > p, .agent-setup-section p { margin: 0; }
.agent-setup-section { display: flex; flex-direction: column; gap: 12px; }
.agent-setup-actions { display: flex; flex-wrap: wrap; gap: 8px; }
.agent-setup .panel-frame { height: auto; min-height: 0; }
.agent-setup .panel-frame-scroll { height: auto; flex: none; }
</style>
