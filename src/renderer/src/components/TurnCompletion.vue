<script setup lang="ts">
import { computed, inject, ref } from 'vue'
import { BButton, BDisclosureGroup, BPopover } from '@buddy-ui/vue'
import { Database } from '@lucide/vue'
import { conversationWorkspaceKey } from '../conversation-workspace'
import type { ChatItem } from '../../../shared/protocol'
import { useConversationDisclosure } from '../conversation-disclosure'
import { conversationIdentity } from '../conversation-presentation'
import { turnFileChanges, type TurnFileChanges } from '../turn-file-changes'
import TurnFileChangesCard from './TurnFileChangesCard.vue'
const props = defineProps<{ item: ChatItem; changes?: TurnFileChanges | null }>()
const expanded = useConversationDisclosure(() => conversationIdentity(props.item))
const usageOpen = ref(false)
const workspace = inject(conversationWorkspaceKey, undefined)
const fileChanges = computed(() => props.changes === undefined ? turnFileChanges(props.item, [], workspace?.value?.cwd) : props.changes)
const usage = computed(() => props.item.turn?.tokens)
const endedAt = computed(() => { const time = props.item.turn?.endedAt ?? props.item.createdAt; const date = Number.isFinite(time) && time > 0 ? new Date(time) : null; return date && Number.isFinite(date.getTime()) ? date : null })
const endedTime = computed(() => endedAt.value?.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false }) ?? '时间未提供')
const elapsed = computed(() => {
  const ms = props.item.turn?.durationMs
  if (ms === undefined || !Number.isFinite(ms) || ms < 0) return '耗时未提供'
  const seconds = Math.ceil(ms / 1000), hours = Math.floor(seconds / 3600), minutes = Math.floor(seconds % 3600 / 60), rest = seconds % 60
  return [hours ? `${hours} 小时` : '', minutes ? `${minutes} 分` : '', rest || !hours && !minutes ? `${rest} 秒` : ''].filter(Boolean).join(' ')
})
const tokenLabel = computed(() => { const value = usage.value?.total; return value === undefined ? '—' : value >= 1e6 ? `${(value / 1e6).toFixed(1)}M` : value >= 1e3 ? `${(value / 1e3).toFixed(1)}k` : String(value) })
const exact = (value: number | null | undefined) => value == null ? '未提供' : value.toLocaleString('zh-CN')
const showStatus = computed(() => props.item.turn?.status !== 'completed' || !!props.item.text)
</script>
<template>
  <div class="conversation-turn-end" :data-error="item.state === 'error' || undefined" role="group" :aria-label="`${item.title || '本轮结束'}统计`">
    <TurnFileChangesCard v-if="fileChanges" :summary="fileChanges" :identity="conversationIdentity(item)" />
    <p v-else-if="item.turn?.fileChangesUnavailable" class="turn-files-unavailable">DSH 的文件修改概要保存在原客户端进程中，原生历史未保存文件列表与增删行数。</p>
    <div v-if="showStatus" class="turn-completion-state">
      <BDisclosureGroup v-if="item.text" variant="plain" v-model:open="expanded" :label="item.title"><p>{{ item.text }}</p></BDisclosureGroup>
      <span v-else>{{ item.title }}</span>
    </div>
    <div v-if="item.turn?.status !== 'unknown'" class="turn-completion-metrics">
      <BPopover v-if="usage || item.nativeType !== 'turnEnd'" v-model:open="usageOpen" title="本轮用量" side="top" align="start" :width="280">
        <template #trigger><BButton variant="ghost" size="sm" class="turn-usage" :aria-label="`本轮用量 ${usage ? `${exact(usage.total)} token` : '未提供'}`"><Database aria-hidden="true" /><span>用量 {{ tokenLabel }} tok</span></BButton></template>
        <div class="turn-usage-details"><dl><dt>输入</dt><dd>{{ exact(usage?.input) }}</dd><dt>输出</dt><dd>{{ exact(usage?.output) }}</dd><dt>缓存读取</dt><dd>{{ exact(usage?.cacheRead) }}</dd><dt>缓存写入</dt><dd>{{ exact(usage?.cacheWrite) }}</dd><dt>本轮合计</dt><dd>{{ exact(usage?.total) }}</dd></dl><p>{{ usage ? item.turn?.tokenScope === 'main' ? '本轮主 Agent 模型调用的原生用量；不含独立子 Agent。缓存属于输入，不重复计入。' : '本轮执行期间原生累计用量的增量；缓存属于输入，不重复计入。' : '原生记录未提供可确认的本轮用量。' }}</p></div>
      </BPopover>
      <time :datetime="endedAt?.toISOString()" :title="endedAt?.toLocaleString()" :aria-label="`结束时间 ${endedAt?.toLocaleString() ?? '未提供'}`">{{ endedTime }}</time>
      <span aria-hidden="true">·</span><span class="turn-duration" :aria-label="`本轮耗时 ${elapsed}`">{{ elapsed }}</span>
    </div>
  </div>
</template>
<style>
.conversation-turn-end { display: flex; flex-direction: column; align-items: flex-start; gap: 6px; color: var(--au-text-secondary); font-size: 12px; padding-block: 4px; padding-inline-start: var(--conversation-assistant-indent, 38px); }
.turn-completion-state { width: 100%; min-width: 0; }
.turn-files-unavailable { margin: 6px 0; font-size: 12px; line-height: 1.6; color: var(--au-text-secondary); }
.turn-completion-state p { white-space: pre-wrap; overflow-wrap: anywhere; }
.conversation-turn-end[data-error] .turn-completion-state { color: var(--au-danger); }
.turn-completion-metrics { display: flex; flex-wrap: wrap; align-items: center; gap: 7px; min-width: 0; font-variant-numeric: tabular-nums; }
.workspace .turn-completion-metrics .turn-usage { min-height: 28px; padding: 3px 0; gap: 5px; background: transparent; justify-content: flex-start; color: var(--au-text-secondary); font-size: 12px; font-weight: 400; }
.turn-usage .lucide { width: 14px; height: 14px; stroke-width: 1.6; }
.turn-usage-details { display: grid; gap: 12px; font-size: 12px; }
.turn-usage-details dl { display: grid; grid-template-columns: 1fr auto; gap: 8px 16px; margin: 0; }
.turn-usage-details dt, .turn-usage-details p { color: var(--au-text-secondary); }
.turn-usage-details dd { margin: 0; font-variant-numeric: tabular-nums; }
.turn-usage-details p { margin: 0; line-height: 1.6; font-size: 12px; }
@media (max-width: 767px) { .workspace .turn-completion-metrics .turn-usage { min-height: 36px; justify-content: flex-start; } }
</style>
