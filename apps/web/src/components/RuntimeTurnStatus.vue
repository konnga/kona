<script setup lang="ts">
import { t } from '../i18n'
import { computed, onUnmounted, ref, watch } from 'vue'
import { BSpinner } from '@buddy-ui/vue'
import type { ChatItem, SessionState } from '@kona/shared/protocol'
import { conversationDuration } from '../conversation-format'
import { runtimeTurnSummary } from '../runtime-turn-status'

const props = defineProps<{
  state: SessionState
  items: readonly ChatItem[]
  agentName?: string | undefined
  startedAt?: number | null | undefined
}>()

const now = ref(Date.now())
const fallbackStartedAt = ref(Date.now())
const timer = setInterval(() => { now.value = Date.now() }, 1000)
onUnmounted(() => clearInterval(timer))

watch(() => props.startedAt, value => {
  if (!value) fallbackStartedAt.value = Date.now()
})

const summary = computed(() => runtimeTurnSummary(props.state, props.items))
const agentLabel = computed(() => props.agentName?.trim() || 'Agent')
const label = computed(() => {
  switch (summary.value?.phase) {
    case 'starting': return t('正在启动')
    case 'stopping': return t('正在停止')
    case 'tool': return t('正在执行')
    case 'thinking': return t('思考过程')
    case 'assistant': return t('正在回复')
    case 'processing': return t('{0} 正在处理', { 0: agentLabel.value })
    default: return ''
  }
})
const elapsed = computed(() => {
  const origin = props.startedAt ?? fallbackStartedAt.value
  return conversationDuration(Math.max(0, now.value - origin))
})
</script>

<template>
  <div v-if="summary" class="runtime-turn-status" role="status" aria-live="polite" :data-phase="summary.phase">
    <BSpinner class="runtime-turn-spinner" :label="label" size="sm" />
    <span class="runtime-turn-label">{{ label }}</span>
    <span v-if="summary.detail" class="runtime-turn-detail">{{ summary.detail }}</span>
    <span class="runtime-turn-sep" aria-hidden="true">·</span>
    <time class="runtime-turn-elapsed">{{ elapsed }}</time>
  </div>
</template>

<style scoped>
.runtime-turn-status {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  max-width: 100%;
  min-height: 32px;
  padding-block: 6px;
  font-size: 13px;
  line-height: 20px;
  color: var(--au-text-secondary);
}
.runtime-turn-spinner {
  flex: none;
  color: var(--au-accent);
}
.runtime-turn-label {
  flex: none;
  font-weight: 500;
  color: var(--au-text);
  animation: runtime-turn-breathe 2.2s ease-in-out infinite;
}
.runtime-turn-detail {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--au-text-secondary);
}
.runtime-turn-sep {
  flex: none;
  opacity: 0.55;
}
.runtime-turn-elapsed {
  flex: none;
  font-variant-numeric: tabular-nums;
  color: var(--au-text-secondary);
}
@keyframes runtime-turn-breathe {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.52; }
}
@media (prefers-reduced-motion: reduce) {
  .runtime-turn-label { animation: none; }
}
</style>
