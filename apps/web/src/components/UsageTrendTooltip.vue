<script setup lang="ts">
import { t } from '../i18n'
import { computed } from 'vue'
import type { UsageDay } from '@kona/shared/usage-dashboard'
import { usageBreakdown, usageChartColors, usageMoney, usageNumber } from '../usage-presentation'

const props = defineProps<{ day: UsageDay; label: string; metric: 'tokens' | 'cost' }>()
const breakdown = computed(() => usageBreakdown(props.day))
const rows = computed(() => [
  { id: 'input', label: t('输入'), value: breakdown.value.input, color: usageChartColors.input },
  { id: 'output', label: t('输出'), value: breakdown.value.output, color: usageChartColors.output },
  { id: 'cache', label: t('缓存读取'), value: breakdown.value.cacheRead, color: usageChartColors.cacheRead },
  { id: 'write', label: t('缓存写入'), value: breakdown.value.cacheWrite, color: usageChartColors.cacheWrite },
  ...(breakdown.value.unclassified ? [{ id: 'other', label: t('未分类'), value: breakdown.value.unclassified, color: usageChartColors.other }] : []),
])
const breakdownTotal = computed(() => rows.value.reduce((total, row) => total + row.value, 0))
const hasShares = computed(() => breakdownTotal.value === props.day.tokens && props.day.tokens > 0)
const cost = computed(() => usageMoney(props.day))
const total = computed(() => props.metric === 'cost' ? cost.value : usageNumber(props.day.tokens))
</script>

<template>
  <div class="usage-trend-tooltip" role="tooltip" :aria-label="t('{0} 用量明细', { 0: label })">
    <strong class="usage-trend-tooltip-date">{{ label }}</strong>
    <div class="usage-trend-tooltip-total">
      <strong :aria-description="metric === 'tokens' ? day.tokens.toLocaleString('en') : undefined">{{ total }}</strong>
      <span>{{ metric === 'cost' ? t('预估费用') : day.estimatedTokens ? t('Token（含估算）') : day.unknownRecords ? t('已知 Token') : t('总 Token') }}</span>
      <span class="usage-trend-tooltip-secondary">{{ metric === 'cost' ? `${usageNumber(day.tokens)} Token` : cost }}</span>
    </div>
    <div v-if="hasShares" class="usage-trend-tooltip-bar" aria-hidden="true">
      <i v-for="row in rows" :key="row.id" :style="{ width: `${row.value / day.tokens * 100}%`, background: row.color }" />
    </div>
    <table v-if="day.tokens" class="usage-trend-tooltip-table" :aria-label="t('图表 Token 构成明细')">
      <thead><tr><th scope="col">{{ t('Token 类别') }}</th><th scope="col">{{ t('数量') }}</th><th scope="col">{{ t('占比') }}</th></tr></thead>
      <tbody><tr v-for="row in rows" :key="row.id">
        <th scope="row"><span><i :style="{ background: row.color }" />{{ row.label }}</span></th>
        <td>{{ usageNumber(row.value) }}</td>
        <td>{{ hasShares ? `${(row.value / day.tokens * 100).toFixed(1)}%` : '—' }}</td>
      </tr></tbody>
    </table>
    <p v-if="day.unpricedTokens" class="usage-trend-tooltip-note">{{ usageNumber(day.unpricedTokens) }} {{ t('Token 尚未计价') }}</p>
    <p v-if="day.unknownRecords" class="usage-trend-tooltip-note">{{ day.unknownRecords }} {{ t('条记录用量缺失') }}</p>
  </div>
</template>

<style>
.usage-trend-tooltip { z-index: 30; width: 288px; max-width: calc(100vw - 24px); padding: 14px; border: 1px solid var(--au-line); border-radius: 12px; background: var(--au-picker-surface, var(--au-surface)); color: var(--au-text); font-family: var(--au-font); box-shadow: var(--au-shadow); font-size: 12px; font-variant-numeric: tabular-nums; text-align: left; user-select: none; pointer-events: none; }
.usage-trend-tooltip-date { display: block; font-size: 13px; font-weight: 600; }
.usage-trend-tooltip-total { display: flex; align-items: baseline; flex-wrap: wrap; gap: 4px 7px; margin-top: 8px; color: var(--au-text-secondary); }
.usage-trend-tooltip-total > strong { color: var(--au-text); font-size: 25px; line-height: 1.2; letter-spacing: -.04em; }
.usage-trend-tooltip-secondary { margin-left: auto; }
.usage-trend-tooltip-bar { display: flex; height: 8px; margin: 12px 0 9px; overflow: hidden; border-radius: 5px; background: var(--au-surface-muted); }
.usage-trend-tooltip-bar i { display: block; min-width: 0; height: 100%; border-right: 1px solid var(--au-surface); }
.usage-trend-tooltip-table { width: 100%; border-collapse: collapse; table-layout: fixed; }
.usage-trend-tooltip-table th, .usage-trend-tooltip-table td { padding: 5px 0; font-weight: 400; text-align: right; }
.usage-trend-tooltip-table th:first-child { text-align: left; }
.usage-trend-tooltip-table th span { display: inline-flex; align-items: center; gap: 6px; }
.usage-trend-tooltip-table th i { width: 8px; height: 8px; flex: none; border-radius: 50%; }
.usage-trend-tooltip-table td:nth-child(2) { color: var(--au-text-secondary); }
.usage-trend-tooltip-table thead { color: var(--au-text-secondary); font-size: 12px; }
.usage-trend-tooltip-note { margin: 8px 0 0; color: var(--au-text-secondary); font-size: 12px; }
</style>
