<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { Menu, RefreshCw, FolderOpen, X, ChevronDown, Check } from '@lucide/vue'
import { BButton, BSearchField, BPopover, BChart, BScrollArea, BSegmentedControl, BSelectButton, BSpinner } from '@buddy-ui/vue'
import AgentIcon from './AgentIcon.vue'
import UsageDistribution from './UsageDistribution.vue'
import UsageHeatmap from './UsageHeatmap.vue'
import UsageTrendTooltip from './UsageTrendTooltip.vue'
import { useCurrency } from '../currency'
import { usageDashboardLoader } from '../usage-dashboard-loader'
import { usageAmount as amount, usageMoney as money, usageNumber as number, usageDollars, usageUnknown, usageSparkline, usageColors, usageChartColors, usageRequests, usageCacheRate } from '../usage-presentation'
import type { ChartSeries } from '@buddy-ui/vue'
import type { Snapshot } from '../../../shared/protocol'
import { USAGE_AGENT_LABELS, type UsageDashboard, type UsageQuery, type UsageDay } from '../../../shared/usage-dashboard'

const props = defineProps<{ snapshot: Snapshot; available: boolean; active: boolean; connectionError: string }>()
const emit = defineEmits<{ navigation: [] }>()
const currency = useCurrency()
const days = ref('7'), agent = ref('all'), project = ref('all'), scope = ref('all'), tokenView = ref('total'), trendMetric = ref('tokens')
const data = ref<UsageDashboard | null>(null), loading = ref(false), refreshing = ref(false), error = ref('')
const heatmapLoading = ref(false)
const heatmapDays = ref<UsageDay[]>([]), heatmapError = ref(''), projectsExpanded = ref(false)
const selectedDate = ref(''), selectedAgents = ref<string[]>([]), agentsOpen = ref(false), agentSearch = ref('')
const hiddenSeries = ref<string[]>([])
const externalProjects = ref<{ value: string; label: string }[]>([])
let revision = 0, alive = true, timer: ReturnType<typeof setInterval> | undefined
const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
const query = computed<UsageQuery>(() => ({ days: Number(days.value) as UsageQuery['days'], timeZone, agent: agent.value === 'all' ? '' : agent.value, project: project.value === 'all' ? '' : project.value, scope: scope.value as 'all' | 'kona', date: selectedDate.value || undefined, agents: [...selectedAgents.value] }))
const projectOptions = computed(() => [{ value: 'all', label: '所有项目' }, ...props.snapshot.projects.map(p => ({ value: p.id, label: p.name })), ...externalProjects.value])
const agentOptions = computed(() => [{ value: 'all', label: '所有 Agent' }, ...[...new Map([...Object.entries(USAGE_AGENT_LABELS).map(([value, label]) => [value, { value, label }]), ...props.snapshot.agents.map(a => [a.id, { value: a.id, label: a.name }]) ] as [string, { value: string; label: string }][]).values()]])
const filteredAgents = computed(() => agentOptions.value.slice(1).filter(option => option.label.toLowerCase().includes(agentSearch.value.trim().toLowerCase())))
const trendRows = computed(() => selectedDate.value || days.value === '1' ? data.value?.hourly ?? [] : data.value?.daily ?? [])
const hoveredTokenId = ref(''), hoveredTrendId = ref('')
const hoveredTokenDay = computed(() => trendRows.value.find(day => day.id === hoveredTokenId.value))
const hoveredTrendDay = computed(() => trendRows.value.find(day => day.id === hoveredTrendId.value))
const tooltipPosition = ref({ x: 0, y: 0, flipX: false, flipY: false })
function moveTooltip(event: PointerEvent) { tooltipPosition.value = { x: event.clientX, y: event.clientY, flipX: event.clientX > window.innerWidth * .62, flipY: event.clientY > window.innerHeight * .58 } }
const tooltipStyle = computed(() => ({ left: `${tooltipPosition.value.x}px`, top: `${tooltipPosition.value.y}px`, transform: `translate(${tooltipPosition.value.flipX ? 'calc(-100% - 12px)' : '12px'}, ${tooltipPosition.value.flipY ? 'calc(-100% - 12px)' : '12px'})` }))
const chart = computed(() => trendRows.value.map(day => ({ id: day.id, label: selectedDate.value || days.value === '1' ? day.label : day.id.slice(5).replace('-', '/'), values: {
  total: usageUnknown(day) ? null : day.tokens,
  cache: day.cacheRead, write: day.cacheWrite,
  other: day.unsplitTokens,
  input: usageUnknown(day) || day.cacheRead === null || day.cacheWrite === null ? null : day.input - day.cacheRead - day.cacheWrite, output: usageUnknown(day) ? null : day.output,
  cost: day.pricedTokens ? day.costUsd : day.records ? null : 0,
} })) ?? [])
const tokenSeries = computed<ChartSeries[]>(() => tokenView.value === 'total' ? [{ key: 'total', label: '总 Token', color: usageChartColors.tokens }] : [
  { key: 'input', label: '输入', color: usageChartColors.input }, { key: 'output', label: '输出', color: usageChartColors.output }, { key: 'cache', label: '缓存读取', color: usageChartColors.cacheRead }, { key: 'write', label: '缓存写入', color: usageChartColors.cacheWrite }, { key: 'other', label: '未分类', color: usageChartColors.other },
])
const trendSeries = computed<ChartSeries[]>(() => trendMetric.value === 'cost' ? [{ key: 'cost', label: '预估费用', color: usageChartColors.cost, format: usageDollars }] : [{ key: 'total', label: '总 Token', color: usageChartColors.trend }])
const visibleProjects = computed(() => projectsExpanded.value ? data.value?.projects ?? [] : data.value?.projects.slice(0, 6) ?? [])
const metrics = computed(() => {
  if (!data.value) return []
  const t = data.value.totals, days = trendRows.value
  const previous = data.value.comparison?.previous
  const change = (current: number, old: number | undefined) => old && old > 0 ? `${current >= old ? '+' : ''}${((current - old) / old * 100).toFixed(1)}%` : ''
  return [
    { id: 'cost', change: change(t.costUsd, previous?.costUsd), label: '预估费用', value: money(t), caption: currency.state.value?.currency !== 'USD' && t.pricedTokens ? currency.convert(t.costUsd) ?? (currency.state.value ? '汇率暂不可用' : '正在读取汇率…') : t.tokens ? `${Math.round(t.pricedTokens / t.tokens * 100)}% Token 可计价` : '', values: days.map(day => day.pricedTokens ? day.costUsd : day.records ? null : 0), color: usageChartColors.cost },
    { id: 'total', change: change(t.tokens, previous?.tokens), label: t.estimatedTokens ? 'Token（含估算）' : t.unknownRecords ? '已知 Token' : '总 Token', value: amount(t), caption: usageRequests(t), values: days.map(day => usageUnknown(day) ? null : day.tokens), color: usageChartColors.tokens },
    { id: 'input', change: change(t.input, previous?.input), label: '输入 Token', value: usageUnknown(t) ? '—' : number(t.input), caption: usageCacheRate(t), values: days.map(day => usageUnknown(day) ? null : day.input), color: usageChartColors.input },
    { id: 'output', change: change(t.output, previous?.output), label: '输出 Token', value: usageUnknown(t) ? '—' : number(t.output), caption: '', values: days.map(day => usageUnknown(day) ? null : day.output), color: usageChartColors.output },
  ]
})
const collected = computed(() => data.value?.collectedAt ? new Date(data.value.collectedAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }) : '')
async function load(refresh = false) {
  if (!props.available || !props.active || !window.desktop) return
  const current = ++revision
  const requested = query.value, calendarQuery: UsageQuery = { ...requested, days: 365, date: undefined }
  const cached = usageDashboardLoader.peek(requested), calendar = usageDashboardLoader.peek(calendarQuery)
  if (cached && (cached.collectedAt !== null || cached.totals.records || cached.runs)) data.value = cached
  if (calendar) heatmapDays.value = calendar.daily
  loading.value = true; error.value = ''
  heatmapLoading.value = true; heatmapError.value = ''
  if (!window.desktop.usageDashboard) { error.value = '请重启 Kona 以加载用量看板。'; loading.value = false; heatmapLoading.value = false; return }
  const reading = usageDashboardLoader.read(requested)
  // Fetch both views independently; the annual chart cannot delay the headline figures.
  void usageDashboardLoader.read(calendarQuery).then(value => {
    if (alive && current === revision) heatmapDays.value = value.daily
  }).catch(() => { if (alive && current === revision) heatmapError.value = '活跃记录暂时无法读取' })
    .finally(() => { if (alive && current === revision) heatmapLoading.value = false })
  try {
    const result = await reading
    if (!alive || current !== revision) return
    if (result.collectedAt !== null || result.totals.records || result.runs) data.value = result
    if (alive && current === revision && project.value === 'all') externalProjects.value = result.projects.filter(p => p.id.startsWith('external:')).map(p => ({ value: p.id, label: p.label }))
  } catch (cause) { if (alive && current === revision) error.value = cause instanceof Error ? cause.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : '无法读取用量。' }
  finally { if (alive && current === revision) { loading.value = false; if (refresh) void collect() } }
}
async function collect(force = false) {
  if (!props.available || !props.active || refreshing.value || !force && !usageDashboardLoader.shouldRefresh) return
  refreshing.value = true
  try {
    await usageDashboardLoader.refresh(query.value)
    if (alive && props.active && props.available) await load()
  } catch { if (alive && props.active) error.value = '用量更新未完成，显示上次统计。' }
  finally { if (alive) refreshing.value = false }
}
watch(days, () => { selectedDate.value = '' })
function toggleAgent(value: string, checked: boolean) { agent.value = 'all'; selectedAgents.value = checked ? [...selectedAgents.value, value] : selectedAgents.value.filter(id => id !== value) }
watch(query, () => { void load() })
watch(() => JSON.stringify([props.snapshot.projects, props.snapshot.sessions.map(session => [session.id, session.projectId, session.nativeId, session.profileId, session.cwd, session.title])]), (value, previous) => { usageDashboardLoader.setContext(value); if (previous !== undefined) void load() }, { immediate: true })
watch(() => [props.available, props.active], () => { if (props.active && props.available) void load(true); else { revision++; loading.value = false; heatmapLoading.value = false } })
function activate() { if (!document.hidden) void load(true) }
onMounted(() => { void load(true); document.addEventListener('visibilitychange', activate); timer = setInterval(() => { if (!document.hidden && !loading.value && !refreshing.value) void load(true) }, 60000) })
onUnmounted(() => { alive = false; revision++; clearInterval(timer); document.removeEventListener('visibilitychange', activate) })
</script>

<template>
  <section class="usage-dashboard" aria-label="用量看板" :aria-busy="loading || refreshing || heatmapLoading">
    <header class="usage-heading overview-heading">
      <BButton class="mobile-only" variant="ghost" icon-only aria-label="打开会话导航" @click="emit('navigation')"><Menu aria-hidden="true" /></BButton>
      <h1>用量</h1>
      <span v-if="collected" class="usage-updated">{{ collected }} 更新</span>
      <BButton variant="ghost" size="sm" :disabled="loading || refreshing || !available" aria-label="刷新用量" @click="collect(true)"><BSpinner v-if="loading || refreshing" label="正在更新用量" size="sm" /><RefreshCw v-else aria-hidden="true" />刷新</BButton>
    </header>
    <div class="usage-filters">
      <BSegmentedControl v-model="days" label="统计时间" :options="[{ value: '1', label: '今天' }, { value: '7', label: '7 天' }, { value: '30', label: '30 天' }, { value: '90', label: '90 天' }]" />
      <div class="usage-selects">
        <BSelectButton v-model="scope" label="统计范围" :options="[{ value: 'all', label: '本机用量' }, { value: 'kona', label: 'Kona 会话' }]" />
        <BPopover v-model:open="agentsOpen" label="筛选 Agent" :width="240">
          <template #trigger><BButton role="combobox" aria-label="用量 Agent" :aria-expanded="agentsOpen">{{ selectedAgents.length ? `${selectedAgents.length} 个 Agent` : '所有 Agent' }}<ChevronDown aria-hidden="true" /></BButton></template>
          <div class="usage-agent-options"><BSearchField v-model="agentSearch" label="搜索 Agent 来源" hidden-label placeholder="搜索来源" /><BButton size="sm" variant="ghost" class="usage-agent-all" @click="selectedAgents = []; agent = 'all'">所有 Agent</BButton><div class="usage-agent-list"><BButton v-for="option in filteredAgents" :key="option.value" variant="ghost" class="usage-agent-option" role="checkbox" :aria-checked="selectedAgents.includes(option.value)" :data-selected="selectedAgents.includes(option.value) || undefined" @click="toggleAgent(option.value, !selectedAgents.includes(option.value))"><AgentIcon :agent="option.value" /><span>{{ option.label }}</span><Check v-if="selectedAgents.includes(option.value)" class="usage-agent-check" aria-hidden="true" /></BButton></div></div>
        </BPopover>
        <BSelectButton v-model="project" label="用量项目" :options="projectOptions" />
      </div>
    </div>
    <div v-if="selectedDate" class="usage-date-filter"><span>{{ selectedDate }}</span><BButton size="sm" variant="ghost" aria-label="清除日期筛选" @click="selectedDate = ''"><X aria-hidden="true" />清除</BButton></div>
    <p v-if="error || connectionError" role="alert" class="inspection-error">{{ error || connectionError }}</p>
    <BScrollArea label="用量统计" class="usage-scroll">
      <div v-if="!data" class="usage-empty" role="status">{{ loading || refreshing ? '正在读取本地用量…' : available ? '尚未读取用量' : '连接后台后查看用量' }}</div>
      <div v-else class="usage-content">
        <section class="usage-metrics" aria-label="用量概览">
          <article v-for="metric in metrics" :key="metric.id" class="usage-card usage-metric">
            <span class="usage-metric-label">{{ metric.label }}<span v-if="metric.change" class="usage-change" :title="`对比 ${data.comparison.from} 至 ${data.comparison.to}`">{{ metric.change }}</span></span>
            <div class="usage-metric-body"><div><strong :data-usage-total="metric.id === 'total' ? '' : undefined">{{ metric.value }}</strong><small v-if="metric.caption" :data-local-currency="metric.id === 'cost' ? '' : undefined" :title="metric.id === 'cost' ? currency.rateLabel.value : undefined">{{ metric.caption }}</small></div>
              <svg viewBox="0 0 80 30" class="usage-sparkline" aria-hidden="true"><path :d="usageSparkline(metric.values)" fill="none" :stroke="metric.color" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" /></svg>
            </div>
          </article>
        </section>

        <UsageHeatmap :days="heatmapDays" :loading="heatmapLoading" :error="heatmapError" :selected-date="selectedDate" @select-date="selectedDate = selectedDate === $event ? '' : $event" />

        <section class="usage-charts" aria-label="用量趋势">
          <section class="usage-card usage-trend" aria-label="Token 用量趋势">
            <div class="usage-card-heading"><h2>Token 用量</h2><BSegmentedControl v-model="tokenView" label="Token 展示方式" :options="[{ value: 'total', label: '全部' }, { value: 'detail', label: '明细' }]" /></div>
            <div class="usage-trend-plot" @pointermove="moveTooltip">
              <BChart v-model:hidden-series="hiddenSeries" label="每日 Token 用量" :data="chart" :series="tokenSeries" kind="area" variant="overlap" :height="200" :show-label="false" :format-value="number" @hover="hoveredTokenId = $event?.id ?? ''" />
            </div>
          </section>
          <section class="usage-card usage-trend" aria-label="每日趋势">
            <div class="usage-card-heading"><h2>{{ selectedDate || days === '1' ? '小时趋势' : '每日趋势' }}</h2><BSegmentedControl v-model="trendMetric" label="每日趋势指标" :options="[{ value: 'tokens', label: 'Token' }, { value: 'cost', label: '费用' }]" /></div>
            <div class="usage-trend-plot" @pointermove="moveTooltip">
              <BChart label="每日用量与费用" :data="chart" :series="trendSeries" kind="bar" :height="200" :show-label="false" :format-value="trendMetric === 'cost' ? usageDollars : number" @hover="hoveredTrendId = $event?.id ?? ''" />
            </div>
          </section>
        </section>

        <Teleport to=".usage-dashboard">
          <UsageTrendTooltip v-if="hoveredTokenDay" class="usage-trend-hover-card" :style="tooltipStyle" :day="hoveredTokenDay" :label="selectedDate || days === '1' ? hoveredTokenDay.label : hoveredTokenDay.id" metric="tokens" />
          <UsageTrendTooltip v-if="hoveredTrendDay" class="usage-trend-hover-card" :style="tooltipStyle" :day="hoveredTrendDay" :label="selectedDate || days === '1' ? hoveredTrendDay.label : hoveredTrendDay.id" :metric="trendMetric" />
        </Teleport>

        <section class="usage-card usage-projects" aria-label="项目分布">
          <div class="usage-card-heading"><h2>项目分布</h2><BButton v-if="data.projects.length > 6" size="sm" variant="ghost" :aria-expanded="projectsExpanded" @click="projectsExpanded = !projectsExpanded">{{ projectsExpanded ? '收起' : `查看全部（${data.projects.length}）` }}</BButton></div>
          <p v-if="!data.projects.length" class="usage-empty">当前范围暂无项目用量</p>
          <div v-else class="usage-project-grid">
            <BButton v-for="row in visibleProjects" :key="row.id" variant="ghost" class="usage-project" :aria-label="`筛选项目 ${row.label}`" @click="project = row.id">
              <FolderOpen aria-hidden="true" class="usage-folder" />
              <span class="usage-project-info"><span class="usage-project-title"><span :title="row.label">{{ row.label }}</span><span>{{ data.totals.tokens ? `${(row.tokens / data.totals.tokens * 100).toFixed(1)}%` : '—' }}</span></span>
                <span class="usage-project-meta">{{ amount(row) }} Token · {{ money(row) }}</span>
                <span class="usage-project-track" aria-hidden="true"><i v-for="(model, modelIndex) in data.projectModels[row.id] ?? []" :key="model.id" :title="model.label" :style="{ width: `${row.tokens ? model.tokens / row.tokens * 100 : 0}%`, background: usageColors[modelIndex % usageColors.length] }" /></span>
              </span>
            </BButton>
          </div>
        </section>

        <section class="usage-distributions" aria-label="用量分布">
          <UsageDistribution title="工具分布" category="Agent" :rows="data.agents" agents />
          <UsageDistribution title="模型分布" category="模型" :rows="data.models" />
        </section>

      </div>
    </BScrollArea>
  </section>
</template>

<style>
.usage-dashboard { min-width: 0; min-height: 0; display: flex; flex-direction: column; padding: 24px 24px 0; gap: 16px; background: var(--au-bg); }
.usage-heading h1 { margin: 0; font-size: 22px; flex: 1; }
.usage-nav[aria-current] { background: var(--au-selection-surface); }
.usage-updated, .usage-quiet { font-size: 11px; color: var(--au-text-secondary); font-weight: 400; }
.usage-filters, .usage-selects { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; min-width: 0; }
.usage-filters { justify-content: space-between; }
.usage-filters .au-select-button { min-height: 32px; font-size: 12px; padding: 4px 10px; background: var(--au-surface); }
.usage-selects > [role='combobox'] { min-height: 32px; font-size: 12px; padding: 4px 10px; background: var(--au-surface); }
.usage-dashboard .au-segmented { padding: 2px; }
.usage-dashboard .au-segment { min-height: 26px; padding: 3px 12px; font-size: 11px; }
.usage-dashboard .au-segment-indicator, .usage-dashboard .au-segment[data-state='checked'] { background: var(--au-accent); color: var(--au-on-accent, white); }
.usage-dashboard .au-segmented[data-sliding] .au-segment[data-state='checked'] { background: transparent; }
.usage-scroll { flex: 1; min-height: 0; }
.usage-content { display: flex; flex-direction: column; gap: 14px; padding: 1px 1px 24px; }
.usage-card { min-width: 0; border: 1px solid var(--au-line); border-radius: 16px; padding: 18px; background: var(--au-surface); }
.usage-card-heading { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 30px; margin-bottom: 14px; }
.usage-card-heading h2 { margin: 0; font-size: 14px; font-weight: 600; }
.usage-period { margin-left: 10px; font-size: 11px; font-weight: 400; color: var(--au-text-secondary); }
.usage-metrics { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; }
.usage-metric { padding: 13px 15px; min-height: 104px; display: flex; flex-direction: column; justify-content: space-between; gap: 12px; }
.usage-agent-options { display: grid; gap: 8px; }
.usage-agent-all.au-button { justify-content: center; min-height: 40px; background: var(--au-selection-surface); }
.usage-agent-list { display: grid; gap: 4px; max-height: min(60dvh, 480px); overflow: auto; }
.usage-agent-option.au-button { display: flex; justify-content: flex-start; width: 100%; min-width: 0; min-height: 44px; padding: 8px 10px; border-radius: 8px; gap: 10px; text-align: left; }
.usage-agent-option[data-selected] { background: var(--au-selection-surface); }
.usage-agent-option > .agent-icon, .usage-agent-option > .agent-icon-fallback { width: 20px; height: 20px; }
.usage-agent-option > span:nth-child(2) { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.usage-agent-check { width: 16px; height: 16px; flex: none; color: var(--au-accent); stroke-width: 2.5; }
.usage-date-filter { display: flex; align-items: center; gap: 8px; font-size: 12px; }
.usage-change { margin-left: auto; color: var(--au-text-secondary); font-variant-numeric: tabular-nums; font-size: 10px; }
.usage-metric-label { display: flex; justify-content: space-between; gap: 5px; font-size: 11px; font-weight: 500; color: var(--au-text-secondary); }
.usage-metric-body { display: flex; align-items: flex-end; gap: 8px; min-width: 0; }
.usage-metric-body > div { flex: 1; min-width: 0; min-height: 54px; }
.usage-metric strong { display: block; font-size: clamp(22px, 2.2vw, 28px); line-height: 1.1; font-weight: 650; letter-spacing: -.035em; font-variant-numeric: tabular-nums; white-space: nowrap; }
.usage-metric small { display: block; font-size: 10px; color: var(--au-text-secondary); margin-top: 7px; white-space: nowrap; }
.usage-sparkline { width: 66px; height: 30px; flex: none; margin-bottom: 1px; }
.usage-charts, .usage-distributions { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }
.usage-trend .au-chart { margin: 0; gap: 10px; }
.usage-trend-plot { position: relative; min-width: 0; }
.usage-trend-hover-card { position: fixed; pointer-events: none; }
.usage-trend .au-chart-legend { font-size: 11px; gap: 12px; }
.usage-trend .recharts-cartesian-axis-tick-value { font-size: 10px; }
.usage-project-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
.usage-project.au-button { min-width: 0; height: auto; padding: 12px; border-radius: 10px; background: var(--au-surface-muted); gap: 12px; white-space: normal; text-align: left; }
.usage-project .usage-folder { width: 30px; height: 30px; color: var(--au-accent); stroke-width: 1.5; fill: color-mix(in srgb, var(--au-accent) 12%, transparent); }
.usage-project-info { display: flex; flex: 1; min-width: 0; flex-direction: column; gap: 6px; }
.usage-project-title { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; font-size: 12px; }
.usage-project-title > :first-child { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.usage-project-title > :last-child { flex-shrink: 0; font-size: 10px; font-weight: 400; }
.usage-project-meta { font-size: 10px; color: var(--au-text-secondary); font-weight: 400; }
.usage-project-track { display: flex; height: 3px; border-radius: 3px; background: var(--au-line); overflow: hidden; }
.usage-project-track i { display: block; height: 100%; border-radius: inherit; }
.usage-empty { padding: 32px 0; text-align: center; font-size: 12px; color: var(--au-text-secondary); }
@media (max-width: 1200px) { .usage-sparkline { width: 42px; } .usage-project-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 980px) { .usage-metrics { grid-template-columns: repeat(2, minmax(0, 1fr)); } .usage-sparkline { width: 66px; } }
@media (max-width: 767px) {
  .usage-dashboard { padding: 18px 12px 0; gap: 12px; }
  html[data-window-chrome='macos'] .usage-dashboard { padding-top: 64px; }
  .usage-updated { display: none; }
  .usage-selects { width: 100%; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .usage-selects > :first-child { grid-column: 1 / -1; }
  .usage-selects > * { min-width: 0; }
  .usage-selects .au-select-button { min-height: 36px; }
  .usage-dashboard .au-segment { min-height: 32px; }
  .usage-card { padding: 14px; border-radius: 14px; }
  .usage-metric { padding: 13px 12px; }
  .usage-metric strong { font-size: 24px; }
  .usage-metric small { font-size: 10px; }
  .usage-sparkline { width: 36px; height: 24px; }
  .usage-charts, .usage-distributions, .usage-project-grid { grid-template-columns: minmax(0, 1fr); }
}
</style>
