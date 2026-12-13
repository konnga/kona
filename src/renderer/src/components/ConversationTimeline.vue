<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, provide, ref, toRef, watch } from 'vue'
import { nativeImageContextKey } from '../native-image-context'
import type { NativeReadInput } from '../../../shared/native-history'
import { conversationAgentKey, conversationWorkspaceKey, type ConversationWorkspace } from '../conversation-workspace'
import { captureConversationScroll, restoreConversationScroll } from '../conversation-scroll'
import { conversationWindow } from '../conversation-window'
import type { ChatItem, PermissionAnswer } from '../../../shared/protocol'
import { conversationEntries, conversationIdentity } from '../conversation-presentation'
import { isConversationPrompt } from '../../../shared/conversation-trail'
import { conversationDisclosureKey, conversationExpandedKey } from '../conversation-disclosure'
import ConversationItem from './ConversationItem.vue'
import ConversationTool from './ConversationTool.vue'
import ConversationProcess from './ConversationProcess.vue'
import ConversationTurn from './ConversationTurn.vue'
const props = withDefaults(defineProps<{ items: ChatItem[]; scope: string; agentId?: string | undefined; liveTurnId?: string | undefined; pinnedQuestions?: string[] | undefined; nativeContext?: Omit<NativeReadInput, 'cursor'> | undefined; ungrouped?: boolean; workspace?: ConversationWorkspace | undefined; highlightId?: string }>(), { ungrouped: false })
const emit = defineEmits<{ answer: [input: PermissionAnswer]; reference: [text: string]; fork: [payload: { itemId: string; text: string }] }>()
provide(conversationWorkspaceKey, toRef(props, 'workspace'))
provide(conversationAgentKey, computed(() => props.agentId || props.nativeContext?.agentId))
provide(nativeImageContextKey, toRef(props, 'nativeContext'))
provide(conversationDisclosureKey, toRef(props, 'scope'))
provide(conversationExpandedKey, toRef(props, 'ungrouped'))
const entries = computed(() => conversationEntries(props.ungrouped ? props.items : props.items.filter(item => !props.pinnedQuestions?.includes(item.id)), props.ungrouped, props.liveTurnId))
const host = ref<HTMLElement>(), limit = ref(80)
const windows = new Map<string, number>()
let windowScope = `${props.scope}:${props.ungrouped}`
watch(entries, (next, previous) => {
  const key = `${props.scope}:${props.ungrouped}`
  if (key !== windowScope) { windows.set(windowScope, limit.value); windowScope = key; limit.value = windows.get(key) ?? 80; if (windows.size > 100) windows.delete(windows.keys().next().value!); return }
  const first = previous?.[Math.max(0, previous.length - limit.value)]
  const index = first ? next.findIndex(entry => entry.id === first.id) : -1
  if (index >= 0) limit.value = Math.max(limit.value, next.length - index)
}, { flush: 'sync' })
const searchAt = computed(() => props.highlightId ? entries.value.findIndex(entry => entry.id === props.highlightId) : -1)
const windowed = computed(() => conversationWindow(entries.value, limit.value, props.highlightId))
const visible = computed(() => windowed.value.visible)
const hidden = computed(() => windowed.value.hidden)
// A visible tool group or final answer can belong to a prompt above the render window.
const promptByEntry = computed(() => {
  const owners = new Map<string, string>()
  let prompt = ''
  for (const entry of entries.value) {
    if ('item' in entry && isConversationPrompt(entry.item)) prompt = conversationIdentity(entry.item)
    owners.set(entry.id, prompt)
  }
  return owners
})
function promptAt(viewport: HTMLElement): string | undefined {
  const rows = host.value?.children
  if (!rows?.length) return
  const readingLine = viewport.getBoundingClientRect().top + 20
  let low = 0, high = rows.length - 1
  while (low < high) {
    const middle = Math.floor((low + high) / 2)
    if (rows[middle]!.getBoundingClientRect().bottom < readingLine) low = middle + 1
    else high = middle
  }
  return promptByEntry.value.get((rows[low] as HTMLElement).dataset.entryId ?? '')
}
async function showEarlier(count = 80, isCurrent: () => boolean = () => true) {
  const viewport = host.value?.closest<HTMLElement>('.au-scroll-area-viewport'), position = viewport && captureConversationScroll(viewport)
  limit.value += count; await nextTick()
  if (isCurrent() && viewport && position) restoreConversationScroll(viewport, position)
}
const jumpHighlightId = ref('')
let jumpHighlightTimer: ReturnType<typeof setTimeout> | undefined
onBeforeUnmount(() => clearTimeout(jumpHighlightTimer))
async function reveal(id: string, isCurrent: () => boolean = () => true, jump?: ScrollBehavior) {
  const index = entries.value.findIndex(entry => entry.id === id)
  if (index < 0) return
  if (searchAt.value < 0) limit.value = Math.max(limit.value, entries.value.length - index)
  await nextTick()
  if (!isCurrent()) return
  const row = host.value?.querySelector<HTMLElement>(`[data-entry-id="${CSS.escape(id)}"]`)
  const viewport = row?.closest<HTMLElement>('.au-scroll-area-viewport')
  if (row && viewport && jump) {
    viewport.scrollTo({ top: Math.max(0, viewport.scrollTop + row.getBoundingClientRect().top - viewport.getBoundingClientRect().top - 20), behavior: jump })
    clearTimeout(jumpHighlightTimer)
    jumpHighlightId.value = id
    jumpHighlightTimer = setTimeout(() => { if (jumpHighlightId.value === id) jumpHighlightId.value = '' }, 1400)
  } else row?.scrollIntoView({ block: 'center', inline: 'nearest' })
}
defineExpose({ reveal, showEarlier, hasHidden: () => hidden.value > 0 && searchAt.value < 0, promptAt })
</script>
<template>
  <div ref="host" class="conversation-timeline">
  <div v-for="entry in visible" :data-entry-id="entry.id" :data-search-current="entry.id === highlightId || undefined" :data-jump-target="entry.id === jumpHighlightId || undefined" :key="entry.id" :data-conversation-row="'item' in entry ? conversationIdentity(entry.item) : 'process' in entry ? conversationIdentity(entry.process[0]!.item) : entry.id" class="conversation-row">
    <ConversationTurn v-if="'turn' in entry" :entry="entry" @answer="emit('answer', $event)" @reference="emit('reference', $event)" @fork="emit('fork', $event)" />
    <ConversationProcess v-else-if="'process' in entry" :entry="entry" :live="!!liveTurnId && (entry.process[0]?.item.turnId === liveTurnId || entry.process[0]?.item.runId === liveTurnId)" />
    <ConversationTool v-else-if="entry.item.kind === 'tool'" :row="entry" />
    <section v-else-if="entry.item.state === 'pending' && entry.item.requestId && (entry.item.kind === 'approval' || entry.item.kind === 'question')" class="pending-request" :data-pending-item="entry.item.id" :data-request-id="entry.item.requestId" :aria-label="entry.item.title || (entry.item.kind === 'approval' ? '等待确认' : '待回答')" tabindex="-1"><ConversationItem :item="entry.item" @answer="emit('answer', $event)" /></section>
    <ConversationItem v-else :item="entry.item" @answer="emit('answer', $event)" @reference="emit('reference', $event)" @fork="emit('fork', $event)" />
  </div>
  </div>
</template>
