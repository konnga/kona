<script setup lang="ts">
import { t, liveI18n } from '../i18n'
import { computed } from 'vue'
import { BDisclosureGroup, BScrollArea } from '@buddy-ui/vue'
import { Users, ListTodo, Info } from '@lucide/vue'
import type { ChatItem } from '../../../shared/protocol'
import MarkdownMessage from './MarkdownMessage.vue'
import ConversationImages from './ConversationImages.vue'
import ConversationSubagent from './ConversationSubagent.vue'
import { useConversationDisclosure } from '../conversation-disclosure'
import { conversationIdentity } from '../conversation-presentation'
const props = defineProps<{ item: ChatItem }>()
const expanded = useConversationDisclosure(() => `details:${conversationIdentity(props.item)}`)
const icon = computed(() => props.item.details?.type === 'collaboration' ? Users : props.item.details?.type === 'plan' ? ListTodo : Info)
const stepLabels: Record<string, string> = liveI18n(() => ({ pending: t('待开始'), in_progress: t('进行中'), completed: t('已完成') }))
const stateLabels: Record<string, string> = liveI18n(() => ({ pendingInit: t('初始化中'), running: t('执行中'), completed: t('已结束'), errored: t('失败'), shutdown: t('已关闭'), notFound: t('未找到'), started: t('开始'), interacted: t('交互'), interrupted: t('已中断'), unconfirmed: t('待确认'), unknown: t('状态未提供') }))
const richSubagents = computed(() =>
  props.item.details?.type === 'collaboration'
  && !!props.item.details.agents?.length
  && (props.item.nativeType === 'subAgent'
    || props.item.nativeType === 'subAgentCompletion'
    || props.item.details.agents.some(agent => agent.agentType || agent.description || agent.hasTranscript || agent.background || agent.toolUses !== undefined || agent.tokens !== undefined)),
)
</script>
<template>
  <div v-if="richSubagents" class="conversation-subagents">
    <ConversationSubagent
      v-for="(agent, index) in item.details?.agents"
      :key="`${agent.id}:${index}`"
      :agent="agent"
      :identity="`${conversationIdentity(item)}:${agent.id}:${index}`"
    />
  </div>
  <section v-else class="conversation-detail" :data-error="item.state === 'error' || undefined">
    <div class="conversation-detail-heading"><component :is="icon" aria-hidden="true" /><BDisclosureGroup v-model:open="expanded" variant="plain" :label="item.title">
      <MarkdownMessage v-if="item.text" :text="item.text" />
      <ol v-if="item.details?.steps?.length" class="conversation-plan-steps"><li v-for="(step, index) in item.details.steps" :key="index"><span>{{ step.text }}</span><small v-if="step.status">{{ stepLabels[step.status] ?? step.status }}</small></li></ol>
      <dl v-if="item.details?.entries?.length" class="conversation-detail-facts"><template v-for="(entry, index) in item.details.entries" :key="index"><dt>{{ entry.label }}</dt><dd>{{ entry.value }}</dd></template></dl>
      <div v-for="agent in item.details?.agents" :key="agent.id" class="conversation-agent-record">
        <strong>{{ agent.path || agent.id }}</strong><span>{{ stateLabels[agent.status] ?? agent.status }}</span><small v-if="agent.model">{{ agent.model }}</small><MarkdownMessage v-if="agent.message" :text="agent.message" />
      </div>
      <BScrollArea v-if="item.details?.type === 'unknown'" class="conversation-raw-event" :label="t('原始事件')"><pre>{{ item.details.raw }}</pre></BScrollArea>
    </BDisclosureGroup></div>
    <ConversationImages v-if="item.images?.length" :item="item" />
  </section>
</template>
<style scoped>
.conversation-subagents { display: grid; gap: 8px; min-width: 0; }
.conversation-detail { min-width: 0; font-size: 13px; }
.conversation-detail-heading { display: flex; gap: 8px; align-items: flex-start; }
.conversation-detail-heading > .lucide { width: 16px; height: 16px; margin-top: 7px; color: var(--au-text-secondary); }
.conversation-detail-heading > .au-disclosure { flex: 1; min-width: 0; }
.conversation-detail-facts { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 6px 12px; }
.conversation-detail-facts dt, .conversation-agent-record > span, .conversation-agent-record > small { color: var(--au-text-secondary); }
.conversation-detail-facts dd { margin: 0; overflow-wrap: anywhere; }
.conversation-agent-record { display: grid; gap: 5px; padding-block: 8px; border-bottom: 1px solid var(--au-line); overflow-wrap: anywhere; }
.conversation-raw-event { max-height: 360px; }
.conversation-raw-event pre { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; font-size: 12px; }
.conversation-plan-steps { padding-left: 20px; }
.conversation-plan-steps small { margin-left: 8px; color: var(--au-text-secondary); }
.conversation-detail[data-error] { color: var(--au-danger); }
</style>
