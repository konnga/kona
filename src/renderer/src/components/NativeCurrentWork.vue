<script setup lang="ts">
import { t } from '../i18n'
import { computed, provide, toRef } from 'vue'
import type { ChatItem } from '../../../shared/protocol'
import type { NativeCurrentWork, NativeReadInput, NativeTurnActivity } from '../../../shared/native-history'
import { nativeImageContextKey } from '../native-image-context'
import { conversationWorkspaceKey, type ConversationWorkspace } from '../conversation-workspace'
import ConversationItem from './ConversationItem.vue'
import ConversationQuestionSet from './ConversationQuestionSet.vue'
import ConversationSubagent from './ConversationSubagent.vue'
import NativeTurnStatus from './NativeTurnStatus.vue'
import { conversationProgress } from '../../../shared/conversation-progress'
const props = defineProps<{
  work: NativeCurrentWork | null
  activity: NativeTurnActivity | null
  items: ChatItem[]
  agentName?: string | undefined
  nativeContext?: Omit<NativeReadInput, 'cursor'> | undefined
  workspace?: ConversationWorkspace | undefined
}>()
provide(nativeImageContextKey, toRef(props, 'nativeContext'))
provide(conversationWorkspaceKey, toRef(props, 'workspace'))
const questions = computed(() => props.work?.questions.filter(item => item.questionSet?.resolution === 'unconfirmed') ?? [])
const subagents = computed(() => props.work?.subagents ?? [])
const missingOutput = computed(() => props.work?.latestOutput && !props.items.some(item => item.id === props.work!.latestOutput!.id) ? props.work.latestOutput : null)
const active = computed(() => props.activity && ['running', 'unconfirmed'].includes(props.activity.state))
const recent = computed(() => props.work?.latestActivity?.text === '执行命令' && props.activity
  ? conversationProgress(props.items, props.activity.turnId) ?? props.work.latestActivity : props.work?.latestActivity)
</script>
<template>
  <div class="native-current-work">
    <section v-if="active && missingOutput" class="native-output-preview" :aria-label="t('最近回复')"><ConversationItem :item="missingOutput" /></section>
    <ConversationQuestionSet v-for="item in questions" :key="item.id" :item="item" />
    <div v-if="subagents.length" class="native-active-subagents" :aria-label="t('运行中的子代理')">
      <ConversationSubagent
        v-for="agent in subagents"
        :key="agent.id"
        :agent="agent"
        :identity="`live-subagent:${agent.id}`"
        compact
      />
    </div>
    <p v-if="active && work && work.coverage !== 'complete'" class="native-work-coverage" role="status">{{ work.coverage === 'partial' ? t('正在补齐本轮问题记录…') : t('本轮问题记录暂未读全') }}</p>
    <NativeTurnStatus v-if="active && activity" :activity="activity" :progress="recent" :agent-name="agentName" :output-tokens="work?.outputTokens" />
  </div>
</template>
<style scoped>
.native-current-work { display: grid; gap: 12px; min-width: 0; }
.native-active-subagents { display: grid; gap: 8px; min-width: 0; }
.native-work-coverage { margin: 0; color: var(--au-text-secondary); font-size: 12px; }
</style>
