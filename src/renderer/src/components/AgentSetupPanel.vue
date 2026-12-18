<script setup lang="ts">
import { t } from '../i18n'
import { computed, ref } from 'vue'
import { BButton, BSheet } from '@buddy-ui/vue'
import type { AgentId, AgentInfo } from '../../../shared/protocol'
import { agentCanStart } from '../../../shared/agent-setup'
import AgentSetupContent from './AgentSetupContent.vue'

const props = defineProps<{ agent: AgentInfo | undefined; available: boolean }>()
const open = defineModel<boolean>('open', { required: true })
const emit = defineEmits<{ changed: []; ready: [id: AgentId]; openProviders: [] }>()
const content = ref<InstanceType<typeof AgentSetupContent>>()
const ready = computed(() => !!props.agent && agentCanStart(props.agent))

function done() {
  if (!props.agent || !agentCanStart(props.agent)) return
  open.value = false
  emit('ready', props.agent.id)
}
</script>
<template>
  <BSheet v-model:open="open" :title="t('{0} 设置', { 0: agent?.name ?? 'Agent' })" description="" class="agent-setup-sheet">
    <AgentSetupContent ref="content" :open="open" :agent="agent" :available="available" @changed="emit('changed')" @open-providers="open = false; emit('openProviders')" />
    <template #footer>
      <BButton @click="open = false">{{ ready ? t('关闭') : t('稍后处理') }}</BButton>
      <BButton v-if="ready" variant="primary" :disabled="content?.busy || !available" @click="done">{{ t('完成') }}</BButton>
    </template>
  </BSheet>
</template>
<style>
.au-sheet.agent-setup-sheet[data-layout='desktop'][data-side='auto'] {
  width: min(500px, calc(100vw - 48px));
  height: auto;
  max-height: min(640px, calc(100dvh - 48px));
}
.agent-setup-sheet .au-sheet-footer {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
</style>
