<script setup lang="ts">
import { t } from '../i18n'
import { computed, onUnmounted, ref } from 'vue'
import { BSpinner } from '@buddy-ui/vue'
import { Wrench, Terminal, File, Search, Globe, Clock } from '@lucide/vue'
import type { NativeCurrentWork, NativeTurnActivity } from '@kona/shared/native-history'
import { conversationDuration } from '../conversation-format'
const props = defineProps<{ activity: NativeTurnActivity; progress?: NativeCurrentWork['latestActivity'] | undefined; agentName?: string | undefined; outputTokens?: number | undefined }>()
const now = ref(Date.now())
const timer = setInterval(() => { now.value = Date.now() }, 1000)
onUnmounted(() => clearInterval(timer))
const confirmed = computed(() => props.activity.state === 'running' && now.value - props.activity.updatedAt < 120000)
const agentLabel = computed(() => props.agentName?.trim() || 'Agent')
const elapsed = computed(() => conversationDuration(Math.max(0, (confirmed.value ? now.value : props.activity.updatedAt) - props.activity.startedAt)))
const tokenText = computed(() => {
  const value = props.outputTokens
  if (!value || value <= 0) return ''
  return value >= 1e6 ? `↓ ${(value / 1e6).toFixed(1)}M tok` : value >= 1e3 ? `↓ ${(value / 1e3).toFixed(1)}k tok` : `↓ ${value} tok`
})
const icon = computed(() => props.progress?.kind === 'thinking' ? Wrench : ({ command: Terminal, file: File, search: Search, web: Globe, wait: Clock, mcp: Wrench, function: Wrench })[props.progress?.category ?? 'function'])
</script>
<template>
  <div class="native-turn-status" role="status" aria-live="polite" :data-state="confirmed ? 'running' : 'unconfirmed'">
    <div v-if="progress?.text" class="native-progress-activity">
      <BSpinner v-if="confirmed" :label="t('{0} 正在处理', { 0: agentLabel })" size="sm" />
      <component v-else :is="icon" class="native-progress-icon" aria-hidden="true" />
      <span class="native-progress-content" :class="{ 'turn-status-shimmer': confirmed }">
        <span class="native-progress-label">{{ progress.kind === 'thinking' ? t('思考过程') : progress.active && confirmed ? t('正在执行') : t('最近执行') }}</span>
        <span class="native-progress-text">{{ progress.text }}</span>
        <time>{{ elapsed }}</time>
        <span v-if="tokenText" class="native-progress-tokens">{{ tokenText }}</span>
      </span>
    </div>
    <div v-if="!progress?.text" class="native-progress-status">
      <BSpinner v-if="confirmed" :label="t('{0} 正在处理', { 0: agentLabel })" size="sm" />
      <span class="native-progress-content native-progress-status-content" :class="{ 'turn-status-shimmer': confirmed }">
        <span class="native-progress-label">{{ confirmed ? t('{0} 正在处理', { 0: agentLabel }) : t('{0} 本轮尚未确认结束', { 0: agentLabel }) }}</span>
        <span class="native-progress-sep" aria-hidden="true">·</span>
        <time>{{ elapsed }}</time>
        <template v-if="tokenText"><span class="native-progress-sep" aria-hidden="true">·</span><span class="native-progress-tokens">{{ tokenText }}</span></template>
      </span>
    </div>
  </div>
</template>
<style scoped>
.native-turn-status { display: grid; justify-items: start; gap: 4px; color: var(--au-text-secondary); font-size: 13px; min-height: 32px; padding-block: 8px; line-height: 20px; }
.native-turn-status[data-state='running'] :deep(.au-spinner) { color: var(--au-accent); flex: none; }
.native-progress-activity :deep(.au-spinner) { margin-top: 2px; }
.native-progress-activity, .native-progress-status { display: flex; align-items: flex-start; gap: 8px; min-width: 0; max-width: 100%; }
.native-progress-status { align-items: center; }
.native-progress-content { min-width: 0; overflow-wrap: anywhere; }
.native-turn-status[data-state='running'] .native-progress-label { font-weight: 500; }
.native-progress-label { margin-inline-end: 8px; }
.native-progress-status-content .native-progress-label { margin-inline-end: 0; }
.native-progress-text { margin-inline-end: 8px; }
.native-progress-sep { margin-inline: 6px; opacity: 0.65; }
.native-turn-status time, .native-progress-tokens { font-variant-numeric: tabular-nums; white-space: nowrap; }
.native-progress-tokens { margin-inline-start: 8px; }
.native-progress-status-content .native-progress-tokens { margin-inline-start: 0; }
.native-progress-icon { width: 16px; height: 16px; margin-top: 2px; flex: none; }
</style>
