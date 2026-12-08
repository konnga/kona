<script setup lang="ts">
import { computed, nextTick, provide, ref, toRef, watch } from 'vue'
import { nativeImageContextKey } from '../native-image-context'
import type { NativeReadInput } from '../../../shared/native-history'
import { BButton } from '@buddy-ui/vue'
import { conversationWorkspaceKey, type ConversationWorkspace } from '../conversation-workspace'
import { captureConversationScroll, restoreConversationScroll } from '../conversation-scroll'
import { conversationWindow } from '../conversation-window'
import type { ChatItem, PermissionAnswer } from '../../../shared/protocol'
import { conversationEntries, conversationIdentity } from '../conversation-presentation'
import { conversationDisclosureKey, conversationExpandedKey } from '../conversation-disclosure'
import ConversationItem from './ConversationItem.vue'
import ConversationTool from './ConversationTool.vue'
import ConversationProcess from './ConversationProcess.vue'
import ConversationTurn from './ConversationTurn.vue'
const props = withDefaults(defineProps<{ items: ChatItem[]; scope: string; pinnedQuestions?: string[] | undefined; nativeContext?: Omit<NativeReadInput, 'cursor'> | undefined; ungrouped?: boolean; workspace?: ConversationWorkspace | undefined; highlightId?: string }>(), { ungrouped: false })
const emit = defineEmits<{ answer: [input: PermissionAnswer]; reference: [text: string] }>()
provide(conversationWorkspaceKey, toRef(props, 'workspace'))
provide(nativeImageContextKey, toRef(props, 'nativeContext'))
provide(conversationDisclosureKey, toRef(props, 'scope'))
provide(conversationExpandedKey, toRef(props, 'ungrouped'))
const entries = computed(() => conversationEntries(props.ungrouped ? props.items : props.items.filter(item => !props.pinnedQuestions?.includes(item.id)), props.ungrouped))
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
async function showEarlier(count = 80, isCurrent: () => boolean = () => true) {
  const viewport = host.value?.closest<HTMLElement>('.au-scroll-area-viewport'), position = viewport && captureConversationScroll(viewport)
  limit.value += count; await nextTick()
  if (isCurrent() && viewport && position) restoreConversationScroll(viewport, position)
}
async function reveal(id: string, isCurrent: () => boolean = () => true) {
  const index = entries.value.findIndex(entry => entry.id === id)
  if (index < 0) return
  if (searchAt.value < 0) limit.value = Math.max(limit.value, entries.value.length - index)
  await nextTick()
  if (!isCurrent()) return
  const row = [...(host.value?.querySelectorAll<HTMLElement>('[data-entry-id]') ?? [])].find(row => row.dataset.entryId === id)
  row?.scrollIntoView({ block: 'center', inline: 'nearest' })
}
defineExpose({ reveal, showEarlier })
</script>
<template>
  <div ref="host" class="conversation-timeline">
  <BButton v-if="hidden && searchAt < 0" variant="ghost" size="sm" class="conversation-earlier" @click="showEarlier()">显示更早消息（{{ hidden }}）</BButton>
  <div v-for="entry in visible" :data-entry-id="entry.id" :data-search-current="entry.id === highlightId || undefined" :key="entry.id" :data-conversation-row="'item' in entry ? conversationIdentity(entry.item) : 'process' in entry ? conversationIdentity(entry.process[0]!.item) : entry.id" class="conversation-row">
    <ConversationTurn v-if="'turn' in entry" :entry="entry" @answer="emit('answer', $event)" @reference="emit('reference', $event)" />
    <ConversationProcess v-else-if="'process' in entry" :entry="entry" />
    <ConversationTool v-else-if="entry.item.kind === 'tool'" :row="entry" />
    <section v-else-if="entry.item.state === 'pending' && entry.item.requestId && (entry.item.kind === 'approval' || entry.item.kind === 'question')" class="pending-request" :data-pending-item="entry.item.id" :data-request-id="entry.item.requestId" :aria-label="entry.item.title || (entry.item.kind === 'approval' ? '等待确认' : '待回答')" tabindex="-1"><ConversationItem :item="entry.item" @answer="emit('answer', $event)" /></section>
    <ConversationItem v-else :item="entry.item" @answer="emit('answer', $event)" @reference="emit('reference', $event)" />
  </div>
  </div>
</template>
