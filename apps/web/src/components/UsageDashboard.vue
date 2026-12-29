<script setup lang="ts">
import { t, liveI18n, intlLocale } from '../i18n'
import ActionButton from './ActionButton.vue'
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { Menu, X, ChevronDown, Check, Sparkles, Unplug, BarChart3 } from '@lucide/vue'
import { BAlert, BButton, BDatePicker, BSearchField, BPopover, BChart, BScrollArea, BSegmentedControl, BSelectButton, BSkeleton, useBContext } from '@buddy-ui/vue'
import { runtimeErrorMessage, runtimeUpdateRequired } from '@kona/shared/runtime'
import AgentIcon from './AgentIcon.vue'
import UsageDistribution from './UsageDistribution.vue'
import UsageHeatmap from './UsageHeatmap.vue'
import UsageModelIcon from './UsageModelIcon.vue'
import UsageProjectChart from './UsageProjectChart.vue'
import UsageTrendTooltip from './UsageTrendTooltip.vue'
import { useCurrency } from '../currency'
import { usageDashboardLoader } from '../usage-dashboard-loader'
import { usageAmount as amount, usageMoney as money, usageNumber as number, usageAxisNumber, usageDollars, usageUnknown, usageSparkline, usageChartColors, usageRequests, usageCacheRate, usageBreakdown } from '../usage-presentation'
import type { CalendarValue, ChartSeries, DatePickerPreset, DateRangeValue } from '@buddy-ui/vue'
import type { Snapshot } from '@kona/shared/protocol'
import type { TokenSavingsKind, TokenSavingsSummary } from '@kona/shared/orchestration'
import { USAGE_AGENT_LABELS, canonicalUsageAgent, type UsageDashboard, type UsageQuery, type UsageDay } from '@kona/shared/usage-dashboard'

const props = defineProps<{ snapshot: Snapshot; available: boolean; active: boolean; connectionError: string }>()
const emit = defineEmits<{ navigation: [] }>()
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
const heatmapDays = ref<UsageDay[]>([]), heatmapError = ref('')
const selectedDate = ref(''), customRange = ref<DateRangeValue | null>(null), selectedAgents = ref<string[]>([]), selectedModel = ref(''), agentsOpen = ref(false), agentSearch = ref('')
const desktopDatePicker = ref(typeof window !== 'undefined' ? window.matchMedia('(min-width: 768px)').matches : true)
let datePickerMedia: MediaQueryList | undefined
function syncDatePickerLayout(event?: MediaQueryListEvent) {
  desktopDatePicker.value = event ? event.matches : Boolean(datePickerMedia?.matches)
}
const hiddenSeries = ref<string[]>([])
const externalProjects = ref<{ value: string; label: string }[]>([])
let revision = 0, alive = true, timer: ReturnType<typeof setInterval> | undefined
const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
const todayIso = computed(() => {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(Date.now())
  return ['year', 'month', 'day'].map(key => parts.find(p => p.type === key)!.value).join('-')
})
function shiftIsoDate(iso: string, deltaDays: number): string {
  return new Date(Date.parse(`${iso}T12:00:00Z`) + deltaDays * 86400000).toISOString().slice(0, 10)
}
function previousMonthStart(iso: string): string {
  const year = Number(iso.slice(0, 4))
  const month = Number(iso.slice(5, 7))
  const prevYear = month === 1 ? year - 1 : year
  const prevMonth = month === 1 ? 12 : month - 1
  return `${prevYear}-${String(prevMonth).padStart(2, '0')}-01`
}
const hasDateFilter = computed(() => Boolean(selectedDate.value || customRange.value))
const activePreset = computed(() => hasDateFilter.value ? '' : days.value)
const isSingleDay = computed(() =>
  Boolean(selectedDate.value)
  || Boolean(customRange.value && customRange.value.start === customRange.value.end)
  || (!customRange.value && days.value === '1'),
)
const datePickerValue = computed<DateRangeValue>(() =>
  selectedDate.value
    ? { start: selectedDate.value, end: selectedDate.value }
    : customRange.value
      ? { ...customRange.value }
      : { start: '', end: '' },
)
const datePickerIsoLabel = computed(() => {
  const { start, end } = datePickerValue.value
  if (!start) return undefined
  return end && end !== start ? `${start} – ${end}` : start
})
const datePickerReferenceDate = computed<string | undefined>(() => {
  const start = datePickerValue.value.start
  if (!desktopDatePicker.value) return start || undefined
  if (!start || start.slice(0, 7) === todayIso.value.slice(0, 7)) return previousMonthStart(todayIso.value)
  return start
})
const datePresets = computed<DatePickerPreset[]>(() => {
  const today = todayIso.value
  const yesterday = shiftIsoDate(today, -1)
  const utcDay = new Date(Date.parse(`${today}T12:00:00Z`)).getUTCDay()
  const weekday = (utcDay + 6) % 7
  const thisWeekStart = shiftIsoDate(today, -weekday)
  const lastWeekStart = shiftIsoDate(thisWeekStart, -7)
  const lastWeekEnd = shiftIsoDate(thisWeekStart, -1)
  const year = Number(today.slice(0, 4))
  const month = Number(today.slice(5, 7))
  const thisMonthStart = `${year}-${String(month).padStart(2, '0')}-01`
  const lastMonthStart = previousMonthStart(today)
  const lastMonthEnd = new Date(Date.UTC(year, month - 1, 0, 12)).toISOString().slice(0, 10)
  return [
    { label: t('昨天'), value: { start: yesterday, end: yesterday } },
    { label: t('本周'), value: { start: thisWeekStart, end: today } },
    { label: t('上周'), value: { start: lastWeekStart, end: lastWeekEnd } },
    { label: t('本月'), value: { start: thisMonthStart, end: today } },
    { label: t('上月'), value: { start: lastMonthStart, end: lastMonthEnd } },
    { label: t('近 {0} 天', { 0: 14 }), value: { start: shiftIsoDate(today, -13), end: today } },
  ]
})
function selectPreset(next: string) {
  days.value = next
  selectedDate.value = ''
  customRange.value = null
}
function selectHeatmapDate(next: string) {
  customRange.value = null
  selectedDate.value = selectedDate.value === next ? '' : next
}
function onDatePickerUpdate(value: CalendarValue) {
  if (typeof value === 'string') return
  if (value.start && value.end) {
    customRange.value = { start: value.start, end: value.end }
    selectedDate.value = ''
  } else {
    clearDateFilter()
  }
}
function clearDateFilter() {
  selectedDate.value = ''
  customRange.value = null
}
function toggleDistributionAgent(rowId: string) {
  const id = canonicalUsageAgent(rowId)
  agent.value = 'all'
  selectedAgents.value = selectedAgents.value.length === 1 && selectedAgents.value[0] === id ? [] : [id]
}
function toggleDistributionModel(rowId: string) {
  selectedModel.value = selectedModel.value === rowId ? '' : rowId
}
function toggleProjectFilter(projectId: string) {
  project.value = project.value === projectId ? 'all' : projectId
}
const query = computed<UsageQuery>(() => ({
  days: Number(days.value) as UsageQuery['days'],
  timeZone,
  agent: agent.value === 'all' ? '' : agent.value,
  project: project.value === 'all' ? '' : project.value,
  scope: scope.value as 'all' | 'kona',
  date: selectedDate.value || undefined,
  startDate: selectedDate.value ? undefined : customRange.value?.start || undefined,
  endDate: selectedDate.value ? undefined : customRange.value?.end || undefined,
  model: selectedModel.value || undefined,
  agents: [...selectedAgents.value],
}))
const projectOptions = computed(() => [{ value: 'all', label: t('所有项目') }, ...props.snapshot.projects.map(p => ({ value: p.id, label: p.name })), ...externalProjects.value])
const agentOptions = computed(() => {
  const entries = new Map<string, { value: string; label: string }>()
  const labelFor = (id: string) => {
    const canonical = canonicalUsageAgent(id)
    const configured = props.snapshot.agents.find(a => canonicalUsageAgent(a.id) === canonical)
    return configured?.name ?? USAGE_AGENT_LABELS[canonical] ?? USAGE_AGENT_LABELS[id] ?? id
  }
  const addOption = (id: string) => {
    const canonical = canonicalUsageAgent(id)
    if (!entries.has(canonical)) entries.set(canonical, { value: canonical, label: labelFor(canonical) })
  }
  for (const item of props.snapshot.agents) {
    if (item.supported && item.installed && item.transport !== 'application') addOption(item.id)
  }
  const detected = data.value?.availableAgents ?? data.value?.agents.map(row => row.id) ?? []
  for (const id of detected) addOption(id)
  if (scope.value === 'kona') {
    for (const session of props.snapshot.sessions) addOption(session.agentId)
  }
  for (const id of selectedAgents.value) addOption(id)
  return [
    { value: 'all', label: t('所有 Agent') },
    ...[...entries.values()]
      .sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: 'base' }) || a.label.localeCompare(b.label)),
  ]
})
const showAgentSearch = computed(() => agentOptions.value.length > 7)
const selectedAgentLabel = computed(() => {
  if (!selectedAgents.value.length) return t('所有 Agent')
  if (selectedAgents.value.length === 1) {
    const id = selectedAgents.value[0]!
    return agentOptions.value.find(option => option.value === id)?.label ?? USAGE_AGENT_LABELS[id] ?? id
  }
  return t('{0} 个 Agent', { 0: selectedAgents.value.length })
})
const filteredAgents = computed(() => {
  const list = agentOptions.value.slice(1)
  if (!showAgentSearch.value) return list
  const term = agentSearch.value.trim().toLowerCase()
  return term ? list.filter(option => option.label.toLowerCase().includes(term)) : list
})
const trendRows = computed(() => isSingleDay.value ? data.value?.hourly ?? [] : data.value?.daily ?? [])
const crossYearChart = computed(() => {
  const rows = trendRows.value
  return rows.length > 1 && rows[0]!.id.slice(0, 4) !== rows.at(-1)!.id.slice(0, 4)
})
const hoveredTokenId = ref(''), hoveredTrendId = ref('')
const hoveredTokenDay = computed(() => trendRows.value.find(day => day.id === hoveredTokenId.value))
const hoveredTrendDay = computed(() => trendRows.value.find(day => day.id === hoveredTrendId.value))
const tooltipPosition = ref({ x: 12, y: 12 })
function moveTooltip(event: PointerEvent) {
  const tooltip = document.querySelector<HTMLElement>('.usage-trend-hover-card')
  const width = tooltip?.offsetWidth || Math.min(288, window.innerWidth - 24), height = tooltip?.offsetHeight || 280
  const left = event.clientX + width + 24 > window.innerWidth ? event.clientX - width - 12 : event.clientX + 12
  const top = event.clientY + height + 24 > window.innerHeight ? event.clientY - height - 12 : event.clientY + 12
  tooltipPosition.value = { x: Math.round(Math.max(12, Math.min(left, window.innerWidth - width - 12))), y: Math.round(Math.max(12, Math.min(top, window.innerHeight - height - 12))) }
}
const tooltipStyle = computed(() => ({ left: tooltipPosition.value.x + 'px', top: tooltipPosition.value.y + 'px' }))
const chart = computed(() => trendRows.value.map(day => {
  const split = usageBreakdown(day)
  return { id: day.id, label: isSingleDay.value ? day.label : crossYearChart.value ? day.id.slice(2).replace(/-/g, '/') : day.id.slice(5).replace('-', '/'), values: {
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
function usageChanged() { usageDashboardLoader.invalidate(); void load() }
let unsubscribeUsage: (() => void) | undefined
onMounted(() => { unsubscribeUsage = window.desktop?.onChange?.(notice => { if (notice.reason === 'usage-pricing') usageChanged() }) })
onUnmounted(() => unsubscribeUsage?.())
async function load(refresh = false) {
  if (!props.available || !props.active || !window.desktop) return
  const current = ++revision
  const requested = query.value, calendarQuery: UsageQuery = { ...requested, days: 365, date: undefined, startDate: undefined, endDate: undefined }
  const cached = usageDashboardLoader.peek(requested), calendar = usageDashboardLoader.peek(calendarQuery)
  if (cached && (cached.collectedAt !== null || cached.totals.records || cached.runs)) data.value = cached
  if (calendar) heatmapDays.value = calendar.daily
  loading.value = true; error.value = ''; errorTone.value = 'danger'
  heatmapLoading.value = true; heatmapError.value = ''
  if (!window.desktop.usageDashboard) { error.value = t('请重启 Kona 以加载用量看板。'); loading.value = false; heatmapLoading.value = false; return }
  const reading = usageDashboardLoader.read(requested)
  if (window.desktop.orchestrationTokenSavings) {
    const savingsDays = customRange.value
      ? Math.max(1, Math.min(365, Math.floor((Date.parse(`${customRange.value.end}T12:00:00Z`) - Date.parse(`${customRange.value.start}T12:00:00Z`)) / 86400000) + 1))
      : days.value === '0' ? undefined : Number(days.value)
    void window.desktop.orchestrationTokenSavings(undefined, savingsDays).then(value => {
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
watch(showAgentSearch, visible => { if (!visible) agentSearch.value = '' })
function toggleAgent(value: string, checked: boolean) { agent.value = 'all'; selectedAgents.value = checked ? [...selectedAgents.value, value] : selectedAgents.value.filter(id => id !== value) }
watch(query, () => { void load() })
watch(() => JSON.stringify([props.snapshot.projects, props.snapshot.sessions.map(session => [session.id, session.projectId, session.nativeId, session.profileId, session.cwd, session.title])]), (value, previous) => { usageDashboardLoader.setContext(value); if (previous !== undefined) void load() }, { immediate: true })
watch(() => [props.available, props.active], () => { if (props.active && props.available) void load(true); else { revision++; loading.value = false; heatmapLoading.value = false } })
function activate() { if (!document.hidden) void load(true) }
onMounted(() => {
  datePickerMedia = window.matchMedia('(min-width: 768px)')
  syncDatePickerLayout()
  datePickerMedia.addEventListener('change', syncDatePickerLayout)
  void load(true)
  document.addEventListener('visibilitychange', activate)
  timer = setInterval(() => { if (!document.hidden && !loading.value && !refreshing.value) void load(true) }, 60000)
})
onUnmounted(() => {
  alive = false
  revision++
  clearInterval(timer)
  document.removeEventListener('visibilitychange', activate)
  datePickerMedia?.removeEventListener('change', syncDatePickerLayout)
})
</script>

<template>
  <section class="usage-dashboard" :aria-label="t('用量看板')" :aria-busy="loading || refreshing || heatmapLoading">
    <div class="usage-main-shell">
    <div class="usage-filters">
      <div class="usage-time-filters">
        <ActionButton class="mobile-only" variant="ghost" icon-only :label="t('打开会话导航')" shortcut="toggleNavigation" @click="emit('navigation')"><Menu aria-hidden="true" /></ActionButton>
        <BSegmentedControl :model-value="activePreset" :label="t('统计时间')" :options="[{ value: '1', label: t('今天') }, { value: '7', label: t('7 天') }, { value: '30', label: t('30 天') }, { value: '90', label: t('90 天') }, { value: '0', label: t('全部') }]" @update:model-value="selectPreset" />
        <div class="usage-date-picker-wrap" :data-active="hasDateFilter || undefined">
          <BDatePicker
            :model-value="datePickerValue"
            :data-iso-label="datePickerIsoLabel"
            :label="t('自定义')"
            hidden-label
            mode="range"
            commit-mode="confirm"
            :number-of-months="desktopDatePicker ? 2 : 1"
            v-bind="datePickerReferenceDate ? { referenceDate: datePickerReferenceDate } : {}"
            :max="todayIso"
            :locale="intlLocale()"
            :presets="datePresets"
            :placeholder="t('自定义')"
            clearable
            :clear-label="t('清除日期筛选')"
            @update:model-value="onDatePickerUpdate"
            @clear="clearDateFilter"
          />
        </div>
      </div>
      <div class="usage-selects">
        <div class="usage-select-slot">
          <BSelectButton v-model="scope" :label="t('统计范围')" :options="[{ value: 'all', label: t('本机用量') }, { value: 'kona', label: t('Kona 会话') }]" />
        </div>
        <div class="usage-select-slot">
          <BPopover v-model:open="agentsOpen" :label="t('筛选 Agent')" :width="240">
            <template #trigger><BButton role="combobox" :aria-label="t('用量 Agent')" :aria-expanded="agentsOpen">{{ selectedAgentLabel }}<ChevronDown aria-hidden="true" /></BButton></template>
            <div class="usage-agent-options"><BSearchField v-if="showAgentSearch" v-model="agentSearch" :label="t('搜索 Agent 来源')" hidden-label :placeholder="t('搜索来源')" /><BButton size="sm" variant="ghost" class="usage-agent-all" @click="selectedAgents = []; agent = 'all'">{{ t('所有 Agent') }}</BButton><BScrollArea class="usage-agent-list" :label="t('Agent 来源选项')"><BButton v-for="option in filteredAgents" :key="option.value" variant="ghost" class="usage-agent-option" role="checkbox" :aria-checked="selectedAgents.includes(option.value)" :data-selected="selectedAgents.includes(option.value) || undefined" @click="toggleAgent(option.value, !selectedAgents.includes(option.value))"><AgentIcon :agent="option.value" /><span>{{ option.label }}</span><Check v-if="selectedAgents.includes(option.value)" class="usage-agent-check" aria-hidden="true" /></BButton></BScrollArea></div>
          </BPopover>
        </div>
        <div v-show="selectedModel" class="usage-model-filter" :title="selectedModel === 'unknown' ? t('未知模型') : selectedModel">
          <UsageModelIcon v-if="selectedModel" :model="selectedModel" />
          <span class="usage-model-filter-label">{{ selectedModel === 'unknown' ? t('未知模型') : selectedModel }}</span>
          <BButton size="sm" variant="ghost" icon-only class="usage-date-clear" :aria-label="t('清除')" @click="selectedModel = ''">
            <X aria-hidden="true" />
          </BButton>
        </div>
        <div class="usage-select-slot">
          <BSelectButton v-model="project" :label="t('用量项目')" :options="projectOptions" />
        </div>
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
          <div class="usage-sk-project-chart">
            <BSkeleton shape="circle" class="usage-sk-project-donut" />
            <div class="usage-sk-project-bars">
              <div v-for="n in 5" :key="n" class="usage-sk-project-row">
                <BSkeleton shape="rectangle" class="usage-sk-project-name" />
                <BSkeleton shape="rectangle" class="usage-sk-project-bar" />
                <BSkeleton shape="rectangle" class="usage-sk-project-val" />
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
            <span class="usage-metric-label">{{ metric.label }}<span v-if="metric.change" class="usage-change" :aria-description="t('对比 {0} 至 {1}', { 0: data.comparison.from, 1: data.comparison.to })">{{ metric.change }}</span></span>
            <div class="usage-metric-body"><div><strong :data-usage-total="metric.id === 'total' ? '' : undefined">{{ metric.value }}</strong><small v-if="metric.caption" :data-local-currency="metric.id === 'cost' ? '' : undefined" :aria-description="metric.id === 'cost' ? currency.rateLabel.value : undefined">{{ metric.caption }}</small></div>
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

        <UsageHeatmap :days="heatmapDays" :loading="heatmapLoading" :error="heatmapError" :selected-date="selectedDate" @select-date="selectHeatmapDate" />

        <section class="usage-charts" :aria-label="t('用量趋势')">
          <section class="usage-card usage-trend" :aria-label="t('Token 用量趋势')">
            <div class="usage-card-heading"><h2>{{ t('Token 用量') }}</h2><BSegmentedControl v-model="tokenView" :label="t('Token 展示方式')" :options="[{ value: 'total', label: t('全部') }, { value: 'detail', label: t('明细') }]" /></div>
            <div class="usage-trend-plot" @pointermove="moveTooltip">
              <BChart v-model:hidden-series="hiddenSeries" :label="t('每日 Token 用量')" :data="chart" :series="tokenSeries" kind="area" variant="overlap" :height="200" :show-label="false" :format-value="usageAxisNumber" @hover="hoveredTokenId = $event?.id ?? ''" @select="!isSingleDay && selectHeatmapDate($event.id.slice(0, 10))" />
            </div>
          </section>
          <section class="usage-card usage-trend" :aria-label="t('每日趋势')">
            <div class="usage-card-heading"><h2>{{ isSingleDay ? t('小时趋势') : t('每日趋势') }}</h2><BSegmentedControl v-model="trendMetric" :label="t('每日趋势指标')" :options="[{ value: 'tokens', label: 'Token' }, { value: 'cost', label: t('费用') }]" /></div>
            <div class="usage-trend-plot" @pointermove="moveTooltip">
              <BChart :key="trendMetric" :label="t('每日用量与费用')" :data="chart" :series="trendSeries" kind="bar" :variant="trendMetric === 'tokens' ? 'stacked' : 'default'" legend="none" :height="200" :show-label="false" :format-value="trendMetric === 'cost' ? usageDollars : usageAxisNumber" @hover="hoveredTrendId = $event?.id ?? ''" @select="!isSingleDay && selectHeatmapDate($event.id.slice(0, 10))" />
            </div>
          </section>
        </section>

        <Teleport to="body">
          <UsageTrendTooltip v-if="hoveredTokenDay" v-bind="surfaceAttributes" class="usage-trend-hover-card" :style="tooltipStyle" :day="hoveredTokenDay" :label="isSingleDay ? hoveredTokenDay.label : hoveredTokenDay.id" metric="tokens" />
          <UsageTrendTooltip v-if="hoveredTrendDay" v-bind="surfaceAttributes" class="usage-trend-hover-card" :style="tooltipStyle" :day="hoveredTrendDay" :label="isSingleDay ? hoveredTrendDay.label : hoveredTrendDay.id" :metric="trendMetric" />
        </Teleport>

        <UsageProjectChart
          :rows="data.projects"
          :project-models="data.projectModels"
          :totals="data.totals"
          :selected-id="project === 'all' ? '' : project"
          @select="toggleProjectFilter"
        />

        <section class="usage-distributions" :aria-label="t('用量分布')">
          <UsageDistribution :title="t('工具分布')" category="Agent" :rows="data.agents" agents :selected-ids="selectedAgents" @select="toggleDistributionAgent($event.id)" />
          <UsageDistribution :title="t('模型分布')" :category="t('模型')" :rows="data.models" :selected-ids="selectedModel ? [selectedModel] : []" @select="toggleDistributionModel($event.id)" />
        </section>

      </div>
    </BScrollArea>
    </div>
  </section>
</template>

<style>
.usage-dashboard { min-width: 0; min-height: 0; display: flex; flex-direction: column; padding: 24px 24px 0; gap: 16px; background: var(--au-bg); }
/* Centered desktop content shell with 48px horizontal padding. */
.usage-filters, .usage-dashboard > .inspection-error, .usage-alert, .usage-content { width: 100%; max-width: 864px; margin-inline: auto; box-sizing: border-box; }
.usage-main-shell { flex: 1; min-height: 0; display: flex; flex-direction: column; gap: 16px; }
.usage-nav[aria-current] { background: var(--au-selection-surface); }
.usage-quiet { font-size: 12px; color: var(--au-text-secondary); font-weight: 400; }
.usage-filters, .usage-selects { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; min-width: 0; }
.usage-filters { justify-content: space-between; }
.usage-select-slot { display: flex; min-width: 0; }
.usage-filters .au-select-button { min-height: 38px; font-size: 12px; padding: 6px 12px; background: var(--au-surface); }
.usage-selects [role='combobox'] { min-height: 38px; font-size: 12px; padding: 6px 12px; background: var(--au-surface); }
.usage-select-slot > .au-select-button, .usage-select-slot > [role='combobox'] { width: 100%; }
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
.usage-date-picker-wrap {
  flex: none;
  --au-control-height: 32px;
  --au-hit-height: 28px;
  --au-control-padding: 10px;
  --au-type-control: 12px;
  --au-icon-size: 14px;
}
.usage-date-picker-wrap .au-field-frame { min-height: 32px; background: var(--au-surface); }
.usage-date-picker-wrap[data-active] .au-field-frame {
  background: var(--au-selection-surface);
  --au-field-border: color-mix(in srgb, var(--au-accent) 28%, var(--au-line));
}
.usage-date-picker-wrap .au-date-trigger {
  min-height: 32px;
  padding: 4px 10px;
  gap: 7px;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}
.usage-date-picker-wrap .au-date-trigger [data-placeholder] { color: var(--au-text-secondary); }
.usage-date-picker-wrap .au-date-trigger:not([data-iso-label]) { padding-inline: 8px; gap: 0; }
.usage-date-picker-wrap .au-date-trigger:not([data-iso-label]) > span[data-placeholder] { display: none; }
.usage-date-picker-wrap .au-date-trigger[data-iso-label] > span:not([data-placeholder]) { display: none; }
.usage-date-picker-wrap .au-date-trigger[data-iso-label]::before { content: attr(data-iso-label); }
.usage-date-picker-wrap .au-date-trigger svg { width: 14px; height: 14px; color: var(--au-text-secondary); }
.usage-date-picker-wrap[data-active] .au-date-trigger svg { color: var(--au-accent); }
.usage-date-picker-wrap .au-field-clear { min-width: 28px; min-height: 28px; }
.usage-date-clear.au-button { width: 22px; min-width: 22px; height: 22px; min-height: 22px; padding: 0; border-radius: 999px; color: var(--au-text-secondary); }
.usage-date-clear.au-button:hover { background: color-mix(in srgb, var(--au-accent) 14%, transparent); color: var(--au-text); }
.usage-date-clear svg { width: 13px; height: 13px; }
.usage-model-filter { display: inline-flex; align-items: center; gap: 6px; height: 32px; max-width: 180px; padding: 0 4px 0 9px; border: 1px solid color-mix(in srgb, var(--au-accent) 28%, var(--au-line)); border-radius: 999px; background: var(--au-selection-surface); color: var(--au-text); font-size: 12px; font-weight: 500; box-sizing: border-box; --au-icon-size: 14px; }
.usage-model-filter-label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.usage-change { margin-left: auto; color: var(--au-text-secondary); font-variant-numeric: tabular-nums; font-size: 12px; }
.usage-metric-label { display: flex; justify-content: space-between; gap: 5px; font-size: 12px; font-weight: 500; color: var(--au-text-secondary); }
.usage-metric-body { display: flex; align-items: flex-end; gap: 8px; min-width: 0; }
.usage-metric-body > div { flex: 1; min-width: 0; min-height: 54px; }
.usage-metric strong { display: block; font-size: clamp(22px, 2.2vw, 28px); line-height: 1.1; font-weight: 650; letter-spacing: -.035em; font-variant-numeric: tabular-nums; white-space: nowrap; }
.usage-metric small { display: block; font-size: 12px; color: var(--au-text-secondary); margin-top: 7px; white-space: nowrap; }
.usage-sparkline { width: 66px; height: 30px; flex: none; margin-bottom: 1px; }
.usage-charts, .usage-distributions { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }
.usage-trend .au-chart { margin: 0; gap: 10px; }
.usage-trend-plot { position: relative; min-width: 0; }
.usage-trend-plot .v-charts-tooltip-wrapper { display: none !important; }
.usage-trend-hover-card, .usage-project-hover-card { position: fixed; pointer-events: none; }
.usage-trend .au-chart-legend { font-size: 12px; gap: 12px; }
.usage-trend .recharts-cartesian-axis-tick-value { font-size: 12px; }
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
.usage-sk-project-chart { display: grid; grid-template-columns: 184px minmax(0, 1fr); align-items: center; gap: 24px; }
.usage-sk-project-donut { width: 164px; margin-inline: auto; }
.usage-sk-project-donut .au-skeleton-block { width: 164px; height: 164px; }
.usage-sk-project-bars { display: grid; gap: 14px; }
.usage-sk-project-row { display: grid; grid-template-columns: 112px minmax(0, 1fr) 88px; align-items: center; gap: 12px; }
.usage-sk-project-name .au-skeleton-block { height: 12px; border-radius: 5px; }
.usage-sk-project-bar .au-skeleton-block { height: 12px; border-radius: 6px; }
.usage-sk-project-val .au-skeleton-block { height: 12px; border-radius: 5px; }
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
@media (max-width: 1200px) { .usage-sparkline { width: 42px; } }
@media (max-width: 980px) { .usage-metrics { grid-template-columns: repeat(2, minmax(0, 1fr)); } .usage-savings-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } .usage-sparkline { width: 66px; } }
@media (max-width: 767px) {
  .usage-dashboard { padding: 18px 12px 0; gap: 12px; }
  .usage-main-shell { gap: 12px; }
  html[data-window-chrome='macos'] .usage-dashboard { padding-top: 64px; }
  .usage-selects { width: 100%; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .usage-selects > :first-child { grid-column: 1 / -1; }
  .usage-selects > * { min-width: 0; }
  .usage-selects .au-select-button, .usage-selects [role='combobox'] { min-height: 36px; }
  .usage-dashboard .au-segment { min-height: 32px; }
  .usage-date-picker-wrap .au-field-frame, .usage-date-picker-wrap .au-date-trigger { min-height: 32px; }
  .usage-card { padding: 14px; border-radius: 14px; }
  .usage-placeholder { min-height: 200px; padding: 36px 18px; }
  .usage-metric { padding: 13px 12px; }
  .usage-metric strong { font-size: 24px; }
  .usage-metric small { font-size: 12px; }
  .usage-sparkline { width: 36px; height: 24px; }
  .usage-charts, .usage-distributions, .usage-sk-project-chart { grid-template-columns: minmax(0, 1fr); }
}
</style>
