<script setup lang="ts">
import { t, liveI18n, intlLocale } from '../i18n'
import ActionButton from './ActionButton.vue'
import { computed, ref } from 'vue'
import { CircleAlert, Check, RefreshCw } from '@lucide/vue'
import { BButton, BPopover, BScrollArea } from '@buddy-ui/vue'
import type { UsageSourceStatus } from '../../../shared/usage-dashboard'
import AgentIcon from './AgentIcon.vue'
const props = defineProps<{ sources: UsageSourceStatus[]; available: boolean }>()
const emit = defineEmits<{ changed: [] }>()
const open = ref(false), busy = ref(''), error = ref(''), all = ref(false)
const relevant = computed(() => props.sources.filter(row => row.state !== 'absent'))
const issues = computed(() => relevant.value.filter(row => row.state === 'failed' || row.state === 'partial'))
const rows = computed(() => all.value ? props.sources : relevant.value)
const labels = liveI18n(() => ({ pending: t('尚未采集'), success: t('已更新'), partial: t('部分完成'), failed: t('更新失败'), absent: t('未发现记录') }))
const time = (at?: number | null) => at ? new Date(at).toLocaleString(intlLocale(), { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }) : t('尚无')
async function retry(row: UsageSourceStatus) {
  if (!row.id || busy.value) return
  busy.value = row.id; error.value = ''
  try { await window.desktop!.usageRetrySource(row.id); emit('changed') } catch (cause) { error.value = String(cause).replace(/^Error: /, '') } finally { busy.value = '' }
}
</script>
<template>
  <BPopover v-model:open="open" :title="t('采集状态')" :label="t('采集状态')" :width="380" align="end">
    <template #trigger><ActionButton variant="ghost" size="sm" icon-only :label="issues.length ? t('{0} 个来源更新未完成，查看采集状态', { 0: issues.length }) : t('查看采集状态')" :hint="issues.length ? t('部分来源更新未完成') : t('采集状态')"><CircleAlert v-if="issues.length" class="usage-collection-warning" aria-hidden="true" /><Check v-else aria-hidden="true" /></ActionButton></template>
    <BScrollArea class="usage-collection-list" :label="t('采集来源')">
      <div v-for="row in rows" :key="row.id ?? row.label" class="usage-collection-row">
        <AgentIcon :agent="row.agent" />
        <div>
          <strong>{{ row.label }}</strong><span class="usage-collection-state">{{ labels[row.state ?? 'pending'] }}</span>
          <small>{{ t('成功') }} {{ time(row.succeededAt) }} {{ t('· 尝试') }} {{ time(row.attemptedAt) }}</small>
          <p v-if="row.issues.length">{{ row.issues.join('；') }}</p>
        </div>
        <ActionButton v-if="row.state !== 'absent'" variant="ghost" size="sm" icon-only :label="t('重试 {0}', { 0: row.label })" :disabled="!available || !!busy" @click="retry(row)">
          <RefreshCw aria-hidden="true" :class="{ 'usage-collection-spinning': busy === row.id }" />
        </ActionButton>
      </div>
    </BScrollArea>
    <BButton size="sm" variant="ghost" @click="all = !all">{{ all ? t('收起未发现来源') : t('全部来源（{0}）', { 0: sources.length }) }}</BButton>
    <p v-if="error" role="alert" class="inspection-error">{{ error }}</p>
  </BPopover>
</template>
<style scoped>
.usage-collection-list { max-height: min(60dvh, 480px); }
.usage-collection-row { display: flex; align-items: flex-start; gap: 8px; padding: 12px var(--au-scrollbar-size) 12px 0; border-bottom: 1px solid var(--au-line); }
.usage-collection-row > :is(.agent-icon, .agent-icon-fallback) { width: 18px; height: 18px; margin-top: 2px; flex: none; }
.usage-collection-row > div { flex: 1; min-width: 0; }
.usage-collection-row strong { font-size: 12px; font-weight: 550; overflow-wrap: anywhere; }
.usage-collection-state { margin-left: 8px; font-size: 12px; color: var(--au-text-secondary); }
.usage-collection-row small { display: block; font-size: 12px; margin-top: 5px; color: var(--au-text-secondary); }
.usage-collection-row p { margin: 5px 0 0; font-size: 12px; line-height: 1.5; color: var(--au-text-secondary); }
.usage-collection-warning { color: var(--au-warning); }
.usage-collection-spinning { animation: usage-spin 1s linear infinite; }
@keyframes usage-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .usage-collection-spinning { animation: none; } }
</style>
