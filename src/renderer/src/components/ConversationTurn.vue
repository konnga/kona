<script setup lang="ts">
import { t } from '../i18n'
import { BDisclosureGroup } from '@buddy-ui/vue'
import { computed, inject } from 'vue'
import { conversationDuration } from '../conversation-format'
import { conversationIdentity, type ConversationEntry, type ConversationUnit } from '../conversation-presentation'
import { conversationDisclosureKey, hasExpandedConversationDisclosure, useConversationDisclosure } from '../conversation-disclosure'
import { workbenchPreferences } from '../workbench-preferences'
import { conversationWorkspaceKey } from '../conversation-workspace'
import { turnFileChanges } from '../turn-file-changes'
import ConversationProcess from './ConversationProcess.vue'
import ConversationTool from './ConversationTool.vue'
import ConversationItem from './ConversationItem.vue'
import TurnCompletion from './TurnCompletion.vue'
import TurnFileChangesCard from './TurnFileChangesCard.vue'
import type { PermissionAnswer } from '../../../shared/protocol'
const props = defineProps<{ entry: Extract<ConversationEntry, { turn: unknown }> }>()
const emit = defineEmits<{ answer: [value: PermissionAnswer]; reference: [text: string]; fork: [payload: { itemId: string; text: string }] }>()
const scope = inject(conversationDisclosureKey, undefined)
// One work disclosure, without nesting the adjacent-run summary inside it.
const flat = (units: ConversationUnit[]) => units.flatMap(unit => 'process' in unit ? unit.process : [unit])
const workDisclosureKeys = computed(() => props.entry.work.flatMap(unit => {
  if ('process' in unit) {
    return [`process:${conversationIdentity(unit.process[0]!.item)}`, ...unit.process.map(row => row.item.kind === 'tool' ? `tool:${conversationIdentity(row.item)}` : conversationIdentity(row.item))]
  }
  return [unit.item.kind === 'tool' ? `tool:${conversationIdentity(unit.item)}` : conversationIdentity(unit.item)]
}))
const expanded = useConversationDisclosure(() => props.entry.id, () => workbenchPreferences.expandProcessByDefault || hasExpandedConversationDisclosure(scope?.value ?? '', workDisclosureKeys.value))
const workspace = inject(conversationWorkspaceKey, undefined)
const failures = computed(() => flat(props.entry.work).filter(row => row.item.kind === 'tool' && row.item.state === 'error').length)
const subagents = computed(() => flat(props.entry.work).filter(row => row.item.nativeType === 'subAgent' || row.item.nativeType === 'subAgentCompletion').length)
const fileChanges = computed(() => turnFileChanges(props.entry.turn, flat([...props.entry.work, ...props.entry.visible]).flatMap(row => row.records), workspace?.value?.cwd))
const fileChangesReply = computed(() => fileChanges.value && props.entry.visible
  .filter(unit => 'item' in unit && unit.item.kind === 'assistant' && !unit.item.questionSet && !unit.item.presentation).at(-1)?.id)
const processLabel = computed(() => {
  const parts: string[] = []
  if (props.entry.turn.nativeType === 'turnEnd' && props.entry.turn.turn?.durationMs !== undefined) {
    parts.push(t('用时 {0}', { 0: conversationDuration(props.entry.turn.turn.durationMs) }))
  } else {
    parts.push(props.entry.calls ? t('本轮过程 · {0} 次工具调用', { 0: props.entry.calls }) : t('本轮过程'))
  }
  if (subagents.value) parts.push(t('{0} 个子代理', { 0: subagents.value }))
  if (failures.value) parts.push(t('{0} 次工具失败', { 0: failures.value }))
  return parts.join(' · ')
})
</script>
<template>
  <div class="conversation-turn" :data-conversation-row="entry.id">
    <BDisclosureGroup v-if="entry.work.length" v-model:open="expanded" variant="plain" :label="processLabel" class="conversation-process">
      <div class="process-items"><p v-if="entry.turn.turn?.partial" class="muted">{{ t('此轮仅显示已加载的记录，可在会话顶部加载更早内容。') }}</p><template v-for="row in flat(entry.work)" :key="row.id"><ConversationTool v-if="row.item.kind === 'tool'" :row="row" /><ConversationItem v-else :item="row.item" @answer="emit('answer', $event)" @reference="emit('reference', $event)" /></template></div>
    </BDisclosureGroup>
    <template v-for="unit in entry.visible" :key="unit.id">
      <ConversationProcess v-if="'process' in unit" :entry="unit" />
      <ConversationTool v-else-if="unit.item.kind === 'tool'" :row="unit" />
      <ConversationItem v-else :item="unit.item" @answer="emit('answer', $event)" @reference="emit('reference', $event)" @fork="emit('fork', $event)">
        <template v-if="fileChanges && unit.id === fileChangesReply" #after-message>
          <TurnFileChangesCard class="turn-file-changes-inline" :summary="fileChanges" :identity="conversationIdentity(entry.turn)" />
        </template>
      </ConversationItem>
    </template>
    <TurnCompletion v-if="entry.turn.nativeType !== 'turnEnd' || entry.turn.turn?.tokens || entry.turn.turn?.fileChanges || entry.turn.state === 'error' || fileChanges && !fileChangesReply"
      :item="entry.turn" :changes="fileChangesReply ? null : fileChanges ?? null" />
  </div>
</template>
