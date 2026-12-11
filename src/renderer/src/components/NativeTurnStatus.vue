<script setup lang="ts">
import { computed, onUnmounted, ref } from 'vue'
import { BSpinner } from '@buddy-ui/vue'
import { Wrench, Terminal, File, Search, Globe, Clock } from '@lucide/vue'
import type { NativeCurrentWork, NativeTurnActivity } from '../../../shared/native-history'
import { conversationDuration } from '../conversation-format'
const props = defineProps<{ activity: NativeTurnActivity; progress?: NativeCurrentWork['latestActivity'] | undefined }>()
const now = ref(Date.now())
const timer = setInterval(() => { now.value = Date.now() }, 1000)
onUnmounted(() => clearInterval(timer))
const confirmed = computed(() => props.activity.state === 'running' && now.value - props.activity.updatedAt < 120000)
const elapsed = computed(() => conversationDuration(Math.max(0, (confirmed.value ? now.value : props.activity.updatedAt) - props.activity.startedAt)))
const icon = computed(() => props.progress?.kind === 'thinking' ? Wrench : ({ command: Terminal, file: File, search: Search, web: Globe, wait: Clock, mcp: Wrench, function: Wrench })[props.progress?.category ?? 'function'])
</script>
<template>
  <div class="native-turn-status" role="status" aria-live="polite" :data-state="confirmed ? 'running' : 'unconfirmed'">
    <div v-if="progress?.text" class="native-progress-activity">
      <BSpinner v-if="confirmed" label="Codex 正在处理" size="sm" />
      <component v-else :is="icon" class="native-progress-icon" aria-hidden="true" />
      <span class="native-progress-label">{{ progress.active && confirmed ? '正在执行' : progress.kind === 'thinking' ? '思考过程' : '最近执行' }}</span>
      <span class="native-progress-text">{{ progress.text }}</span>
      <time>{{ elapsed }}</time>
    </div>
    <div v-if="!progress?.text" class="native-progress-status">
      <BSpinner v-if="confirmed" label="Codex 正在处理" size="sm" />
      <span>{{ confirmed ? 'Codex 正在处理' : 'Codex 本轮尚未确认结束' }}</span>
      <span aria-hidden="true">·</span><time>{{ elapsed }}</time>
    </div>
  </div>
</template>
<style scoped>
.native-turn-status { display: grid; justify-items: start; gap: 4px; color: var(--au-text-secondary); font-size: 13px; min-height: 32px; padding-block: 8px; line-height: 20px; }
.native-progress-activity, .native-progress-status { display: flex; align-items: flex-start; gap: 8px; min-width: 0; max-width: 100%; }
.native-progress-status { align-items: center; }
.native-turn-status time { font-variant-numeric: tabular-nums; flex: none; }
.native-progress-icon { width: 16px; height: 16px; margin-top: 2px; flex: none; }
.native-progress-label { flex: none; }
.native-progress-text { overflow-wrap: anywhere; min-width: 0; }
</style>
