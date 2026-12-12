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
  <div v-if="agent" class="agent-setup" :class="{ 'agent-setup-settings': inSettings }" :data-agent="agent.id">
    <p v-if="error" class="inspection-error agent-setup-banner" role="alert">{{ error }}</p>
    <p v-if="!inSettings" class="agent-setup-status-line" role="status">{{ step.label }}</p>
    <div v-if="agent.installation" class="agent-setup-row">
      <div class="agent-setup-copy">
        <p role="status">{{ agent.installation.detail }}</p>
      </div>
      <div v-if="agent.installation.state === 'installing'" class="agent-setup-actions">
        <BButton size="sm" @click="action((desktop, id) => desktop.cancelAgentInstall(id))">取消安装</BButton>
      </div>
    </div>
    <div v-if="!agent.supported" class="agent-setup-row">
      <p class="agent-setup-hint">{{ agent.detail }}。暂不能从此入口执行任务。</p>
    </div>
    <div v-else-if="!agent.installed" class="agent-setup-row">
      <template v-if="installPlan">
        <div class="agent-setup-copy">
          <h4>{{ installPlan.packageName }} · {{ installPlan.version }}</h4>
          <p class="agent-setup-hint">从 npm 官方注册表安装到 Kona 独立目录{{ agent.id === 'claude' ? '，并运行发布包的安装脚本' : '' }}。</p>
        </div>
        <div class="agent-setup-actions">
          <BButton variant="primary" size="sm" :disabled="busy || !available" @click="action((desktop, id) => desktop.installAgent(id, installPlan!.id)); installPlan = null">安装此版本</BButton>
          <BButton variant="ghost" size="sm" @click="installPlan = null">取消</BButton>
        </div>
      </template>
      <template v-else>
        <div class="agent-setup-copy">
          <h4>安装或指定程序</h4>
          <p class="agent-setup-hint">{{ agent.detail }}</p>
        </div>
        <div class="agent-setup-actions">
          <BButton v-if="INSTALLABLE_AGENTS.includes(agent.id) && agent.installation?.state !== 'installing'" variant="primary" size="sm" :disabled="busy || !available" @click="action(async (desktop, id) => { installPlan = await desktop.prepareAgentInstall(id) })">安装 Agent</BButton>
          <BButton size="sm" :disabled="busy || !available || agent.installation?.state === 'installing'" @click="choose">选择已有程序</BButton>
          <BButton v-if="!inSettings" size="sm" variant="ghost" :disabled="busy || !available" @click="action(desktop => desktop.refreshAgents())">重新检测</BButton>
        </div>
      </template>
    </div>
    <template v-else>
      <div v-if="PROFILE_AGENTS.includes(agent.id)" class="agent-setup-block">
        <AgentProfiles :agent="agent" :available="available" @changed="emit('changed')" />
      </div>
      <div v-if="workbuddy" class="agent-setup-block">
        <WorkbuddyAccountPanel :key="agent.selectedProfile?.id ?? 'default'" :open="open" :agent-id="agent.id as 'workbuddy' | 'workbuddy-ai'" embedded @changed="emit('changed')" />
      </div>
      <section v-else-if="nativeAccountAgent(agent.id) && agent.selectedProfile?.kind !== 'api'" class="agent-setup-row" aria-label="原生账号">
        <div class="agent-setup-copy">
          <h4>原生账号</h4>
          <p v-if="agent.nativeAccount" class="agent-setup-hint">{{ agent.nativeAccount.detail }}</p>
          <p v-if="!inSettings" class="agent-setup-hint">沿用此 Agent 的本机登录与接口配置。重新登录会更新原生账号，已有运行需先结束。</p>
        </div>
        <div v-if="agent.nativeAccount?.state === 'signing-in'" class="agent-setup-actions">
          <BSpinner size="sm" label="等待登录完成" />
          <BButton v-if="agent.nativeAccount.url" size="sm" :disabled="busy" @click="action(desktop => desktop.openExternal(agent!.nativeAccount!.url!))">打开登录页面</BButton>
          <BButton size="sm" variant="ghost" :disabled="busy" @click="action((desktop, id) => desktop.cancelNativeAccountSignIn(id as 'codex' | 'claude'))">取消登录</BButton>
        </div>
        <div v-else class="agent-setup-actions">
          <BButton :variant="step.kind === 'login' ? 'primary' : 'secondary'" size="sm" :disabled="busy || !available" @click="signin">{{ agent.nativeAccount?.state === 'signed-in' ? '重新登录' : '登录账号' }}</BButton>
          <BButton variant="ghost" size="sm" :disabled="busy || !available" @click="action((desktop, id) => desktop.nativeAccountStatus(id as 'codex' | 'claude'))">检查原生账号</BButton>
        </div>
      </section>
      <div v-else-if="!agent.selectedProfile" class="agent-setup-note">
        <p class="agent-setup-hint">沿用原生 Agent 的登录与模型配置。需要变更时，在原客户端完成后返回这里检查。</p>
      </div>
      <section v-if="agentCanStart(agent)" class="agent-setup-row agent-setup-check" aria-label="连接与模型检查">
        <div class="agent-setup-copy">
          <h4>连接与模型检查</h4>
          <p class="agent-setup-hint">验证会发送一条测试消息，可能消耗模型额度。{{ inSettings ? '' : '也可直接返回开始任务。' }}</p>
          <div v-if="agent.modelCheckRunning || agent.modelCheck || agent.probe" class="agent-setup-feedback">
            <BSpinner v-if="agent.modelCheckRunning" size="sm" label="正在验证模型" />
            <p v-else-if="agent.modelCheck" :class="agent.modelCheck.status === 'failed' ? 'inspection-error' : 'agent-setup-hint'" role="status">{{ agent.modelCheck.detail }} <time>{{ new Date(agent.modelCheck.checkedAt).toLocaleString() }}</time></p>
            <p v-if="agent.probe" :class="agent.probe.status === 'failed' ? 'inspection-error' : 'agent-setup-hint'">{{ agent.probe.detail }}</p>
          </div>
        </div>
        <div class="agent-setup-actions">
          <BButton size="sm" :disabled="busy || !available || !!agent.modelCheckRunning" @click="action((desktop, id) => desktop.probeAgent(id))">检查连接</BButton>
          <BButton v-if="agent.modelCheckRunning" size="sm" variant="ghost" :disabled="busy" @click="action((desktop, id) => desktop.cancelAgentModelCheck(id))">取消模型验证</BButton>
          <BButton v-else size="sm" :disabled="busy || !available" @click="action((desktop, id) => desktop.checkAgentModel(id))">验证默认模型</BButton>
        </div>
      </section>
    </template>
    <div v-if="agent.supported" class="agent-setup-block agent-setup-path-block">
      <div class="agent-path-disclosure">
        <BDisclosureGroup v-model:open="advanced" label="执行路径" variant="plain">
          <div class="agent-path-editor">
            <BTextField v-model="path" class="agent-path-input" :label="`${agent.name} 可执行路径`" hidden-label placeholder="留空自动检测" :disabled="busy" />
            <div class="agent-setup-actions">
              <BButton v-if="!inSettings || agent.installed" size="sm" :disabled="busy || !available" @click="choose">选择程序</BButton>
              <BButton size="sm" :disabled="busy || !available" @click="action((desktop, id) => desktop.configureAgent(id, path))">保存路径</BButton>
            </div>
          </div>
        </BDisclosureGroup>
        <code v-if="!advanced && agent.command" class="agent-path-preview" :title="agent.command">{{ agent.command }}</code>
      </div>
    </div>
    <div v-if="busy" class="agent-setup-busy"><BSpinner size="sm" label="正在处理" /></div>
  </div>
</template>
<style>
.agent-setup {
  display: flex;
  flex-direction: column;
  gap: 0;
  container: agent-setup / inline-size;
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
.agent-setup-status-line {
  margin: 0 0 12px;
  font-size: 13px;
  font-weight: 500;
  color: var(--au-text-secondary);
}
.agent-setup-banner {
  margin: 0 0 12px;
  font-size: 12px;
}
.agent-setup-settings .agent-setup-banner {
  margin: 12px 16px 0;
}
.agent-setup-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px 20px;
  padding: 13px 0;
}
.agent-setup-block {
  padding: 13px 0;
}
.agent-setup-note {
  padding: 10px 0;
}
.agent-setup-settings :is(.agent-setup-row, .agent-setup-block, .agent-setup-note) {
  padding-inline: 16px;
}
.agent-setup > :is(.agent-setup-row, .agent-setup-block, .agent-setup-note) + :is(.agent-setup-row, .agent-setup-block, .agent-setup-note) {
  border-top: 1px solid var(--au-line);
}
.agent-setup-copy {
  display: flex;
  flex-direction: column;
  gap: 3px;
  flex: 1 1 240px;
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
.agent-path-disclosure {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.agent-path-preview {
  position: absolute;
  top: 50%;
  right: 0;
  transform: translateY(-50%);
  max-width: calc(100% - 108px);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-family: var(--au-font-mono);
  font-size: 12px;
  color: var(--au-text-tertiary);
  pointer-events: none;
}
.agent-path-editor {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  margin-top: 10px;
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
.agent-setup-busy {
  padding: 8px 16px 12px;
}
.agent-setup .panel-frame {
  height: auto;
  min-height: 0;
}
@container agent-setup (max-width: 520px) {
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
  .agent-path-preview {
    display: none;
  }
}
</style>
