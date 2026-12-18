<script setup lang="ts">
import { t } from '../i18n'
import { computed } from 'vue'
import { BDisclosureGroup } from '@buddy-ui/vue'
import { conversationIdentity, type ConversationEntry } from '../conversation-presentation'
import { useConversationDisclosure } from '../conversation-disclosure'
import { workbenchPreferences } from '../workbench-preferences'
import ConversationItem from './ConversationItem.vue'
import ConversationTool from './ConversationTool.vue'
const props = defineProps<{ entry: Extract<ConversationEntry, { process: unknown }> }>()
const expanded = useConversationDisclosure(() => `process:${conversationIdentity(props.entry.process[0]!.item)}`, () => workbenchPreferences.expandProcessByDefault)
const label = computed(() => {
  const counts = new Map<string, number>()
  let thoughts = 0
  const bump = (key: string) => counts.set(key, (counts.get(key) ?? 0) + 1)
  const actionLabels: Record<string, (n: number) => string> = {
    read: n => t('读取 {0} 个文件', { 0: n }),
    listFiles: n => t('浏览 {0} 次目录', { 0: n }),
    search: n => t('搜索 {0} 次', { 0: n }),
    fileChange: n => t('修改 {0} 个文件', { 0: n }),
    command: n => t('运行 {0} 条命令', { 0: n }),
    web: n => t('浏览 {0} 个网页', { 0: n }),
    mcp: n => t('调用 {0} 次 MCP', { 0: n }),
    tool: n => t('调用 {0} 次工具', { 0: n }),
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
      return t('执行过程 · {0} 次工具调用', { 0: props.entry.calls })
    }
  }
  const failures = props.entry.process.filter(({ item }) => item.kind === 'tool' && item.state === 'error').length
  const parts: string[] = []
  if (thoughts && counts.size) parts.push(t('思考'))
  for (const [key, count] of counts) {
    const formatter = actionLabels[key]
    if (formatter) parts.push(formatter(count))
  }
  const summary = parts.length ? parts.join('、') : t('思考过程')
  return failures ? t('{0} · {1} 次失败', { 0: summary, 1: failures }) : summary
})
</script>
<template>
  <BDisclosureGroup variant="plain" v-model:open="expanded" :label="label" class="conversation-process">
    <div class="process-items"><template v-for="row in entry.process" :key="row.id"><ConversationTool v-if="row.item.kind === 'tool'" :row="row" /><ConversationItem v-else :item="row.item" /></template></div>
  </BDisclosureGroup>
</template>
