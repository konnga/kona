<script setup lang="ts">
import { t } from '../i18n'
import { computed } from 'vue'
import { BSelectButton } from '@buddy-ui/vue'
import type { AgentId, AgentInfo } from '@kona/shared/protocol'
import { agentCanStart, agentSetupStep } from '@kona/shared/agent-setup'
import AgentIcon from './AgentIcon.vue'

const props = withDefaults(defineProps<{
  agents: AgentInfo[]
  disabled?: boolean
}>(), { disabled: false })

const modelValue = defineModel<AgentId>({ required: true })

const byId = computed(() => new Map(props.agents.map(agent => [agent.id, agent])))
const options = computed(() =>
  props.agents
    .map(agent => ({
      value: agent.id,
      label: agent.name,
    }))
    .sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: 'base' }) || a.label.localeCompare(b.label)),
)

function update(value: string) {
  if (byId.value.has(value as AgentId)) modelValue.value = value as AgentId
}
</script>

<template>
  <BSelectButton
    :model-value="modelValue"
    :options="options"
    :label="t('选择 Agent')"
    :placeholder="t('未检测到程序')"
    variant="ghost"
    size="sm"
    :disabled="disabled || !agents.length"
    class="composer-agent-select"
    @update:model-value="update"
  >
    <template #value="{ option, placeholder }">
      <AgentIcon v-if="option" :agent="option.value" class="composer-agent-icon" />
      <span :data-placeholder="!option || undefined">{{ option?.label ?? placeholder }}</span>
    </template>
    <template #option="{ option }">
      <AgentIcon :agent="option.value" class="composer-agent-icon" />
      <span class="composer-agent-option-name">{{ option.label }}</span>
      <span v-if="byId.get(option.value as AgentId) && !agentCanStart(byId.get(option.value as AgentId)!)" class="composer-agent-option-note">
        {{ agentSetupStep(byId.get(option.value as AgentId)!).label }}
      </span>
    </template>
  </BSelectButton>
</template>

<style scoped>
.composer-agent-icon {
  --au-icon-size: 16px;
  flex: none;
}
.composer-agent-option-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.composer-agent-option-note {
  flex: none;
  color: var(--au-text-secondary);
  font-size: 12px;
  font-weight: 400;
}
</style>
