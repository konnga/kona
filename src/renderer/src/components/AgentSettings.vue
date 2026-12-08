<script setup lang="ts">
import { BButton } from '@buddy-ui/vue'
import type { AgentId, AgentInfo } from '../../../shared/protocol'
import { agentCanStart, agentSetupStep } from '../../../shared/agent-setup'
import AgentIcon from './AgentIcon.vue'
defineProps<{ agents: AgentInfo[]; available: boolean }>()
const emit = defineEmits<{ detect: []; setup: [id: AgentId]; workbuddy: []; doubao: [] }>()
</script>
<template>
  <div class="agent-settings">
    <div class="settings-actions"><BButton size="sm" :disabled="!available" @click="emit('detect')">重新检测</BButton></div>
    <section v-for="agent in agents" :key="agent.id" class="agent-setting">
      <div class="agent-setting-heading"><strong class="agent-brand"><AgentIcon :agent="agent.id" />{{ agent.name }}</strong><span class="agent-availability" :data-ready="agentCanStart(agent) && agent.modelCheck?.status === 'passed' || undefined">{{ agent.id === 'doubao' ? '开放平台' : agentSetupStep(agent).label }}</span></div>
      <BButton v-if="agent.supported" size="sm" :disabled="!available" @click="emit('setup', agent.id)">{{ agentCanStart(agent) ? '连接与账号' : agentSetupStep(agent).action }}</BButton>
      <p v-if="!agent.supported" class="muted">{{ agent.detail }}</p>
      <BButton v-if="agent.id === 'workbuddy'" variant="ghost" size="sm" @click="emit('workbuddy')">开放平台配置</BButton>
      <BButton v-if="agent.id === 'doubao'" size="sm" @click="emit('doubao')">配置与连接</BButton>
    </section>
  </div>
</template>
