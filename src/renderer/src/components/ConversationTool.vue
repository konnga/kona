<script setup lang="ts">
import { computed, inject } from 'vue'
import { BButton, BDisclosureGroup, BScrollArea, BSpinner } from '@buddy-ui/vue'
import { File, GitCompare } from '@lucide/vue'
import { conversationFile, conversationWorkspaceKey } from '../conversation-workspace'
import { conversationIdentity, type ConversationRow } from '../conversation-presentation'
import { conversationExpandedKey, useConversationDisclosure } from '../conversation-disclosure'
const props = defineProps<{ row: ConversationRow }>()
const expanded = useConversationDisclosure(() => `tool:${conversationIdentity(props.row.item)}`)
const ungrouped = inject(conversationExpandedKey, undefined)
const workspace = inject(conversationWorkspaceKey, undefined)
const files = computed(() => {
  const context = workspace?.value
  if (!context) return []
  return [...new Map(props.row.records.flatMap(record => (record.tool?.files ?? []).flatMap(file => {
    const target = conversationFile(file.path, context.cwd)
    return target ? [{ ...target, change: file.change }] : []
  })).map(file => [file.path, file])).values()]
})
const status = computed(() => rowStatus(props.row))
function rowStatus(row: ConversationRow): string {
  if (row.item.tool?.status === 'cancelled') return '已停止'
  if (row.item.tool?.status === 'denied') return '已拒绝'
  if (row.item.tool?.status === 'unknown') return '结果未确认'
  if (row.item.state === 'error') return '失败'
  if (row.item.state === 'running') return '执行中'
  return row.item.state === 'pending' ? ungrouped?.value ? '调用记录' : '结果未配对' : ''
}
const sections = computed(() => props.row.records.flatMap(record => {
  if (record.tool?.phase === 'complete') {
    const parts: { id: string; label: string; text: string }[] = []
    if (record.tool.input !== undefined) parts.push({ id: `${record.id}:input`, label: '输入', text: record.tool.input })
    if (record.tool.output !== undefined) parts.push({ id: `${record.id}:output`, label: '输出', text: record.tool.output })
    if (parts.length) return parts
  }
  return [{ id: record.id, label: record.tool?.phase === 'call' ? '输入' : '输出', text: record.text }]
}))
const failure = computed(() => {
  const record = [...props.row.records].reverse().find(item => item.state === 'error')
  const text = record?.tool?.phase === 'complete' ? record.tool.output ?? '' : record?.text ?? ''
  const line = text.split('\n').find(line => line.trim())?.trim() ?? (record?.tool?.exitCode !== undefined ? `命令退出码 ${record.tool.exitCode}` : '工具执行失败。')
  return line.length > 180 ? `${line.slice(0, 180)}…` : line
})
</script>
<template>
  <section class="tool-step" :data-state="row.item.state">
    <div class="tool-step-heading"><BSpinner v-if="row.item.state === 'running'" label="正在执行" size="sm" /><BDisclosureGroup variant="plain" v-model:open="expanded" :label="row.item.title || '工具调用'"><div class="tool-records"><div v-for="part in sections" :key="part.id"><span v-if="sections.length > 1 || row.item.tool" class="tool-record-label">{{ part.label }}</span><BScrollArea label="工具输出" orientation="both" class="tool-output"><pre>{{ part.text }}</pre></BScrollArea></div></div></BDisclosureGroup><span v-if="status" class="tool-step-state">{{ status }}</span></div>
    <p v-if="row.item.state === 'error' && !['cancelled', 'denied'].includes(row.item.tool?.status ?? '')" role="alert" class="tool-step-error">{{ failure }}</p>
    <ul v-if="files.length" class="conversation-files"><li v-for="file in files" :key="file.path"><BButton variant="ghost" size="sm" :title="file.path" :aria-label="`打开文件 ${file.path}`" @click="workspace?.openFile(file)"><File aria-hidden="true" /><span>{{ file.path }}</span></BButton><span v-if="file.change" class="muted">{{ { add: '新增', update: '修改', delete: '删除' }[file.change] }}</span><BButton variant="ghost" size="sm" icon-only :aria-label="`查看当前差异 ${file.path}`" title="查看当前差异" @click="workspace?.openChanges(file.path)"><GitCompare aria-hidden="true" /></BButton></li></ul>
  </section>
</template>
