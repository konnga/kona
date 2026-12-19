<script setup lang="ts">
import { t } from '../i18n'
import { computed, onUnmounted, ref, watch } from 'vue'
import { BButton, BSelectButton, BSpinner, BTextField } from '@buddy-ui/vue'
import { RefreshCw } from '@lucide/vue'
import type { AgentInfo } from '../../../shared/protocol'
import { MODEL_CATALOG_AGENTS, type AgentModel } from '../../../shared/agent-models'

const props = withDefaults(defineProps<{ agent: AgentInfo | undefined; projectId: string; disabled: boolean; side?: 'top' | 'bottom' }>(), { side: 'bottom' })
const model = defineModel<string>({ required: true })
const catalog = defineModel<{ context: string; models: AgentModel[] } | null>('catalog', { required: true })
const context = computed(() => [props.agent?.id, props.agent?.command, props.agent?.version, props.agent?.accountRevision, props.agent?.accountConnected, props.projectId].join('\0'))
const choices = computed(() => catalog.value?.context === context.value ? catalog.value.models : [])
const loaded = computed(() => catalog.value?.context === context.value)
const busy = ref(false), error = ref(''), manual = ref(false)
const supported = computed(() => !!props.agent && MODEL_CATALOG_AGENTS.includes(props.agent.id))
const options = computed(() => [{ value: 'default', label: t('沿用 Agent 默认模型') }, ...choices.value.map((model, index) => ({ value: `model:${index}`, label: model.name })), { value: 'custom', label: t('手动填写') }])
const selection = computed({
  get: () => manual.value ? 'custom' : !model.value ? 'default' : choices.value.some(choice => choice.id === model.value) ? `model:${choices.value.findIndex(choice => choice.id === model.value)}` : 'custom',
  set(value: string) {
    manual.value = value === 'custom'
    if (value === 'default') model.value = ''
    else if (value.startsWith('model:')) { const choice = choices.value[Number(value.slice(6))]; if (choice) model.value = choice.id }
  },
})
let generation = 0
watch(context, () => { generation++; catalog.value = null; busy.value = false; error.value = ''; manual.value = false; model.value = '' })
onUnmounted(() => { generation++ })
async function load(): Promise<void> {
  if (busy.value || !props.agent || !props.projectId || props.disabled) return
  const current = ++generation, agentId = props.agent.id, projectId = props.projectId
  busy.value = true; error.value = ''
  try {
    if (!window.desktop) throw new Error(t('请在桌面应用中读取模型。'))
    const result = await window.desktop.agentModels(projectId, agentId)
    if (generation !== current) return
    catalog.value = { context: context.value, models: result }
  } catch (value) { if (generation === current) error.value = value instanceof Error ? value.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : t('模型列表读取失败。') }
  finally { if (generation === current) busy.value = false }
}
</script>

<template>
  <div class="model-picker">
    <template v-if="supported">
      <div class="model-picker-header">
        <span class="model-picker-label">{{ t('模型') }}</span>
        <div class="model-picker-actions">
          <BSpinner v-if="busy" size="sm" :label="t('正在读取模型')" />
          <BButton variant="ghost" size="sm" :disabled="disabled || busy || !projectId || !agent?.installed" @click="load">
            <RefreshCw aria-hidden="true" />{{ loaded ? t('刷新模型') : t('读取模型') }}
          </BButton>
        </div>
      </div>
      <BSelectButton v-model="selection" :label="t('模型')" :options="options" :side="side" :disabled="disabled || busy" />
      <p v-if="loaded && !choices.length" class="session-option-hint">{{ t('Agent 尚未返回可选模型，可沿用默认模型或手动填写。') }}</p>
      <p v-if="error" role="alert" class="inspection-error">{{ error }}</p>
    </template>
    <BTextField v-if="!supported || selection === 'custom'" v-model="model" :label="t('模型名称')" :placeholder="t('沿用 Agent 默认模型')" :disabled="disabled" :maxlength="4096" />
  </div>
</template>
