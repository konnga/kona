<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { BChart, BScrollArea, BSegmentedControl } from '@buddy-ui/vue'
import type { ChartDatum, ChartSeries } from '@buddy-ui/vue'
import { Check, ChevronDown, FolderOpen, List, RefreshCw, Settings, Sparkles } from '@lucide/vue'
import type { Locale } from '../../i18n/content'
import type { BrandKey } from '../../data/brands'
import BrandSvg from './BrandSvg.vue'

const props = defineProps<{
  lang: Locale
  demoStep?: number
}>()

const mode = ref('stats')
const range = ref('30d')
const tokenMode = ref('all')
const barMode = ref('tokens')
const distMetric = ref('tokens')

const modeOptions = [
  { value: 'stats', label: 'Usage' },
  { value: 'bench', label: 'Benchmarks' },
]

const rangeOptions = [
  { value: '1d', label: 'Today' },
  { value: '7d', label: '7d' },
  { value: '30d', label: '30d' },
  { value: '90d', label: '90d' },
]

const tokenModeOptions = [
  { value: 'all', label: 'All' },
  { value: 'split', label: 'Split' },
]

const barModeOptions = [
  { value: 'tokens', label: 'Token' },
  { value: 'cost', label: 'Cost' },
]

interface KpiCard {
  id: string
  label: string
  value: string
  sub: string
  change: string
  color: string
  path: string
}

const KPI_BY_RANGE: Record<string, KpiCard[]> = {
  '7d': [
    { id: 'cost', label: 'Est. spend', value: '$21.40', sub: 'CNY 143.38', change: '+9.3%', color: '#f59e0b', path: 'M2,23 L12,18 L20,21 L30,13 L40,16 L50,8 L62,12 L74,7' },
    { id: 'tok', label: 'Total tokens', value: '16.90M', sub: '214 requests', change: '+11.4%', color: '#3b82f6', path: 'M2,24 L12,20 L20,22 L30,12 L40,14 L50,7 L62,11 L74,6' },
    { id: 'in', label: 'Input tokens', value: '16.52M', sub: 'Cache hit 56.4%', change: '+11.2%', color: '#3b82f6', path: 'M2,24 L12,19 L20,21 L30,12 L40,15 L50,8 L62,12 L74,7' },
    { id: 'out', label: 'Output tokens', value: '380K', sub: '', change: '+8.8%', color: '#10b981', path: 'M2,25 L12,22 L20,19 L30,16 L40,14 L50,10 L62,12 L74,8' },
  ],
  '30d': [
    { id: 'cost', label: 'Est. spend', value: '$69.85', sub: 'CNY 468.14', change: '+10.4%', color: '#f59e0b', path: 'M2,22 L11,16 L18,24 L27,13 L35,9 L44,17 L53,10 L62,14 L74,8' },
    { id: 'tok', label: 'Total tokens', value: '54.75M', sub: '666 requests', change: '+10.6%', color: '#3b82f6', path: 'M2,23 L11,17 L18,24 L27,12 L35,8 L44,18 L53,9 L62,13 L74,7' },
    { id: 'in', label: 'Input tokens', value: '53.75M', sub: 'Cache hit 55.0%', change: '+10.6%', color: '#3b82f6', path: 'M2,23 L11,17 L18,24 L27,12 L35,8 L44,18 L53,9 L62,13 L74,8' },
    { id: 'out', label: 'Output tokens', value: '1.01M', sub: '', change: '+10.6%', color: '#10b981', path: 'M2,23 L11,18 L18,21 L27,14 L35,10 L44,16 L53,11 L62,14 L74,9' },
  ],
  '90d': [
    { id: 'cost', label: 'Est. spend', value: '$194.20', sub: 'CNY 1,301.14', change: '+14.8%', color: '#f59e0b', path: 'M2,24 L12,20 L22,16 L32,14 L44,10 L56,12 L66,8 L74,6' },
    { id: 'tok', label: 'Total tokens', value: '158.4M', sub: '1,920 requests', change: '+15.2%', color: '#3b82f6', path: 'M2,24 L12,21 L22,17 L32,14 L44,9 L56,11 L66,7 L74,5' },
    { id: 'in', label: 'Input tokens', value: '155.1M', sub: 'Cache hit 54.3%', change: '+15.0%', color: '#3b82f6', path: 'M2,23 L12,20 L22,17 L32,14 L44,10 L56,12 L66,8 L74,6' },
    { id: 'out', label: 'Output tokens', value: '3.30M', sub: '', change: '+13.4%', color: '#10b981', path: 'M2,24 L12,21 L22,18 L32,15 L44,12 L56,10 L66,8 L74,7' },
  ],
}

const kpis = computed(() => KPI_BY_RANGE[range.value] ?? KPI_BY_RANGE['30d']!)

const SAVINGS = [
  { label: 'Silent delivery', value: '~6.4M Token', meta: '128 runs · $8.42' },
  { label: 'Batched parallel handoff', value: '~4.1M Token', meta: '64 runs · $5.35' },
  { label: 'Compact context injection', value: '~2.6M Token', meta: '92 runs · $3.28' },
  { label: 'Tiered model routing', value: '~1.1M Token', meta: '41 runs · $1.55' },
]

// Full 52-week emerald calendar heatmap matching usage-light.webp
const HEAT = Array.from({ length: 7 * 52 }, (_, i) => {
  const col = Math.floor(i / 7)
  const row = i % 7
  if (row === 6 && col % 5 === 2) return 0
  const wave = Math.sin(col * 0.31 + row * 0.54) + Math.cos(col * 0.13 - row * 0.22)
  if (wave < -0.5) return 0
  if (wave < 0.05) return 1
  if (wave < 0.58) return 2
  if (wave < 1.1) return 3
  return 4
})

const MONTHS = ['Dec', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const DAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S']

// Dense 18-day series matching real Kona usage-light.webp curve & stacked bars
const RAW_DAYS = [
  { d: '11/19', tot: 2.7, inp: 1.2, cache: 1.4, out: 0.1, cost: 3.4 },
  { d: '11/21', tot: 0.2, inp: 0.1, cache: 0.1, out: 0.02, cost: 0.4 },
  { d: '11/23', tot: 0.1, inp: 0.05, cache: 0.04, out: 0.01, cost: 0.2 },
  { d: '11/25', tot: 0.9, inp: 0.4, cache: 0.45, out: 0.05, cost: 1.3 },
  { d: '11/27', tot: 0.4, inp: 0.18, cache: 0.2, out: 0.02, cost: 0.6 },
  { d: '11/29', tot: 2.7, inp: 1.2, cache: 1.4, out: 0.1, cost: 3.5 },
  { d: '12/01', tot: 2.5, inp: 1.1, cache: 1.3, out: 0.1, cost: 3.2 },
  { d: '12/02', tot: 2.2, inp: 0.95, cache: 1.15, out: 0.1, cost: 2.8 },
  { d: '12/03', tot: 1.9, inp: 0.85, cache: 0.95, out: 0.1, cost: 2.4 },
  { d: '12/05', tot: 3.9, inp: 1.7, cache: 2.0, out: 0.2, cost: 4.9 },
  { d: '12/06', tot: 3.5, inp: 1.5, cache: 1.8, out: 0.2, cost: 4.4 },
  { d: '12/08', tot: 3.1, inp: 1.35, cache: 1.6, out: 0.15, cost: 3.9 },
  { d: '12/09', tot: 2.7, inp: 1.2, cache: 1.38, out: 0.12, cost: 3.4 },
  { d: '12/11', tot: 4.6, inp: 2.05, cache: 2.35, out: 0.2, cost: 5.8 },
  { d: '12/13', tot: 3.7, inp: 1.6, cache: 1.9, out: 0.2, cost: 4.6 },
  { d: '12/15', tot: 2.5, inp: 1.1, cache: 1.3, out: 0.1, cost: 3.1 },
  { d: '12/17', tot: 4.1, inp: 1.8, cache: 2.1, out: 0.2, cost: 5.2 },
  { d: '12/18', tot: 2.9, inp: 1.25, cache: 1.52, out: 0.13, cost: 3.7 },
]

const areaData = computed<ChartDatum[]>(() =>
  tokenMode.value === 'all'
    ? RAW_DAYS.map((r, i) => ({ id: String(i), label: r.d, values: { total: r.tot } }))
    : RAW_DAYS.map((r, i) => ({ id: String(i), label: r.d, values: { input: r.inp, cache: r.cache, output: r.out } })),
)

const areaSeries = computed<ChartSeries[]>(() =>
  tokenMode.value === 'all'
    ? [{ key: 'total', label: 'Total (M)', color: '#3b82f6' }]
    : [
        { key: 'input', label: 'Input', color: '#3b82f6' },
        { key: 'cache', label: 'Cache read', color: '#f59e0b' },
        { key: 'output', label: 'Output', color: '#10b981' },
      ],
)

const barData = computed<ChartDatum[]>(() =>
  barMode.value === 'tokens'
    ? RAW_DAYS.map((r, i) => ({ id: String(i), label: r.d, values: { input: r.inp, cache: r.cache, output: r.out } }))
    : RAW_DAYS.map((r, i) => ({ id: String(i), label: r.d, values: { cost: r.cost } })),
)

const barSeries = computed<ChartSeries[]>(() =>
  barMode.value === 'tokens'
    ? [
        { key: 'input', label: 'Input', color: '#3b82f6' },
        { key: 'cache', label: 'Cache', color: '#f59e0b' },
        { key: 'output', label: 'Output', color: '#10b981' },
      ]
    : [{ key: 'cost', label: 'Est. spend ($)', color: '#f59e0b' }],
)

function formatTokenAxis(v: number): string {
  if (v === 0) return '0'
  return `${Number(v.toFixed(1))}M`
}

function formatCostAxis(v: number): string {
  if (v === 0) return '$0'
  return `$${Number(v.toFixed(1))}`
}

const PROJECTS = [
  {
    name: 'kona',
    share: '62.4%',
    meta: '34.16M Token · $43.58',
    segs: [
      { w: 58, color: '#3b82f6' },
      { w: 26, color: '#f59e0b' },
      { w: 16, color: '#10b981' },
    ],
  },
  {
    name: 'buddy-ui',
    share: '24.1%',
    meta: '13.19M Token · $16.84',
    segs: [
      { w: 66, color: '#3b82f6' },
      { w: 22, color: '#8b5cf6' },
      { w: 12, color: '#f59e0b' },
    ],
  },
  {
    name: 'kona-website',
    share: '13.5%',
    meta: '7.40M Token · $9.43',
    segs: [
      { w: 52, color: '#10b981' },
      { w: 34, color: '#3b82f6' },
      { w: 14, color: '#f59e0b' },
    ],
  },
]

const AGENT_DIST: { brand: BrandKey; name: string; tokens: string; cost: string; pct: number; color: string }[] = [
  { brand: 'claude', name: 'Claude Code', tokens: '31.42M', cost: '$41.20', pct: 57.4, color: '#3b82f6' },
  { brand: 'codex', name: 'Codex', tokens: '13.15M', cost: '$16.40', pct: 24.0, color: '#f59e0b' },
  { brand: 'pi', name: 'Pi', tokens: '6.02M', cost: '$7.35', pct: 11.0, color: '#10b981' },
  { brand: 'deepseek', name: 'DeepSeek Harness', tokens: '4.16M', cost: '$4.90', pct: 7.6, color: '#8b5cf6' },
]

const MODEL_DIST: { brand: BrandKey; name: string; tokens: string; cost: string; pct: number; color: string }[] = [
  { brand: 'claude', name: 'claude-sonnet-4-5', tokens: '24.80M', cost: '$29.10', pct: 45.3, color: '#3b82f6' },
  { brand: 'codex', name: 'gpt-5.4-codex', tokens: '13.15M', cost: '$16.40', pct: 24.0, color: '#f59e0b' },
  { brand: 'claude', name: 'claude-opus-4-5', tokens: '10.64M', cost: '$18.45', pct: 19.4, color: '#10b981' },
  { brand: 'deepseek', name: 'deepseek-reasoner', tokens: '6.16M', cost: '$5.90', pct: 11.3, color: '#8b5cf6' },
]

// Auto-play pan offset to showcase lower distribution panels smoothly on step 2
const panY = ref(0)

watch(
  () => props.demoStep ?? 0,
  (step) => {
    if (step === 0) {
      range.value = '30d'
      tokenMode.value = 'all'
      barMode.value = 'tokens'
      distMetric.value = 'tokens'
      panY.value = 0
    } else if (step === 1) {
      range.value = '30d'
      tokenMode.value = 'split'
      barMode.value = 'cost'
      distMetric.value = 'tokens'
      panY.value = 110
    } else {
      range.value = '90d'
      tokenMode.value = 'split'
      barMode.value = 'tokens'
      distMetric.value = 'cost'
      panY.value = 340
    }
  },
  { immediate: true },
)
</script>

<template>
  <section class="bvu-root">
    <!-- Top bar matching real UsageDashboard.vue 1:1 -->
    <header class="bvu-top">
      <div class="bvu-tl">
        <h3>Usage</h3>
        <BSegmentedControl v-model="mode" :options="modeOptions" label="View mode" class="bvu-accent-seg" />
      </div>
      <div class="bvu-tr">
        <span class="bvu-updated tabular">Updated 18:17</span>
        <span class="bvu-icon-btn"><List :size="14" /></span>
        <span class="bvu-icon-btn"><Settings :size="14" /></span>
        <span class="bvu-icon-btn"><Check :size="14" /></span>
        <span class="bvu-ref-btn"><RefreshCw :size="13" /> Refresh</span>
      </div>
    </header>

    <!-- Second filter strip -->
    <div class="bvu-sub">
      <BSegmentedControl v-model="range" :options="rangeOptions" label="Time range" class="bvu-accent-seg" />
      <div class="bvu-sub-r">
        <span class="bvu-fdrop">Local usage <ChevronDown :size="12" /></span>
        <span class="bvu-fdrop">All agents <ChevronDown :size="12" /></span>
        <span class="bvu-fdrop">All projects <ChevronDown :size="12" /></span>
      </div>
    </div>

    <!-- Scrollable body with gentle auto-play pan to reveal full real-app content -->
    <BScrollArea class="bvu-scroll" label="Usage dashboard">
      <div
        class="bvu-content"
        :style="{ transform: `translate3d(0, -${panY}px, 0)` }"
      >
        <!-- 1. 4 Sparkline Metric Cards -->
        <div class="bvu-kpis">
          <article v-for="k in kpis" :key="k.id" class="bvu-card bvu-kpi">
            <div class="bvu-kpi-top">
              <span class="bvu-klbl">{{ k.label }}</span>
              <span class="bvu-kchg tabular">{{ k.change }}</span>
            </div>
            <div class="bvu-kpi-mid">
              <div>
                <strong class="tabular">{{ k.value }}</strong>
                <small class="tabular">{{ k.sub || '\u00A0' }}</small>
              </div>
              <svg class="bvu-spark" viewBox="0 0 76 28" aria-hidden="true">
                <path :d="k.path" fill="none" :stroke="k.color" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
              </svg>
            </div>
          </article>
        </div>

        <!-- 2. Kona Collaboration Token Savings Card (real UsageDashboard.vue section) -->
        <section class="bvu-card bvu-savings">
          <div class="bvu-card-head">
            <h4 class="bvu-sav-title"><Sparkles :size="14" /> Saved by Kona orchestration</h4>
            <div class="bvu-sav-totals tabular">
              <strong>~14.2M Token</strong>
              <span class="bvu-sav-cost">$18.60</span>
            </div>
          </div>
          <div class="bvu-sav-grid">
            <div v-for="s in SAVINGS" :key="s.label" class="bvu-sav-item">
              <span>{{ s.label }}</span>
              <strong class="tabular">{{ s.value }}</strong>
              <small class="tabular">{{ s.meta }}</small>
            </div>
          </div>
        </section>

        <!-- 3. Annual Activity Heatmap (52 weeks) -->
        <section class="bvu-card bvu-hm">
          <div class="bvu-hm-head">
            <strong>Activity</strong>
            <span>Past year</span>
            <span class="bvu-hm-stat tabular">284 active days</span>
          </div>
          <div class="bvu-months" aria-hidden="true">
            <span v-for="(m, idx) in MONTHS" :key="idx">{{ m }}</span>
          </div>
          <div class="bvu-hm-body">
            <div class="bvu-days" aria-hidden="true">
              <span v-for="(d, idx) in DAYS" :key="idx">{{ d }}</span>
            </div>
            <div class="bvu-grid">
              <span v-for="(lvl, idx) in HEAT" :key="idx" class="bvu-cell" :class="`c${lvl}`" />
            </div>
          </div>
          <div class="bvu-legend">
            <span>Less</span>
            <i class="c0" /><i class="c1" /><i class="c2" /><i class="c3" /><i class="c4" />
            <span>More</span>
          </div>
        </section>

        <!-- 4. Dual Trend Charts (dense 18-day series matching usage-light.webp) -->
        <section class="bvu-charts">
          <div class="bvu-card">
            <div class="bvu-card-head">
              <h4>Token Volume</h4>
              <BSegmentedControl v-model="tokenMode" :options="tokenModeOptions" label="Token view" class="bvu-accent-seg bvu-mini-seg" />
            </div>
            <BChart
              label="Token volume trend"
              :data="areaData"
              :series="areaSeries"
              kind="area"
              shape="smooth"
              :show-label="false"
              :height="176"
              legend="none"
              :format-value="formatTokenAxis"
            />
          </div>

          <div class="bvu-card">
            <div class="bvu-card-head">
              <h4>Daily Trend</h4>
              <BSegmentedControl v-model="barMode" :options="barModeOptions" label="Metric" class="bvu-accent-seg bvu-mini-seg" />
            </div>
            <BChart
              :key="barMode"
              label="Daily breakdown"
              :data="barData"
              :series="barSeries"
              kind="bar"
              :variant="barMode === 'tokens' ? 'stacked' : 'default'"
              :show-label="false"
              :height="176"
              legend="none"
              :format-value="barMode === 'cost' ? formatCostAxis : formatTokenAxis"
            />
          </div>
        </section>

        <!-- 5. Project Distribution (real UsageDashboard.vue section) -->
        <section class="bvu-card bvu-projects">
          <div class="bvu-card-head">
            <h4>Projects</h4>
            <span class="bvu-link">Details</span>
          </div>
          <div class="bvu-proj-grid">
            <div v-for="p in PROJECTS" :key="p.name" class="bvu-proj">
              <FolderOpen :size="24" class="bvu-folder" />
              <div class="bvu-proj-info">
                <div class="bvu-proj-title">
                  <strong>{{ p.name }}</strong>
                  <span class="tabular">{{ p.share }}</span>
                </div>
                <span class="bvu-proj-meta tabular">{{ p.meta }}</span>
                <span class="bvu-proj-track">
                  <i v-for="(s, idx) in p.segs" :key="idx" :style="{ width: s.w + '%', background: s.color }" />
                </span>
              </div>
            </div>
          </div>
        </section>

        <!-- 6. Tool & Model Distributions (real UsageDistribution.vue section) -->
        <section class="bvu-dists">
          <div class="bvu-card">
            <div class="bvu-card-head">
              <h4>Agents</h4>
              <span class="bvu-dist-tag">{{ distMetric === 'cost' ? 'Cost' : 'Token' }}</span>
            </div>
            <div class="bvu-comp-bar">
              <i v-for="r in AGENT_DIST" :key="r.name" :style="{ width: r.pct + '%', background: r.color }" />
            </div>
            <div class="bvu-dist-hd">
              <span>Agent</span>
              <span>{{ distMetric === 'cost' ? 'Spend' : 'Token' }}</span>
              <span>Share</span>
            </div>
            <div v-for="r in AGENT_DIST" :key="r.name" class="bvu-dist-row tabular">
              <span class="bvu-dist-name"><BrandSvg :brand="r.brand" :size="14" /> {{ r.name }}</span>
              <span class="bvu-dist-val">{{ distMetric === 'cost' ? r.cost : r.tokens }}</span>
              <span class="bvu-dist-share">{{ r.pct.toFixed(1) }}%</span>
            </div>
          </div>

          <div class="bvu-card">
            <div class="bvu-card-head">
              <h4>Models</h4>
              <span class="bvu-dist-tag">{{ distMetric === 'cost' ? 'Cost' : 'Token' }}</span>
            </div>
            <div class="bvu-comp-bar">
              <i v-for="r in MODEL_DIST" :key="r.name" :style="{ width: r.pct + '%', background: r.color }" />
            </div>
            <div class="bvu-dist-hd">
              <span>Model</span>
              <span>{{ distMetric === 'cost' ? 'Spend' : 'Token' }}</span>
              <span>Share</span>
            </div>
            <div v-for="r in MODEL_DIST" :key="r.name" class="bvu-dist-row tabular">
              <span class="bvu-dist-name"><BrandSvg :brand="r.brand" :size="14" /> {{ r.name }}</span>
              <span class="bvu-dist-val">{{ distMetric === 'cost' ? r.cost : r.tokens }}</span>
              <span class="bvu-dist-share">{{ r.pct.toFixed(1) }}%</span>
            </div>
          </div>
        </section>
      </div>
    </BScrollArea>
  </section>
</template>

<style scoped>
.bvu-root {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  padding: 20px 28px 0;
  gap: 12px;
  background: var(--au-bg);
}

.bvu-top,
.bvu-sub,
.bvu-content {
  width: 100%;
  max-width: 920px;
  margin-inline: auto;
}

.bvu-top,
.bvu-sub {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}

.bvu-tl,
.bvu-tr,
.bvu-sub-r {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.bvu-tl h3 {
  margin: 0;
  font-size: 22px;
  font-weight: 600;
  letter-spacing: -0.02em;
  color: var(--au-text);
}

.bvu-updated { font-size: 12px; color: var(--au-text-secondary); }
.bvu-icon-btn {
  width: 28px;
  height: 28px;
  border-radius: 7px;
  display: inline-grid;
  place-items: center;
  color: var(--au-text-secondary);
}
.bvu-ref-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 28px;
  padding: 0 9px;
  border-radius: 7px;
  font-size: 12px;
  color: var(--au-text);
}

.bvu-fdrop {
  height: 30px;
  padding: 0 10px;
  border-radius: 8px;
  border: 1px solid var(--au-line);
  background: var(--au-surface);
  font-size: 12px;
  color: var(--au-text);
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

/* Signature real Kona orange accent active segment pill */
.bvu-root .bvu-accent-seg :deep(.au-segment-indicator),
.bvu-root .bvu-accent-seg:not([data-sliding]) :deep(.au-segment[data-state='checked']) {
  background: var(--au-accent) !important;
  color: var(--au-on-accent, #ffffff) !important;
  box-shadow: none !important;
}
.bvu-root .bvu-accent-seg :deep(.au-segment[data-state='checked']) {
  color: var(--au-on-accent, #ffffff) !important;
  font-weight: 560;
}

.bvu-scroll { flex: 1; min-height: 0; }
.bvu-content {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding-bottom: 24px;
  transition: transform 900ms cubic-bezier(0.22, 1, 0.36, 1);
  will-change: transform;
}

.bvu-card {
  border: 1px solid var(--au-line);
  border-radius: 14px;
  padding: 15px 16px;
  background: var(--au-surface);
}

.bvu-card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 10px;
}
.bvu-card-head h4 {
  margin: 0;
  font-size: 13.5px;
  font-weight: 600;
  color: var(--au-text);
}

/* 1. KPI cards */
.bvu-kpis {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 10px;
}
.bvu-kpi {
  padding: 12px 14px;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 10px;
}
.bvu-kpi-top { display: flex; align-items: center; justify-content: space-between; gap: 6px; font-size: 12px; }
.bvu-klbl { color: var(--au-text-secondary); font-weight: 500; }
.bvu-kchg { color: var(--au-text-secondary); font-size: 11.5px; }
.bvu-kpi-mid { display: flex; align-items: flex-end; justify-content: space-between; gap: 8px; }
.bvu-kpi-mid strong { display: block; font-size: 24px; font-weight: 650; letter-spacing: -0.03em; color: var(--au-text); line-height: 1.08; }
.bvu-kpi-mid small { display: block; margin-top: 5px; font-size: 11.5px; color: var(--au-text-secondary); }
.bvu-spark { width: 58px; height: 26px; flex: none; }

/* 2. Collaboration Savings */
.bvu-savings {
  border-color: color-mix(in srgb, #10b981 26%, var(--au-line));
  padding: 13px 16px;
}
.bvu-sav-title { display: inline-flex; align-items: center; gap: 6px; }
.bvu-sav-title svg { color: #10b981; }
.bvu-sav-totals { display: inline-flex; align-items: baseline; gap: 8px; }
.bvu-sav-totals strong { font-size: 15px; font-weight: 650; color: var(--au-text); }
.bvu-sav-cost { font-size: 13px; font-weight: 600; color: #10b981; }
.bvu-sav-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
.bvu-sav-item {
  display: grid;
  gap: 2px;
  padding: 8px 10px;
  border-radius: 9px;
  border: 1px solid var(--au-line);
  background: var(--au-bg);
}
.bvu-sav-item span { font-size: 11.5px; color: var(--au-text-secondary); }
.bvu-sav-item strong { font-size: 13.5px; font-weight: 600; color: var(--au-text); }
.bvu-sav-item small { font-size: 11px; color: var(--au-text-tertiary); }

/* 3. Heatmap */
.bvu-hm { display: grid; gap: 6px; }
.bvu-hm-head { display: flex; align-items: center; gap: 8px; font-size: 13px; color: var(--au-text); }
.bvu-hm-head span { font-size: 11.5px; color: var(--au-text-secondary); }
.bvu-hm-stat { margin-left: auto; font-size: 11.5px; }
.bvu-months { display: flex; justify-content: space-between; padding-left: 18px; font-size: 10.5px; color: var(--au-text-tertiary); }
.bvu-hm-body { display: grid; grid-template-columns: 14px minmax(0, 1fr); gap: 5px; align-items: center; }
.bvu-days { display: grid; grid-template-rows: repeat(7, 1fr); gap: 2.5px; font-size: 9.5px; line-height: 1; color: var(--au-text-tertiary); text-align: center; }
.bvu-grid {
  display: grid;
  grid-auto-flow: column;
  grid-template-rows: repeat(7, 10px);
  grid-template-columns: repeat(52, minmax(0, 1fr));
  gap: 2.5px;
}
.bvu-cell { width: 100%; height: 10px; border-radius: 2.5px; display: block; }
.bvu-legend { display: flex; align-items: center; justify-content: flex-end; gap: 3px; font-size: 10.5px; color: var(--au-text-tertiary); }
.bvu-legend i { width: 8px; height: 8px; border-radius: 2px; display: inline-block; }

.c0 { background: var(--au-surface-muted); }
.c1 { background: var(--kona-hm-1); }
.c2 { background: var(--kona-hm-2); }
.c3 { background: var(--kona-hm-3); }
.c4 { background: var(--kona-hm-4); }

/* 4. Charts */
.bvu-charts,
.bvu-dists {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}
.bvu-mini-seg { transform: scale(0.88); transform-origin: right center; }

/* 5. Projects */
.bvu-link { font-size: 12px; color: var(--au-text-secondary); }
.bvu-proj-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 9px; }
.bvu-proj {
  display: flex;
  align-items: center;
  gap: 11px;
  padding: 11px 12px;
  border-radius: 10px;
  background: var(--au-surface-muted);
}
.bvu-folder { color: var(--au-accent); flex: none; }
.bvu-proj-info { flex: 1; min-width: 0; display: grid; gap: 4px; }
.bvu-proj-title { display: flex; align-items: baseline; justify-content: space-between; gap: 6px; font-size: 13px; }
.bvu-proj-title strong { font-weight: 560; color: var(--au-text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.bvu-proj-title span { font-size: 11.5px; color: var(--au-text-secondary); }
.bvu-proj-meta { font-size: 11.5px; color: var(--au-text-secondary); }
.bvu-proj-track { display: flex; height: 3px; border-radius: 3px; background: var(--au-line); overflow: hidden; }
.bvu-proj-track i { display: block; height: 100%; }

/* 6. Agent & Model Distribution */
.bvu-dist-tag {
  padding: 2px 9px;
  border-radius: 6px;
  background: var(--au-accent);
  color: var(--au-on-accent, #ffffff);
  font-size: 11px;
  font-weight: 560;
}
.bvu-comp-bar {
  display: flex;
  height: 8px;
  border-radius: 5px;
  overflow: hidden;
  background: var(--au-surface-muted);
  margin-bottom: 12px;
}
.bvu-comp-bar i { display: block; height: 100%; border-right: 1px solid var(--au-surface); }
.bvu-dist-hd,
.bvu-dist-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 74px 54px;
  align-items: center;
  gap: 8px;
  font-size: 12px;
}
.bvu-dist-hd { padding-bottom: 6px; color: var(--au-text-tertiary); }
.bvu-dist-hd > :nth-child(n + 2),
.bvu-dist-val,
.bvu-dist-share { text-align: right; }
.bvu-dist-row { padding: 6px 0; border-top: 1px solid var(--au-line); color: var(--au-text); }
.bvu-dist-name { display: inline-flex; align-items: center; gap: 7px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.bvu-dist-val { color: var(--au-text-secondary); }

@media (max-width: 960px) {
  .bvu-kpis,
  .bvu-sav-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .bvu-charts,
  .bvu-dists,
  .bvu-proj-grid { grid-template-columns: minmax(0, 1fr); }
  .bvu-grid { grid-template-columns: repeat(26, minmax(0, 1fr)); }
}
</style>
