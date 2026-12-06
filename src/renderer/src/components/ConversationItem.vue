<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { BButton, BDisclosureGroup, BSelectButton, BScrollArea, BSpinner, BTextField } from '@buddy-ui/vue'
import { AgentApproval, AgentMessage } from '@buddy-ui/agent'
import type { ChatItem, PermissionAnswer } from '../../../shared/protocol'
import InputFormCard from './InputFormCard.vue'
import MarkdownMessage from './MarkdownMessage.vue'
const props = defineProps<{ item: ChatItem }>()
const emit = defineEmits<{ answer: [input: PermissionAnswer]; reference: [text: string] }>()
const expanded = ref(false)
const answers = reactive<Record<string, string>>({})
const hasSecret = computed(() => props.item.questions?.some(question => question.secret))
const missingSecret = computed(() => props.item.questions?.some(question => question.secret && !answers[question.id]) ?? false)
function clearAnswers(): void { for (const id of Object.keys(answers)) delete answers[id] }
watch([() => props.item.id, () => props.item.requestId, () => props.item.state], clearAnswers, { flush: 'sync' })
onBeforeUnmount(clearAnswers)
const approvalState = computed(() => ['approved', 'denied', 'expired'].includes(props.item.state) ? props.item.state as 'approved' | 'denied' | 'expired' : 'pending')
function answer(allowed: boolean): void {
  if (!props.item.requestId || props.item.state !== 'pending') return
  const input = { sessionId: props.item.sessionId, requestId: props.item.requestId, allowed, ...(allowed ? { answers: { ...answers } } : {}) }
  clearAnswers()
  emit('answer', input)
}
</script>
<template>
  <AgentMessage v-if="item.kind === 'user' || item.kind === 'assistant'" :message="{ id: item.id, role: item.kind, content: item.text }" :streaming="item.state === 'running'"><MarkdownMessage v-if="item.kind === 'assistant'" :text="item.text" /><span v-else>{{ item.text }}</span><ul v-if="item.attachments?.length" class="message-attachments"><li v-for="file in item.attachments" :key="file.id">{{ file.name }} <span class="muted">{{ Math.max(1, Math.ceil(file.size / 1024)) }} KB</span></li></ul><BButton v-if="item.state !== 'running' && item.text" variant="ghost" size="sm" class="message-reference" aria-label="引用此消息" :disabled="item.text.length > 12000" @click="emit('reference', item.text)">引用</BButton></AgentMessage>
  <BDisclosureGroup variant="plain" v-else-if="item.kind === 'thinking'" v-model:open="expanded" label="思考过程"><div class="thinking-text">{{ item.text }}</div></BDisclosureGroup>
  <section v-else-if="item.kind === 'tool'" class="tool-step" :data-state="item.state">
    <div class="tool-step-heading"><BSpinner v-if="item.state === 'running'" label="正在执行" size="sm" /><BDisclosureGroup variant="plain" v-model:open="expanded" :label="item.title || '工具调用'"><BScrollArea label="工具输出" orientation="both" class="tool-output"><pre>{{ item.text }}</pre></BScrollArea></BDisclosureGroup><span v-if="item.state === 'running' || item.state === 'error'" class="tool-step-state">{{ item.state === 'error' ? '失败' : '执行中' }}</span></div>
    <p v-if="item.state === 'error'" role="alert" class="tool-step-error">{{ item.text || '工具执行失败。' }}</p>
  </section>
  <BDisclosureGroup variant="plain" v-else-if="item.kind === 'approval' && item.state !== 'pending'" v-model:open="expanded" :label="`${approvalState === 'approved' ? '已允许' : approvalState === 'denied' ? '已拒绝' : '已过期'} · ${item.title}`" class="approval-record"><AgentApproval :request="{ id: item.requestId ?? item.id, version: item.runId, title: item.title, target: item.text, scope: item.approval ? [...item.approval.permissions, '有效期：当前轮次结束前'] : [] }" :state="approvalState" /></BDisclosureGroup>
  <AgentApproval v-else-if="item.kind === 'approval'" :request="{ id: item.requestId ?? item.id, version: item.runId, title: item.title, target: item.text, scope: item.approval ? [...item.approval.permissions, '有效期：当前轮次结束前'] : [] }" :allow-label="item.approval?.duration === 'turn' ? '允许本轮权限' : '允许此次操作'" :state="approvalState" @decide="answer($event.allowed)" />
  <InputFormCard v-else-if="item.kind === 'question' && item.form" :item="item" @answer="emit('answer', $event)" />
  <section v-else-if="item.kind === 'question'" class="question-card" :aria-label="item.title">
    <h3>{{ item.title }}</h3>
    <div v-for="question in item.questions" :key="question.id" class="question-field">
      <BSelectButton v-if="question.options.length && !question.secret" :model-value="answers[question.id] ?? ''" :label="question.text" :placeholder="question.text" :options="question.options.map(value => ({ value, label: value }))" :disabled="item.state !== 'pending'" @update:model-value="answers[question.id] = $event" />
      <BTextField :model-value="answers[question.id] ?? ''" :type="question.secret ? 'password' : 'text'" :label="question.text" :placeholder="question.secret ? '输入私密回答' : question.options.length ? '也可以输入自己的回答' : '输入回答'" :autocomplete="question.secret ? 'off' : undefined" :spellcheck="question.secret ? false : undefined" :maxlength="20000" :disabled="item.state !== 'pending'" @update:model-value="answers[question.id] = $event" />
    </div>
    <p v-if="hasSecret && item.state === 'pending'" class="muted">答案会交给 Codex。Kona 不保存输入值；Codex 及其工具可能使用或保留它。</p>
    <div v-if="item.state === 'pending'" class="inline-actions"><BButton @click="answer(false)">跳过</BButton><BButton variant="primary" :disabled="missingSecret" @click="answer(true)">提交回答</BButton></div>
    <p v-else class="muted">{{ approvalState === 'approved' ? '已回答' : approvalState === 'denied' ? '已跳过' : '请求已过期' }}</p>
  </section>
  <div v-else class="notice" :data-error="item.state === 'error'" role="status"><strong>{{ item.title }}</strong><p>{{ item.text }}</p></div>
</template>
