<script setup lang="ts">
import { defineAsyncComponent, onMounted, ref } from 'vue'
import { Plus } from '@lucide/vue'
import { BButton, BSpinner } from '@buddy-ui/vue'
import type { UsagePriceRule, UsagePriceSettings } from '../../../shared/usage-dashboard'
import { USAGE_AGENT_LABELS } from '../../../shared/usage-dashboard'
const UsagePriceEditor = defineAsyncComponent(() => import('./UsagePriceEditor.vue'))
defineProps<{ available: boolean }>()
const settings = ref<UsagePriceSettings | null>(null), error = ref(''), open = ref(false), mounted = ref(false), seed = ref<UsagePriceRule>({ source: '', model: '', target: null, rate: null })
const query = { days: 365 as const, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone }
async function load() { error.value = ''; try { settings.value = await window.desktop!.usagePriceSettings() } catch (cause) { error.value = String(cause) } }
function edit(rule?: UsagePriceRule) { seed.value = rule ?? { source: '', model: '', target: null, rate: null }; mounted.value = true; open.value = true }
onMounted(load)
</script>
<template>
  <section aria-label="用量与价格" class="usage-pricing-settings">
    <div class="settings-row"><div><strong>模型计价规则</strong><p class="usage-detail-muted">模型别名与自定义单价用于预估费用。</p></div><BButton size="sm" :disabled="!available" @click="edit()"><Plus aria-hidden="true" />添加规则</BButton></div>
    <BSpinner v-if="!settings && !error" label="正在读取价格设置" />
    <div v-for="rule in settings?.rules ?? []" :key="JSON.stringify([rule.source,rule.model])" class="settings-row usage-price-rule"><div><strong>{{ rule.model }}</strong><p>{{ rule.source ? USAGE_AGENT_LABELS[rule.source] ?? rule.source : '所有来源' }} · {{ rule.target ? `→ ${rule.target}` : '自定义单价' }}</p></div><BButton size="sm" variant="ghost" :disabled="!available" @click="edit(rule)">编辑</BButton></div>
    <p v-if="settings && !settings.rules.length" class="usage-detail-muted usage-price-empty">当前使用默认模型映射和标准价格表。</p>
    <p v-if="settings" class="usage-detail-muted">{{ settings.priceVersion }}</p>
    <p v-if="error" role="alert" class="inspection-error">{{ error }}</p>
    <UsagePriceEditor v-if="mounted" v-model:open="open" :seed="seed" :query="query" @saved="load" />
  </section>
</template>
<style>
.usage-price-rule > div { min-width: 0; overflow-wrap: anywhere; }
.usage-price-rule strong, .usage-pricing-settings strong { font-size: 13px; font-weight: 550; }
.usage-price-rule p { margin: 6px 0 0; color: var(--au-text-secondary); font-size: 12px; }
.usage-price-rule > button { flex: none; }
.usage-price-empty { padding-block: 22px; }
.usage-pricing-settings .usage-detail-muted { margin: 0; font-size: 12px; line-height: 1.6; color: var(--au-text-secondary); }
</style>
