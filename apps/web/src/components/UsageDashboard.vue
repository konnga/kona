<script setup lang="ts">
import { t, liveI18n, intlLocale } from '../i18n'
import ActionButton from './ActionButton.vue'
import { computed, defineAsyncComponent, onMounted, onUnmounted, ref, watch } from 'vue'
import { Menu, RefreshCw, FolderOpen, X, ChevronDown, Check, List, Settings, Sparkles, Unplug, BarChart3, Calendar } from '@lucide/vue'
import { BAlert, BButton, BSearchField, BPopover, BChart, BScrollArea, BSegmentedControl, BSelectButton, BSkeleton, BSpinner, useBContext } from '@buddy-ui/vue'
import { runtimeErrorMessage, runtimeUpdateRequired } from '@kona/shared/runtime'
import AgentIcon from './AgentIcon.vue'
import AgentBenchmarkPanel from './AgentBenchmarkPanel.vue'
const UsageDetailsSheet = defineAsyncComponent(() => import('./UsageDetailsSheet.vue'))
import UsageDistribution from './UsageDistribution.vue'
import UsageHeatmap from './UsageHeatmap.vue'
import UsageProjectTooltip from './UsageProjectTooltip.vue'
import UsageTrendTooltip from './UsageTrendTooltip.vue'
import { useCurrency } from '../currency'
import { usageDashboardLoader } from '../usage-dashboard-loader'
import { usageAmount as amount, usageMoney as money, usageNumber as number, usageAxisNumber, usageDollars, usageUnknown, usageSparkline, usageColors, usageChartColors, usageRequests, usageCacheRate, usageBreakdown } from '../usage-presentation'
import type { ChartSeries } from '@buddy-ui/vue'
import type { Snapshot } from '@kona/shared/protocol'
import type { TokenSavingsKind, TokenSavingsSummary } from '@kona/shared/orchestration'
import { USAGE_AGENT_LABELS, type UsageDashboard, type UsageQuery, type UsageDay, type UsageGroup } from '@kona/shared/usage-dashboard'

const props = defineProps<{ snapshot: Snapshot; available: boolean; active: boolean; connectionError: string }>()
const emit = defineEmits<{ navigation: []; session: [id: string]; pricing: [] }>()
const section = ref<'usage' | 'benchmarks'>('usage')
function openSection(next: 'usage' | 'benchmarks') { section.value = next }
defineExpose({ openSection })
const currency = useCurrency()
const provider = useBContext()
const surfaceAttributes = computed(() => ({ 'data-layout': provider.layout.value, 'data-theme': provider.theme.value, 'data-material': provider.material.value }))
const days = ref('1'), agent = ref('all'), project = ref('all'), scope = ref('all'), tokenView = ref('total'), trendMetric = ref<'tokens' | 'cost'>('tokens')
const data = ref<UsageDashboard | null>(null), loading = ref(false), refreshing = ref(false), error = ref(''), errorTone = ref<'warning' | 'danger'>('danger')
const tokenSavings = ref<TokenSavingsSummary | null>(null)
const hasTokenSavings = computed(() =>
  Boolean(tokenSavings.value && (tokenSavings.value.totalTokensSaved > 0 || tokenSavings.value.totalCostSavedUsd > 0)),
)
const savingsBucketLabels: Record<TokenSavingsKind, string> = liveI18n(() => ({
  silent_delivery: t('静默免唤醒主控'),
  batched_delivery: t('并行合并回传'),
  compact_context: t('精简上下文注入'),
  model_tiering: t('异构模型分层路由'),
}))
const compactSavingsTokens = computed(() =>
  new Intl.NumberFormat(intlLocale(), { notation: 'compact', maximumFractionDigits: 1 }),
)
function formatSavingsTokens(n: number): string {
  return compactSavingsTokens.value.format(n)
}
function formatSavingsMoney(usd: number): string {
  if (usd <= 0) return '—'
  const local = currency.convert(usd)
  return local || (usd < 0.01 ? '<$0.01' : `$${usd.toFixed(2)}`)
}
const heatmapLoading = ref(false)
const heatmapDays = ref<UsageDay[]>([]), heatmapError = ref(''), projectsExpanded = ref(false)
const selectedDate = ref(''), selectedAgents = ref<string[]>([]), agentsOpen = ref(false), agentSearch = ref('')
const hiddenSeries = ref<string[]>([])
const externalProjects = ref<{ value: string; label: string }[]>([])
let revision = 0, alive = true, timer: ReturnType<typeof setInterval> | undefined
const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
const query = computed<UsageQuery>(() => ({ days: Number(days.value) as UsageQuery['days'], timeZone, agent: agent.value === 'all' ? '' : agent.value, project: project.value === 'all' ? '' : project.value, scope: scope.value as 'all' | 'kona', date: selectedDate.value || undefined, agents: [...selectedAgents.value] }))
const projectOptions = computed(() => [{ value: 'all', label: t('所有项目') }, ...props.snapshot.projects.map(p => ({ value: p.id, label: p.name })), ...externalProjects.value])
const agentOptions = computed(() => [
  { value: 'all', label: t('所有 Agent') },
  ...[...new Map([
    ...Object.entries(USAGE_AGENT_LABELS).map(([value, label]) => [value, { value, label }]),
    ...props.snapshot.agents.map(a => [a.id, { value: a.id, label: a.name }]),
  ] as [string, { value: string; label: string }][]).values()]
    .sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: 'base' }) || a.label.localeCompare(b.label)),
])
const filteredAgents = computed(() => agentOptions.value.slice(1).filter(option => option.label.toLowerCase().includes(agentSearch.value.trim().toLowerCase())))
const trendRows = computed(() => selectedDate.value || days.value === '1' ? data.value?.hourly ?? [] : data.value?.daily ?? [])
const hoveredTokenId = ref(''), hoveredTrendId = ref('')
const hoveredTokenDay = computed(() => trendRows.value.find(day => day.id === hoveredTokenId.value))
const hoveredTrendDay = computed(() => trendRows.value.find(day => day.id === hoveredTrendId.value))
const hoveredProjectModel = ref<{ project: string; source: string; model: UsageGroup; share: string; x: number; y: number } | null>(null)
const projectTooltipStyle = computed(() => hoveredProjectModel.value ? { left: hoveredProjectModel.value.x + 'px', top: hoveredProjectModel.value.y + 'px', transform: 'translateX(-50%)' } : undefined)
function showProjectTooltip(event: PointerEvent, row: UsageGroup, model: UsageGroup) {
  const target = event.currentTarget as HTMLElement, rect = target.getBoundingClientRect()
  const tooltip = document.querySelector<HTMLElement>('.usage-project-hover-card')
  const width = tooltip?.offsetWidth || Math.min(260, window.innerWidth - 24), height = tooltip?.offsetHeight || 100
  const below = rect.top < height + 20
  const x = Math.max(width / 2 + 12, Math.min(rect.left + rect.width / 2, window.innerWidth - width / 2 - 12))
  const rawY = below ? rect.bottom + 8 : rect.top - height - 8
  const y = Math.max(12, Math.min(rawY, window.innerHeight - height - 12))
  hoveredProjectModel.value = { project: row.label, source: model.source ?? '', model, share: row.tokens ? (model.tokens / row.tokens * 100).toFixed(1) + '%' : '—', x, y }
}
const tooltipPosition = ref({ x: 12, y: 12 })
function moveTooltip(event: PointerEvent) {
  const tooltip = document.querySelector<HTMLElement>('.usage-trend-hover-card')
  const width = tooltip?.offsetWidth || Math.min(288, window.innerWidth - 24), height = tooltip?.offsetHeight || 280
  const left = event.clientX + width + 24 > window.innerWidth ? event.clientX - width - 12 : event.clientX + 12
  const top = event.clientY + height + 24 > window.innerHeight ? event.clientY - height - 12 : event.clientY + 12
  tooltipPosition.value = { x: Math.max(12, Math.min(left, window.innerWidth - width - 12)), y: Math.max(12, Math.min(top, window.innerHeight - height - 12)) }
}
const tooltipStyle = computed(() => ({ left: tooltipPosition.value.x + 'px', top: tooltipPosition.value.y + 'px' }))
const chart = computed(() => trendRows.value.map(day => {
  const split = usageBreakdown(day)
  return { id: day.id, label: selectedDate.value || days.value === '1' ? day.label : day.id.slice(5).replace('-', '/'), values: {
  total: usageUnknown(day) ? null : day.tokens,
  cache: usageUnknown(day) ? null : split.cacheRead, write: usageUnknown(day) ? null : split.cacheWrite,
  other: usageUnknown(day) ? null : split.unclassified,
  input: usageUnknown(day) ? null : split.input, output: usageUnknown(day) ? null : split.output,
  cost: day.pricedTokens ? day.costUsd : day.records ? null : 0,
} } }) ?? [])
const tokenDetailSeries: ChartSeries[] = liveI18n(() => ([
  { key: 'input', label: t('输入'), color: usageChartColors.input }, { key: 'cache', label: t('缓存读取'), color: usageChartColors.cacheRead }, { key: 'output', label: t('输出'), color: usageChartColors.output }, { key: 'write', label: t('缓存写入'), color: usageChartColors.cacheWrite }, { key: 'other', label: t('未分类'), color: usageChartColors.other },
]))
const tokenSeries = computed<ChartSeries[]>(() => tokenView.value === 'total' ? [{ key: 'total', label: t('总 Token'), color: usageChartColors.tokens }] : tokenDetailSeries)
const trendSeries = computed<ChartSeries[]>(() => trendMetric.value === 'cost' ? [{ key: 'cost', label: t('预估费用'), color: usageChartColors.cost, format: usageDollars }] : tokenDetailSeries)
const visibleProjects = computed(() => projectsExpanded.value ? data.value?.projects ?? [] : data.value?.projects.slice(0, 6) ?? [])
const projectModelColors = computed(() => {
  const totals = new Map<string, number>()
  for (const rows of Object.values(data.value?.projectModels ?? {})) for (const model of rows) {
    if (!model.source) continue
    totals.set(model.id, (totals.get(model.id) ?? 0) + model.tokens)
  }
  return Object.fromEntries([...totals].sort((a, b) => b[1] - a[1]).map(([id], index) => [id, usageColors[index % usageColors.length]]))
})
const metrics = computed(() => {
  if (!data.value) return []
  const totals = data.value.totals, days = trendRows.value
  const previous = data.value.comparison?.previous
  const change = (current: number, old: number | undefined) => old && old > 0 ? `${current >= old ? '+' : ''}${((current - old) / old * 100).toFixed(1)}%` : ''
  return [
    { id: 'cost', change: change(totals.costUsd, previous?.costUsd), label: t('预估费用'), value: money(totals), caption: currency.state.value?.currency !== 'USD' && totals.pricedTokens ? currency.convert(totals.costUsd) ?? (currency.state.value ? t('汇率暂不可用') : t('正在读取汇率…')) : totals.tokens ? t('{0}% Token 可计价', { 0: Math.round(totals.pricedTokens / totals.tokens * 100) }) : '', values: days.map(day => day.pricedTokens ? day.costUsd : day.records ? null : 0), color: usageChartColors.cost },
    { id: 'total', change: change(totals.tokens, previous?.tokens), label: totals.estimatedTokens ? t('Token（含估算）') : totals.unknownRecords ? t('已知 Token') : t('总 Token'), value: amount(totals), caption: usageRequests(totals), values: days.map(day => usageUnknown(day) ? null : day.tokens), color: usageChartColors.tokens },
    { id: 'input', change: change(totals.input, previous?.input), label: t('输入 Token'), value: usageUnknown(totals) ? '—' : number(totals.input), caption: usageCacheRate(totals), values: days.map(day => usageUnknown(day) ? null : day.input), color: usageChartColors.input },
    { id: 'output', change: change(totals.output, previous?.output), label: t('输出 Token'), value: usageUnknown(totals) ? '—' : number(totals.output), caption: '', values: days.map(day => usageUnknown(day) ? null : day.output), color: usageChartColors.output },
  ]
})
const detailOpen = ref(false), detailQuery = ref<UsageQuery | null>(null), detailHeading = ref('')
function showDetails(filter: Partial<UsageQuery> = {}, heading = t('当前范围')) { detailQuery.value = { ...query.value, ...filter }; detailHeading.value = heading; detailOpen.value = true; hoveredTokenId.value = ''; hoveredTrendId.value = '' }
function dayDetails(id: string) { showDetails({ date: id.slice(0,10), ...(id.includes('T') ? { hour: Number(id.slice(11,13)) } : {}) }, id.replace('T', ' ')) }
function usageChanged() { usageDashboardLoader.invalidate(); if (detailOpen.value && detailQuery.value) detailQuery.value = { ...detailQuery.value }; void load() }
let unsubscribeUsage: (() => void) | undefined
onMounted(() => { unsubscribeUsage = window.desktop?.onChange?.(notice => { if (notice.reason === 'usage-pricing') usageChanged() }) })
onUnmounted(() => unsubscribeUsage?.())
const collected = computed(() => data.value?.collectedAt ? new Date(data.value.collectedAt).toLocaleTimeString(intlLocale(), { hour: '2-digit', minute: '2-digit' }) : '')
async function load(refresh = false) {
  if (!props.available || !props.active || !window.desktop) return
  const current = ++revision
  const requested = query.value, calendarQuery: UsageQuery = { ...requested, days: 365, date: undefined }
  const cached = usageDashboardLoader.peek(requested), calendar = usageDashboardLoader.peek(calendarQuery)
  if (cached && (cached.collectedAt !== null || cached.totals.records || cached.runs)) data.value = cached
  if (calendar) heatmapDays.value = calendar.daily
  loading.value = true; error.value = ''; errorTone.value = 'danger'
  heatmapLoading.value = true; heatmapError.value = ''
  if (!window.desktop.usageDashboard) { error.value = t('请重启 Kona 以加载用量看板。'); loading.value = false; heatmapLoading.value = false; return }
  const reading = usageDashboardLoader.read(requested)
  if (window.desktop.orchestrationTokenSavings) {
    void window.desktop.orchestrationTokenSavings(undefined, Number(days.value)).then(value => {
      if (alive && current === revision) tokenSavings.value = value
    }).catch(() => {})
  }
  // Fetch both views independently; the annual chart cannot delay the headline figures.
  void usageDashboardLoader.read(calendarQuery).then(value => {
    if (alive && current === revision) heatmapDays.value = value.daily
  }).catch(() => { if (alive && current === revision) heatmapError.value = t('活跃记录暂时无法读取') })
    .finally(() => { if (alive && current === revision) heatmapLoading.value = false })
  try {
    const result = await reading
    if (!alive || current !== revision) return
    if (result.collectedAt !== null || result.totals.records || result.runs) data.value = result
    if (alive && current === revision && project.value === 'all') externalProjects.value = result.projects.filter(p => p.id.startsWith('external:')).map(p => ({ value: p.id, label: p.label }))
  } catch (cause) {
    if (alive && current === revision) {
      errorTone.value = runtimeUpdateRequired(cause) ? 'warning' : 'danger'
      error.value = runtimeErrorMessage(cause, t('无法读取用量。')).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
    }
  }
  finally { if (alive && current === revision) { loading.value = false; if (refresh) void collect() } }
}
async function collect(force = false) {
  if (!props.available || !props.active || refreshing.value || !force && !usageDashboardLoader.shouldRefresh) return
  refreshing.value = true
  try {
    await usageDashboardLoader.refresh(query.value)
    if (alive && props.active && props.available) await load()
  } catch { if (alive && props.active) error.value = t('用量更新未完成，显示上次统计。') }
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
  <section class="usage-dashboard" :aria-label="t('用量看板')" :aria-busy="loading || refreshing || heatmapLoading">
    <header class="usage-heading overview-heading">
      <ActionButton class="mobile-only" variant="ghost" icon-only :label="t('打开会话导航')" shortcut="toggleNavigation" @click="emit('navigation')"><Menu aria-hidden="true" /></ActionButton>
      <h1>{{ t('用量') }}</h1>
      <BSegmentedControl
        v-model="section"
        :label="t('用量分区')"
        :options="[
          { value: 'usage', label: t('用量统计') },
          { value: 'benchmarks', label: t('效能基准') },
        ]"
      />
      <div v-if="section === 'usage'" class="usage-heading-actions">
        <span v-if="collected" class="usage-updated">{{ collected }} {{ t('更新') }}</span>
        <ActionButton variant="ghost" size="sm" icon-only :label="t('查看用量明细')" :hint="t('用量明细')" :disabled="!data" @click="showDetails()"><List aria-hidden="true" /></ActionButton>
        <ActionButton variant="ghost" size="sm" icon-only :label="t('用量与价格设置')" @click="emit('pricing')"><Settings aria-hidden="true" /></ActionButton>
        <BButton variant="ghost" size="sm" :disabled="loading || refreshing || !available" :aria-label="t('刷新用量')" @click="collect(true)"><BSpinner v-if="loading || refreshing" :label="t('正在更新用量')" size="sm" /><RefreshCw v-else aria-hidden="true" />{{ t('刷新') }}</BButton>
      </div>
    </header>
    <div v-if="section === 'benchmarks'" class="usage-benchmarks-shell">
      <BAlert v-if="connectionError" tone="danger" :title="connectionError" />
      <AgentBenchmarkPanel :snapshot="snapshot" />
    </div>
    <template v-else>
    <div class="usage-filters">
      <div class="usage-time-filters">
        <BSegmentedControl v-model="days" :label="t('统计时间')" :options="[{ value: '1', label: t('今天') }, { value: '7', label: t('7 天') }, { value: '30', label: t('30 天') }, { value: '90', label: t('90 天') }]" />
        <div v-if="selectedDate" class="usage-date-filter">
          <Calendar class="usage-date-icon" aria-hidden="true" />
          <span class="usage-date-label">{{ selectedDate }}</span>
          <BButton size="sm" variant="ghost" icon-only class="usage-date-clear" :title="t('清除日期筛选')" :aria-label="t('清除日期筛选')" @click="selectedDate = ''">
            <X aria-hidden="true" />
          </BButton>
        </div>
      </div>
      <div class="usage-selects">
        <BSelectButton v-model="scope" :label="t('统计范围')" :options="[{ value: 'all', label: t('本机用量') }, { value: 'kona', label: t('Kona 会话') }]" />
        <BPopover v-model:open="agentsOpen" :label="t('筛选 Agent')" :width="240">
          <template #trigger><BButton role="combobox" :aria-label="t('用量 Agent')" :aria-expanded="agentsOpen">{{ selectedAgents.length ? t('{0} 个 Agent', { 0: selectedAgents.length }) : t('所有 Agent') }}<ChevronDown aria-hidden="true" /></BButton></template>
          <div class="usage-agent-options"><BSearchField v-model="agentSearch" :label="t('搜索 Agent 来源')" hidden-label :placeholder="t('搜索来源')" /><BButton size="sm" variant="ghost" class="usage-agent-all" @click="selectedAgents = []; agent = 'all'">{{ t('所有 Agent') }}</BButton><BScrollArea class="usage-agent-list" :label="t('Agent 来源选项')"><BButton v-for="option in filteredAgents" :key="option.value" variant="ghost" class="usage-agent-option" role="checkbox" :aria-checked="selectedAgents.includes(option.value)" :data-selected="selectedAgents.includes(option.value) || undefined" @click="toggleAgent(option.value, !selectedAgents.includes(option.value))"><AgentIcon :agent="option.value" /><span>{{ option.label }}</span><Check v-if="selectedAgents.includes(option.value)" class="usage-agent-check" aria-hidden="true" /></BButton></BScrollArea></div>
        </BPopover>
        <BSelectButton v-model="project" :label="t('用量项目')" :options="projectOptions" />
      </div>
    </div>
    <BAlert v-if="error || connectionError" class="usage-alert" :tone="error ? errorTone : 'danger'" :title="error || connectionError" />
    <BScrollArea :label="t('用量统计')" class="usage-scroll">
      <div v-if="!data && (loading || refreshing)" class="usage-content usage-skeleton" role="status" aria-busy="true" :aria-label="t('正在读取本地用量…')">
        <section class="usage-metrics" aria-hidden="true">
          <article v-for="n in 4" :key="n" class="usage-card usage-metric usage-skeleton-metric">
            <div class="usage-metric-label">
              <BSkeleton shape="rectangle" class="usage-sk-metric-label" />
              <BSkeleton shape="rectangle" class="usage-sk-metric-change" />
            </div>
            <div class="usage-metric-body">
              <div class="usage-sk-metric-values">
                <BSkeleton shape="rectangle" class="usage-sk-metric-value" />
                <BSkeleton shape="rectangle" class="usage-sk-metric-caption" />
              </div>
              <BSkeleton shape="rectangle" class="usage-sk-sparkline" />
            </div>
          </article>
        </section>

        <section class="usage-card usage-skeleton-section" aria-hidden="true">
          <div class="usage-card-heading">
            <BSkeleton shape="rectangle" class="usage-sk-heading" />
            <BSkeleton shape="rectangle" class="usage-sk-heading-meta" />
          </div>
          <BSkeleton shape="rectangle" class="usage-sk-heatmap" />
        </section>

        <section class="usage-charts" aria-hidden="true">
          <section v-for="n in 2" :key="n" class="usage-card usage-trend">
            <div class="usage-card-heading">
              <BSkeleton shape="rectangle" class="usage-sk-heading-sm" />
              <BSkeleton shape="rectangle" class="usage-sk-segment" />
            </div>
            <BSkeleton shape="rectangle" class="usage-sk-chart" />
          </section>
        </section>

        <section class="usage-card usage-projects" aria-hidden="true">
          <div class="usage-card-heading">
            <BSkeleton shape="rectangle" class="usage-sk-heading-sm" />
            <BSkeleton shape="rectangle" class="usage-sk-action" />
          </div>
          <div class="usage-project-grid">
            <div v-for="n in 3" :key="n" class="usage-sk-project">
              <BSkeleton shape="rectangle" class="usage-sk-project-icon" />
              <div class="usage-sk-project-copy">
                <BSkeleton shape="rectangle" class="usage-sk-project-title" />
                <BSkeleton shape="rectangle" class="usage-sk-project-meta" />
                <BSkeleton shape="rectangle" class="usage-sk-project-bar" />
              </div>
            </div>
          </div>
        </section>
      </div>
      <div v-else-if="!data" class="usage-content">
        <section class="usage-card usage-placeholder" role="status">
          <div class="usage-placeholder-icon" aria-hidden="true">
            <BarChart3 v-if="available" />
            <Unplug v-else />
          </div>
          <strong>{{ available ? t('尚未读取用量') : t('连接后台后查看用量') }}</strong>
        </section>
      </div>
      <div v-else class="usage-content">
        <section class="usage-metrics" :aria-label="t('用量概览')">
          <article v-for="metric in metrics" :key="metric.id" class="usage-card usage-metric">
            <span class="usage-metric-label">{{ metric.label }}<span v-if="metric.change" class="usage-change" :title="t('对比 {0} 至 {1}', { 0: data.comparison.from, 1: data.comparison.to })">{{ metric.change }}</span></span>
            <div class="usage-metric-body"><div><BButton v-if="metric.id === 'cost'" variant="ghost" class="usage-metric-cost" :aria-label="t('查看费用明细')" @click="showDetails({}, t('费用明细'))"><strong>{{ metric.value }}</strong></BButton><strong v-else :data-usage-total="metric.id === 'total' ? '' : undefined">{{ metric.value }}</strong><small v-if="metric.caption" :data-local-currency="metric.id === 'cost' ? '' : undefined" :title="metric.id === 'cost' ? currency.rateLabel.value : undefined">{{ metric.caption }}</small></div>
              <svg viewBox="0 0 80 30" class="usage-sparkline" aria-hidden="true"><path :d="usageSparkline(metric.values)" fill="none" :stroke="metric.color" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" /></svg>
            </div>
          </article>
        </section>

        <section v-if="hasTokenSavings && tokenSavings" class="usage-card usage-savings" :aria-label="t('Kona 协作省流统计')">
          <div class="usage-card-heading">
            <h2 class="usage-savings-heading"><Sparkles aria-hidden="true" />{{ t('Kona 协作已为你节省') }}</h2>
            <div class="usage-savings-totals">
              <strong v-if="tokenSavings.totalTokensSaved > 0">~{{ formatSavingsTokens(tokenSavings.totalTokensSaved) }} Token</strong>
              <span v-if="tokenSavings.totalCostSavedUsd > 0" class="usage-savings-cost">{{ formatSavingsMoney(tokenSavings.totalCostSavedUsd) }}</span>
            </div>
          </div>
          <div class="usage-savings-grid">
            <div v-for="bucket in tokenSavings.buckets" :key="bucket.kind" class="usage-savings-item" :data-empty="bucket.count === 0 || undefined">
              <span class="usage-savings-label">{{ savingsBucketLabels[bucket.kind] }}</span>
              <strong>
                <template v-if="bucket.tokensSaved > 0">~{{ formatSavingsTokens(bucket.tokensSaved) }} Token</template>
                <template v-else-if="bucket.costSavedUsd > 0">{{ formatSavingsMoney(bucket.costSavedUsd) }}</template>
                <template v-else>—</template>
              </strong>
              <small>
                {{ t('{0} 次触发', { 0: bucket.count }) }}
                <template v-if="bucket.tokensSaved > 0 && bucket.costSavedUsd > 0"> · {{ formatSavingsMoney(bucket.costSavedUsd) }}</template>
              </small>
            </div>
          </div>
          <p class="usage-savings-note">{{ t('基于实际会话上下文与内置模型费率保守估算（暖缓存按缓存读取费率计价；主动回传主控自动扣减对应免唤醒节省）。') }}</p>
        </section>

        <UsageHeatmap :days="heatmapDays" :loading="heatmapLoading" :error="heatmapError" :selected-date="selectedDate" @select-date="selectedDate = selectedDate === $event ? '' : $event" />

        <section class="usage-charts" :aria-label="t('用量趋势')">
          <section class="usage-card usage-trend" :aria-label="t('Token 用量趋势')">
            <div class="usage-card-heading"><h2>{{ t('Token 用量') }}</h2><BSegmentedControl v-model="tokenView" :label="t('Token 展示方式')" :options="[{ value: 'total', label: t('全部') }, { value: 'detail', label: t('明细') }]" /></div>
            <div class="usage-trend-plot" @pointermove="moveTooltip">
              <BChart v-model:hidden-series="hiddenSeries" :label="t('每日 Token 用量')" :data="chart" :series="tokenSeries" kind="area" variant="overlap" :height="200" :show-label="false" :format-value="usageAxisNumber" @hover="hoveredTokenId = $event?.id ?? ''" @select="dayDetails($event.id)" />
            </div>
          </section>
          <section class="usage-card usage-trend" :aria-label="t('每日趋势')">
            <div class="usage-card-heading"><h2>{{ selectedDate || days === '1' ? t('小时趋势') : t('每日趋势') }}</h2><BSegmentedControl v-model="trendMetric" :label="t('每日趋势指标')" :options="[{ value: 'tokens', label: 'Token' }, { value: 'cost', label: t('费用') }]" /></div>
            <div class="usage-trend-plot" @pointermove="moveTooltip">
              <BChart :key="trendMetric" :label="t('每日用量与费用')" :data="chart" :series="trendSeries" kind="bar" :variant="trendMetric === 'tokens' ? 'stacked' : 'default'" legend="none" :height="200" :show-label="false" :format-value="trendMetric === 'cost' ? usageDollars : usageAxisNumber" @hover="hoveredTrendId = $event?.id ?? ''" @select="dayDetails($event.id)" />
            </div>
          </section>
        </section>

        <Teleport to="body">
          <UsageTrendTooltip v-if="hoveredTokenDay" v-bind="surfaceAttributes" class="usage-trend-hover-card" :style="tooltipStyle" :day="hoveredTokenDay" :label="selectedDate || days === '1' ? hoveredTokenDay.label : hoveredTokenDay.id" metric="tokens" />
          <UsageTrendTooltip v-if="hoveredTrendDay" v-bind="surfaceAttributes" class="usage-trend-hover-card" :style="tooltipStyle" :day="hoveredTrendDay" :label="selectedDate || days === '1' ? hoveredTrendDay.label : hoveredTrendDay.id" :metric="trendMetric" />
        </Teleport>

        <Teleport to="body">
          <UsageProjectTooltip v-if="hoveredProjectModel" v-bind="surfaceAttributes" class="usage-project-hover-card" :style="projectTooltipStyle" :project="hoveredProjectModel.project" :source="hoveredProjectModel.source" :model="hoveredProjectModel.model" :share="hoveredProjectModel.share" />
        </Teleport>

        <section class="usage-card usage-projects" :aria-label="t('项目分布')">
          <div class="usage-card-heading"><h2>{{ t('项目分布') }}</h2><div class="usage-detail-actions"><BButton variant="ghost" size="sm" @click="showDetails({}, projectOptions.find(p => p.value === project)?.label ?? t('项目用量'))">{{ t('明细') }}</BButton><BButton v-if="data.projects.length > 6" size="sm" variant="ghost" :aria-expanded="projectsExpanded" @click="projectsExpanded = !projectsExpanded">{{ projectsExpanded ? t('收起') : t('查看全部（{0}）', { 0: data.projects.length }) }}</BButton></div></div>
          <p v-if="!data.projects.length" class="usage-empty">{{ t('当前范围暂无项目用量') }}</p>
          <div v-else class="usage-project-grid">
            <BButton v-for="row in visibleProjects" :key="row.id" variant="ghost" class="usage-project" :aria-label="t('筛选项目 {0}', { 0: row.label })" @click="project = row.id">
              <FolderOpen aria-hidden="true" class="usage-folder" />
              <span class="usage-project-info"><span class="usage-project-title"><span :title="row.label">{{ row.label }}</span><span>{{ data.totals.tokens ? `${(row.tokens / data.totals.tokens * 100).toFixed(1)}%` : '—' }}</span></span>
                <span class="usage-project-meta">{{ amount(row) }} Token · {{ money(row) }}</span>
                <span class="usage-project-track" role="group" :aria-label="row.label + t(' 模型构成')"><i v-for="(model, modelIndex) in data.projectModels[row.id] ?? []" :key="model.id" role="img" :aria-label="model.label + '，' + amount(model) + ' Token，' + money(model)" :style="{ width: (row.tokens ? model.tokens / row.tokens * 100 : 0) + '%', background: projectModelColors[model.id] ?? 'var(--au-text-tertiary)' }" @pointerenter="showProjectTooltip($event, row, model)" @pointermove="showProjectTooltip($event, row, model)" @pointerleave="hoveredProjectModel = null" /></span>
              </span>
            </BButton>
          </div>
        </section>

        <section class="usage-distributions" :aria-label="t('用量分布')">
          <UsageDistribution :title="t('工具分布')" category="Agent" :rows="data.agents" agents @detail="showDetails({ agent: $event.id }, $event.label)" />
          <UsageDistribution :title="t('模型分布')" :category="t('模型')" :rows="data.models" @detail="showDetails({ model: $event.id }, $event.label)" />
        </section>

      </div>
    </BScrollArea>
    </template>
    <UsageDetailsSheet v-if="detailQuery" v-model:open="detailOpen" :query="detailQuery" :heading="detailHeading" @session="emit('session',$event)" />
  </section>
</template>

<style>
.usage-dashboard { min-width: 0; min-height: 0; display: flex; flex-direction: column; padding: 24px 24px 0; gap: 16px; background: var(--au-bg); }
/* Centered desktop content shell with 48px horizontal padding. */
.usage-heading { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; }
.usage-heading, .usage-filters, .usage-dashboard > .inspection-error, .usage-alert, .usage-content, .usage-benchmarks-shell { width: 100%; max-width: 864px; margin-inline: auto; box-sizing: border-box; }
.usage-benchmarks-shell { flex: 1; min-height: 0; display: flex; flex-direction: column; gap: 14px; padding-bottom: 24px; }
.usage-dashboard .usage-heading h1 { margin: 0; font-size: 22px; flex: none; }
.usage-heading-actions { display: flex; align-items: center; gap: 12px; margin-inline-start: auto; }
.usage-nav[aria-current] { background: var(--au-selection-surface); }
.usage-updated, .usage-quiet { font-size: 12px; color: var(--au-text-secondary); font-weight: 400; }
.usage-filters, .usage-selects { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; min-width: 0; }
.usage-filters { justify-content: space-between; }
.usage-filters .au-select-button { min-height: 32px; font-size: 12px; padding: 4px 10px; background: var(--au-surface); }
.usage-selects > [role='combobox'] { min-height: 32px; font-size: 12px; padding: 4px 10px; background: var(--au-surface); }
.usage-dashboard .au-segmented { padding: 2px; }
.usage-dashboard .au-segment { min-height: 26px; padding: 3px 12px; font-size: 12px; }
.usage-dashboard .au-segment-indicator, .usage-dashboard .au-segment[data-state='checked'] { background: var(--au-accent); color: var(--au-on-accent, white); }
.usage-dashboard .au-segmented[data-sliding] .au-segment[data-state='checked'] { background: transparent; }
.usage-scroll { flex: 1; min-height: 0; }
.usage-content { display: flex; flex-direction: column; gap: 14px; padding: 1px 1px 24px; container-type: inline-size; }
.usage-card { min-width: 0; border: 1px solid var(--au-line); border-radius: 16px; padding: 18px; background: var(--au-surface); }
.usage-card-heading { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 30px; margin-bottom: 14px; }
.usage-card-heading h2 { margin: 0; font-size: 14px; font-weight: 600; }
.usage-period { margin-left: 10px; font-size: 12px; font-weight: 400; color: var(--au-text-secondary); }
.usage-metrics { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; }
.usage-metric { padding: 13px 15px; min-height: 104px; display: flex; flex-direction: column; justify-content: space-between; gap: 12px; }
.usage-agent-options { display: grid; gap: 8px; }
.usage-agent-all.au-button { justify-content: center; min-height: 40px; background: var(--au-selection-surface); }
.usage-agent-list { max-height: min(60dvh, 480px); }
.usage-agent-list > .au-scroll-area-viewport > .au-scroll-area-content { display: grid; gap: 4px; }
.usage-agent-option.au-button { display: flex; justify-content: flex-start; width: 100%; min-width: 0; min-height: 44px; padding: 8px 10px; border-radius: 8px; gap: 10px; text-align: left; }
.usage-agent-option[data-selected] { background: var(--au-selection-surface); }
.usage-agent-option > .agent-icon, .usage-agent-option > .agent-icon-fallback { width: 20px; height: 20px; }
.usage-agent-option > span:nth-child(2) { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.usage-agent-check { width: 16px; height: 16px; flex: none; color: var(--au-accent); stroke-width: 2.5; }
.usage-time-filters { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; min-width: 0; }
.usage-date-filter { display: inline-flex; align-items: center; gap: 6px; height: 32px; padding: 0 5px 0 10px; border: 1px solid color-mix(in srgb, var(--au-accent) 28%, var(--au-line)); border-radius: 999px; background: var(--au-selection-surface); color: var(--au-text); font-size: 12px; font-weight: 500; font-variant-numeric: tabular-nums; box-sizing: border-box; }
.usage-date-icon { width: 13px; height: 13px; flex: none; color: var(--au-accent); }
.usage-date-label { white-space: nowrap; }
.usage-date-clear.au-button { width: 22px; min-width: 22px; height: 22px; min-height: 22px; padding: 0; border-radius: 999px; color: var(--au-text-secondary); }
.usage-date-clear.au-button:hover { background: color-mix(in srgb, var(--au-accent) 14%, transparent); color: var(--au-text); }
.usage-date-clear svg { width: 13px; height: 13px; }
.usage-change { margin-left: auto; color: var(--au-text-secondary); font-variant-numeric: tabular-nums; font-size: 12px; }
.usage-metric-label { display: flex; justify-content: space-between; gap: 5px; font-size: 12px; font-weight: 500; color: var(--au-text-secondary); }
.usage-metric-body { display: flex; align-items: flex-end; gap: 8px; min-width: 0; }
.usage-metric-body > div { flex: 1; min-width: 0; min-height: 54px; }
.usage-metric strong { display: block; font-size: clamp(22px, 2.2vw, 28px); line-height: 1.1; font-weight: 650; letter-spacing: -.035em; font-variant-numeric: tabular-nums; white-space: nowrap; }
.usage-metric-cost.au-button[data-variant='ghost'] { min-height: 0; padding: 0; border-radius: 4px; justify-content: flex-start; color: var(--au-text); }
.usage-metric small { display: block; font-size: 12px; color: var(--au-text-secondary); margin-top: 7px; white-space: nowrap; }
.usage-sparkline { width: 66px; height: 30px; flex: none; margin-bottom: 1px; }
.usage-charts, .usage-distributions { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }
.usage-trend .au-chart { margin: 0; gap: 10px; }
.usage-trend-plot { position: relative; min-width: 0; }
.usage-trend-plot .v-charts-tooltip-wrapper { display: none !important; }
.usage-trend-hover-card, .usage-project-hover-card { position: fixed; pointer-events: none; }
.usage-trend .au-chart-legend { font-size: 12px; gap: 12px; }
.usage-trend .recharts-cartesian-axis-tick-value { font-size: 12px; }
.usage-project-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
.usage-project.au-button { min-width: 0; height: auto; padding: 12px; border-radius: 10px; background: var(--au-surface-muted); gap: 12px; white-space: normal; text-align: left; }
.usage-project .usage-folder { width: 30px; height: 30px; color: var(--au-accent); stroke-width: 1.5; fill: color-mix(in srgb, var(--au-accent) 12%, transparent); }
.usage-project-info { display: flex; flex: 1; min-width: 0; flex-direction: column; gap: 6px; }
.usage-project-title { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; font-size: 13px; }
.usage-project-title > :first-child { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.usage-project-title > :last-child { flex-shrink: 0; font-size: 12px; font-weight: 400; }
.usage-project-meta { font-size: 12px; color: var(--au-text-secondary); font-weight: 400; }
.usage-project-track { display: flex; height: 3px; border-radius: 3px; background: var(--au-line); overflow: hidden; }
.usage-project-track i { display: block; height: 100%; border-radius: inherit; }
.usage-empty { padding: 32px 0; text-align: center; font-size: 12px; color: var(--au-text-secondary); }
.usage-placeholder { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 12px; min-height: clamp(220px, 34dvh, 320px); padding: 48px 24px; text-align: center; }
.usage-placeholder-icon { width: 44px; height: 44px; border-radius: 12px; display: grid; place-items: center; background: var(--au-surface-muted); border: 1px solid var(--au-line); color: var(--au-text-secondary); }
.usage-placeholder-icon svg { width: 20px; height: 20px; stroke-width: 1.75; }
.usage-placeholder strong { font-size: 14px; font-weight: 550; color: var(--au-text); }
.usage-skeleton .au-skeleton[data-shape='rectangle'] .au-skeleton-block { min-height: 0; }
.usage-skeleton .usage-metric-body > .usage-sk-sparkline { flex: 0 0 56px; min-height: 0; }
.usage-sk-metric-label { width: 54%; }
.usage-sk-metric-label .au-skeleton-block { height: 12px; border-radius: 5px; }
.usage-sk-metric-change { width: 34px; flex: none; }
.usage-sk-metric-change .au-skeleton-block { height: 12px; border-radius: 5px; }
.usage-sk-metric-values { display: grid; gap: 8px; align-content: end; }
.usage-sk-metric-value { width: 72%; }
.usage-sk-metric-value .au-skeleton-block { height: 26px; border-radius: 7px; }
.usage-sk-metric-caption { width: 52%; }
.usage-sk-metric-caption .au-skeleton-block { height: 12px; border-radius: 5px; }
.usage-sk-sparkline { width: 56px; flex: none; }
.usage-sk-sparkline .au-skeleton-block { height: 28px; border-radius: 6px; }
.usage-sk-heading { width: 120px; }
.usage-sk-heading .au-skeleton-block { height: 16px; border-radius: 6px; }
.usage-sk-heading-sm { width: 92px; }
.usage-sk-heading-sm .au-skeleton-block { height: 16px; border-radius: 6px; }
.usage-sk-heading-meta { width: 136px; }
.usage-sk-heading-meta .au-skeleton-block { height: 14px; border-radius: 5px; }
.usage-sk-segment { width: 96px; }
.usage-sk-segment .au-skeleton-block { height: 26px; border-radius: 8px; }
.usage-sk-action { width: 48px; }
.usage-sk-action .au-skeleton-block { height: 22px; border-radius: 6px; }
.usage-sk-heatmap .au-skeleton-block { height: 108px; border-radius: 10px; }
.usage-sk-chart .au-skeleton-block { height: 196px; border-radius: 10px; }
.usage-sk-project { display: flex; align-items: center; gap: 12px; padding: 12px; border-radius: 10px; background: var(--au-surface-muted); min-width: 0; }
.usage-sk-project-icon { width: 30px; flex: none; }
.usage-sk-project-icon .au-skeleton-block { height: 30px; border-radius: 7px; }
.usage-sk-project-copy { display: grid; gap: 7px; flex: 1; min-width: 0; }
.usage-sk-project-title { width: 68%; }
.usage-sk-project-title .au-skeleton-block { height: 13px; border-radius: 5px; }
.usage-sk-project-meta { width: 82%; }
.usage-sk-project-meta .au-skeleton-block { height: 11px; border-radius: 5px; }
.usage-sk-project-bar .au-skeleton-block { height: 4px; border-radius: 4px; }
.usage-savings { display: grid; gap: 12px; border-color: color-mix(in srgb, var(--au-success, var(--au-accent)) 28%, var(--au-line)); }
.usage-savings-heading { display: inline-flex; align-items: center; gap: 6px; }
.usage-savings-heading svg { width: 15px; height: 15px; color: var(--au-success, var(--au-accent)); }
.usage-savings-totals { display: inline-flex; align-items: baseline; gap: 10px; font-variant-numeric: tabular-nums; }
.usage-savings-totals strong { font-size: 18px; font-weight: 650; color: var(--au-text); }
.usage-savings-cost { font-size: 14px; font-weight: 600; color: var(--au-success, var(--au-accent)); }
.usage-savings-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; }
.usage-savings-item { display: grid; gap: 3px; padding: 10px 12px; border: 1px solid var(--au-line); border-radius: 10px; background: var(--au-bg); min-width: 0; }
.usage-savings-item[data-empty] { opacity: 0.55; }
.usage-savings-label { font-size: 12px; color: var(--au-text-secondary); }
.usage-savings-item strong { font-size: 15px; font-weight: 600; font-variant-numeric: tabular-nums; color: var(--au-text); }
.usage-savings-item small { font-size: 11.5px; color: var(--au-text-tertiary); font-variant-numeric: tabular-nums; }
.usage-savings-note { margin: 0; font-size: 11.5px; color: var(--au-text-tertiary); line-height: 1.45; }
@container (min-width: 768px) {
  .usage-metric strong { font-size: 24px; }
  .usage-sparkline { width: 42px; }
}
@media (max-width: 1200px) { .usage-sparkline { width: 42px; } .usage-project-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 980px) { .usage-metrics { grid-template-columns: repeat(2, minmax(0, 1fr)); } .usage-savings-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } .usage-sparkline { width: 66px; } }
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
  .usage-placeholder { min-height: 200px; padding: 36px 18px; }
  .usage-metric { padding: 13px 12px; }
  .usage-metric strong { font-size: 24px; }
  .usage-metric small { font-size: 12px; }
  .usage-sparkline { width: 36px; height: 24px; }
  .usage-charts, .usage-distributions, .usage-project-grid { grid-template-columns: minmax(0, 1fr); }
}
</style>
