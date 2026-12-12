<script setup lang="ts">
import { computed } from 'vue'
import { BDisclosureGroup } from '@buddy-ui/vue'
import { conversationIdentity, type ConversationEntry } from '../conversation-presentation'
import { useConversationDisclosure } from '../conversation-disclosure'
import { workbenchPreferences } from '../workbench-preferences'
import ConversationItem from './ConversationItem.vue'
import ConversationTool from './ConversationTool.vue'
const props = defineProps<{ entry: Extract<ConversationEntry, { process: unknown }>; live?: boolean }>()
const expanded = useConversationDisclosure(() => `process:${conversationIdentity(props.entry.process[0]!.item)}`, () => !!props.live || workbenchPreferences.expandProcessByDefault)
const label = computed(() => {
  const counts = new Map<string, number>()
  let thoughts = 0
  const bump = (key: string) => counts.set(key, (counts.get(key) ?? 0) + 1)
  const actionLabels: Record<string, (n: number) => string> = {
    read: n => `读取 ${n} 个文件`,
    listFiles: n => `浏览 ${n} 次目录`,
    search: n => `搜索 ${n} 次`,
    fileChange: n => `修改 ${n} 个文件`,
    command: n => `运行 ${n} 条命令`,
    web: n => `浏览 ${n} 个网页`,
    mcp: n => `调用 ${n} 次 MCP`,
    tool: n => `调用 ${n} 次工具`,
  }
  for (const { item } of props.entry.process) {
    if (item.kind === 'thinking') { thoughts++; continue }
    if (item.kind !== 'tool') continue
    if (item.tool?.commandActions?.length) {
      for (const action of item.tool.commandActions) {
        bump(action === 'unknown' ? 'command' : action)
      }
    } else if (item.nativeType === 'commandExecution' || item.tool?.category === 'command') {
      bump('command')
    } else if (item.nativeType === 'fileChange') {
      bump('fileChange')
    } else if (item.tool?.category === 'file') {
      bump('read')
    } else if (item.tool?.category === 'search') {
      bump('search')
    } else if (item.nativeType === 'webSearch' || item.tool?.category === 'web') {
      bump('web')
    } else if (item.tool?.category === 'mcp') {
      bump('mcp')
    } else if (item.nativeType || item.tool?.category) {
      bump('tool')
    } else {
      return `执行过程 · ${props.entry.calls} 次工具调用`
    }
  }
  const failures = props.entry.process.filter(({ item }) => item.kind === 'tool' && item.state === 'error').length
  const parts: string[] = []
  if (thoughts && counts.size) parts.push('思考')
  for (const [key, count] of counts) {
    const formatter = actionLabels[key]
    if (formatter) parts.push(formatter(count))
  }
  const summary = parts.length ? parts.join('、') : '思考过程'
  return failures ? `${summary} · ${failures} 次失败` : summary
})
</script>
<template>
  <BDisclosureGroup variant="plain" v-model:open="expanded" :label="label" class="conversation-process">
    <div class="process-items"><template v-for="row in entry.process" :key="row.id"><ConversationTool v-if="row.item.kind === 'tool'" :row="row" /><ConversationItem v-else :item="row.item" /></template></div>
  </BDisclosureGroup>
</template>
