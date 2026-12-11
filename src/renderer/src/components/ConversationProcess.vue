<script setup lang="ts">
import { computed } from 'vue'
import { BDisclosureGroup } from '@buddy-ui/vue'
import { conversationIdentity, type ConversationEntry } from '../conversation-presentation'
import { useConversationDisclosure } from '../conversation-disclosure'
import ConversationItem from './ConversationItem.vue'
import ConversationTool from './ConversationTool.vue'
const props = defineProps<{ entry: Extract<ConversationEntry, { process: unknown }> }>()
const expanded = useConversationDisclosure(() => `process:${conversationIdentity(props.entry.process[0]!.item)}`)
const label = computed(() => {
  const actions = new Set<string>()
  const actionNames = { read: '读取文件', listFiles: '浏览目录', search: '搜索文件', unknown: '运行命令' }
  for (const { item } of props.entry.process) {
    if (item.kind !== 'tool') continue
    if (item.nativeType === 'commandExecution') {
      for (const action of item.tool?.commandActions ?? ['unknown']) actions.add(actionNames[action])
    } else if (item.nativeType === 'fileChange') actions.add('修改文件')
    else if (item.nativeType === 'webSearch') actions.add('浏览网页')
    else if (item.nativeType) actions.add('调用工具')
    else return `执行过程 · ${props.entry.calls} 次工具调用`
  }
  const failures = props.entry.process.filter(({ item }) => item.kind === 'tool' && item.state === 'error').length
  const summary = actions.size ? [...actions].join('、') : '思考过程'
  return failures ? `${summary} · ${failures} 次失败` : summary
})
</script>
<template>
  <BDisclosureGroup variant="plain" v-model:open="expanded" :label="label" class="conversation-process">
    <div class="process-items"><template v-for="row in entry.process" :key="row.id"><ConversationTool v-if="row.item.kind === 'tool'" :row="row" /><ConversationItem v-else :item="row.item" /></template></div>
  </BDisclosureGroup>
</template>
