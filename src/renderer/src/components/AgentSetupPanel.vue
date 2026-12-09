<script setup lang="ts">
import { ref } from 'vue'
import { BButton, BSheet } from '@buddy-ui/vue'
import type { AgentId, AgentInfo } from '../../../shared/protocol'
import { agentCanStart } from '../../../shared/agent-setup'
import AgentSetupContent from './AgentSetupContent.vue'

const props = defineProps<{ agent: AgentInfo | undefined; available: boolean }>()
const open = defineModel<boolean>('open', { required: true })
const emit = defineEmits<{ changed: []; ready: [id: AgentId] }>()
const content = ref<InstanceType<typeof AgentSetupContent>>()

function done() {
  if (!props.agent || !agentCanStart(props.agent)) return
  open.value = false
  emit('ready', props.agent.id)
}
</script>
<template>
  <BSheet v-model:open="open" :title="`${agent?.name ?? 'Agent'} 设置`" description="" side="right">
    <AgentSetupContent ref="content" :open="open" :agent="agent" :available="available" @changed="emit('changed')" />
    <template #footer><BButton variant="primary" :disabled="content?.busy || !available || !agentCanStart(agent)" @click="done">返回任务</BButton></template>
  </BSheet>
</template>
