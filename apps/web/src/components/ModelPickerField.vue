<script setup lang="ts">
import { computed } from 'vue'
import { BTextField } from '@buddy-ui/vue'
import { X } from '@lucide/vue'
import type { AgentInfo } from '@kona/shared/protocol'
import { MODEL_CATALOG_AGENTS, type CodexModelSelection } from '@kona/shared/agent-models'
import { t } from '../i18n'
import ActionButton from './ActionButton.vue'
import ModelPicker from './ModelPicker.vue'

withDefaults(defineProps<{
  agent: AgentInfo | undefined
  projectId: string
  disabled: boolean
  side?: 'top' | 'bottom'
}>(), { side: 'bottom' })

const model = defineModel<string>({ required: true })
const selection = computed<CodexModelSelection | null>({
  get: () => model.value ? { model: model.value, effort: null } : null,
  set: value => { model.value = value?.model ?? '' },
})
</script>

<template>
  <BTextField v-if="agent && !MODEL_CATALOG_AGENTS.includes(agent.id)" v-model="model" :label="t('模型名称')" :disabled="disabled" :maxlength="4096" />
  <div v-else-if="agent" class="task-setting-field">
    <div class="task-setting-field-head">
      <span class="task-setting-field-label">{{ t('模型') }}</span>
      <ActionButton v-if="model" class="model-clear" size="sm" variant="ghost" icon-only :label="t('清除')" :disabled="disabled" @click="model = ''">
        <X aria-hidden="true" />
      </ActionButton>
    </div>
    <ModelPicker
      v-model="selection"
      model-only
      :agent="agent"
      :agent-id="agent.id"
      :project-id="projectId"
      :disabled="disabled || !agent.installed || !projectId"
      align="start"
      :side="side"
    />
  </div>
</template>

<style scoped>
.task-setting-field-head { position: relative; }
.task-setting-field-head :deep(.model-clear) { position: absolute; right: 0; width: 26px; min-height: 26px; height: 26px; --au-icon-size: 14px; }
</style>
