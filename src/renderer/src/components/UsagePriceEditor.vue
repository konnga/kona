<script setup lang="ts">
import { t } from '../i18n'
import { computed, onUnmounted, ref, watch } from 'vue'
import { BButton, BSelectButton, BSheet, BTextField, BSpinner, BScrollArea } from '@buddy-ui/vue'
import type { UsagePricePreview, UsagePriceRule, UsagePriceSettings, UsageQuery } from '../../../shared/usage-dashboard'
import { USAGE_AGENT_LABELS } from '../../../shared/usage-dashboard'
import { usageDollars, usageNumber } from '../usage-presentation'
import { usageDashboardLoader } from '../usage-dashboard-loader'
const props = defineProps<{ seed: UsagePriceRule; query: UsageQuery }>()
const open = defineModel<boolean>('open', { required: true })
const emit = defineEmits<{ saved: [] }>()
const settings = ref<UsagePriceSettings | null>(null), error = ref(''), busy = ref(false), preview = ref<UsagePricePreview | null>(null)
const model = ref(''), source = ref('all'), mode = ref('alias'), target = ref('')
const input = ref(''), output = ref(''), read = ref(''), write = ref('')
let revision = 0, returnFocus: HTMLElement | null = null
const rule = computed<UsagePriceRule>(() => ({ source: source.value === 'all' ? '' : source.value, model: model.value.trim(), target: mode.value === 'alias' ? target.value.trim() : null, rate: mode.value === 'custom' ? { input: Number(input.value), output: Number(output.value), ...(read.value.trim() ? { cache_read: Number(read.value) } : {}), ...(write.value.trim() ? { cache_write: Number(write.value) } : {}) } : null }))
const candidates = computed(() => target.value.trim() ? (settings.value?.models ?? []).filter(model => model.toLowerCase().includes(target.value.trim().toLowerCase())).slice(0, 6) : [])
const existing = computed(() => settings.value?.rules.some(row => row.source === (source.value === 'all' ? '' : source.value) && row.model.toLowerCase() === model.value.trim().toLowerCase()))
watch(rule, () => { preview.value = null; revision++ })
watch(open, async value => {
  revision++; preview.value = null; error.value = ''; busy.value = false
  if (!value) return
  returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
  const seed = props.seed
  source.value = seed.source || 'all'; model.value = seed.model; mode.value = seed.rate ? 'custom' : 'alias'; target.value = seed.target ?? ''
  input.value = String(seed.rate?.input ?? ''); output.value = String(seed.rate?.output ?? ''); read.value = String(seed.rate?.cache_read ?? ''); write.value = String(seed.rate?.cache_write ?? '')
  try { settings.value = await window.desktop!.usagePriceSettings() } catch (cause) { error.value = String(cause) }
}, { immediate: true })
function restoreFocus(event: Event) { event.preventDefault(); if (returnFocus?.isConnected) returnFocus.focus() }
async function inspect(remove = false) {
  if (busy.value) return
  if (!remove && mode.value === 'custom' && (!input.value.trim() || !output.value.trim())) { error.value = t('请填写输入和输出单价，免费价格请明确填 0。'); return }
  error.value = ''; busy.value = true
  const seq = ++revision
  try { const saved = settings.value?.rules.find(row => row.source === rule.value.source && row.model.toLowerCase() === rule.value.model.toLowerCase()); const value = await window.desktop!.usagePricePreview(JSON.parse(JSON.stringify(remove && saved ? saved : rule.value)), remove, JSON.parse(JSON.stringify(props.query))); if (open.value && seq === revision) preview.value = value }
  catch (cause) { if (seq === revision) error.value = String(cause).replace(/^Error: /, '') }
  finally { if (seq === revision) busy.value = false }
}
async function save() {
  const checked = preview.value; if (!checked || busy.value) return
  busy.value = true; error.value = ''
  try { await window.desktop!.usagePriceSave(JSON.parse(JSON.stringify(checked.rule)), checked.remove, checked.revision); usageDashboardLoader.invalidate(); emit('saved'); open.value = false }
  catch (cause) { error.value = String(cause).replace(/^Error: /, ''); preview.value = null }
  finally { busy.value = false }
}
onUnmounted(() => { revision++ })
</script>
<template>
  <BSheet v-model:open="open" :title="t('模型计价')" description="" side="right" class="usage-price-sheet" :close-on-outside="!busy" @close-auto-focus="restoreFocus">
    <div class="usage-price-form">
      <BSelectButton v-model="source" :label="t('适用来源')" :disabled="busy" :options="[{ value: 'all', label: t('所有来源') }, ...Object.entries(USAGE_AGENT_LABELS).map(([value,label]) => ({ value,label }))]" />
      <BTextField v-model="model" :label="t('原始模型标识')" :disabled="busy" :placeholder="t('例如 workbuddy/hy4flash-free')" />
      <BSelectButton v-model="mode" :label="t('计价方式')" :disabled="busy" :options="[{ value: 'alias', label: t('映射到已有模型') }, { value: 'custom', label: t('自定义单价') }]" />
      <template v-if="mode === 'alias'">
        <BTextField v-model="target" :label="t('价格表型号')" :disabled="busy" :placeholder="t('搜索或输入型号')" />
        <BScrollArea v-if="candidates.length && !candidates.includes(target)" class="usage-price-matches" :label="t('匹配的模型')"><BButton v-for="item in candidates" :key="item" variant="ghost" size="sm" :disabled="busy" @click="target = item">{{ item }}</BButton></BScrollArea>
      </template>
      <template v-else>
        <p class="usage-detail-muted">{{ t('美元 / 百万 Token') }}</p>
        <div class="usage-price-fields"><BTextField v-model="input" :label="t('输入')" inputmode="decimal" :disabled="busy" /><BTextField v-model="output" :label="t('输出')" inputmode="decimal" :disabled="busy" /><BTextField v-model="read" :label="t('缓存读取')" inputmode="decimal" :placeholder="t('未提供')" :disabled="busy" /><BTextField v-model="write" :label="t('缓存写入')" inputmode="decimal" :placeholder="t('未提供')" :disabled="busy" /></div>
      </template>
      <p class="usage-detail-muted">{{ t('用于历史用量的标准价估算；原始记录已上报的费用优先保留。') }}</p>
      <div class="usage-detail-actions"><BButton :disabled="busy || !model.trim() || mode === 'alias' && !target.trim()" @click="inspect()">{{ t('预览变化') }}</BButton><BButton v-if="existing" variant="ghost" :disabled="busy" @click="inspect(true)">{{ t('恢复默认') }}</BButton></div>
      <BSpinner v-if="busy" :label="t('正在计算计价变化')" size="sm" />
      <div v-if="preview" class="usage-price-preview" :aria-label="t('计价变化预览')">
        <strong>{{ preview.remove ? t('恢复默认计价') : t('计价变化') }}</strong>
        <p>{{ query.date || t('近 {0} 天', { 0: query.days }) }} · {{ preview.records.toLocaleString() }} {{ t('条记录 ·') }} {{ usageNumber(preview.tokens) }} Token</p>
        <p>{{ usageDollars(preview.before) }} → {{ usageDollars(preview.after) }}</p>
        <p v-if="preview.beforeUnpriced || preview.afterUnpriced">{{ t('未计价') }} {{ usageNumber(preview.beforeUnpriced) }} → {{ usageNumber(preview.afterUnpriced) }} Token</p>
        <p>{{ t('保存后会重算所有日期中匹配的预估费用。') }}</p>
      </div>
      <p v-if="error" class="inspection-error" role="alert">{{ error }}</p>
    </div>
    <template #footer><BButton :disabled="busy" @click="open = false">{{ t('取消') }}</BButton><BButton variant="primary" :disabled="!preview || busy" @click="save">{{ preview?.remove ? t('恢复默认') : t('保存') }}</BButton></template>
  </BSheet>
</template>
<style>
.au-sheet.usage-price-sheet[data-side='right'] { --au-drawer-width: 480px; }
.usage-price-sheet > .au-sheet-footer { display: flex; justify-content: flex-end; gap: 8px; }
.usage-price-form { display: grid; gap: 16px; min-width: 0; }
.usage-price-fields { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: 12px; }
.usage-price-matches { max-height: 220px; }
.usage-price-matches .au-button { width: 100%; justify-content: flex-start; font-size: 12px; white-space: normal; overflow-wrap: anywhere; }
.usage-price-preview { padding: 14px; border: 1px solid var(--au-line); border-radius: 10px; background: var(--au-surface-muted); font-size: 12px; font-variant-numeric: tabular-nums; }
.usage-price-preview p { margin: 8px 0 0; }
.usage-detail-muted { margin: 0; font-size: 12px; line-height: 1.6; color: var(--au-text-secondary); }
.usage-detail-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
</style>
