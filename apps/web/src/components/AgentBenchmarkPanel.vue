<script setup lang="ts">
import { t } from '../i18n'
import { onMounted, ref } from 'vue'
import { BarChart3, RefreshCw, Trophy } from '@lucide/vue'
import { BAlert, BButton, BScrollArea, BSkeleton } from '@buddy-ui/vue'
import { runtimeErrorMessage, runtimeUpdateRequired } from '@kona/shared/runtime'
import type { Snapshot } from '@kona/shared/protocol'
import type { AgentBenchmarkRow } from '@kona/shared/platform-governance'

const props = defineProps<{ snapshot: Snapshot }>()
const rows = ref<AgentBenchmarkRow[]>([])
const loading = ref(false)
const error = ref('')
const errorTone = ref<'warning' | 'danger'>('danger')

async function refresh() {
  if (!window.desktop?.platformBenchmarks) return
  loading.value = true
  error.value = ''
  errorTone.value = 'danger'
  try {
    rows.value = await window.desktop.platformBenchmarks()
  } catch (cause) {
    errorTone.value = runtimeUpdateRequired(cause) ? 'warning' : 'danger'
    error.value = runtimeErrorMessage(cause, t('无法加载 Agent 效能基准。'))
  } finally {
    loading.value = false
  }
}

function agentName(id: string) {
  return props.snapshot.agents.find(a => a.id === id)?.name ?? id
}

function ratio(passed: number, total: number) {
  if (!total) return '—'
  return `${Math.round((passed / total) * 100)}% (${passed}/${total})`
}

onMounted(() => { void refresh() })
</script>

<template>
  <div class="benchmark-panel">
    <div class="benchmark-head">
      <h3>{{ t('Agent 效能基准') }}</h3>
      <BButton size="sm" variant="ghost" :disabled="loading" @click="refresh"><RefreshCw aria-hidden="true" />{{ t('刷新') }}</BButton>
    </div>

    <BAlert v-if="error" :tone="errorTone" :title="error" />

    <BScrollArea :label="t('Agent 效能基准')" class="benchmark-scroll">
      <div v-if="loading && !rows.length" class="benchmark-grid" role="status" aria-busy="true" :aria-label="t('Agent 效能基准')">
        <article v-for="n in 2" :key="n" class="benchmark-card settings-card" aria-hidden="true">
          <header class="benchmark-card-head">
            <BSkeleton shape="rectangle" class="benchmark-sk-title" />
            <BSkeleton shape="rectangle" class="benchmark-sk-meta" />
          </header>
          <div class="benchmark-metrics">
            <div v-for="m in 5" :key="m">
              <BSkeleton shape="rectangle" class="benchmark-sk-label" />
              <BSkeleton shape="rectangle" class="benchmark-sk-val" />
            </div>
          </div>
        </article>
      </div>
      <div v-else-if="!loading && !rows.length" class="benchmark-empty settings-card">
        <BarChart3 aria-hidden="true" />
        <strong>{{ t('暂无效能基准数据') }}</strong>
        <p class="muted">{{ t('完成会话任务、门禁校验或并行对比后将自动累计各 Agent 指标。') }}</p>
      </div>
      <div v-else class="benchmark-grid">
        <article v-for="row in rows" :key="row.agentId" class="benchmark-card settings-card">
          <header class="benchmark-card-head">
            <strong><BarChart3 aria-hidden="true" />{{ agentName(row.agentId) }}</strong>
            <span class="muted">{{ row.sessions }} {{ t('个会话') }}</span>
          </header>
          <dl class="benchmark-metrics">
            <div><dt>{{ t('运行完成 / 失败') }}</dt><dd>{{ row.completedRuns }} / {{ row.failedRuns }}</dd></div>
            <div><dt>{{ t('平均单轮耗时') }}</dt><dd>{{ row.avgDurationSec ? `${row.avgDurationSec}s` : '—' }}</dd></div>
            <div><dt>{{ t('质量门禁通过率') }}</dt><dd>{{ ratio(row.gatesPassed, row.gatesTotal) }}</dd></div>
            <div><dt><Trophy aria-hidden="true" class="bench-icon" />{{ t('对比胜出率') }}</dt><dd>{{ ratio(row.compareWins, row.compareParticipations) }}</dd></div>
            <div><dt>{{ t('近 30 日费用') }}</dt><dd>${{ row.totalSpendUsd.toFixed(2) }}</dd></div>
          </dl>
        </article>
      </div>
    </BScrollArea>
  </div>
</template>

<style scoped>
.benchmark-panel { display: flex; flex-direction: column; gap: 14px; flex: 1; min-height: 0; }
.benchmark-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
.benchmark-head h3 { margin: 0 0 4px; font-size: 15px; }
.benchmark-head p { margin: 0; font-size: 12px; }
.benchmark-scroll { flex: 1; min-height: 0; }
.benchmark-empty {
  display: grid; justify-items: center; gap: 6px;
  padding: 40px 20px; text-align: center;
}
.benchmark-empty svg { width: 22px; height: 22px; color: var(--au-text-tertiary); margin-bottom: 2px; }
.benchmark-empty strong { font-size: 14px; font-weight: 550; }
.benchmark-empty p { margin: 0; font-size: 12px; }
.benchmark-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 12px; }
.benchmark-card { display: grid; gap: 10px; padding: 14px 16px; }
.benchmark-card-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.benchmark-card-head strong { display: inline-flex; align-items: center; gap: 6px; font-size: 14px; }
.benchmark-metrics { margin: 0; display: grid; gap: 6px; }
.benchmark-metrics > div { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 12px; padding-top: 6px; border-top: 1px solid var(--au-line); }
.benchmark-metrics dt { color: var(--au-text-secondary); display: inline-flex; align-items: center; gap: 4px; }
.benchmark-metrics dd { margin: 0; font-weight: 600; font-variant-numeric: tabular-nums; }
.bench-icon { width: 12px; height: 12px; }
.benchmark-sk-title { width: 108px; }
.benchmark-sk-title :deep(.au-skeleton-block) { min-height: 0; height: 16px; border-radius: 5px; }
.benchmark-sk-meta { width: 64px; }
.benchmark-sk-meta :deep(.au-skeleton-block) { min-height: 0; height: 14px; border-radius: 5px; }
.benchmark-sk-label { width: 96px; }
.benchmark-sk-label :deep(.au-skeleton-block) { min-height: 0; height: 13px; border-radius: 5px; }
.benchmark-sk-val { width: 56px; }
.benchmark-sk-val :deep(.au-skeleton-block) { min-height: 0; height: 13px; border-radius: 5px; }
</style>
