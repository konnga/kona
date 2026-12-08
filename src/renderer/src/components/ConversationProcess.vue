<script setup lang="ts">
import { BDisclosureGroup } from '@buddy-ui/vue'
import { conversationIdentity, type ConversationEntry } from '../conversation-presentation'
import { useConversationDisclosure } from '../conversation-disclosure'
import ConversationItem from './ConversationItem.vue'
import ConversationTool from './ConversationTool.vue'
const props = defineProps<{ entry: Extract<ConversationEntry, { process: unknown }> }>()
const expanded = useConversationDisclosure(() => `process:${conversationIdentity(props.entry.process[0]!.item)}`)
</script>
<template>
  <BDisclosureGroup variant="plain" v-model:open="expanded" :label="entry.calls ? `执行过程 · ${entry.calls} 次工具调用` : '思考过程'" class="conversation-process">
    <div class="process-items"><template v-for="row in entry.process" :key="row.id"><ConversationTool v-if="row.item.kind === 'tool'" :row="row" /><ConversationItem v-else :item="row.item" /></template></div>
  </BDisclosureGroup>
</template>
