<script setup lang="ts">
import ActionButton from './ActionButton.vue'
import { computed, defineAsyncComponent, onUnmounted, ref, watch } from 'vue'
import { ArrowLeft, ChevronRight, ExternalLink } from '@lucide/vue'
import { BButton, BSheet, BSpinner, BSegmentedControl } from '@buddy-ui/vue'
import type { UsageDetailGroup, UsageDetailPage, UsagePriceRule, UsageQuery, UsageRecordDetail } from '../../../shared/usage-dashboard'
import { USAGE_AGENT_LABELS } from '../../../shared/usage-dashboard'
import { usageDollars, usageMoney, usageNumber } from '../usage-presentation'
import AgentIcon from './AgentIcon.vue'
const UsagePriceEditor = defineAsyncComponent(() => import('./UsagePriceEditor.vue'))
const props = defineProps<{ query: UsageQuery; heading: string }>()
const open = defineModel<boolean>('open', { required: true })
const emit = defineEmits<{ session: [id: string]; changed: [] }>()
const current = ref<UsageQuery>(props.query), view = ref<'models' | 'sessions' | 'records'>('models'), result = ref<UsageDetailPage | null>(null)
const busy = ref(false), error = ref(''), selected = ref<UsageRecordDetail | null>(null), priceOpen = ref(false), editorMounted = ref(false)
const seed = ref<UsagePriceRule>({ source: '', model: '', target: null, rate: null })
const trail = ref<{ query: UsageQuery; view: 'models' | 'sessions' | 'records'; title: string }[]>([]), title = ref('')
const pageCursors = ref<(string | undefined)[]>([undefined]), pageIndex = ref(0)
let revision = 0, returnFocus: HTMLElement | null = null
const period = computed(() => current.value.date ?? `近 ${current.value.days} 天`)
const kinds = { request: '请求记录', aggregate: '汇总记录', ledger: '累计补采', estimate: '文本估算' }
const bases = { reported: '来源上报费用', model: '标准价估算', custom: '自定义计价', ledger: '累计总量估算', unknown: '尚未计价' }
const stamp = (at: number) => new Date(at).toLocaleString('zh-CN', { timeZone: current.value.timeZone, month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })
watch([open, () => props.query], ([value], previous) => {
  revision++; busy.value = false; selected.value = null; priceOpen.value = false
  if (!value) return
  if (!previous?.[0]) returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
  current.value = { ...props.query }; title.value = props.heading; view.value = 'models'; trail.value = []
  void load()
}, { immediate: true })
function restoreFocus(event: Event) { event.preventDefault(); if (returnFocus?.isConnected) returnFocus.focus() }
async function load(cursor?: string, position = 0) {
  const seq = ++revision; busy.value = true; error.value = ''; selected.value = null
  if (!cursor) { pageCursors.value = [undefined]; pageIndex.value = 0; result.value = null }
  try {
    const data = await window.desktop!.usageDetails({ query: JSON.parse(JSON.stringify(current.value)), view: view.value, cursor, limit: 50 })
    if (!open.value || seq !== revision) return
    result.value = data; pageIndex.value = position
    if (cursor) pageCursors.value[position] = cursor
  } catch (cause) { if (seq === revision) error.value = String(cause).replace(/^Error: /, '') }
  finally { if (seq === revision) busy.value = false }
}
function drill(row: UsageDetailGroup) {
  trail.value.push({ query: current.value, view: view.value, title: title.value })
  if (view.value === 'models') { current.value = { ...current.value, agent: row.source, model: row.model }; view.value = 'sessions' }
  else { current.value = { ...current.value, session: row.id }; view.value = 'records' }
  title.value = row.label; void load()
}
function back() {
  if (selected.value) { selected.value = null; return }
  const last = trail.value.pop(); if (!last) return
  current.value = last.query; view.value = last.view; title.value = last.title; void load()
}
async function configure() {
  const record = selected.value; if (!record?.model) return
  try {
    const settings = await window.desktop!.usagePriceSettings()
    seed.value = settings.rules.find(rule => rule.source === record.source && rule.model.toLowerCase() === record.model!.toLowerCase()) ?? { source: record.source, model: record.model, target: record.pricing.matchedModel, rate: null }
    editorMounted.value = true; priceOpen.value = true
  } catch (cause) { error.value = String(cause) }
}
function changed() { emit('changed'); void load() }
onUnmounted(() => { revision++ })
</script>
<template>
  <BSheet v-model:open="open" title="用量明细" description="" side="right" class="usage-details-sheet" @close-auto-focus="restoreFocus">
    <div class="usage-detail-head"><ActionButton v-if="selected || trail.length" variant="ghost" size="sm" icon-only label="返回上级明细" @click="back"><ArrowLeft aria-hidden="true" /></ActionButton><div><strong>{{ selected ? stamp(selected.at) : title }}</strong><p>{{ period }} · {{ current.timeZone }}</p></div></div>
    <div v-if="result" class="usage-detail-summary"><strong>{{ usageNumber(selected?.tokens ?? result.totals.tokens) }} <small>Token</small></strong><span>{{ selected ? selected.pricing.costUsd === null ? '—' : usageDollars(selected.pricing.costUsd) : usageMoney(result.totals) }}</span></div>
    <p v-if="error" class="inspection-error" role="alert">{{ error }} <BButton size="sm" variant="ghost" @click="load()">重新读取</BButton></p>
    <BSpinner v-if="busy" label="正在读取用量明细" size="sm" />
    <template v-if="selected">
      <div class="usage-detail-record-heading"><AgentIcon :agent="selected.source" /><strong>{{ selected.model || '未知模型' }}</strong><span>{{ kinds[selected.granularity] }}</span></div>
      <dl class="usage-detail-facts"><div><dt>项目</dt><dd>{{ selected.project }}</dd></div><div><dt>来源</dt><dd>{{ selected.sourceLabel }}</dd></div><div><dt>原生标识</dt><dd>{{ selected.nativeId }}</dd></div><div><dt>记录来源</dt><dd>{{ selected.reference || 'Kona 运行统计' }}</dd></div></dl>
      <table class="usage-detail-table" aria-label="记录 Token 分类"><tbody><tr v-for="[key,label] in [['input','输入'],['output','输出'],['cacheRead','缓存读取'],['cacheWrite','缓存写入'],['unclassified','未分类']]" :key="key"><th>{{ label }}</th><td>{{ usageNumber(selected.breakdown[key as keyof typeof selected.breakdown]) }}</td></tr></tbody></table>
      <div class="usage-detail-pricing"><div class="usage-detail-pricing-heading"><strong>{{ bases[selected.pricing.basis] }}</strong><span>{{ selected.pricing.costUsd === null ? '—' : usageDollars(selected.pricing.costUsd) }}</span></div>
        <p v-if="selected.pricing.matchedModel" class="usage-detail-muted">{{ selected.pricing.model }} → {{ selected.pricing.matchedModel }}</p>
        <p v-if="selected.pricing.reason" class="usage-detail-muted">{{ selected.pricing.reason }}</p>
        <table v-if="selected.pricing.rate" class="usage-detail-table" aria-label="模型单价"><caption>美元 / 百万 Token</caption><tbody><tr v-for="[key,label] in [['input','输入'],['output','输出'],['cache_read','缓存读取'],['cache_write','缓存写入']]" :key="key"><th>{{ label }}</th><td>{{ selected.pricing.rate[key as keyof typeof selected.pricing.rate] ?? '未提供' }}</td></tr></tbody></table>
        <p class="usage-detail-muted">{{ selected.pricing.origin === 'custom' ? '本地自定义' : selected.pricing.origin === 'remote' ? '已更新价格表' : selected.pricing.origin === 'builtin' ? '内置价格表' : '' }}{{ selected.pricing.origin ? ' · ' : '' }}{{ result?.priceVersion }}</p>
        <p v-if="selected.pricing.basis === 'ledger'" class="usage-detail-muted">累计缺口按输入单价折算，原记录没有请求分类。</p>
        <BButton v-if="selected.model && selected.pricing.basis !== 'reported'" size="sm" @click="configure">调整计价</BButton>
      </div>
      <BButton v-if="selected.sessionId" size="sm" @click="emit('session',selected.sessionId); open = false"><ExternalLink aria-hidden="true" />打开会话</BButton>
    </template>
    <template v-else-if="result && !busy">
      <BSegmentedControl v-model="view" label="明细分组" :options="[{ value: 'models', label: '模型' }, { value: 'sessions', label: '会话 / 汇总' }, { value: 'records', label: '记录' }]" @update:model-value="load()" />
      <div class="usage-detail-list">
        <BButton v-for="row in result.rows" :key="row.id" variant="ghost" class="usage-detail-row" @click="drill(row)"><AgentIcon :agent="row.source ?? ''" /><span class="usage-detail-row-name"><strong>{{ row.label }}</strong><small>{{ USAGE_AGENT_LABELS[row.source ?? ''] ?? row.source }}{{ row.granularity && row.granularity !== 'request' ? ` · ${kinds[row.granularity]}` : '' }}</small></span><span class="usage-detail-row-values"><strong>{{ usageNumber(row.tokens) }}</strong><small>{{ usageMoney(row) }}</small></span><ChevronRight aria-hidden="true" /></BButton>
        <BButton v-for="record in result.records" :key="record.id" variant="ghost" class="usage-detail-row" @click="selected = record"><AgentIcon :agent="record.source" /><span class="usage-detail-row-name"><strong>{{ stamp(record.at) }}</strong><small>{{ record.model ?? '未知模型' }} · {{ kinds[record.granularity] }}</small></span><span class="usage-detail-row-values"><strong>{{ usageNumber(record.tokens) }}</strong><small>{{ record.pricing.costUsd === null ? '尚未计价' : usageDollars(record.pricing.costUsd) }}</small></span><ChevronRight aria-hidden="true" /></BButton>
      </div>
      <p v-if="!result.count" class="usage-detail-muted">当前筛选暂无用量记录。</p>
      <div class="usage-detail-pagination"><BButton size="sm" :disabled="!pageIndex" @click="load(pageCursors[pageIndex-1],pageIndex-1)">上一页</BButton><span>{{ result.count ? pageIndex*50+1 : 0 }}–{{ Math.min((pageIndex+1)*50,result.count) }} / {{ result.count }}</span><BButton size="sm" :disabled="!result.nextCursor" @click="load(result.nextCursor ?? undefined,pageIndex+1)">下一页</BButton></div>
    </template>
    <UsagePriceEditor v-if="editorMounted" v-model:open="priceOpen" :seed="seed" :query="current" @saved="changed" />
  </BSheet>
</template>
<style>
.au-sheet.usage-details-sheet[data-side='right'] { --au-drawer-width: 620px; }
.usage-detail-head { display: flex; align-items: center; gap: 8px; min-width: 0; margin-bottom: 16px; }
.usage-detail-head > div { min-width: 0; overflow-wrap: anywhere; }
.usage-detail-head strong { font-size: 14px; font-weight: 550; }
.usage-detail-head p { margin: 5px 0 0; font-size: 11px; color: var(--au-text-secondary); }
.usage-detail-summary { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; padding: 14px; margin-bottom: 18px; border-radius: 12px; background: var(--au-surface-muted); font-variant-numeric: tabular-nums; }
.usage-detail-summary > strong { font-size: 22px; }.usage-detail-summary small { font-size: 11px; color: var(--au-text-secondary); font-weight: 400; }
.usage-detail-list { margin-top: 12px; }.usage-detail-row.au-button { width: 100%; display: flex; justify-content: flex-start; gap: 10px; min-height: 62px; padding: 12px 8px; border-radius: 8px; text-align: left; font-weight: 400; }
.usage-detail-row > .agent-icon { width: 20px; height: 20px; flex: none; }.usage-detail-row > .lucide { width: 14px; flex: none; color: var(--au-text-tertiary); }
.usage-detail-row-name { flex: 1; min-width: 0; }.usage-detail-row-name strong, .usage-detail-row-name small { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.usage-detail-row strong { font-size: 12px; font-weight: 500; }.usage-detail-row small { display: block; margin-top: 5px; color: var(--au-text-secondary); font-size: 11px; }.usage-detail-row-values { text-align: right; flex: none; font-variant-numeric: tabular-nums; }
.usage-detail-pagination { display: flex; justify-content: space-between; align-items: center; gap: 12px; margin-top: 16px; font-size: 11px; color: var(--au-text-secondary); }
.usage-detail-record-heading { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; font-size: 13px; overflow-wrap: anywhere; }.usage-detail-record-heading .agent-icon { width: 18px; height: 18px; }.usage-detail-record-heading > span { color: var(--au-text-secondary); font-size: 11px; }
.usage-detail-facts { margin: 18px 0; font-size: 12px; }.usage-detail-facts > div { display: grid; grid-template-columns: 80px minmax(0,1fr); gap: 12px; padding: 7px 0; }.usage-detail-facts dt { color: var(--au-text-secondary); }.usage-detail-facts dd { margin: 0; overflow-wrap: anywhere; }
.usage-detail-table { border-collapse: collapse; width: 100%; font-size: 12px; font-variant-numeric: tabular-nums; }.usage-detail-table th { text-align: left; font-weight: 400; color: var(--au-text-secondary); }.usage-detail-table td { text-align: right; }.usage-detail-table th, .usage-detail-table td { padding: 8px 0; border-bottom: 1px solid var(--au-line); }.usage-detail-table caption { padding-block: 12px; text-align: left; color: var(--au-text-secondary); font-size: 11px; }
.usage-detail-pricing { display: grid; gap: 12px; margin-block: 20px; }.usage-detail-pricing-heading { display: flex; justify-content: space-between; font-size: 13px; }.usage-detail-pricing > .au-button { justify-self: start; }
.usage-detail-muted { margin: 0; font-size: 12px; line-height: 1.6; color: var(--au-text-secondary); }
</style>
