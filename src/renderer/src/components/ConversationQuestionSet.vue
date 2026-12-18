<script setup lang="ts">
import { t } from '../i18n'
import { computed, reactive, watch } from 'vue'
import { BButton, BSelectButton, BTextField } from '@buddy-ui/vue'
import type { ChatItem, PermissionAnswer } from '../../../shared/protocol'
import MarkdownMessage from './MarkdownMessage.vue'
import { questionMessageText } from '../conversation-questions'
const props = defineProps<{ item: ChatItem }>()
const emit = defineEmits<{ answer: [input: PermissionAnswer] }>()
const answers = reactive<Record<string, string>>({})
const set = computed(() => props.item.questionSet!)
const actionable = computed(() => !!props.item.requestId && set.value.resolution === 'pending' && props.item.state === 'pending')
const prose = computed(() => questionMessageText(props.item))
watch(() => props.item.requestId, () => { for (const key of Object.keys(answers)) delete answers[key] })
function submit(allowed: boolean) {
  if (actionable.value) emit('answer', { sessionId: props.item.sessionId, requestId: props.item.requestId!, allowed,
    ...(allowed ? { answers: { ...answers } } : {}) })
}
</script>
<template>
  <section class="conversation-questions" :data-resolution="set.resolution" :aria-label="t('会话问题')">
    <MarkdownMessage v-if="prose" :text="prose" />
    <div v-for="q in set.questions" :key="q.id" class="conversation-question">
      <template v-if="actionable">
        <BSelectButton v-if="q.options.length" :model-value="answers[q.id] ?? ''" :label="q.title" :options="q.options.map(value => ({ value, label: value }))" :placeholder="t('选择回答')" @update:model-value="answers[q.id] = $event" />
        <BTextField :label="q.title" :hidden-label="!!q.options.length" :model-value="answers[q.id] ?? ''" :maxlength="20000" :placeholder="q.options.length ? t('也可以输入自己的回答') : t('输入回答')" @update:model-value="answers[q.id] = $event" />
      </template>
      <template v-else>
        <p class="conversation-question-title">{{ q.title }}</p>
        <p v-if="q.answer !== undefined" class="conversation-question-answer">{{ q.answer || t('未提供回答') }}</p>
        <ul v-else-if="q.options.length"><li v-for="option in q.options" :key="option">{{ option }}</li></ul>
      </template>
    </div>
    <div v-if="actionable" class="inline-actions"><BButton size="sm" variant="ghost" @click="submit(false)">{{ t('跳过') }}</BButton><BButton size="sm" variant="primary" :disabled="set.questions.some(q => !answers[q.id]?.trim())" @click="submit(true)">{{ t('提交回答') }}</BButton></div>
    <p v-if="set.resolution === 'unconfirmed' && item.state !== 'running'" class="question-status">{{ set.questions.some(q => q.answer !== undefined) ? t('部分回答已记录') : t('尚未观察到回答') }} {{ t('· 在 Codex 中处理') }}</p>
    <p v-else-if="set.resolution === 'sending'" class="question-status" role="status">{{ t('正在提交回答…') }}</p>
    <p v-else-if="set.resolution === 'skipped' || set.resolution === 'expired'" class="question-status">{{ set.resolution === 'skipped' ? t('已跳过') : t('此请求已结束') }}</p>
    <p v-else-if="set.resolution === 'delivery-unknown'" class="question-status" role="status">{{ t('回答是否送达尚未确认，请查看后续回复。') }}</p>
    <p v-if="set.error" class="question-status" role="alert">{{ set.error }}</p>
  </section>
</template>
<style scoped>
.conversation-questions { padding: 16px; border: 1px solid var(--au-line); border-radius: var(--au-radius-md, 10px); min-width: 0; overflow-wrap: anywhere; }
.conversation-question + .conversation-question { margin-top: 16px; }
.conversation-question-title, .conversation-question-answer { margin: 0; white-space: pre-wrap; }
.conversation-question-title { color: var(--au-text-secondary); }
.conversation-question-answer { margin-top: 8px; }
.conversation-question ul { margin: 8px 0; padding-left: 20px; color: var(--au-text-secondary); }
.conversation-question :deep(.au-text-field) { margin-top: 8px; }
.question-status { margin: 12px 0 0; font-size: 12px; color: var(--au-text-secondary); }
.inline-actions { margin-top: 12px; }
</style>
