<script setup lang="ts">
import { t } from '../i18n'
import { computed, inject, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { BButton, BDisclosureGroup, BSelectButton, BTextField } from '@buddy-ui/vue'
import { AgentApproval, AgentMessage } from '@buddy-ui/agent'
import type { ChatItem, PermissionAnswer } from '../../../shared/protocol'
import AgentIcon from './AgentIcon.vue'
import InputFormCard from './InputFormCard.vue'
import ConversationResource from './ConversationResource.vue'
import ConversationAttachments from './ConversationAttachments.vue'
import ConversationImages from './ConversationImages.vue'
import ConversationQuestionSet from './ConversationQuestionSet.vue'
import ConversationDetails from './ConversationDetails.vue'
import MarkdownMessage from './MarkdownMessage.vue'
import MessageActions from './MessageActions.vue'
import ConversationTool from './ConversationTool.vue'
import TurnCompletion from './TurnCompletion.vue'
import { formatAttachmentSize, isImageAttachmentCandidate } from '../composer-attachments'
import { conversationExpandedKey, useConversationDisclosure } from '../conversation-disclosure'
import { conversationUserText } from '../conversation-user-text'
import { conversationIdentity } from '../conversation-presentation'
import { conversationAgentKey } from '../conversation-workspace'
const props = defineProps<{ item: ChatItem }>()
const emit = defineEmits<{ answer: [input: PermissionAnswer]; reference: [text: string]; fork: [payload: { itemId: string; text: string }] }>()
const citationsOpen = ref(false)
const fullRecord = inject(conversationExpandedKey, undefined)
const agentId = inject(conversationAgentKey, undefined)
const assistantAgent = computed(() => props.item.kind === 'assistant' ? agentId?.value : undefined)
const messageText = computed(() => fullRecord?.value ? props.item.text : conversationUserText(props.item))
const imageAttachments = computed(() => (props.item.attachments ?? []).filter(isImageAttachmentCandidate))
const fileAttachments = computed(() => (props.item.attachments ?? []).filter(file => !isImageAttachmentCandidate(file)))
const expanded = useConversationDisclosure(() => conversationIdentity(props.item))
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
  <BDisclosureGroup v-if="item.presentation === 'context'" variant="plain" v-model:open="expanded" :label="item.title || t('原生上下文')" class="conversation-context"><div class="thinking-text">{{ item.text }}</div></BDisclosureGroup>
  <ConversationQuestionSet v-else-if="item.questionSet && !fullRecord" :item="item" @answer="emit('answer', $event)" />
  <pre v-else-if="item.questionSet && fullRecord" class="thinking-text">{{ item.text }}</pre>
  <div v-else-if="item.questionReplies?.length && !fullRecord" class="conversation-message" data-role="user">
    <AgentMessage :message="{ id: item.id, role: 'user', content: messageText }"><div v-for="reply in item.questionReplies" :key="reply.questionId" class="conversation-question-reply"><p>{{ reply.question }}</p><span>{{ reply.answer || t('未提供回答') }}</span></div></AgentMessage>
    <MessageActions :text="messageText" @reference="emit('reference', $event)" />
  </div>
  <div v-else-if="item.kind === 'user' || item.kind === 'assistant'" class="conversation-message" :data-role="item.kind" :data-agent-mark="assistantAgent || undefined">
    <span v-if="assistantAgent" class="conversation-agent-mark" aria-hidden="true"><AgentIcon :agent="assistantAgent" /></span>
    <ConversationImages v-if="item.kind === 'user' && item.images?.length" :item="item" />
    <ConversationAttachments v-if="item.kind === 'user' && imageAttachments.length" :session-id="item.sessionId" :attachments="imageAttachments" align="end" />
    <AgentMessage v-if="messageText || item.kind === 'assistant' || fileAttachments.length || (item.kind !== 'user' && imageAttachments.length)" :message="{ id: item.id, role: item.kind, content: messageText }" :streaming="item.state === 'running'"><MarkdownMessage v-if="item.kind === 'assistant'" :text="item.text" :streaming="item.state === 'running'" /><span v-else-if="messageText">{{ messageText }}</span><ConversationImages v-if="item.kind !== 'user' && item.images?.length" :item="item" /><ConversationAttachments v-if="item.kind !== 'user' && imageAttachments.length" :session-id="item.sessionId" :attachments="imageAttachments" /><ul v-if="fileAttachments.length" class="message-attachments"><li v-for="file in fileAttachments" :key="file.id"><ConversationResource :session-id="item.sessionId" :attachment-id="file.id" :name="file.name" /> <span class="muted">{{ formatAttachmentSize(file.size) }}</span></li></ul></AgentMessage>
    <section v-for="(question, index) in item.historicalQuestions" :key="index" class="conversation-historical-question"><strong>{{ question.title }}</strong><ul><li v-for="option in question.options" :key="option">{{ option }}</li></ul></section>
    <BDisclosureGroup v-if="item.memoryCitations?.length" v-model:open="citationsOpen" variant="plain" :label="t('引用的记忆')"><ul class="conversation-memory-citations"><li v-for="(citation, index) in item.memoryCitations" :key="index"><code>{{ citation.path }}:{{ citation.lineStart }}–{{ citation.lineEnd }}</code><span v-if="citation.note">{{ citation.note }}</span></li></ul></BDisclosureGroup>
    <slot name="after-message" />
    <MessageActions v-if="item.state !== 'running' && messageText" :text="messageText" :editable="item.kind === 'user'" @reference="emit('reference', $event)" @edit="emit('fork', { itemId: item.id, text: $event })" />
  </div>
  <div v-else-if="item.kind === 'thinking' && item.state === 'running'" class="conversation-thinking-live" :aria-label="t('当前思考摘要')"><MarkdownMessage :text="item.text" :streaming="true" /></div>
  <BDisclosureGroup variant="plain" v-else-if="item.kind === 'thinking'" v-model:open="expanded" :label="item.title || t('思考过程')"><MarkdownMessage :text="item.text" /></BDisclosureGroup>
  <ConversationTool v-else-if="item.kind === 'tool'" :row="{ id: item.id, item, records: [item] }" />
  <BDisclosureGroup variant="plain" v-else-if="item.kind === 'approval' && item.state !== 'pending'" v-model:open="expanded" :label="`${approvalState === 'approved' ? t('已允许') : approvalState === 'denied' ? t('已拒绝') : t('已过期')} · ${item.title}`" class="approval-record"><AgentApproval :request="{ id: item.requestId ?? item.id, version: item.runId, title: item.title, target: item.text, scope: item.approval ? [...item.approval.permissions, t('有效期：当前轮次结束前')] : [] }" :state="approvalState" /></BDisclosureGroup>
  <AgentApproval v-else-if="item.kind === 'approval'" :request="{ id: item.requestId ?? item.id, version: item.runId, title: item.title, target: item.text, scope: item.approval ? [...item.approval.permissions, t('有效期：当前轮次结束前')] : [] }" :allow-label="item.approval?.duration === 'turn' ? t('允许本轮权限') : t('允许此次操作')" :state="approvalState" @decide="answer($event.allowed)" />
  <InputFormCard v-else-if="item.kind === 'question' && item.form" :item="item" @answer="emit('answer', $event)" />
  <section v-else-if="item.kind === 'question'" class="question-card" :aria-label="item.title">
    <h3>{{ item.title }}</h3>
    <div v-for="question in item.questions" :key="question.id" class="question-field">
      <BSelectButton v-if="question.options.length && !question.secret" :model-value="answers[question.id] ?? ''" :label="question.text" :placeholder="question.text" :options="question.options.map(value => ({ value, label: value }))" :disabled="item.state !== 'pending'" @update:model-value="answers[question.id] = $event" />
      <BTextField :model-value="answers[question.id] ?? ''" :type="question.secret ? 'password' : 'text'" :label="question.text" :placeholder="question.secret ? t('输入私密回答') : question.options.length ? t('也可以输入自己的回答') : t('输入回答')" :autocomplete="question.secret ? 'off' : undefined" :spellcheck="question.secret ? false : undefined" :maxlength="20000" :disabled="item.state !== 'pending'" @update:model-value="answers[question.id] = $event" />
    </div>
    <p v-if="hasSecret && item.state === 'pending'" class="muted">{{ t('答案会交给 Codex。Kona 不保存输入值；Codex 及其工具可能使用或保留它。') }}</p>
    <div v-if="item.state === 'pending'" class="inline-actions"><BButton @click="answer(false)">{{ t('跳过') }}</BButton><BButton variant="primary" :disabled="missingSecret" @click="answer(true)">{{ t('提交回答') }}</BButton></div>
    <p v-else class="muted">{{ approvalState === 'approved' ? t('已回答') : approvalState === 'denied' ? t('已跳过') : t('请求已过期') }}</p>
  </section>
  <ConversationDetails v-else-if="item.details" :item="item" />
  <ConversationImages v-else-if="item.presentation === 'image'" :item="item" />
  <TurnCompletion v-else-if="item.presentation === 'turn-end'" :item="item" />
  <div v-else class="notice" :data-error="item.state === 'error'" role="status"><strong>{{ item.title }}</strong><p>{{ item.text }}</p></div>
</template>

<style scoped>
.conversation-message[data-role='assistant'] :deep(.au-agent-mark) { display: none; }
.conversation-agent-mark {
  width: 22px;
  height: 22px;
  margin-bottom: 6px;
  display: inline-grid;
  place-items: center;
  color: var(--au-text);
  --au-icon-size: 22px;
  pointer-events: none;
}
.conversation-message[data-role='user'] > .conversation-images { justify-content: flex-end; margin-left: auto; max-width: 80%; }
.conversation-memory-citations { margin: 0; padding-left: 20px; font-size: 12px; }
.conversation-memory-citations li { overflow-wrap: anywhere; }
.conversation-memory-citations span { display: block; color: var(--au-text-secondary); }
.conversation-historical-question { padding: 12px 0; font-size: 13px; }
.conversation-historical-question ul { color: var(--au-text-secondary); margin-block: 6px; }
.conversation-question-reply p { margin: 0 0 8px; color: var(--au-text-secondary); }
.conversation-question-reply + .conversation-question-reply { margin-top: 16px; }
.conversation-thinking-live { color: var(--au-text-secondary); font-size: 13px; }
</style>
