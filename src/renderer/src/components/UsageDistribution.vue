<script setup lang="ts">
import { computed, ref } from 'vue'
import { BButton, BSegmentedControl } from '@buddy-ui/vue'
import type { UsageGroup } from '../../../shared/usage-dashboard'
import { usageAmount, usageColors, usageMoney } from '../usage-presentation'
import AgentIcon from './AgentIcon.vue'
import UsageModelIcon from './UsageModelIcon.vue'

const props = defineProps<{ title: string; category: string; rows: UsageGroup[]; agents?: boolean }>()
const metric = ref('tokens'), expanded = ref(false)
const value = (row: UsageGroup) => metric.value === 'cost' ? row.costUsd : row.tokens
const colored = computed(() => props.rows.map((row, index) => ({ ...row, color: usageColors[index % usageColors.length] })))
const sorted = computed(() => [...colored.value].sort((a, b) => value(b) - value(a)))
const total = computed(() => sorted.value.reduce((sum, row) => sum + value(row), 0))
const visible = computed(() => expanded.value ? sorted.value : sorted.value.slice(0, 6))
const share = (row: UsageGroup) => total.value && (metric.value !== 'cost' || row.pricedTokens) ? `${(value(row) / total.value * 100).toFixed(1)}%` : '—'
</script>
<template>
  <section class="usage-card usage-distribution" :aria-label="title">
    <div class="usage-card-heading"><h2>{{ title }}</h2><BSegmentedControl v-model="metric" :label="`${title}指标`" :options="[{ value: 'tokens', label: 'Token' }, { value: 'cost', label: '费用' }]" /></div>
    <div class="usage-composition" aria-hidden="true"><i v-for="row in sorted" :key="row.id" :style="{ width: `${total ? value(row) / total * 100 : 0}%`, background: row.color }" /></div>
    <p v-if="!rows.length" class="usage-empty">当前范围暂无用量</p>
    <table v-else class="usage-distribution-table" :aria-label="title">
      <thead><tr><th scope="col">{{ category }}</th><th scope="col">{{ metric === 'cost' ? '预估费用' : 'Token' }}</th><th scope="col">占比</th></tr></thead>
      <tbody><tr v-for="row in visible" :key="row.id">
        <th scope="row"><span class="usage-distribution-name" :title="row.label"><AgentIcon v-if="agents" :agent="row.id" /><UsageModelIcon v-else :model="row.id" /><span>{{ row.label }}</span></span></th>
        <td>{{ metric === 'cost' ? usageMoney(row) : usageAmount(row) }}</td><td>{{ share(row) }}</td>
      </tr></tbody>
    </table>
    <BButton v-if="rows.length > 6" variant="ghost" size="sm" class="usage-show-more" :aria-expanded="expanded" @click="expanded = !expanded">{{ expanded ? '收起' : `查看全部（${rows.length}）` }}</BButton>
  </section>
</template>
<style>
.usage-composition { display: flex; height: 9px; margin: 3px 0 18px; overflow: hidden; border-radius: 5px; background: var(--au-surface-muted); }
.usage-composition i { display: block; min-width: 0; height: 100%; border-right: 1px solid var(--au-surface); }
.usage-distribution-table { table-layout: fixed; border-collapse: collapse; width: 100%; font-size: 12px; font-variant-numeric: tabular-nums; }
.usage-distribution-table :is(th, td) { text-align: right; padding: 8px 0; font-weight: 400; }
.usage-distribution-table th:first-child { text-align: left; padding-right: 12px; }
.usage-distribution-table :is(th, td):nth-child(2) { width: 86px; color: var(--au-text-secondary); }
.usage-distribution-table :is(th, td):nth-child(3) { width: 60px; }
.usage-distribution-table thead th { color: var(--au-text-secondary); padding-top: 0; padding-bottom: 10px; font-size: 11px; }
.usage-distribution-name { display: flex; align-items: center; gap: 8px; min-width: 0; --au-icon-size: 16px; }
.usage-distribution-name > span:last-child { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.usage-show-more { width: 100%; margin-top: 10px; }
</style>
