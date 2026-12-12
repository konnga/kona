<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import { BButton, BDisclosureGroup, BSelectButton, BTextField } from '@buddy-ui/vue'
import type { AgentInfo } from '../../../shared/protocol'
import type { AgentProfileView } from '../../../shared/agent-profiles'
const props = defineProps<{ agent: AgentInfo; available: boolean }>()
const emit = defineEmits<{ changed: [] }>()
const data = ref<AgentProfileView>({ profiles: [], selectedId: '' }), expanded = ref(false), busy = ref(false), error = ref('')
const name = ref(''), kind = ref('api'), endpoint = ref(''), model = ref(''), key = ref('')
let generation = 0
const options = computed(() => [{ value: 'default', label: '原生默认配置' }, ...data.value.profiles.map(p => ({ value: p.id, label: p.name }))])
const isWorkbuddy = computed(() => ['workbuddy','workbuddy-ai'].includes(props.agent.id))
const protocol = computed(() => props.agent.id === 'codex' ? 'OpenAI Responses' : props.agent.id === 'pi' ? 'OpenAI Chat Completions' : 'Anthropic Messages')
async function load() { const seq = ++generation; try { const value = await window.desktop!.agentProfiles(props.agent.id); if (seq === generation) data.value = value } catch { if (seq === generation) error.value = '账号配置读取失败。' } }
watch(() => props.agent.id, () => { key.value = ''; kind.value = isWorkbuddy.value ? 'native' : 'api'; expanded.value = false; void load() }, { immediate: true })
onUnmounted(() => { generation++; key.value = '' })
watch(expanded, value => { if (!value) key.value = '' })
async function mutate(action: () => Promise<unknown>) {
  if (busy.value || !props.available) return
  busy.value = true; error.value = ''
  try { await action(); await load(); emit('changed') } catch (cause) { error.value = cause instanceof Error ? cause.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : '操作失败。' }
  finally { busy.value = false; key.value = '' }
}
function remove() { return mutate(() => window.desktop!.removeAgentProfile(props.agent.id, data.value.selectedId)) }
function select(id: string) { return mutate(() => window.desktop!.selectAgentProfile(props.agent.id, id === 'default' ? '' : id)) }
function create() {
  const input = { agentId: props.agent.id, name: name.value, kind: kind.value as 'native' | 'api', endpoint: endpoint.value, model: model.value, ...(kind.value === 'api' ? { apiKey: key.value } : {}) }
  return mutate(async () => { const profile = await window.desktop!.createAgentProfile(input); await window.desktop!.selectAgentProfile(props.agent.id, profile.id); expanded.value = false; name.value = ''; endpoint.value = ''; model.value = '' })
}
</script>
<template>
  <section class="agent-profiles" aria-label="账号与模型服务">
    <div class="agent-profiles-header">
      <div class="agent-setup-copy">
        <h4>账号与模型服务</h4>
        <p v-if="data.selectedId" class="agent-setup-hint">新会话使用此配置，已有会话继续使用原配置。</p>
      </div>
      <div class="agent-profiles-controls">
        <BSelectButton size="sm" :model-value="data.selectedId || 'default'" label="账号与模型服务" :options="options" :disabled="busy || !available" @update:model-value="select" />
        <BButton v-if="data.selectedId" variant="ghost" size="sm" :disabled="busy || !available" @click="remove">移除此配置</BButton>
      </div>
    </div>
    <p v-if="error" role="alert" class="inspection-error">{{ error }}</p>
    <BDisclosureGroup v-model:open="expanded" label="添加账号或模型服务" variant="plain">
      <div class="profile-form">
        <div class="profile-form-grid">
          <BTextField v-model="name" label="名称" :maxlength="80" :disabled="busy" />
          <BSelectButton v-model="kind" label="配置方式" :options="[...(!isWorkbuddy ? [{ value: 'api', label: 'API 服务' }] : []), ...(['codex','claude','workbuddy','workbuddy-ai'].includes(agent.id) ? [{ value: 'native', label: '独立登录账号' }] : [])]" :disabled="busy" />
        </div>
        <template v-if="kind === 'api'">
          <p class="agent-setup-hint">{{ protocol }} 协议 · 密钥由系统加密保存，运行时交给所选 Agent。</p>
          <BTextField v-model="endpoint" label="服务地址" placeholder="https://…" :disabled="busy" :maxlength="2000" />
          <div class="profile-form-grid">
            <BTextField v-model="model" label="默认模型" :disabled="busy" :maxlength="200" />
            <BTextField v-model="key" label="API Key" type="password" autocomplete="off" :disabled="busy" :maxlength="32768" />
          </div>
        </template>
        <div class="profile-form-actions">
          <BButton variant="primary" size="sm" :disabled="busy || !available || !name.trim() || kind === 'api' && (!endpoint || !model || !key)" @click="create">保存并使用</BButton>
        </div>
      </div>
    </BDisclosureGroup>
  </section>
</template>
<style>
.agent-profiles { display: flex; flex-direction: column; gap: 10px; }
.agent-profiles-header { display: flex; align-items: center; justify-content: space-between; gap: 10px 16px; flex-wrap: wrap; }
.agent-profiles-controls { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.profile-form { display: flex; flex-direction: column; gap: 10px; margin-top: 10px; padding: 12px 14px; border: 1px solid var(--au-line); border-radius: 8px; background: var(--au-surface); }
.profile-form-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 10px; align-items: end; }
.profile-form-actions { display: flex; justify-content: flex-end; margin-top: 2px; }
.agent-profiles p { margin: 0; }
</style>
