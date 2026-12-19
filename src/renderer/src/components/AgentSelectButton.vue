<script setup lang="ts">
import { t } from '../i18n'
import { computed } from 'vue'
import { BSelectButton } from '@buddy-ui/vue'
import type { AgentId, AgentInfo } from '../../../shared/protocol'
import { agentCanStart, agentSetupStep } from '../../../shared/agent-setup'
import AgentIcon from './AgentIcon.vue'

const props = withDefaults(defineProps<{
  agents: readonly AgentInfo[]
  label: string
  placeholder?: string
  size?: 'sm' | 'md'
  variant?: 'default' | 'ghost'
  side?: 'top' | 'bottom'
  disabled?: boolean
  /** Restrict selectable options to locally detected (installed) CLI agents. */
  detectedOnly?: boolean
}>(), {
  size: 'md',
  variant: 'default',
  side: 'bottom',
  disabled: false,
  detectedOnly: true,
})

const modelValue = defineModel<AgentId | ''>({ required: true })

const byId = computed(() => new Map(props.agents.map(agent => [agent.id, agent])))

const visibleAgents = computed(() => {
  const base = props.agents.filter(agent =>
    agent.supported &&
    agent.transport !== 'application' &&
    (!props.detectedOnly || agent.installed),
  )
  // If an already-saved value references an agent that is not currently installed,
  // keep it selectable only as the preserved current value (never expose other uninstalled agents).
  if (modelValue.value && !base.some(a => a.id === modelValue.value)) {
    const saved = byId.value.get(modelValue.value as AgentId)
    if (saved) return [saved, ...base]
  }
  return base
})

const options = computed(() =>
  visibleAgents.value.map(agent => ({
    value: agent.id,
    label: agent.name,
  })),
)

function update(value: string) {
  if (byId.value.has(value as AgentId)) {
    modelValue.value = value as AgentId
  }
}

function statusNote(id: string): string {
  const agent = byId.value.get(id as AgentId)
  if (!agent) return ''
  if (!agent.installed) return t('未检测到')
  if (!agentCanStart(agent)) return agentSetupStep(agent).label
  return ''
}
</script>

<template>
  <BSelectButton
    :model-value="modelValue"
    :options="options"
    :label="label"
    :placeholder="placeholder ?? t('未检测到可用 Agent')"
    :size="size"
    :variant="variant"
    :side="side"
    :disabled="disabled || !options.length"
    class="agent-select-button"
    @update:model-value="update"
  >
    <template #value="{ option, placeholder: emptyText }">
      <AgentIcon v-if="option" :agent="option.value" class="agent-select-icon" />
      <span class="agent-select-name" :data-placeholder="!option || undefined">{{ option?.label ?? emptyText }}</span>
    </template>
    <template #option="{ option }">
      <AgentIcon :agent="option.value" class="agent-select-icon" />
      <span class="agent-select-option-name">{{ option.label }}</span>
      <span v-if="statusNote(option.value)" class="agent-select-option-note">{{ statusNote(option.value) }}</span>
    </template>
  </BSelectButton>
</template>

<style scoped>
.agent-select-icon {
  --au-icon-size: 15px;
  width: 15px;
  height: 15px;
  flex: none;
}
.agent-select-name,
.agent-select-option-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.agent-select-option-note {
  flex: none;
  margin-inline-start: auto;
  color: var(--au-text-secondary);
  font-size: 11.5px;
  font-weight: 400;
}
</style>
