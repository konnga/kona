<script setup lang="ts">
import { t } from '../i18n'
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { BButton, BSegmentedControl, useBContext } from '@buddy-ui/vue'
import type { UsageGroup, UsageTotals } from '@kona/shared/usage-dashboard'
import { usageAmount, usageMoney } from '../usage-presentation'
import UsageProjectTooltip from './UsageProjectTooltip.vue'

const props = defineProps<{
  rows: UsageGroup[]
  projectModels: Record<string, UsageGroup[]>
  totals: UsageTotals
  selectedId?: string
}>()
const emit = defineEmits<{
  select: [projectId: string]
}>()

const PROJECT_COLORS = [
  'var(--au-chart-6)',
  'var(--au-chart-7)',
  'var(--au-chart-3)',
  'var(--au-chart-8)',
  'var(--au-chart-2)',
  'var(--au-chart-5)',
  'var(--au-chart-4)',
  'var(--au-chart-1)',
  'var(--au-chart-9)',
] as const

const SEGMENT_MIX = [100, 74, 52, 36] as const
const RADIUS = 66
const CIRCUMFERENCE = 2 * Math.PI * RADIUS
const DONUT_STROKE_WIDTH = 18
const DONUT_VISUAL_GAP = 6
const DONUT_CAP_INSET = DONUT_STROKE_WIDTH / 2 + DONUT_VISUAL_GAP / 2

const provider = useBContext()
const surfaceAttributes = computed(() => ({
  'data-layout': provider.layout.value,
  'data-theme': provider.theme.value,
  'data-material': provider.material.value,
}))

const metric = ref<'tokens' | 'cost'>('tokens')
const expanded = ref(false)
const hoveredId = ref('')
const hoveredModel = ref<{ project: string; source: string; model: UsageGroup; share: string; x: number; y: number } | null>(null)

const valueOf = (row: UsageTotals) => metric.value === 'cost' ? row.costUsd : row.tokens
const formatPrimary = (row: UsageTotals) => metric.value === 'cost' ? usageMoney(row) : usageAmount(row)

const sorted = computed(() =>
  props.rows
    .map((row, index) => {
      const base = PROJECT_COLORS[index % PROJECT_COLORS.length]!
      const cycle = Math.floor(index / PROJECT_COLORS.length)
      return {
        ...row,
        color: cycle ? `color-mix(in srgb, ${base} ${Math.max(45, 100 - cycle * 28)}%, var(--au-text))` : base,
      }
    })
    .sort((a, b) => valueOf(b) - valueOf(a) || b.tokens - a.tokens || a.label.localeCompare(b.label)),
)

const total = computed(() => sorted.value.reduce((sum, row) => sum + valueOf(row), 0))
const visible = computed(() => expanded.value ? sorted.value : sorted.value.slice(0, 6))

const maxValue = computed(() => sorted.value.reduce((best, row) => Math.max(best, valueOf(row)), 0))

const shareOf = (row: UsageGroup) => {
  if (!total.value || (metric.value === 'cost' && !row.pricedTokens)) return '—'
  return `${(valueOf(row) / total.value * 100).toFixed(1)}%`
}

const donutSegments = computed(() => {
  if (!total.value) return []
  const positive = sorted.value.filter(row => valueOf(row) > 0)
  let offset = 0
  return positive.map(row => {
    const length = (valueOf(row) / total.value) * CIRCUMFERENCE
    const full = positive.length === 1
    // Short slices use butt caps. A rounded cap is wider than a tiny slice and
    // causes neighbouring projects to share the same hit area.
    const round = !full && length > 2 * DONUT_CAP_INSET + 1
    const gap = full ? 0 : round ? 2 * DONUT_CAP_INSET : Math.min(DONUT_VISUAL_GAP, length * 0.25)
    const dash = full ? CIRCUMFERENCE : Math.max(0.5, length - gap)
    const start = full ? 0 : offset + gap / 2
    const seg = {
      row,
      full,
      round,
      dashArray: `${dash} ${CIRCUMFERENCE}`,
      dashOffset: -start,
    }
    offset += length
    return seg
  })
})

const activeRow = computed(() => hoveredId.value ? sorted.value.find(row => row.id === hoveredId.value) ?? null : null)

function modelSegments(row: UsageGroup & { color: string }) {
  const models = props.projectModels[row.id] ?? []
  const rowTotal = valueOf(row)
  if (!models.length || rowTotal <= 0) return []
  const positive = models.filter(m => valueOf(m) > 0)
  if (!positive.length) return []
  const sum = positive.reduce((acc, m) => acc + valueOf(m), 0)
  if (sum <= 0) return []
  return positive.map((model, index) => {
    const mix = SEGMENT_MIX[Math.min(index, SEGMENT_MIX.length - 1)]!
    return {
      model,
      width: `${(valueOf(model) / sum) * 100}%`,
      background: mix === 100 ? row.color : `color-mix(in srgb, ${row.color} ${mix}%, var(--au-surface))`,
    }
  })
}

function barWidth(row: UsageGroup): string {
  const v = valueOf(row)
  if (v <= 0 || maxValue.value <= 0) return '0%'
  return `${Math.min(100, (v / maxValue.value) * 100)}%`
}

const tooltipStyle = computed(() => hoveredModel.value
  ? { transform: `translate3d(${hoveredModel.value.x}px, ${hoveredModel.value.y}px, 0)` }
  : undefined)

function showModelTooltip(event: PointerEvent, row: UsageGroup, model: UsageGroup) {
  const target = event.currentTarget as HTMLElement
  const rect = target.getBoundingClientRect()
  const tooltip = document.querySelector<HTMLElement>('.usage-project-hover-card')
  const width = tooltip?.offsetWidth || Math.min(260, window.innerWidth - 24)
  const height = tooltip?.offsetHeight || (model.unpricedTokens ? 124 : 102)
  const below = rect.top < height + 20
  const x = Math.round(Math.max(12, Math.min(rect.left + rect.width / 2 - width / 2, window.innerWidth - width - 12)))
  const rawY = below ? rect.bottom + 8 : rect.top - height - 8
  const y = Math.round(Math.max(12, Math.min(rawY, window.innerHeight - height - 12)))
  hoveredModel.value = {
    project: row.label,
    source: model.source ?? '',
    model,
    share: row.tokens ? (model.tokens / row.tokens * 100).toFixed(1) + '%' : '—',
    x,
    y,
  }
}

function dismissTooltipOnScroll() {
  if (hoveredModel.value) hoveredModel.value = null
}
watch([() => props.rows, metric], () => {
  hoveredId.value = ''
  hoveredModel.value = null
})
onMounted(() => {
  window.addEventListener('scroll', dismissTooltipOnScroll, { capture: true, passive: true })
})
onUnmounted(() => {
  window.removeEventListener('scroll', dismissTooltipOnScroll, { capture: true })
})
</script>

<template>
  <section class="usage-card usage-projects" :aria-label="t('项目分布')">
    <div class="usage-card-heading">
      <h2>{{ t('项目分布') }}</h2>
      <div class="usage-project-actions">
        <BSegmentedControl
          v-if="rows.length"
          v-model="metric"
          :label="t('{0}指标', { 0: t('项目分布') })"
          :options="[{ value: 'tokens', label: 'Token' }, { value: 'cost', label: t('费用') }]"
        />
        <BButton
          v-if="rows.length > 6"
          size="sm"
          variant="ghost"
          :aria-expanded="expanded"
          @click="expanded = !expanded"
        >{{ expanded ? t('收起') : t('查看全部（{0}）', { 0: rows.length }) }}</BButton>
      </div>
    </div>

    <p v-if="!rows.length" class="usage-empty">{{ t('当前范围暂无项目用量') }}</p>

    <div v-else class="usage-project-chart">
      <div class="usage-project-donut-wrap">
        <svg viewBox="0 0 180 180" class="usage-project-donut" role="img" :aria-label="t('项目分布')">
          <circle
            class="usage-project-donut-track"
            cx="90"
            cy="90"
            :r="RADIUS"
            fill="none"
            :stroke-width="DONUT_STROKE_WIDTH"
          />
          <circle
            v-for="seg in donutSegments"
            :key="seg.row.id"
            class="usage-project-donut-slice"
            :data-active="hoveredId === seg.row.id || undefined"
            :data-selected="selectedId === seg.row.id || undefined"
            :data-dim="hoveredId && hoveredId !== seg.row.id || undefined"
            :aria-pressed="selectedId === seg.row.id"
            cx="90"
            cy="90"
            :r="RADIUS"
            fill="none"
            :stroke="seg.row.color"
            :stroke-width="DONUT_STROKE_WIDTH"
            :stroke-linecap="seg.round ? 'round' : 'butt'"
            :stroke-dasharray="seg.full ? undefined : seg.dashArray"
            :stroke-dashoffset="seg.full ? undefined : seg.dashOffset"
            transform="rotate(-90 90 90)"
            @pointerenter="hoveredId = seg.row.id"
            @pointerleave="hoveredId = ''"
            @click="emit('select', seg.row.id)"
          />
        </svg>
        <div class="usage-project-donut-center" aria-hidden="true">
          <template v-if="activeRow">
            <span class="usage-project-donut-label" :title="activeRow.label">{{ activeRow.label }}</span>
            <strong>{{ shareOf(activeRow) }}</strong>
            <small>{{ formatPrimary(activeRow) }}</small>
          </template>
          <template v-else>
            <span class="usage-project-donut-label">{{ metric === 'cost' ? t('预估费用') : t('总 Token') }}</span>
            <strong>{{ formatPrimary(totals) }}</strong>
          </template>
        </div>
      </div>

      <div class="usage-project-bars">
        <div class="usage-project-bars-head" aria-hidden="true">
          <span>{{ t('项目') }}</span>
          <span class="usage-project-bar-values">
            <span>Token</span>
            <span>{{ t('费用') }}</span>
            <span>{{ t('占比') }}</span>
          </span>
        </div>
        <div class="usage-project-bar-rows">
          <BButton
            v-for="row in visible"
            :key="row.id"
            variant="ghost"
            class="usage-project-bar-row"
            :data-active="hoveredId === row.id || undefined"
            :data-selected="selectedId === row.id || undefined"
            :data-dim="hoveredId && hoveredId !== row.id || undefined"
            :aria-pressed="selectedId === row.id"
            :aria-label="t('筛选项目 {0}', { 0: row.label })"
            @pointerenter="hoveredId = row.id"
            @pointerleave="hoveredId = ''; hoveredModel = null"
            @focus="hoveredId = row.id"
            @blur="hoveredId = ''; hoveredModel = null"
            @click="emit('select', row.id)"
          >
            <span class="usage-project-bar-name" :title="row.label" @pointerenter="hoveredModel = null">
              <i class="usage-project-dot" :style="{ background: row.color }" aria-hidden="true" />
              <span>{{ row.label }}</span>
            </span>
            <span class="usage-project-bar-track" role="group" :aria-label="row.label + t(' 模型构成')">
              <span class="usage-project-bar-fill" :data-empty="valueOf(row) <= 0 || undefined" :style="{ width: barWidth(row) }" @pointerleave="hoveredModel = null">
                <template v-if="modelSegments(row).length">
                  <i
                    v-for="seg in modelSegments(row)"
                    :key="seg.model.id"
                    role="img"
                    :aria-label="seg.model.label + '，' + usageAmount(seg.model) + ' Token，' + usageMoney(seg.model)"
                    :style="{ width: seg.width, background: seg.background }"
                    @pointerenter="showModelTooltip($event, row, seg.model)"
                  />
                </template>
                <i v-else-if="valueOf(row) > 0" :style="{ width: '100%', background: row.color }" />
              </span>
            </span>
            <span class="usage-project-bar-values" @pointerenter="hoveredModel = null">
              <span class="usage-project-value-tokens" :data-primary="metric === 'tokens' || undefined">{{ usageAmount(row) }}</span>
              <span class="usage-project-value-cost" :data-primary="metric === 'cost' || undefined">{{ usageMoney(row) }}</span>
              <span>{{ shareOf(row) }}</span>
            </span>
          </BButton>
        </div>
      </div>
    </div>

    <Teleport to="body">
      <UsageProjectTooltip
        v-if="hoveredModel"
        v-bind="surfaceAttributes"
        class="usage-project-hover-card"
        :style="tooltipStyle"
        :project="hoveredModel.project"
        :source="hoveredModel.source"
        :model="hoveredModel.model"
        :share="hoveredModel.share"
      />
    </Teleport>
  </section>
</template>

<style>
.usage-projects .usage-card-heading { flex-wrap: wrap; }
.usage-project-actions { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.usage-project-chart { display: grid; grid-template-columns: 164px minmax(0, 1fr); align-items: center; gap: 24px; }
.usage-project-donut-wrap { position: relative; width: 164px; height: 164px; margin-inline: auto; flex: none; }
.usage-project-donut { width: 100%; height: 100%; display: block; overflow: visible; }
.usage-project-donut-track { stroke: var(--au-chart-track, var(--au-surface-muted)); }
.usage-project-donut-slice { cursor: pointer; transition: opacity 150ms ease, stroke-width 150ms ease; }
.usage-project-donut-slice[data-dim] { opacity: 0.35; }
.usage-project-donut-center { position: absolute; inset: 34px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px; text-align: center; pointer-events: none; font-variant-numeric: tabular-nums; }
.usage-project-donut-label { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 11px; color: var(--au-text-secondary); }
.usage-project-donut-center strong { font-size: 18px; line-height: 1.15; font-weight: 650; letter-spacing: -.02em; color: var(--au-text); }
.usage-project-donut-center small { font-size: 11px; color: var(--au-text-secondary); }

.usage-project-bars { min-width: 0; }
.usage-project-bar-rows { display: flex; flex-direction: column; gap: 3px; margin-inline: -8px; }

.usage-project-bar-row.au-button {
  position: relative;
  z-index: 1;
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  min-height: 38px;
  height: auto;
  padding: 6px 8px;
  border-radius: 8px;
  display: grid;
  grid-template-columns: minmax(0, 168px) minmax(0, 1fr) auto;
  align-items: center;
  gap: 14px;
  text-align: left;
  font-size: 12px;
  font-weight: 400;
  color: var(--au-text);
  font-variant-numeric: tabular-nums;
  transition: opacity 150ms ease, background-color 150ms ease;
}
.usage-project-bar-row[data-dim] { opacity: 0.42; }
.usage-project-bar-row[data-active] { background: var(--au-surface-muted); }
.usage-project-bar-row[data-selected] { background: var(--au-selection-surface); }

.usage-project-bar-name { display: flex; align-items: center; gap: 7px; min-width: 0; }
.usage-project-dot { width: 8px; height: 8px; border-radius: 50%; flex: none; }
.usage-project-bar-name > span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 500; }

.usage-project-bar-track { display: flex; align-items: center; min-width: 0; height: 12px; background: transparent; }
.usage-project-bar-fill { display: flex; gap: 2px; height: 100%; min-width: 3px; border-radius: 999px; overflow: hidden; transition: width 220ms ease; }
.usage-project-bar-fill[data-empty] { min-width: 0; }
.usage-project-bar-fill i { display: block; height: 100%; min-width: 2px; }

.usage-project-bars-head { display: grid; grid-template-columns: minmax(0, 168px) minmax(0, 1fr) auto; gap: 14px; margin-inline: -8px; padding: 0 8px 4px; font-size: 11px; color: var(--au-text-secondary); }
.usage-project-bars-head .usage-project-bar-values span { color: var(--au-text-secondary); font-weight: 400; }
.usage-project-bars-head > .usage-project-bar-values { grid-column: 3; }
.usage-project-bar-values { display: grid; grid-template-columns: 64px 76px 44px; justify-items: end; align-items: baseline; column-gap: 10px; white-space: nowrap; font-weight: 500; }
.usage-project-bar-values span { text-align: right; color: var(--au-text-secondary); font-weight: 500; }
.usage-project-bar-values span:last-child { font-weight: 400; }
.usage-project-bar-values span[data-primary] { color: var(--au-text); font-weight: 650; }

@container (max-width: 760px) {
  .usage-project-chart { grid-template-columns: minmax(0, 1fr); gap: 14px; }
  .usage-project-donut-wrap { width: 144px; height: 144px; }
}

@container (max-width: 560px) {
  .usage-project-bar-row.au-button { grid-template-columns: minmax(0, 1fr) auto; row-gap: 5px; }
  .usage-project-bar-track { grid-column: 1 / -1; grid-row: 2; }
  .usage-project-bar-values { grid-column: 2; grid-row: 1; grid-template-columns: minmax(52px, auto) minmax(58px, auto) 40px; column-gap: 8px; }
  .usage-project-bars-head { grid-template-columns: minmax(0, 1fr) auto; }
  .usage-project-bars-head > .usage-project-bar-values { grid-column: 2; }
}
@media (max-width: 767px) {
  .usage-project-chart { grid-template-columns: minmax(0, 1fr); gap: 16px; }
  .usage-project-donut-wrap { width: 144px; height: 144px; }
  .usage-project-bar-row.au-button {
    grid-template-columns: minmax(0, 1fr) auto;
    row-gap: 6px;
    padding: 8px;
  }
  .usage-project-bar-track { grid-column: 1 / -1; grid-row: 2; }
  .usage-project-bar-values { grid-column: 2; grid-row: 1; grid-template-columns: minmax(52px, auto) minmax(58px, auto) 40px; column-gap: 8px; }
  .usage-project-bars-head { grid-template-columns: minmax(0, 1fr) auto; }
  .usage-project-bars-head > .usage-project-bar-values { grid-column: 2; }
}
</style>
