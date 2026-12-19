<script setup lang="ts">
import { computed, ref } from 'vue'
import { BChart, BGroupBox, BScrollArea, BSegmentedControl, BStatCards } from '@buddy-ui/vue'
import type { ChartDatum, ChartSeries, StatItem } from '@buddy-ui/vue'
import type { Locale } from '../../i18n/content'

const props = defineProps<{
  lang: Locale
}>()

const zh = props.lang === 'zh'
const range = ref('30d')
const barMode = ref('tokens')
const hoveredDay = ref('')

const rangeOptions = [
  { value: '1d', label: zh ? '今天' : 'Today' },
  { value: '7d', label: zh ? '7 天' : '7d' },
  { value: '30d', label: zh ? '30 天' : '30d' },
  { value: '90d', label: zh ? '90 天' : '90d' },
]

const barModeOptions = [
  { value: 'tokens', label: 'Token' },
  { value: 'cost', label: zh ? '费用' : 'Cost' },
]

const STATS_BY_RANGE: Record<string, StatItem[]> = {
  '1d': [
    { id: 'cost', label: zh ? '预估费用' : 'Est. spend', value: 4.82, prefix: '$', change: '+6.1%', trend: 'up', tone: 'warning' },
    { id: 'tok', label: zh ? '已知 Token' : 'Total tokens', value: 3.86, suffix: 'M', change: '+8.2%', trend: 'up', tone: 'accent' },
    { id: 'in', label: zh ? '输入 Token' : 'Input tokens', value: 3.74, suffix: 'M', change: '58% hit', trend: 'neutral', tone: 'accent' },
    { id: 'out', label: zh ? '输出 Token' : 'Output tokens', value: 120, suffix: 'K', change: '48 req', trend: 'up', tone: 'success' },
  ],
  '7d': [
    { id: 'cost', label: zh ? '预估费用' : 'Est. spend', value: 21.4, prefix: '$', change: '+9.3%', trend: 'up', tone: 'warning' },
    { id: 'tok', label: zh ? '已知 Token' : 'Total tokens', value: 16.9, suffix: 'M', change: '+11.4%', trend: 'up', tone: 'accent' },
    { id: 'in', label: zh ? '输入 Token' : 'Input tokens', value: 16.5, suffix: 'M', change: '56% hit', trend: 'neutral', tone: 'accent' },
    { id: 'out', label: zh ? '输出 Token' : 'Output tokens', value: 380, suffix: 'K', change: '214 req', trend: 'up', tone: 'success' },
  ],
  '30d': [
    { id: 'cost', label: zh ? '预估费用' : 'Est. spend', value: 69.85, prefix: '$', change: '+10.4%', trend: 'up', tone: 'warning' },
    { id: 'tok', label: zh ? '已知 Token' : 'Total tokens', value: 54.75, suffix: 'M', change: '+10.6%', trend: 'up', tone: 'accent' },
    { id: 'in', label: zh ? '输入 Token' : 'Input tokens', value: 53.75, suffix: 'M', change: '55% hit', trend: 'neutral', tone: 'accent' },
    { id: 'out', label: zh ? '输出 Token' : 'Output tokens', value: 1.01, suffix: 'M', change: '666 req', trend: 'up', tone: 'success' },
  ],
  '90d': [
    { id: 'cost', label: zh ? '预估费用' : 'Est. spend', value: 194.2, prefix: '$', change: '+14.8%', trend: 'up', tone: 'warning' },
    { id: 'tok', label: zh ? '已知 Token' : 'Total tokens', value: 158.4, suffix: 'M', change: '+15.2%', trend: 'up', tone: 'accent' },
    { id: 'in', label: zh ? '输入 Token' : 'Input tokens', value: 155.1, suffix: 'M', change: '54% hit', trend: 'neutral', tone: 'accent' },
    { id: 'out', label: zh ? '输出 Token' : 'Output tokens', value: 3.3, suffix: 'M', change: '1.9k req', trend: 'up', tone: 'success' },
  ],
}

const stats = computed(() => STATS_BY_RANGE[range.value] ?? STATS_BY_RANGE['30d']!)

// Compact 44-week emerald calendar heatmap
const HEAT = Array.from({ length: 7 * 44 }, (_, i) => {
  const col = Math.floor(i / 7)
  const row = i % 7
  if (row === 6 && col % 4 === 1) return 0
  const wave = Math.sin(col * 0.34 + row * 0.6) + Math.cos(col * 0.14 - row * 0.25)
  if (wave < -0.45) return 0
  if (wave < 0.08) return 1
  if (wave < 0.62) return 2
  if (wave < 1.15) return 3
  return 4
})
const MONTHS = zh
  ? ['12月', '1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月']
  : ['Dec', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const DAYS = zh ? ['一', '二', '三', '四', '五', '六', '日'] : ['M', 'T', 'W', 'T', 'F', 'S', 'S']
const TOK_LVL = ['0.1M', '0.9M', '2.1M', '3.4M', '4.6M']
const COST_LVL = ['$0.12', '$0.86', '$1.95', '$3.10', '$4.40']

// Real Buddy UI BChart Data
const areaData: ChartDatum[] = [
  { id: '1', label: '11/19', values: { tokens: 2.6 } },
  { id: '2', label: '11/24', values: { tokens: 0.4 } },
  { id: '3', label: '11/29', values: { tokens: 2.7 } },
  { id: '4', label: '12/04', values: { tokens: 3.8 } },
  { id: '5', label: '12/09', values: { tokens: 4.5 } },
  { id: '6', label: '12/14', values: { tokens: 2.1 } },
  { id: '7', label: '12/18', values: { tokens: 3.9 } },
]
const areaSeries: ChartSeries[] = [
  { key: 'tokens', label: 'Token (M)', tone: 'accent', color: '#3b82f6' },
]

const barData = computed<ChartDatum[]>(() =>
  barMode.value === 'tokens'
    ? [
        { id: '1', label: '11/19', values: { input: 1.4, cache: 1.2 } },
        { id: '2', label: '11/24', values: { input: 0.8, cache: 0.7 } },
        { id: '3', label: '11/29', values: { input: 1.5, cache: 1.2 } },
        { id: '4', label: '12/04', values: { input: 2.0, cache: 1.7 } },
        { id: '5', label: '12/09', values: { input: 2.4, cache: 2.1 } },
        { id: '6', label: '12/14', values: { input: 1.7, cache: 1.5 } },
        { id: '7', label: '12/18', values: { input: 1.9, cache: 1.6 } },
      ]
    : [
        { id: '1', label: '11/19', values: { input: 2.1, cache: 1.4 } },
        { id: '2', label: '11/24', values: { input: 1.1, cache: 0.6 } },
        { id: '3', label: '11/29', values: { input: 2.8, cache: 1.6 } },
        { id: '4', label: '12/04', values: { input: 4.1, cache: 2.2 } },
        { id: '5', label: '12/09', values: { input: 5.2, cache: 2.8 } },
        { id: '6', label: '12/14', values: { input: 3.3, cache: 1.8 } },
        { id: '7', label: '12/18', values: { input: 3.9, cache: 2.1 } },
      ],
)

const barSeries = computed<ChartSeries[]>(() => [
  { key: 'input', label: zh ? 'Claude Code' : 'Claude Code', color: '#3b82f6' },
  { key: 'cache', label: zh ? 'Codex / Pi' : 'Codex / Pi', color: '#f59e0b' },
])
</script>

<template>
  <BScrollArea class="bvu-scroll" :label="zh ? '用量看板' : 'Usage dashboard'">
    <div class="bvu">
      <div class="bvu-top">
        <div class="bvu-tl">
          <h3>{{ zh ? '用量' : 'Usage' }}</h3>
          <BSegmentedControl v-model="range" :options="rangeOptions" :label="zh ? '时间范围' : 'Time range'" />
        </div>
        <span class="bvu-readout tabular">
          {{ hoveredDay || (zh ? '284 天有用量' : '284 active days') }}
        </span>
      </div>

      <!-- Real Buddy UI BStatCards -->
      <BStatCards :items="stats" :columns="4" :label="zh ? '核心用量指标' : 'Usage metrics'" />

      <!-- Real Buddy UI BGroupBox with Emerald Activity Heatmap -->
      <BGroupBox>
        <div class="bvu-hm">
          <div class="bvu-hm-head">
            <strong>{{ zh ? '活跃记录' : 'Activity' }}</strong>
            <span>{{ zh ? '近一年' : 'Past year' }}</span>
            <div class="bvu-legend">
              <span>{{ zh ? '少' : 'Less' }}</span>
              <i class="c0" /><i class="c1" /><i class="c2" /><i class="c3" /><i class="c4" />
              <span>{{ zh ? '多' : 'More' }}</span>
            </div>
          </div>
          <div class="bvu-months" aria-hidden="true">
            <span v-for="(m, idx) in MONTHS" :key="idx">{{ m }}</span>
          </div>
          <div class="bvu-hm-body">
            <div class="bvu-days" aria-hidden="true">
              <span v-for="(d, idx) in DAYS" :key="idx">{{ d }}</span>
            </div>
            <div class="bvu-grid">
              <button
                v-for="(lvl, idx) in HEAT"
                :key="idx"
                type="button"
                class="bvu-cell"
                :class="`c${lvl}`"
                :aria-label="`${TOK_LVL[lvl]} tokens`"
                @mouseenter="hoveredDay = `${zh ? '第' : 'Day'} ${idx + 1} · ${TOK_LVL[lvl]} · ${COST_LVL[lvl]}`"
                @focus="hoveredDay = `${zh ? '第' : 'Day'} ${idx + 1} · ${TOK_LVL[lvl]} · ${COST_LVL[lvl]}`"
                @mouseleave="hoveredDay = ''"
              />
            </div>
          </div>
        </div>
      </BGroupBox>

      <!-- TWO Real Interactive Buddy UI BChart Components -->
      <div class="bvu-charts">
        <BGroupBox>
          <div class="bvu-ch-head">
            <strong>{{ zh ? 'Token 用量' : 'Token Volume' }}</strong>
            <span class="bvu-unit">M tokens</span>
          </div>
          <BChart
            :label="zh ? 'Token 用量趋势' : 'Token volume trend'"
            :data="areaData"
            :series="areaSeries"
            kind="area"
            shape="smooth"
            :show-label="false"
            :height="146"
            legend="none"
            unit="M"
          />
        </BGroupBox>

        <BGroupBox>
          <div class="bvu-ch-head">
            <strong>{{ zh ? '每日趋势' : 'Daily Breakdown' }}</strong>
            <BSegmentedControl v-model="barMode" :options="barModeOptions" :label="zh ? '指标切换' : 'Metric'" class="bvu-mini-seg" />
          </div>
          <BChart
            :label="zh ? '每日用量分布' : 'Daily breakdown'"
            :data="barData"
            :series="barSeries"
            kind="bar"
            variant="stacked"
            :show-label="false"
            :height="146"
            legend="none"
            :unit="barMode === 'cost' ? '$' : 'M'"
          />
        </BGroupBox>
      </div>
    </div>
  </BScrollArea>
</template>

<style scoped>
.bvu-scroll { flex: 1; min-height: 0; background: var(--au-bg); }
.bvu { padding: 16px 22px; display: flex; flex-direction: column; gap: 11px; }

.bvu-top { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
.bvu-tl { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; }
.bvu-tl h3 { margin: 0; font-size: 20px; font-weight: 760; letter-spacing: -0.02em; color: var(--au-text); }
.bvu-readout { font-family: var(--au-font-mono); font-size: 11px; color: var(--au-text-secondary); }

.bvu-hm { display: grid; gap: 6px; }
.bvu-hm-head { display: flex; align-items: center; gap: 8px; font-size: 12px; color: var(--au-text); }
.bvu-hm-head span { font-size: 11px; color: var(--au-text-tertiary); }
.bvu-legend { margin-left: auto; display: inline-flex; align-items: center; gap: 3px; font-size: 10px; color: var(--au-text-tertiary); }
.bvu-legend i { width: 8px; height: 8px; border-radius: 2px; display: inline-block; }

.bvu-months { display: flex; justify-content: space-between; padding-left: 18px; font-size: 10px; color: var(--au-text-tertiary); }
.bvu-hm-body { display: grid; grid-template-columns: 14px minmax(0, 1fr); gap: 5px; align-items: center; }
.bvu-days { display: grid; grid-template-rows: repeat(7, 1fr); gap: 2.5px; font-size: 9px; line-height: 1; color: var(--au-text-tertiary); text-align: center; }

.bvu-grid {
  display: grid;
  grid-auto-flow: column;
  grid-template-rows: repeat(7, 10px);
  grid-template-columns: repeat(44, minmax(0, 1fr));
  gap: 2.5px;
}
.bvu-cell {
  width: 100%;
  height: 10px;
  padding: 0;
  border: 0;
  border-radius: 2.5px;
  cursor: pointer;
  transition: transform 100ms ease;
}
.bvu-cell:hover { transform: scale(1.3); outline: 1.5px solid var(--au-text); z-index: 2; }

.c0 { background: var(--au-surface-muted); }
.c1 { background: var(--kona-hm-1); }
.c2 { background: var(--kona-hm-2); }
.c3 { background: var(--kona-hm-3); }
.c4 { background: var(--kona-hm-4); }

.bvu-charts { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
.bvu-ch-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 6px; font-size: 12.5px; color: var(--au-text); }
.bvu-unit { font-family: var(--au-font-mono); font-size: 10.5px; color: var(--au-text-tertiary); }
.bvu-mini-seg { transform: scale(0.86); transform-origin: right center; }

@media (max-width: 820px) {
  .bvu-charts { grid-template-columns: minmax(0, 1fr); }
  .bvu-grid { grid-template-columns: repeat(22, minmax(0, 1fr)); }
}
</style>
