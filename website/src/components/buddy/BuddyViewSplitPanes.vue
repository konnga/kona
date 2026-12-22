<script setup lang="ts">
import { ref, watch } from 'vue'
import { BButton, BChip, BScrollArea, BSplitView } from '@buddy-ui/vue'
import {
  ArrowUp,
  ChevronDown,
  Clock3,
  Coins,
  Columns2,
  Copy,
  Database,
  Ellipsis,
  GitBranch,
  Globe,
  Maximize2,
  PanelRight,
  Plus,
  Quote,
  Shield,
  Users,
  X,
} from '@lucide/vue'
import type { Locale, WorkbenchShotId } from '../../i18n/content'
import BrandSvg from './BrandSvg.vue'

const props = defineProps<{
  lang: Locale
  demoStep?: number
}>()

const emit = defineEmits<{
  selectTab: [tab: WorkbenchShotId]
}>()

const split = ref(50)
const focusedPane = ref<'left' | 'right'>('left')
const rightVerified = ref(false)
const leftApproved = ref(false)

watch(
  () => props.demoStep ?? 0,
  (step) => {
    if (step === 0) {
      focusedPane.value = 'left'
      rightVerified.value = false
      leftApproved.value = false
    } else if (step === 1) {
      focusedPane.value = 'right'
      rightVerified.value = true
      leftApproved.value = false
    } else {
      focusedPane.value = 'left'
      rightVerified.value = true
      leftApproved.value = true
    }
  },
  { immediate: true },
)
</script>

<template>
  <div class="bvs-root">
    <BSplitView
      v-model="split"
      class="bvs-split"
      label="Parallel session split panes"
      primary-label="Primary session pane"
      secondary-label="Secondary session pane"
      :min="36"
      :max="64"
      :responsive="false"
    >
      <!-- Left Split Pane: Claude Code (Read-only Audit) -->
      <template #primary>
        <section
          class="bvs-pane"
          :class="{ focused: focusedPane === 'left' }"
          @click="focusedPane = 'left'"
        >
          <header class="bvs-head">
            <div class="bvs-title-wrap">
              <BrandSvg brand="claude" :size="16" class="bvs-head-brand" />
              <div class="bvs-title">
                <strong>Audit concurrency &amp; regression risks</strong>
                <span>kona</span>
              </div>
            </div>
            <div class="bvs-actions">
              <BButton variant="ghost" size="sm" icon-only aria-label="More">
                <Ellipsis :size="14" />
              </BButton>
              <BButton variant="ghost" size="sm" icon-only aria-label="Browser">
                <Globe :size="14" />
              </BButton>
              <BButton variant="ghost" size="sm" icon-only aria-label="Split panes" class="bvs-act-on">
                <Columns2 :size="14" />
              </BButton>
              <BButton variant="ghost" size="sm" icon-only aria-label="Workspace" @click.stop="emit('selectTab', 'diff')">
                <PanelRight :size="14" />
              </BButton>
              <BButton variant="ghost" size="sm" icon-only aria-label="Maximize" @click.stop="emit('selectTab', 'orchestrate')">
                <Maximize2 :size="13" />
              </BButton>
              <BButton variant="ghost" size="sm" icon-only aria-label="Close pane">
                <X :size="14" />
              </BButton>
            </div>
          </header>

          <BScrollArea class="bvs-scroll" label="Left session messages">
            <div class="bvs-chat">
              <div class="bvs-user-wrap">
                <div class="bvs-user-bubble">
                  Audit RefreshQueue for concurrent token refresh races and check error cleanup paths.
                </div>
                <div class="bvs-msg-tools right">
                  <span class="bvs-mtool"><Copy :size="13" /></span>
                  <span class="bvs-mtool"><Quote :size="13" /></span>
                  <span class="bvs-mtool"><GitBranch :size="13" /></span>
                </div>
              </div>

              <div class="bvs-agent-badge">
                <BrandSvg brand="claude" :size="18" />
              </div>

              <p class="bvs-p">
                Read-only review complete — <strong>Approved with no blocking issues</strong>:
              </p>

              <ol class="bvs-list">
                <li>
                  <strong>Single-flight guarantee:</strong>
                  <code>if (this.inflight) return this.inflight</code> prevents duplicate OAuth token rotations under burst traffic.
                </li>
                <li>
                  <strong>Failure recovery:</strong>
                  <code>finally(() =&gt; { this.inflight = null })</code> clears the slot even when <code>loader()</code> rejects.
                </li>
              </ol>

              <div class="bvs-code-card">
                <div class="bvs-code-head">
                  <span>TypeScript</span>
                  <span class="bvs-copy-btn"><Copy :size="12" /> Copy</span>
                </div>
                <BScrollArea orientation="horizontal" label="Code snippet">
                  <pre><code><span class="kw">if</span> (<span class="kw">this</span>.inflight) <span class="kw">return</span> <span class="kw">this</span>.inflight
<span class="kw">this</span>.inflight = <span class="fn">loader</span>().<span class="fn">finally</span>(() =&gt; {
  <span class="kw">this</span>.inflight = <span class="kw">null</span>
})</code></pre>
                </BScrollArea>
              </div>

              <div class="bvs-msg-tools">
                <span class="bvs-mtool"><Copy :size="13" /></span>
                <span class="bvs-mtool"><Quote :size="13" /></span>
              </div>

              <div class="bvs-meta tabular">
                <span class="bvs-meta-l"><Database :size="12" /> Usage 10.6k tok · 16:07 · 14s</span>
                <BChip
                  label="✓ Ready to merge"
                  tone="success"
                  class="bvs-chip"
                  :class="{ shown: leftApproved }"
                  :aria-hidden="!leftApproved || undefined"
                />
              </div>
            </div>
          </BScrollArea>

          <div class="bvs-comp-wrap">
            <div class="bvs-br-row">
              <span class="bvs-br-trigger">
                <GitBranch :size="12" />
                <span class="bvs-br-name">main</span>
                <ChevronDown :size="11" class="bvs-br-ch" />
              </span>
              <span class="bvs-metric">
                <span>Context</span>
                <svg class="bvs-ring" viewBox="0 0 16 16" aria-hidden="true">
                  <circle class="bvs-ring-track" cx="8" cy="8" r="6" />
                  <circle class="bvs-ring-fill" cx="8" cy="8" r="6" pathLength="100" stroke-dasharray="18 100" transform="rotate(-90 8 8)" />
                </svg>
                <span class="tabular">18%</span>
              </span>
              <span class="bvs-metric">
                <Coins :size="12" />
                <span class="tabular">10.6k tok</span>
              </span>
              <span class="bvs-elapsed tabular"><Clock3 :size="12" /> Ran 14s</span>
            </div>

            <div class="bvs-comp">
              <div class="bvs-placeholder">Describe your task… (/ commands, @ references)</div>
              <div class="bvs-comp-bar">
                <div class="bvs-comp-l">
                  <span class="bvs-tbtn ic"><Plus :size="14" /></span>
                  <span class="bvs-tbtn"><Shield :size="13" /> Approval <ChevronDown :size="11" class="bvs-tbtn-ch" /></span>
                  <span class="bvs-tbtn ic"><Users :size="13" /></span>
                </div>
                <div class="bvs-comp-r">
                  <span class="bvs-mpill">
                    <BrandSvg brand="claude" :size="13" />
                    <span class="bvs-mpill-label">Claude Code · sonnet-4-5</span>
                  </span>
                  <span class="bvs-send"><ArrowUp :size="13" /></span>
                </div>
              </div>
            </div>
          </div>
        </section>
      </template>

      <!-- Right Split Pane: DeepSeek Harness (Isolated Worktree Implementation) -->
      <template #secondary>
        <section
          class="bvs-pane"
          :class="{ focused: focusedPane === 'right' }"
          @click="focusedPane = 'right'"
        >
          <header class="bvs-head">
            <div class="bvs-title-wrap">
              <BrandSvg brand="deepseek" :size="16" class="bvs-head-brand" />
              <div class="bvs-title">
                <strong>Implement RefreshQueue mutex</strong>
                <span>kona · worktree/auth-race</span>
              </div>
            </div>
            <div class="bvs-actions">
              <BButton variant="ghost" size="sm" icon-only aria-label="Browser">
                <Globe :size="14" />
              </BButton>
              <BButton variant="ghost" size="sm" icon-only aria-label="Split panes" class="bvs-act-on">
                <Columns2 :size="14" />
              </BButton>
              <BButton variant="ghost" size="sm" icon-only aria-label="Workspace" @click.stop="emit('selectTab', 'diff')">
                <PanelRight :size="14" />
              </BButton>
              <BButton variant="ghost" size="sm" icon-only aria-label="Maximize" @click.stop="emit('selectTab', 'orchestrate')">
                <Maximize2 :size="13" />
              </BButton>
              <BButton variant="ghost" size="sm" icon-only aria-label="Close pane">
                <X :size="14" />
              </BButton>
            </div>
          </header>

          <BScrollArea class="bvs-scroll" label="Right session messages">
            <div class="bvs-chat">
              <div class="bvs-user-wrap">
                <div class="bvs-user-bubble">
                  Implement RefreshQueue coalescing in worktree/auth-race and verify with unit tests.
                </div>
                <div class="bvs-msg-tools right">
                  <span class="bvs-mtool"><Copy :size="13" /></span>
                  <span class="bvs-mtool"><Quote :size="13" /></span>
                  <span class="bvs-mtool"><GitBranch :size="13" /></span>
                </div>
              </div>

              <div class="bvs-agent-badge">
                <BrandSvg brand="deepseek" :size="18" />
              </div>

              <p class="bvs-p">
                Implemented <code>RefreshQueue</code> coalescing in <code>src/auth/refresh-queue.ts</code> and added regression tests in <code>tests/auth-refresh.test.ts</code>:
              </p>

              <ul class="bvs-list bullet">
                <li>Coalesces concurrent callers into a single in-flight refresh Promise.</li>
                <li>Releases <code>this.inflight</code> inside <code>finally</code> on both resolve and reject.</li>
                <li>All 6 tests passing in isolated worktree <code>worktree/auth-race</code>.</li>
              </ul>

              <div class="bvs-code-card">
                <div class="bvs-code-head">
                  <span>TypeScript</span>
                  <span class="bvs-copy-btn"><Copy :size="12" /> Copy</span>
                </div>
                <BScrollArea orientation="horizontal" label="Code snippet">
                  <pre><code><span class="kw">export class</span> <span class="fn">RefreshQueue</span> {
  <span class="kw">private</span> inflight: <span class="fn">Promise</span>&lt;<span class="kw">string</span>&gt; | <span class="kw">null</span> = <span class="kw">null</span>
  <span class="kw">async</span> <span class="fn">refresh</span>(loader: () =&gt; <span class="fn">Promise</span>&lt;<span class="kw">string</span>&gt;) {
    <span class="kw">return</span> (<span class="kw">this</span>.inflight ??= <span class="fn">loader</span>().<span class="fn">finally</span>(() =&gt; {
      <span class="kw">this</span>.inflight = <span class="kw">null</span>
    }))
  }
}</code></pre>
                </BScrollArea>
              </div>

              <div class="bvs-msg-tools">
                <span class="bvs-mtool"><Copy :size="13" /></span>
                <span class="bvs-mtool"><Quote :size="13" /></span>
              </div>

              <div class="bvs-meta tabular">
                <span class="bvs-meta-l"><Database :size="12" /> Usage 9.1k tok · 16:06 · 11s</span>
                <BChip
                  label="6/6 tests passed"
                  tone="success"
                  class="bvs-chip"
                  :class="{ shown: rightVerified }"
                  :aria-hidden="!rightVerified || undefined"
                />
              </div>
            </div>
          </BScrollArea>

          <div class="bvs-comp-wrap">
            <div class="bvs-br-row">
              <span class="bvs-br-trigger">
                <GitBranch :size="12" />
                <span class="bvs-br-name">worktree/auth-race</span>
                <ChevronDown :size="11" class="bvs-br-ch" />
              </span>
              <span class="bvs-metric">
                <span>Context</span>
                <svg class="bvs-ring" viewBox="0 0 16 16" aria-hidden="true">
                  <circle class="bvs-ring-track" cx="8" cy="8" r="6" />
                  <circle class="bvs-ring-fill" cx="8" cy="8" r="6" pathLength="100" stroke-dasharray="14 100" transform="rotate(-90 8 8)" />
                </svg>
                <span class="tabular">14%</span>
              </span>
              <span class="bvs-metric">
                <Coins :size="12" />
                <span class="tabular">9.1k tok</span>
              </span>
              <span class="bvs-elapsed tabular"><Clock3 :size="12" /> Ran 11s</span>
            </div>

            <div class="bvs-comp">
              <div class="bvs-placeholder">Describe your task…</div>
              <div class="bvs-comp-bar">
                <div class="bvs-comp-l">
                  <span class="bvs-tbtn ic"><Plus :size="14" /></span>
                </div>
                <div class="bvs-comp-r">
                  <span class="bvs-mpill">
                    <BrandSvg brand="deepseek" :size="13" />
                    <span class="bvs-mpill-label">DeepSeek Harness · deepseek-reasoner</span>
                  </span>
                  <span class="bvs-send"><ArrowUp :size="13" /></span>
                </div>
              </div>
            </div>
          </div>
        </section>
      </template>
    </BSplitView>
  </div>
</template>

<style scoped>
.bvs-root {
  flex: 1;
  min-height: 0;
  min-width: 0;
  padding: 8px;
  background: var(--au-bg);
  display: flex;
}

.bvs-root .bvs-split.au-split-view {
  flex: 1;
  min-height: 0;
  min-width: 0;
  background: transparent;
  overflow: visible;
}

.bvs-root .bvs-split :deep(.au-split-primary) {
  flex: 0 0 calc(var(--au-split-size, 50%) - 4px);
}

.bvs-root .bvs-split :deep(.au-split-primary),
.bvs-root .bvs-split :deep(.au-split-secondary),
.bvs-root .bvs-split :deep(.au-split-primary > .au-scroll-area-viewport),
.bvs-root .bvs-split :deep(.au-split-secondary > .au-scroll-area-viewport) {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  overflow: visible;
}

.bvs-root .bvs-split :deep(.au-split-handle) {
  flex: 0 0 8px;
  border-left: 0;
  background: transparent;
}

.bvs-root .bvs-split :deep(.au-split-handle > span) {
  display: none;
}

.bvs-pane {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  border-radius: 12px;
  background: var(--au-surface);
  border: 1px solid var(--au-line);
  overflow: hidden;
  transition: border-color 220ms ease, box-shadow 220ms ease;
}

.bvs-pane.focused {
  border-color: color-mix(in srgb, var(--au-accent) 68%, var(--au-line));
  box-shadow: 0 0 0 1px color-mix(in srgb, var(--au-accent) 18%, transparent);
}

.bvs-head {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 10px 12px 9px 14px;
  border-bottom: 1px solid var(--au-line);
}

.bvs-title-wrap {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.bvs-head-brand {
  flex: none;
}

.bvs-title {
  display: grid;
  gap: 1px;
  min-width: 0;
}

.bvs-title strong {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--au-text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.bvs-title span {
  font-size: 11.5px;
  color: var(--au-text-tertiary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.bvs-actions {
  display: inline-flex;
  align-items: center;
  gap: 1px;
  flex: none;
  color: var(--au-text-secondary);
}

.bvs-act-on {
  color: var(--au-accent) !important;
  background: var(--au-accent-subtle) !important;
}

.bvs-scroll {
  flex: 1;
  min-height: 0;
}

.bvs-chat {
  padding: 14px 16px 12px;
  display: flex;
  flex-direction: column;
  gap: 11px;
}

.bvs-user-wrap {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 5px;
}

.bvs-user-bubble {
  max-width: 88%;
  padding: 9px 13px;
  border-radius: 12px;
  background: var(--au-surface-muted);
  color: var(--au-text);
  font-size: 13px;
  line-height: 1.55;
}

.bvs-agent-badge {
  width: 26px;
  height: 26px;
  border-radius: 7px;
  background: var(--au-surface-muted);
  display: inline-grid;
  place-items: center;
}

.bvs-p {
  margin: 0;
  font-size: 13.5px;
  line-height: 1.6;
  color: var(--au-text);
}

.bvs-p strong {
  font-weight: 600;
}

.bvs-p code,
.bvs-list code {
  font-family: var(--au-font-mono);
  font-size: 11.5px;
  padding: 1px 5px;
  border-radius: 5px;
  background: var(--au-surface-code);
  color: var(--au-text);
}

.bvs-list {
  margin: 0;
  padding-left: 19px;
  display: grid;
  gap: 7px;
  font-size: 13px;
  line-height: 1.62;
  color: var(--au-text);
}

.bvs-list.bullet {
  list-style: disc;
}

.bvs-list strong {
  font-weight: 580;
}

.bvs-code-card {
  border-radius: 10px;
  border: 1px solid var(--au-line);
  background: var(--au-surface-raised);
  overflow: hidden;
  min-width: 0;
}

.bvs-code-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 5px 10px 5px 12px;
  background: var(--au-surface-muted);
  border-bottom: 1px solid var(--au-line);
  font-size: 11.5px;
  color: var(--au-text-secondary);
}

.bvs-copy-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 11.5px;
  color: var(--au-text-secondary);
}

.bvs-code-card pre {
  margin: 0;
  padding: 10px 12px;
  font-family: var(--au-font-mono);
  font-size: 11.5px;
  line-height: 1.62;
  color: var(--au-text);
}

.bvs-code-card .kw { color: var(--kona-syn-kw); }
.bvs-code-card .fn { color: var(--kona-syn-fn); }
.bvs-code-card .str { color: var(--kona-syn-str); }

.bvs-msg-tools {
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--au-text-tertiary);
}

.bvs-msg-tools.right {
  justify-content: flex-end;
}

.bvs-mtool {
  display: inline-flex;
  padding: 3px;
}

.bvs-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-height: 24px;
  font-size: 11.5px;
  color: var(--au-text-tertiary);
}

.bvs-meta-l {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.bvs-chip {
  opacity: 0;
  transform: scale(0.82) translateY(2px);
  transform-origin: right center;
  transition: opacity 220ms ease, transform 240ms ease;
}

.bvs-chip.shown {
  opacity: 1;
  transform: scale(0.86) translateY(0);
}

.bvs-comp-wrap {
  flex: none;
  padding: 6px 14px 12px;
  display: grid;
  gap: 6px;
  min-width: 0;
}

.bvs-br-row {
  display: flex;
  align-items: center;
  gap: 9px;
  padding-inline: 2px;
  font-size: 11.5px;
  color: var(--au-text-secondary);
  min-width: 0;
}

.bvs-br-trigger {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  min-width: 0;
  white-space: nowrap;
}

.bvs-br-name {
  color: var(--au-accent);
  font-weight: 600;
  max-width: 120px;
  overflow: hidden;
  text-overflow: ellipsis;
}

.bvs-br-ch {
  opacity: 0.65;
  flex: none;
}

.bvs-metric {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  white-space: nowrap;
}

.bvs-ring {
  width: 13px;
  height: 13px;
  flex: none;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
}

.bvs-ring-track { opacity: 0.25; }
.bvs-ring-fill { stroke-linecap: round; }

.bvs-elapsed {
  margin-left: auto;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  white-space: nowrap;
  flex: none;
}

.bvs-comp {
  padding: 11px 12px 9px;
  border-radius: 14px;
  background: var(--au-surface-raised);
  border: 1px solid var(--au-control-border);
  display: grid;
  gap: 12px;
  min-width: 0;
}

.bvs-placeholder {
  font-size: 13px;
  color: var(--au-text-tertiary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.bvs-comp-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  min-width: 0;
}

.bvs-comp-l {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  flex: none;
}

.bvs-comp-r {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  flex: 0 1 auto;
}

.bvs-tbtn {
  height: 26px;
  padding: 0 7px;
  border-radius: 7px;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 12px;
  color: var(--au-text-secondary);
  white-space: nowrap;
}

.bvs-tbtn.ic {
  width: 26px;
  padding: 0;
  justify-content: center;
}

.bvs-tbtn-ch { opacity: 0.75; }

.bvs-mpill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 26px;
  padding: 0 9px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--au-text) 6%, transparent);
  font-size: 11.5px;
  color: var(--au-text);
  min-width: 0;
  max-width: 100%;
  overflow: hidden;
}

.bvs-mpill-label {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.bvs-send {
  flex: none;
  width: 28px;
  height: 28px;
  border-radius: 50%;
  background: var(--au-surface-muted);
  color: var(--au-text-secondary);
  display: inline-grid;
  place-items: center;
}

.tabular {
  font-variant-numeric: tabular-nums;
}

@media (max-width: 960px) {
  .bvs-root {
    padding: 6px;
  }
  .bvs-br-row .bvs-metric:last-of-type {
    display: none;
  }
}
</style>
