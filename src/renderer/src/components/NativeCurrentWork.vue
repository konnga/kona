<script setup lang="ts">
import { computed } from 'vue'
import type { ChatItem } from '../../../shared/protocol'
import type { NativeCurrentWork, NativeTurnActivity } from '../../../shared/native-history'
import ConversationItem from './ConversationItem.vue'
import ConversationQuestionSet from './ConversationQuestionSet.vue'
import NativeTurnStatus from './NativeTurnStatus.vue'
import { conversationProgress } from '../../../shared/conversation-progress'
const props = defineProps<{ work: NativeCurrentWork | null; activity: NativeTurnActivity | null; items: ChatItem[] }>()
const questions = computed(() => props.work?.questions.filter(item => item.questionSet?.resolution === 'unconfirmed') ?? [])
const missingOutput = computed(() => props.work?.latestOutput && !props.items.some(item => item.id === props.work!.latestOutput!.id) ? props.work.latestOutput : null)
const active = computed(() => props.activity && ['running', 'unconfirmed'].includes(props.activity.state))
const recent = computed(() => props.work?.latestActivity?.text === '执行命令' && props.activity
  ? conversationProgress(props.items, props.activity.turnId) ?? props.work.latestActivity : props.work?.latestActivity)
</script>
<template>
  <div class="native-current-work">
    <section v-if="active && missingOutput" class="native-output-preview" aria-label="最近回复"><ConversationItem :item="missingOutput" /></section>
    <ConversationQuestionSet v-for="item in questions" :key="item.id" :item="item" />
    <p v-if="active && work && work.coverage !== 'complete'" class="native-work-coverage" role="status">{{ work.coverage === 'partial' ? '正在补齐本轮问题记录…' : '本轮问题记录暂未读全' }}</p>
    <NativeTurnStatus v-if="active && activity" :activity="activity" :progress="recent" />
  </div>
</template>
<style scoped>
.native-current-work { display: grid; gap: 12px; min-width: 0; }
.native-work-coverage { margin: 0; color: var(--au-text-secondary); font-size: 12px; }
</style>
