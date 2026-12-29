<script setup lang="ts">
import { t } from '../i18n'
import { computed, ref } from 'vue'
import { BButton, BSegmentedControl, useBContext } from '@buddy-ui/vue'
import { canonicalUsageAgent, type UsageGroup } from '@kona/shared/usage-dashboard'
import { usageAmount, usageColors, usageMoney } from '../usage-presentation'
import AgentIcon from './AgentIcon.vue'
import UsageModelIcon from './UsageModelIcon.vue'

const props = defineProps<{ title: string; category: string; rows: UsageGroup[]; agents?: boolean; selectedIds?: readonly string[] }>()
const emit = defineEmits<{ select: [row: UsageGroup] }>()
const isSelected = (id: string) => {
  if (!props.selectedIds?.length) return false
  if (props.agents) {
    const canonical = canonicalUsageAgent(id)
    return props.selectedIds.some(selected => canonicalUsageAgent(selected) === canonical)
  }
  return props.selectedIds.includes(id)
}
const metric = ref('tokens'), expanded = ref(false)
const provider = useBContext()
const surfaceAttributes = computed(() => ({ 'data-layout': provider.layout.value, 'data-theme': provider.theme.value, 'data-material': provider.material.value }))
const value = (row: UsageGroup) => metric.value === 'cost' ? row.costUsd : row.tokens
const colored = computed(() => props.rows.map((row, index) => ({ ...row, color: usageColors[index % usageColors.length]! })))
const sorted = computed(() => [...colored.value].sort((a, b) => value(b) - value(a)))
const total = computed(() => sorted.value.reduce((sum, row) => sum + value(row), 0))
const visible = computed(() => expanded.value ? sorted.value : sorted.value.slice(0, 6))
const share = (row: UsageGroup) => total.value && (metric.value !== 'cost' || row.pricedTokens) ? `${(value(row) / total.value * 100).toFixed(1)}%` : '—'
const hovered = ref<{ row: UsageGroup & { color: string }; x: number; y: number } | null>(null)
const tooltipStyle = computed(() => hovered.value ? { left: hovered.value.x + 'px', top: hovered.value.y + 'px' } : undefined)
function showTooltip(event: PointerEvent | FocusEvent, row: UsageGroup & { color: string }) {
  const target = event.currentTarget as HTMLElement, box = target.getBoundingClientRect()
  const popup = document.querySelector<HTMLElement>('.usage-distribution-hover-card')
  const width = popup?.offsetWidth || Math.min(240, window.innerWidth - 24), height = popup?.offsetHeight || 70
  const x0 = event instanceof PointerEvent ? event.clientX : box.left + box.width / 2
  const y0 = event instanceof PointerEvent ? event.clientY : box.top
  const x = Math.round(Math.max(width / 2 + 12, Math.min(x0, window.innerWidth - width / 2 - 12)))
  const y = Math.round(Math.max(12, Math.min(y0 + height + 20 > window.innerHeight ? y0 - height - 10 : y0 + 10, window.innerHeight - height - 12)))
  hovered.value = { row, x, y }
}
</script>
<template>
  <section class="usage-card usage-distribution" :aria-label="title">
    <div class="usage-card-heading"><h2>{{ title }}</h2><BSegmentedControl v-model="metric" :label="t('{0}指标', { 0: title })" :options="[{ value: 'tokens', label: 'Token' }, { value: 'cost', label: t('费用') }]" /></div>
    <div class="usage-composition" :aria-label="title + t(' 占比')">
      <i v-for="row in sorted" :key="row.id" :tabindex="value(row) > 0 ? 0 : -1" role="img" :aria-label="row.label + '，' + (metric === 'cost' ? usageMoney(row) : usageAmount(row)) + '，' + share(row)" :style="{ width: (total ? value(row) / total * 100 : 0) + '%', background: row.color }" @pointerenter="showTooltip($event, row)" @pointermove="showTooltip($event, row)" @pointerleave="hovered = null" @focus="showTooltip($event, row)" @blur="hovered = null" />
    </div>
    <p v-if="!rows.length" class="usage-empty">{{ t('当前范围暂无用量') }}</p>
    <div v-else class="usage-distribution-list" role="region" :aria-label="title">
      <div class="usage-distribution-header" aria-hidden="true">
        <span>{{ category }}</span>
        <span>{{ metric === 'cost' ? t('预估费用') : 'Token' }}</span>
        <span>{{ t('占比') }}</span>
      </div>
      <div class="usage-distribution-rows">
        <BButton
          v-for="row in visible"
          :key="row.id"
          variant="ghost"
          class="usage-distribution-row"
          :data-selected="isSelected(row.id) || undefined"
          :aria-pressed="isSelected(row.id)"
          :aria-label="row.label"
          @click="emit('select', row)"
        >
          <span class="usage-distribution-name">
            <AgentIcon v-if="agents" :agent="row.id" /><UsageModelIcon v-else :model="row.id" />
            <span>{{ row.label }}</span>
          </span>
          <span class="usage-distribution-value">{{ metric === 'cost' ? usageMoney(row) : usageAmount(row) }}</span>
          <span class="usage-distribution-share">{{ share(row) }}</span>
        </BButton>
      </div>
    </div>
    <BButton v-if="rows.length > 6" variant="ghost" size="sm" class="usage-show-more" :aria-expanded="expanded" @click="expanded = !expanded">{{ expanded ? t('收起') : t('查看全部（{0}）', { 0: rows.length }) }}</BButton>
    <Teleport to="body">
      <div v-if="hovered" class="usage-distribution-hover-card" v-bind="surfaceAttributes" :style="tooltipStyle" role="tooltip">
        <span class="usage-distribution-hover-mark" :style="{ background: hovered.row.color }" />
        <span class="usage-distribution-hover-label"><AgentIcon v-if="agents" :agent="hovered.row.id" /><UsageModelIcon v-else :model="hovered.row.id" />{{ hovered.row.label }}</span>
        <strong>{{ metric === 'cost' ? usageMoney(hovered.row) : usageAmount(hovered.row) }}</strong>
        <span class="usage-distribution-hover-share">{{ share(hovered.row) }}</span>
      </div>
    </Teleport>
  </section>
</template>
<style>
.usage-composition { display: flex; height: 9px; margin: 3px 0 18px; overflow: hidden; border-radius: 5px; background: var(--au-surface-muted); }
.usage-composition i { display: block; min-width: 0; height: 100%; border-right: 1px solid var(--au-surface); }
.usage-composition i { cursor: default; }
.usage-composition i:focus-visible { outline: 2px solid var(--au-focus); outline-offset: -2px; }
.usage-distribution-hover-card { position: fixed; z-index: 100; display: grid; grid-template-columns: auto minmax(0,1fr) auto auto; align-items: center; gap: 9px; width: max-content; max-width: calc(100vw - 24px); padding: 10px 11px; border: 1px solid var(--au-line); border-radius: 10px; background: var(--au-picker-surface, var(--au-surface)); color: var(--au-text); font-family: var(--au-font); box-shadow: var(--au-shadow); font-size: 12px; font-variant-numeric: tabular-nums; user-select: none; pointer-events: none; }
.usage-distribution-hover-mark { width: 8px; height: 8px; border-radius: 50%; }
.usage-distribution-hover-label { display: inline-flex; align-items: center; gap: 5px; min-width: 0; max-width: 170px; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.usage-distribution-hover-card > strong { font-weight: 550; }
.usage-distribution-hover-share { color: var(--au-text-secondary); }
.usage-distribution-list { display: flex; flex-direction: column; font-size: 12px; font-variant-numeric: tabular-nums; }
.usage-distribution-header { display: grid; grid-template-columns: minmax(0, 1fr) 86px 60px; align-items: center; gap: 12px; padding: 0 0 10px; color: var(--au-text-secondary); font-size: 12px; }
.usage-distribution-header > :nth-child(n+2) { text-align: right; }
.usage-distribution-rows { display: flex; flex-direction: column; gap: 2px; margin-inline: -10px; }
.usage-distribution-row.au-button { box-sizing: border-box; width: 100%; display: grid; grid-template-columns: minmax(0, 1fr) 86px 60px; align-items: center; gap: 12px; min-height: 42px; padding: 8px 10px; border-radius: 8px; justify-content: stretch; text-align: left; font-size: inherit; font-weight: 400; color: var(--au-text); }
.usage-distribution-row.au-button[data-selected] { background: var(--au-selection-surface); font-weight: 550; }
.usage-distribution-row.au-button[data-selected] .usage-distribution-name > span:last-child { color: var(--au-accent); }
.usage-distribution-name { display: flex; align-items: center; gap: 8px; min-width: 0; --au-icon-size: 16px; }
.usage-distribution-name > span:last-child { min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.usage-distribution-value { text-align: right; color: var(--au-text-secondary); white-space: nowrap; }
.usage-distribution-share { text-align: right; white-space: nowrap; }
.usage-show-more { width: 100%; margin-top: 10px; }
</style>
