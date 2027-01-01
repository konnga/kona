<script setup lang="ts">
import { computed, ref } from 'vue'
import { BButton, BSegmentedControl, BTooltip } from '@buddy-ui/vue'
import { canonicalUsageAgent, type UsageGroup } from '@kona/shared/usage-dashboard'
import { intlLocale, t } from '../i18n'
import { usageAmount, usageMoney, usageUnknown } from '../usage-presentation'
import AgentIcon from './AgentIcon.vue'
import UsageModelIcon from './UsageModelIcon.vue'

const props = defineProps<{ title: string; rows: UsageGroup[]; agents?: boolean; selectedIds?: readonly string[] }>()
const emit = defineEmits<{ select: [row: UsageGroup] }>()
const metric = ref<'tokens' | 'cost'>('tokens')
const expanded = ref(false)
const limit = 6
const rowId = (id: string) => props.agents ? canonicalUsageAgent(id) : id
const selected = computed(() => new Set(props.selectedIds?.map(rowId)))
const bars = computed(() => {
  const cost = metric.value === 'cost'
  const entries = props.rows.map(row => ({
    row,
    amount: cost ? row.costUsd : row.tokens,
    known: cost ? row.pricedTokens > 0 : !usageUnknown(row),
  })).sort((a, b) => b.amount - a.amount || Number(b.known) - Number(a.known))
  // Compare lengths against the largest entry, but always calculate shares across all rows.
  const max = entries[0]?.amount ?? 0
  const total = entries.reduce((sum, entry) => sum + entry.amount, 0)
  return (expanded.value ? entries : entries.slice(0, limit)).map(({ row, amount, known }) => {
    const percent = total && known ? amount / total * 100 : null
    const tokens = usageUnknown(row) ? '—' : row.tokens.toLocaleString(intlLocale())
    return {
      row,
      width: max && known ? amount / max * 100 : 0,
      display: cost ? usageMoney(row) : usageAmount(row),
      share: percent === null ? '—' : percent > 0 && percent < 0.1 ? '<0.1%' : percent.toFixed(1) + '%',
      detail: [row.label, tokens + ' Token', t('预估费用') + ' ' + usageMoney(row)].join(' · '),
    }
  })
})
</script>

<template>
  <section class="usage-card usage-distribution" :data-agents="agents || undefined" :aria-label="title">
    <div class="usage-card-heading">
      <h2>{{ title }}</h2>
      <BSegmentedControl
        v-model="metric"
        :label="t('{0}指标', { 0: title })"
        :options="[{ value: 'tokens', label: 'Token' }, { value: 'cost', label: t('费用') }]"
      />
    </div>
    <p v-if="!rows.length" class="usage-empty">{{ t('当前范围暂无用量') }}</p>
    <div v-else class="usage-distribution-rows">
      <div class="usage-distribution-header">
        <span>{{ agents ? t('工具') : t('模型') }}</span>
        <span>{{ metric === 'cost' ? t('预估费用') : 'Token' }}</span>
        <span>{{ t('占比') }}</span>
      </div>
      <BTooltip v-for="bar in bars" :key="bar.row.id" :text="bar.detail" :delay="300" :max-width="280">
        <BButton
          variant="ghost"
          class="usage-distribution-row"
          :aria-pressed="selected.has(rowId(bar.row.id))"
          @click="emit('select', bar.row)"
        >
          <span class="usage-distribution-bar" aria-hidden="true" :style="{ width: bar.width + '%' }" />
          <span class="usage-distribution-name">
            <AgentIcon v-if="agents" :agent="bar.row.id" />
            <UsageModelIcon v-else :model="bar.row.id" />
            <span>{{ bar.row.label }}</span>
          </span>
          <strong>{{ bar.display }}</strong>
          <span class="usage-distribution-share">{{ bar.share }}</span>
        </BButton>
      </BTooltip>
    </div>
    <BButton v-if="rows.length > limit" variant="ghost" size="sm" class="usage-show-more" :aria-expanded="expanded" @click="expanded = !expanded">
      {{ expanded ? t('收起') : t('查看全部（{0}）', { 0: rows.length }) }}
    </BButton>
  </section>
</template>

<style>
.usage-distribution { --distribution-color: var(--au-chart-7); }
.usage-distribution[data-agents] { --distribution-color: var(--au-chart-6); }
.usage-distribution .usage-card-heading { flex-wrap: wrap; }
.usage-distribution-rows { display: grid; gap: 6px; }
.usage-distribution-header,
.usage-distribution-row.au-button[data-variant='ghost'] {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto 52px;
  align-items: center;
  gap: 10px;
  padding-inline: 10px;
}
.usage-distribution-header {
  padding-bottom: 2px;
  color: var(--au-text-secondary);
  font-size: 12px;
  font-weight: 400;
}
.usage-distribution-header > :not(:first-child) { text-align: end; }
.usage-distribution-row.au-button[data-variant='ghost'] {
  position: relative;
  isolation: isolate;
  width: 100%;
  min-width: 0;
  min-height: 40px;
  padding-block: 8px;
  border: 0;
  border-radius: 8px;
  background: color-mix(in srgb, var(--au-text) 3%, var(--au-surface));
  color: var(--au-text);
  font-size: 13px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  text-align: start;
}
.usage-distribution-bar {
  position: absolute;
  inset-block: 0;
  inset-inline-start: 0;
  z-index: -1;
  border-radius: inherit;
  background: color-mix(in srgb, var(--distribution-color) 25%, transparent);
  transition: width var(--au-duration-data) var(--au-ease), background-color var(--au-duration);
}
.usage-distribution-row:hover .usage-distribution-bar,
.usage-distribution-row:focus-visible .usage-distribution-bar,
.usage-distribution-row[aria-pressed='true'] .usage-distribution-bar {
  background: color-mix(in srgb, var(--distribution-color) 36%, transparent);
}
.usage-distribution-row.au-button[data-variant='ghost'][aria-pressed='true'] {
  box-shadow: inset 0 0 0 1.5px var(--distribution-color);
}
.usage-distribution-name { display: flex; align-items: center; gap: 8px; min-width: 0; --au-icon-size: 17px; }
.usage-distribution-name > span:last-child { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.usage-distribution-row strong { font-weight: 600; }
.usage-distribution-share { font-size: 12px; color: color-mix(in srgb, var(--au-text) 55%, var(--au-text-secondary)); text-align: end; }
.usage-show-more { width: 100%; margin-top: 10px; }
@media (prefers-reduced-motion: reduce) {
  .usage-distribution-bar { transition: none; }
}
</style>
