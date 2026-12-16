<script setup lang="ts">
import ActionButton from './ActionButton.vue'
import { computed, inject } from 'vue'
import { BButton, BDisclosureGroup, BScrollArea, BSpinner } from '@buddy-ui/vue'
import { File, GitCompare, Terminal, Globe, Search, Wrench, Clock } from '@lucide/vue'
import { conversationFile, conversationWorkspaceKey } from '../conversation-workspace'
import { conversationIdentity, type ConversationRow } from '../conversation-presentation'
import { conversationExpandedKey, useConversationDisclosure } from '../conversation-disclosure'
import { useNativeItem } from '../use-native-item'
import { conversationDuration } from '../conversation-format'
import ConversationImages from './ConversationImages.vue'
import ConversationDiff from './ConversationDiff.vue'
const props = defineProps<{ row: ConversationRow }>()
const expanded = useConversationDisclosure(() => `tool:${conversationIdentity(props.row.item)}`)
const { item, loading, error, load } = useNativeItem(() => props.row.item, expanded)
const ungrouped = inject(conversationExpandedKey, undefined)
const workspace = inject(conversationWorkspaceKey, undefined)
const records = computed(() => props.row.records.length === 1 ? [item.value] : props.row.records)
const icon = computed(() => ({ command: Terminal, file: File, search: Search, web: Globe, wait: Clock, mcp: Wrench, function: Wrench })[item.value.tool?.category ?? 'function'])
const label = computed(() => item.value.tool?.summary || (item.value.title.length > 160 || item.value.title.includes('\n') ? item.value.nativeType === 'commandExecution' ? '执行命令' : item.value.title.slice(0, 120) + '…' : item.value.title) || '工具调用')
const files = computed(() => {
  const context = workspace?.value
  if (!context) return []
  return [...new Map(records.value.flatMap(record => (record.tool?.files ?? []).flatMap(file => {
    const target = conversationFile(file.path, context.cwd)
    return target ? [{ ...target, change: file.change }] : []
  })).map(file => [file.path, file])).values()]
})
const status = computed(() => {
  const tool = item.value.tool
  if (tool?.status === 'cancelled') return '已停止'
  if (tool?.status === 'denied') return '已拒绝'
  if (tool?.status === 'unknown') return '结果未确认'
  if (item.value.state === 'error') return '失败'
  if (item.value.state === 'running') return '执行中'
  return item.value.state === 'pending' ? ungrouped?.value ? '调用记录' : '结果未配对' : ''
})
const sections = computed(() => records.value.flatMap(record => {
  if (record.tool?.phase === 'complete') {
    const parts: { id: string; label: string; text: string }[] = []
    if (record.tool.input !== undefined) parts.push({ id: `${record.id}:input`, label: record.tool.category === 'command' ? '命令' : '输入', text: record.tool.input })
    if (record.tool.output !== undefined && !record.tool.diffs?.length) parts.push({ id: `${record.id}:output`, label: '输出', text: record.tool.output })
    if (parts.length || record.tool.diffs?.length || record.tool.outputDeferred || record.images?.length) return parts
  }
  return record.text ? [{ id: record.id, label: record.tool?.phase === 'call' ? '输入' : '输出', text: record.text }] : []
}))
const failure = computed(() => {
  const record = [...records.value].reverse().find(item => item.state === 'error')
  const text = record?.tool?.phase === 'complete' ? record.tool.output ?? '' : record?.text ?? ''
  const line = text.split('\n').find(line => line.trim())?.trim() ?? (record?.tool?.exitCode !== undefined ? `命令退出码 ${record.tool.exitCode}` : '工具执行失败。')
  return line.length > 180 ? `${line.slice(0, 180)}…` : line
})
async function openLink(url: string) { try { await window.desktop?.openExternal(url) } catch { /* The source URL remains visible for copying. */ } }
</script>
<template>
  <section class="tool-step" :data-state="item.state">
    <div class="tool-step-heading">
      <BSpinner v-if="item.state === 'running'" label="正在执行" size="sm" /><component :is="icon" v-else class="tool-step-icon" aria-hidden="true" />
      <BDisclosureGroup variant="plain" v-model:open="expanded" :label="label">
        <div class="tool-metadata"><code v-if="item.tool?.cwd">{{ item.tool.cwd }}</code><span v-if="item.tool?.exitCode !== undefined">退出码 {{ item.tool.exitCode }}</span><span v-if="item.tool?.durationMs !== undefined">{{ conversationDuration(item.tool.durationMs) }}</span></div>
        <div class="tool-records"><div v-for="part in sections" :key="part.id"><span v-if="sections.length > 1 || item.tool" class="tool-record-label">{{ part.label }}</span><BScrollArea label="工具输出" orientation="both" class="tool-output"><pre>{{ part.text || '（无输出）' }}</pre></BScrollArea></div></div>
        <BSpinner v-if="loading" label="正在读取完整结果" size="sm" />
        <p v-else-if="error" role="alert">{{ error }} <BButton variant="ghost" size="sm" @click="load">重试</BButton></p>
        <p v-else-if="item.tool?.outputDeferred" class="muted">此结果尚未加载。</p>
        <section v-for="diff in item.tool?.diffs" :key="diff.path" class="conversation-native-diff" :aria-label="`执行时差异 ${diff.path}`"><strong>{{ diff.path }}</strong><ConversationDiff :text="diff.diff" /></section>
        <ul v-if="item.tool?.links?.length" class="tool-links"><li v-for="link in item.tool.links" :key="link.url"><BButton variant="ghost" size="sm" :title="link.url" @click="openLink(link.url)">{{ link.title }}</BButton><small>{{ link.url }}</small></li></ul>
        <ConversationImages v-if="item.images?.length" :item="item" />
      </BDisclosureGroup><span v-if="status" class="tool-step-state">{{ status }}</span>
    </div>
    <p v-if="!expanded && item.state === 'error' && !['cancelled', 'denied'].includes(item.tool?.status ?? '')" role="alert" class="tool-step-error">{{ failure }}</p>
    <ul v-if="files.length" class="conversation-files"><li v-for="file in files" :key="file.path"><BButton variant="ghost" size="sm" :title="file.path" :aria-label="`打开文件 ${file.path}`" @click="workspace?.openFile(file)"><File aria-hidden="true" /><span>{{ file.path }}</span></BButton><span v-if="file.change" class="muted">{{ { add: '新增', update: '修改', delete: '删除' }[file.change] }}</span><ActionButton variant="ghost" size="sm" icon-only :label="`查看当前差异 ${file.path}`" hint="查看当前差异" @click="workspace?.openChanges(file.path)"><GitCompare aria-hidden="true" /></ActionButton></li></ul>
  </section>
</template>
<style scoped>
.tool-step-icon { width: 16px; height: 16px; margin-top: 7px; color: var(--au-text-secondary); }
.tool-metadata { display: flex; flex-wrap: wrap; gap: 6px 14px; font-size: 12px; color: var(--au-text-secondary); padding-bottom: 8px; }
.tool-metadata code { overflow-wrap: anywhere; }
.conversation-native-diff { margin-block: 10px; min-width: 0; }
.conversation-native-diff > strong { display: block; margin-bottom: 6px; font-weight: 500; overflow-wrap: anywhere; }
.tool-links { padding: 0; list-style: none; }
.tool-links li { display: grid; justify-items: start; min-width: 0; gap: 3px; margin-block: 8px; }
.tool-links .au-button { max-width: 100%; white-space: normal; text-align: left; }
.tool-links small { color: var(--au-text-secondary); overflow-wrap: anywhere; }
</style>
