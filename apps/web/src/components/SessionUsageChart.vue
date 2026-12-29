<script setup lang="ts">
import { t, intlLocale } from '../i18n'
import { computed, ref } from 'vue'
import { BGauge } from '@buddy-ui/vue'
import type { SessionContext, SessionTokens } from '@kona/shared/session-metrics'

const props = defineProps<{
  tokens: SessionTokens | null | undefined
  context?: SessionContext | null | undefined
  totalLabel?: string
  outputRate?: { label: string; value: string } | null
  showContext?: boolean
  note?: string | null
}>()

interface Segment {
  key: 'input' | 'cacheWrite' | 'cacheRead' | 'output'
  label: string
  value: number
  ratio: number
  percent: string
  missing?: boolean
}

const activeKey = ref<Segment['key'] | null>(null)

const exact = (value: number | null | undefined) => (value == null ? t('未提供') : value.toLocaleString(intlLocale()))
const compact = (value: number | null | undefined) => {
  if (value == null) return '—'
  if (value >= 1e6) return `${(value / 1e6).toFixed(2).replace(/\.?0+$/, '')}M`
  if (value >= 1e3) return `${(value / 1e3).toFixed(1).replace(/\.0$/, '')}k`
  return value.toLocaleString(intlLocale())
}

const contextPercent = computed(() => {
  const c = props.context
  if (!c?.limit || c.limit <= 0) return null
  return Math.min(100, Math.max(0, (c.used / c.limit) * 100))
})

const contextTone = computed<'normal' | 'warning' | 'danger'>(() => {
  const pct = contextPercent.value
  if (pct == null) return 'normal'
  if (pct >= 90) return 'danger'
  if (pct >= 75) return 'warning'
  return 'normal'
})

const contextRemaining = computed(() => {
  const c = props.context
  if (!c?.limit || c.limit <= 0) return null
  return Math.max(0, c.limit - c.used)
})

const hasContextSection = computed(() => props.showContext && (props.context != null || props.tokens == null))

const segments = computed<Segment[]>(() => {
  const tok = props.tokens
  if (!tok) return []
  const total = Math.max(0, tok.total)
  const read = tok.cacheRead ?? 0
  const write = tok.cacheWrite ?? 0
  const freshInput = Math.max(0, tok.input - read - write)
  const inputLabel = tok.cacheRead === null && tok.cacheWrite === null ? t('输入') : t('未缓存输入')
  const items: Array<{ key: Segment['key']; label: string; value: number; missing?: boolean }> = [
    { key: 'input', label: inputLabel, value: freshInput },
    { key: 'cacheWrite', label: t('缓存写入'), value: write, missing: tok.cacheWrite === null },
    { key: 'cacheRead', label: t('缓存读取'), value: read, missing: tok.cacheRead === null },
    { key: 'output', label: t('输出'), value: tok.output },
  ]
  return items.map((item) => {
    const ratio = total > 0 && !item.missing ? Math.min(1, Math.max(0, item.value / total)) : 0
    const pct = ratio * 100
    return {
      ...item,
      ratio,
      percent: item.missing ? '—' : total > 0 ? `${pct > 0 && pct < 0.1 ? '<0.1' : pct.toFixed(1)}%` : '0%',
    }
  })
})

const barSegments = computed(() => segments.value.filter((item) => !item.missing && item.value > 0))

const cacheHitRate = computed(() => {
  const t = props.tokens
  if (!t || t.cacheRead === null || t.input <= 0) return null
  return `${((t.cacheRead / t.input) * 100).toFixed(1)}%`
})

const activeSegment = computed(() => segments.value.find((item) => item.key === activeKey.value) ?? null)

const barAccessibleLabel = computed(() => {
  if (!props.tokens) return t('暂无 Token 用量数据')
  const parts = barSegments.value.map((s) => `${s.label} ${exact(s.value)}（${s.percent}）`)
  return `${props.totalLabel ?? t('累计 Token')} ${exact(props.tokens.total)}：${parts.join('，') || t('无拆分数据')}`
})
</script>

<template>
  <div class="usage-visual">
    <section v-if="hasContextSection" class="usage-context-card" :aria-label="t('上下文窗口')">
      <BGauge
        class="usage-context-gauge"
        :data-tone="contextTone"
        :data-empty="contextPercent === null || undefined"
        :value="contextPercent ?? 0"
        :size="68"
        :label="t('上下文窗口占用')"
      >
        <span class="usage-gauge-figure">
          <template v-if="contextPercent !== null">{{ Math.round(contextPercent) }}<small>%</small></template>
          <template v-else>{{ context ? compact(context.used) : '—' }}</template>
        </span>
      </BGauge>
      <div class="usage-context-meta">
        <div class="usage-context-meta-head">
          <span class="usage-visual-title">{{ t('上下文窗口') }}</span>
          <span v-if="contextRemaining !== null" class="usage-context-remain" :aria-description="t('剩余 {0} token', { 0: exact(contextRemaining) })">
            {{ t('剩余') }} {{ compact(contextRemaining) }}
          </span>
        </div>
        <div class="usage-context-ratio">
          <strong>{{ context ? compact(context.used) : '—' }}</strong>
          <span v-if="context?.limit">/ {{ compact(context.limit) }}</span>
          <span v-else-if="context">{{ t('上限未提供') }}</span>
        </div>
        <div v-if="context" class="usage-context-exact">
          {{ exact(context.used) }}<template v-if="context.limit"> / {{ exact(context.limit) }}</template> tok
        </div>
      </div>
    </section>

    <section class="usage-visual-section" :aria-label="totalLabel ?? t('Token 构成')">
      <div class="usage-visual-head">
        <span class="usage-visual-title">{{ totalLabel ?? t('累计 Token') }}</span>
        <span v-if="cacheHitRate" class="usage-cache-pill">{{ t('缓存命中') }} {{ cacheHitRate }}</span>
      </div>
      <div class="usage-total-figure" :aria-description="tokens ? `${exact(tokens.total)} token` : undefined">
        <strong>{{ tokens ? compact(tokens.total) : '—' }}</strong>
        <span v-if="tokens" class="usage-total-exact">{{ exact(tokens.total) }} tok</span>
      </div>

      <template v-if="tokens">
        <div
          class="usage-seg-bar"
          role="group"
          :aria-label="barAccessibleLabel"
          @pointerleave="activeKey = null"
        >
          <button
            v-for="seg in barSegments"
            :key="seg.key"
            type="button"
            class="usage-seg-slice"
            :data-kind="seg.key"
            :data-active="activeKey === seg.key || undefined"
            :data-dimmed="activeKey !== null && activeKey !== seg.key || undefined"
            :style="{ flexGrow: seg.value }"
            :aria-label="t('{0} {1} token，占 {2}', { 0: seg.label, 1: exact(seg.value), 2: seg.percent })"
            @pointerenter="activeKey = seg.key"
            @focus="activeKey = seg.key"
            @blur="activeKey = null"
          />
          <span v-if="!barSegments.length" class="usage-seg-empty" aria-hidden="true" />
        </div>

        <div class="usage-seg-readout" aria-live="polite">
          <template v-if="activeSegment">
            <span class="usage-seg-line-key" :data-kind="activeSegment.key" aria-hidden="true" />
            <strong class="usage-seg-readout-value">{{ exact(activeSegment.value) }}</strong>
            <span class="usage-seg-readout-label">{{ activeSegment.label }}</span>
            <span class="usage-seg-readout-share">{{ activeSegment.percent }}</span>
          </template>
          <span v-else class="usage-seg-readout-idle">
            {{ t('总输入') }} {{ exact(tokens.input) }} {{ t('· 输出') }} {{ exact(tokens.output) }}
          </span>
        </div>

        <ul class="usage-breakdown-list" :aria-label="t('Token 分类明细')">
          <li
            v-for="seg in segments"
            :key="seg.key"
            class="usage-breakdown-row"
            :data-active="activeKey === seg.key || undefined"
            :data-dimmed="activeKey !== null && activeKey !== seg.key || undefined"
            :data-missing="seg.missing || undefined"
            :tabindex="seg.missing ? undefined : 0"
            @pointerenter="!seg.missing && (activeKey = seg.key)"
            @pointerleave="activeKey = null"
            @focus="!seg.missing && (activeKey = seg.key)"
            @blur="activeKey = null"
          >
            <span class="usage-breakdown-swatch" :data-kind="seg.key" aria-hidden="true" />
            <span class="usage-breakdown-name">{{ seg.label }}</span>
            <span class="usage-breakdown-bar" aria-hidden="true">
              <i
                v-if="!seg.missing && seg.ratio > 0"
                :data-kind="seg.key"
                :style="{ width: `${Math.max(2, seg.ratio * 100)}%` }"
              />
            </span>
            <span class="usage-breakdown-val" :aria-description="seg.missing ? t('未提供') : `${exact(seg.value)} token`">
              {{ seg.missing ? t('未提供') : compact(seg.value) }}
            </span>
            <span class="usage-breakdown-pct">{{ seg.percent }}</span>
          </li>
        </ul>
      </template>
      <p v-else class="usage-visual-empty">{{ t('尚未读取到 Token 用量。') }}</p>
      <div v-if="outputRate" class="usage-visual-head">
        <span class="usage-visual-title">{{ outputRate.label }}</span>
        <span class="usage-breakdown-val">{{ outputRate.value }}</span>
      </div>
    </section>

    <p v-if="note" class="usage-visual-note">{{ note }}</p>
  </div>
</template>

<style>
.usage-visual {
  --uv-input: #257de0;
  --uv-cache-write: #f47230;
  --uv-cache-read: #00b894;
  --uv-output: #f2a600;
  display: grid;
  gap: 14px;
  font-size: 12px;
  color: var(--au-text);
}

[data-theme='dark'] .usage-visual {
  --uv-input: #338ced;
  --uv-cache-write: #e76624;
  --uv-cache-read: #00a888;
  --uv-output: #d28e05;
}

.usage-context-card {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 10px 12px;
  border-radius: var(--au-radius-control, 10px);
  background: var(--au-surface-muted);
  min-width: 0;
}

.usage-context-gauge {
  flex: none;
  color: var(--au-accent);
}

.usage-context-gauge[data-tone='warning'] {
  color: var(--au-warning);
}

.usage-context-gauge[data-tone='danger'] {
  color: var(--au-danger);
}

.usage-context-gauge[data-empty] {
  color: var(--au-text-tertiary);
}

.usage-context-gauge .au-gauge-track,
.usage-context-gauge .au-gauge-value {
  stroke-width: 8.5;
}

.usage-context-gauge .au-gauge-content {
  font-size: 15px;
  font-weight: 650;
  letter-spacing: -0.02em;
  line-height: 1;
}

.usage-gauge-figure {
  display: inline-flex;
  align-items: baseline;
}

.usage-gauge-figure small {
  font-size: 10px;
  font-weight: 500;
  margin-left: 1px;
  color: var(--au-text-secondary);
}

.usage-context-meta {
  display: grid;
  gap: 3px;
  flex: 1;
  min-width: 0;
}

.usage-context-meta-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}

.usage-context-remain {
  font-size: 11px;
  color: var(--au-text-secondary);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.usage-context-ratio {
  display: flex;
  align-items: baseline;
  gap: 4px;
  color: var(--au-text-secondary);
  font-size: 12px;
}

.usage-context-ratio strong {
  font-size: 17px;
  line-height: 1.2;
  font-weight: 650;
  letter-spacing: -0.02em;
  color: var(--au-text);
}

.usage-context-exact {
  font-size: 11px;
  color: var(--au-text-secondary);
  font-variant-numeric: tabular-nums;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.usage-visual-section {
  display: grid;
  gap: 8px;
  min-width: 0;
}

.usage-visual-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  min-width: 0;
}

.usage-visual-title {
  font-size: 12px;
  font-weight: 500;
  color: var(--au-text-secondary);
}

.usage-cache-pill {
  padding: 1px 7px;
  border-radius: 999px;
  background: var(--au-surface-muted);
  color: var(--au-text-secondary);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}

.usage-total-figure {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 10px;
}

.usage-total-figure strong {
  font-size: 22px;
  line-height: 1.15;
  font-weight: 650;
  letter-spacing: -0.025em;
  color: var(--au-text);
}

.usage-total-exact {
  font-size: 11.5px;
  color: var(--au-text-secondary);
  font-variant-numeric: tabular-nums;
}

.usage-seg-bar {
  display: flex;
  align-items: center;
  gap: 2px;
  height: 24px;
  margin-block: -7px;
  padding-block: 7px;
  box-sizing: border-box;
  background: transparent;
}

.usage-seg-slice {
  position: relative;
  flex: 0 1 0%;
  min-width: 4px;
  height: 100%;
  padding: 0;
  border: 0;
  border-radius: 2px;
  cursor: pointer;
  transition: opacity 140ms ease, filter 140ms ease;
}

.usage-seg-slice::after {
  content: '';
  position: absolute;
  inset: -7px -1px;
}

.usage-seg-slice:first-child {
  border-start-start-radius: 999px;
  border-end-start-radius: 999px;
}

.usage-seg-slice:last-child {
  border-start-end-radius: 999px;
  border-end-end-radius: 999px;
}

.usage-seg-slice:focus-visible {
  outline: 2px solid var(--au-focus);
  outline-offset: 2px;
}

.usage-seg-slice[data-active] {
  filter: brightness(1.08);
}

.usage-seg-slice[data-dimmed] {
  opacity: 0.36;
}

.usage-seg-empty {
  flex: 1;
  height: 100%;
  border-radius: 999px;
  background: var(--au-surface-muted);
}

.usage-seg-readout {
  display: flex;
  align-items: center;
  gap: 6px;
  min-height: 18px;
  font-size: 11.5px;
  color: var(--au-text-secondary);
  font-variant-numeric: tabular-nums;
}

.usage-seg-line-key {
  width: 10px;
  height: 2.5px;
  border-radius: 2px;
  flex: none;
}

.usage-seg-readout-value {
  font-weight: 600;
  color: var(--au-text);
}

.usage-seg-readout-label {
  color: var(--au-text-secondary);
}

.usage-seg-readout-share {
  margin-left: auto;
  color: var(--au-text-secondary);
}

.usage-seg-readout-idle {
  color: var(--au-text-secondary);
}

.usage-breakdown-list {
  display: grid;
  gap: 4px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.usage-breakdown-row {
  display: grid;
  grid-template-columns: 8px minmax(64px, auto) minmax(36px, 1fr) auto 40px;
  align-items: center;
  gap: 8px;
  padding: 4px 6px;
  margin-inline: -6px;
  border-radius: 6px;
  transition: background-color 140ms ease, opacity 140ms ease;
}

.usage-breakdown-row[data-active] {
  background: var(--au-item-hover);
}

.usage-breakdown-row:focus-visible {
  outline: 2px solid var(--au-focus);
  outline-offset: -2px;
}

.usage-breakdown-row[data-dimmed] {
  opacity: 0.48;
}

.usage-breakdown-row[data-missing] {
  opacity: 0.6;
}

.usage-breakdown-swatch {
  width: 8px;
  height: 8px;
  border-radius: 2px;
}

.usage-breakdown-name {
  color: var(--au-text-secondary);
  white-space: nowrap;
}

.usage-breakdown-bar {
  display: block;
  height: 5px;
  border-radius: 3px;
  background: var(--au-surface-muted);
  overflow: hidden;
}

.usage-breakdown-bar > i {
  display: block;
  height: 100%;
  border-radius: 0 3px 3px 0;
}

.usage-breakdown-val {
  text-align: right;
  font-variant-numeric: tabular-nums;
  color: var(--au-text);
  white-space: nowrap;
}

.usage-breakdown-pct {
  text-align: right;
  font-variant-numeric: tabular-nums;
  color: var(--au-text-secondary);
  font-size: 11px;
  white-space: nowrap;
}

.usage-seg-slice[data-kind='input'],
.usage-seg-line-key[data-kind='input'],
.usage-breakdown-swatch[data-kind='input'],
.usage-breakdown-bar > i[data-kind='input'] {
  background: var(--uv-input);
}

.usage-seg-slice[data-kind='cacheWrite'],
.usage-seg-line-key[data-kind='cacheWrite'],
.usage-breakdown-swatch[data-kind='cacheWrite'],
.usage-breakdown-bar > i[data-kind='cacheWrite'] {
  background: var(--uv-cache-write);
}

.usage-seg-slice[data-kind='cacheRead'],
.usage-seg-line-key[data-kind='cacheRead'],
.usage-breakdown-swatch[data-kind='cacheRead'],
.usage-breakdown-bar > i[data-kind='cacheRead'] {
  background: var(--uv-cache-read);
}

.usage-seg-slice[data-kind='output'],
.usage-seg-line-key[data-kind='output'],
.usage-breakdown-swatch[data-kind='output'],
.usage-breakdown-bar > i[data-kind='output'] {
  background: var(--uv-output);
}

.usage-visual-empty {
  margin: 0;
  color: var(--au-text-secondary);
}

.usage-visual-note {
  margin: 0;
  padding-top: 8px;
  border-top: 1px solid var(--au-line);
  font-size: 11.5px;
  line-height: 1.5;
  color: var(--au-text-secondary);
}

@media (prefers-reduced-motion: reduce) {
  .usage-seg-slice,
  .usage-breakdown-row {
    transition: none;
  }
}

@media (forced-colors: active) {
  .usage-context-card,
  .usage-seg-bar,
  .usage-breakdown-bar {
    border: 1px solid CanvasText;
  }
  .usage-seg-slice,
  .usage-breakdown-bar > i {
    background: Highlight;
  }
}
</style>
