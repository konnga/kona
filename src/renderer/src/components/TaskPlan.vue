<script setup lang="ts">
import { t } from '../i18n'
import { computed, nextTick, ref, watch } from 'vue'
import { BButton, BTextArea } from '@buddy-ui/vue'
import type { Task } from '../../../shared/tasks'
import type { PlanDraftReference, PlanFeedback } from '../plan-feedback'

const props = defineProps<{ task: Task; available: boolean; draftReference?: PlanDraftReference | null }>()
const emit = defineEmits<{ feedback: [value: PlanFeedback]; returnToDraft: [] }>()
const section = ref<HTMLElement>()
const editors = ref<InstanceType<typeof BTextArea>[]>([])
const comment = ref('')
const target = ref<{ line: number; text: string; plan: string; sessionId: string }>()
const lines = computed(() => props.task.plan.split(/\r\n|\r|\n/))
const stale = computed(() => !!target.value && (target.value.plan !== props.task.plan || target.value.sessionId !== props.task.currentSessionId))
const reference = computed(() => props.draftReference?.taskId === props.task.id ? props.draftReference : null)
const referencedLine = computed(() => {
  const source = reference.value
  return source && source.plan === props.task.plan && lines.value[source.line] === source.excerpt ? source.line : -1
})

watch([reference, referencedLine], async ([source], _, onCleanup) => {
  if (!source) return
  let cancelled = false
  onCleanup(() => { cancelled = true })
  await nextTick()
  if (cancelled) return
  const destination = section.value?.querySelector<HTMLElement>('[data-plan-destination]')
  destination?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  destination?.focus({ preventScroll: true })
}, { flush: 'post', immediate: true })

async function begin(line: number, text: string) {
  if (!props.available || (target.value && !stale.value)) return
  target.value = { line, text, plan: props.task.plan, sessionId: props.task.currentSessionId }
  await nextTick()
  editors.value[0]?.focus()
}

function cancel() {
  target.value = undefined
  comment.value = ''
}

function addFeedback() {
  if (!target.value || stale.value || !props.available || !comment.value.trim()) return
  const { line, text: excerpt, plan, sessionId } = target.value
  const quote = t('关于任务「{0}」计划第 {1} 行\n\n> {2}', { 0: props.task.title.replace(/\r\n|\r/g, '\n'), 1: line + 1, 2: excerpt })
  const message = t('{0}\n\n反馈：{1}', { 0: quote, 1: comment.value.trim() })
  cancel()
  emit('feedback', { sessionId, text: message, reference: { taskId: props.task.id, line, excerpt, plan, quote } })
}
</script>

<template>
  <section v-if="task.plan.trim() || target || reference" ref="section" class="task-plan">
    <h3>{{ t('计划') }}</h3>
    <div v-if="reference && referencedLine < 0" class="task-plan-feedback" data-plan-destination tabindex="-1">
      <p role="status" class="muted">{{ t('计划已变更。请核对草稿引用的原第') }} {{ reference.line + 1 }} {{ t('行。') }}</p>
      <blockquote class="task-copy">{{ reference.excerpt }}</blockquote>
      <BButton variant="ghost" size="sm" @click="emit('returnToDraft')">{{ t('返回草稿') }}</BButton>
    </div>
    <div v-if="target && stale" class="task-plan-feedback">
      <p role="status" class="muted">{{ t('计划或执行会话已变更。重新选择一行以保留这条意见。') }}</p>
      <blockquote class="task-copy">{{ target.text }}</blockquote>
      <BTextArea v-model="comment" :label="t('计划反馈')" :maxlength="4000" :rows="2" />
      <BButton variant="ghost" size="sm" @click="cancel">{{ t('取消') }}</BButton>
    </div>
    <div v-for="(line, index) in lines" :key="index" class="task-plan-line" :class="{ 'task-plan-gap': !line.trim(), 'task-plan-line-referenced': referencedLine === index }" :data-plan-destination="referencedLine === index ? '' : null" :tabindex="referencedLine === index ? -1 : undefined" :aria-label="referencedLine === index ? t('计划第 {0} 行，{1}', { 0: index + 1, 1: line }) : undefined" :role="referencedLine === index ? 'group' : undefined">
      <p class="task-copy">{{ line }}</p>
      <div v-if="line.trim()" class="task-plan-line-actions">
        <BButton v-if="referencedLine === index" variant="ghost" size="sm" @click="emit('returnToDraft')">{{ t('返回草稿') }}</BButton>
        <BButton v-if="available && (!target || stale)" variant="ghost" size="sm" class="task-plan-action" :aria-label="t('反馈计划第 {0} 行', { 0: index + 1 })" @click="begin(index, line)">{{ t('反馈') }}</BButton>
      </div>
      <div v-if="target?.line === index && !stale" class="task-plan-feedback">
        <BTextArea ref="editors" v-model="comment" :label="t('计划反馈')" :maxlength="4000" :rows="2" :placeholder="t('写下对这一步的建议')" />
        <div class="task-actions">
          <BButton variant="primary" size="sm" :disabled="!available || !comment.trim()" @click="addFeedback">{{ t('加入会话草稿') }}</BButton>
          <BButton variant="ghost" size="sm" @click="cancel">{{ t('取消') }}</BButton>
        </div>
      </div>
    </div>
  </section>
</template>
