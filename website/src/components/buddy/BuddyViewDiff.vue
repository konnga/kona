<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { BButton, BScrollArea, BSearchField, BSplitView } from '@buddy-ui/vue'
import {
  ArrowUp,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronsUpDown,
  Clock3,
  Coins,
  Columns2,
  Copy,
  Database,
  Ellipsis,
  FileDiff,
  Folder,
  Folders,
  GitBranch,
  GitCommitHorizontal,
  Globe,
  Maximize2,
  PanelRight,
  Plus,
  Quote,
  RefreshCw,
  Shield,
  TextWrap,
  Users,
  X,
} from '@lucide/vue'
import type { Locale, WorkbenchShotId } from '../../i18n/content'
import BrandSvg from './BrandSvg.vue'
import FileIcon from './FileIcon.vue'

const props = defineProps<{
  lang: Locale
  demoStep?: number
}>()

defineEmits<{
  selectTab: [tab: WorkbenchShotId]
}>()

const split = ref(46)
const activeFile = ref<'refresh' | 'worktree'>('refresh')
const filter = ref('')
const comment = ref(
  'Also keep the failure error log when git worktree remove fails, so locked files are easy to diagnose.',
)
const revising = ref(false)
const revised = ref(false)

const FILES = [
  { id: 'refresh' as const, name: 'refresh-queue.ts', dir: 'auth' },
  { id: 'worktree' as const, name: 'worktree.ts', dir: 'service' },
]

const filteredFiles = computed(() => {
  const q = filter.value.trim().toLowerCase()
  return q ? FILES.filter((f) => f.name.toLowerCase().includes(q) || f.dir.includes(q)) : FILES
})

watch(
  () => props.demoStep ?? 0,
  (step) => {
    activeFile.value = 'refresh'
    revising.value = step === 1
    revised.value = step >= 2
  },
  { immediate: true },
)
</script>

<template>
  <BSplitView
    v-model="split"
    class="bvd-split"
    label="Conversation and diff review split"
    primary-label="Conversation"
    secondary-label="Changes review"
    :min="36"
    :max="58"
    :responsive="false"
  >
    <!-- Left Column: Real Kona Conversation matching diff-light.webp -->
    <template #primary>
      <div class="bvd-chat-col">
        <div class="bvd-head">
          <div class="bvd-title">
            <strong>Fix token refresh race &amp; worktree cleanup guards</strong>
            <span>kona</span>
          </div>
          <div class="bvd-actions">
            <BButton variant="ghost" size="sm" icon-only aria-label="More"><Ellipsis :size="15" /></BButton>
            <BButton variant="ghost" size="sm" icon-only aria-label="Preview"><Globe :size="15" /></BButton>
            <BButton variant="ghost" size="sm" icon-only aria-label="Workspace"><PanelRight :size="15" /></BButton>
          </div>
        </div>

        <BScrollArea class="bvd-scroll" label="Conversation">
          <div class="bvd-chat">
            <div class="bvd-agent-badge"><BrandSvg brand="claude" :size="18" /></div>
            <p class="bvd-p">Applied both fixes and added path safety guards:</p>
            <ol class="bvd-list">
              <li>
                <code>RefreshQueue</code> <strong>in-flight deduplication</strong>
                (<code>src/auth/refresh-queue.ts</code>): caches the active <code>inflight</code> Promise so concurrent callers share one refresh and safely clears it inside <code>finally</code>.
              </li>
              <li>
                <code>cleanupWorktree</code> <strong>path guard</strong>
                (<code>src/service/worktree.ts</code>): validates <code>entry.managedByKona</code> and verifies the <code>.kona/worktrees/</code> prefix via <code>resolve()</code>.
              </li>
            </ol>

            <div class="bvd-code-card">
              <div class="bvd-code-head">
                <span>TypeScript</span>
                <span class="bvd-copy"><Copy :size="12" /> Copy</span>
              </div>
              <pre><code><span class="kw">const</span> managedRoot = <span class="fn">resolve</span>(<span class="fn">join</span>(entry.repoRoot, <span class="str">'.kona'</span>, <span class="str">'worktrees'</span>))
<span class="kw">if</span> (!<span class="fn">resolve</span>(entry.dir).<span class="fn">startsWith</span>(<span class="str">`${managedRoot}/`</span>)) <span class="kw">return</span></code></pre>
            </div>

            <div class="bvd-changes">
              <div class="bvd-ch-head">
                <FileDiff :size="14" class="bvd-ch-ic" />
                <strong>2 files changed</strong>
                <span class="bvd-ch-pill">Review diff</span>
              </div>
              <div class="bvd-ch-file">src/service/<strong>worktree.ts</strong></div>
              <div class="bvd-ch-file">src/auth/<strong>refresh-queue.ts</strong></div>
            </div>

            <div class="bvd-mtools">
              <Copy :size="14" />
              <Quote :size="14" />
            </div>

            <div class="bvd-meta tabular">
              <Database :size="12" />
              <span>Usage 15.5k tok · 18:15 · 22s</span>
            </div>

            <div v-if="revised" class="bvd-revised-note">
              <BrandSvg brand="claude" :size="15" />
              <span>Applied line 3 review on <code>refresh-queue.ts</code>: preserved original error context and cleared lock in <code>finally</code>.</span>
            </div>
          </div>
        </BScrollArea>

        <div class="bvd-comp-wrap">
          <div class="bvd-br-row">
            <span class="bvd-git-group">
              <span class="bvd-br-trigger">
                <GitBranch :size="13" />
                <span class="bvd-br-name">main*</span>
                <ChevronDown :size="12" class="bvd-br-ch" />
              </span>
              <span class="bvd-br-mod tabular">M2</span>
            </span>
            <span class="bvd-usage">
              <span class="bvd-metric">
                <span>Context</span>
                <svg class="bvd-ring" viewBox="0 0 16 16" aria-hidden="true">
                  <circle class="bvd-ring-track" cx="8" cy="8" r="6" />
                  <circle class="bvd-ring-fill" cx="8" cy="8" r="6" pathLength="100" stroke-dasharray="18 100" transform="rotate(-90 8 8)" />
                </svg>
                <span class="tabular">18%</span>
              </span>
              <span class="bvd-metric">
                <Coins :size="13" />
                <span class="tabular">15.5k tok</span>
              </span>
            </span>
            <span class="bvd-elapsed tabular"><Clock3 :size="13" /> Ran 22s</span>
          </div>
          <div class="bvd-comp">
            <span class="bvd-ph">Describe your task… (/ commands, @ mention)</span>
            <div class="bvd-comp-bar">
              <div class="bvd-cl">
                <span class="bvd-tbtn ic"><Plus :size="15" /></span>
                <span class="bvd-tbtn"><Shield :size="14" /><span>Approval</span><ChevronDown :size="12" class="bvd-tbtn-ch" /></span>
                <span class="bvd-tbtn ic"><Users :size="14" /></span>
              </div>
              <div class="bvd-cr">
                <span class="bvd-mpill"><BrandSvg brand="claude" :size="14" /><span class="bvd-mpill-label">Claude Code · claude-sonnet-4-5</span></span>
                <span class="bvd-send"><ArrowUp :size="14" /></span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </template>

    <!-- Right Column: Exact 1:1 Diff Review matching diff-light.webp -->
    <template #secondary>
      <div class="bvd-ws">
        <div class="bvd-ws-top">
          <div class="bvd-ws-tabs">
            <span class="bvd-wtab ghost"><Folder :size="13" /> <span>kona</span></span>
            <span class="bvd-wtab active"><GitBranch :size="12" /> <span>Changes</span> <X :size="11" class="bvd-tx" /></span>
            <Plus :size="14" class="bvd-wplus" />
          </div>
          <div class="bvd-ws-tools">
            <Ellipsis :size="14" />
            <Columns2 :size="14" />
            <Maximize2 :size="13" />
            <span class="bvd-ws-pin"><PanelRight :size="14" /></span>
          </div>
        </div>

        <!-- Exact real Kona sub-toolbar with M 2 pill + right grouped action pill -->
        <div class="bvd-subbar">
          <div class="bvd-sub-l">
            <span class="bvd-mode-pill">
              <span>Session changes</span>
              <ChevronDown :size="12" />
            </span>
            <span class="bvd-delta tabular"><i class="add">+{{ revised ? 11 : 10 }}</i> <i class="del">-3</i></span>
            <span class="bvd-m2-pill tabular">M 2</span>
          </div>
          <div class="bvd-sub-group">
            <span class="bvd-sg-ic"><GitCommitHorizontal :size="13" /></span>
            <span class="bvd-sg-ic"><RefreshCw :size="12" /></span>
            <span class="bvd-sg-ic active"><TextWrap :size="13" /></span>
            <span class="bvd-sg-ic"><Columns2 :size="13" /></span>
            <span class="bvd-sg-ic pinned"><Folders :size="13" /></span>
          </div>
        </div>

        <div class="bvd-body">
          <BScrollArea class="bvd-diff-scroll" label="Code diff review">
            <div class="bvd-wrap">
              <div class="bvd-card">
                <div class="bvd-chead">
                  <FileIcon kind="ts" :size="16" />
                  <strong>refresh-queue.ts</strong>
                  <span class="bvd-path">src/auth</span>
                  <span class="bvd-delta tabular"><i class="add">+{{ revised ? 6 : 5 }}</i> <i class="del">-1</i></span>
                  <span class="bvd-nav-ic"><ChevronLeft :size="13" /><ChevronRight :size="13" /></span>
                </div>

                <div class="bvd-fold">
                  <ChevronsUpDown :size="12" />
                  <span>1 unchanged line</span>
                  <code>export class RefreshQueue &#123;</code>
                </div>

                <div class="bvd-code">
                  <div class="dl ctx"><i class="ln">2</i><code>  private inflight: Promise&lt;string&gt; | null = null</code></div>

                  <!-- Real dark '+' trigger bar matching diff-light.webp -->
                  <div class="bvd-plus-bar">
                    <span class="bvd-dark-plus">+</span>
                  </div>

                  <!-- Exact real Kona inline comment editor: clean surface + amber-bordered textarea -->
                  <div class="bvd-cbox">
                    <div class="bvd-cb-head">
                      <span>Line 3 in this file</span>
                      <div class="bvd-cb-links">
                        <span>Select range</span>
                        <span>Cancel</span>
                      </div>
                    </div>
                    <div class="bvd-textarea-box">
                      {{ comment }}
                    </div>
                    <div class="bvd-cb-foot">
                      <span v-if="revised" class="bvd-rev-chip">✓ Revised by Claude Code</span>
                      <span v-else-if="revising" class="bvd-rev-chip busy">Revising…</span>
                      <span class="bvd-add-btn">{{ revised ? 'Applied' : 'Add comment' }}</span>
                    </div>
                  </div>

                  <div class="dl ctx"><i class="ln">4</i><code>  async refresh(loader: () =&gt; Promise&lt;string&gt;): Promise&lt;string&gt; &#123;</code></div>
                  <div class="dl del"><i class="ln">5</i><code>    <mark class="m-del">return loader()</mark></code></div>
                  <div class="dl add"><i class="ln">5</i><code>    <mark class="m-add">if (this.inflight) return this.inflight</mark></code></div>
                  <div v-if="revised" class="dl add rev-new"><i class="ln">6</i><code>    <mark class="m-add">const task = loader().catch((err) =&gt; &#123; this.inflight = null; throw err &#125;)</mark></code></div>
                  <div class="dl add"><i class="ln">{{ revised ? 7 : 6 }}</i><code>    this.inflight = loader().finally(() =&gt; &#123;</code></div>
                  <div class="dl add"><i class="ln">{{ revised ? 8 : 7 }}</i><code>      this.inflight = null</code></div>
                  <div class="dl add"><i class="ln">{{ revised ? 9 : 8 }}</i><code>    &#125;)</code></div>
                  <div class="dl add"><i class="ln">{{ revised ? 10 : 9 }}</i><code>    return this.inflight</code></div>
                  <div class="dl ctx"><i class="ln">{{ revised ? 11 : 10 }}</i><code>  &#125;</code></div>
                  <div class="dl ctx"><i class="ln">{{ revised ? 12 : 11 }}</i><code>&#125;</code></div>
                </div>
              </div>
            </div>
          </BScrollArea>

          <!-- Right File Tree + bottom Add to feedback button -->
          <aside class="bvd-tree">
            <BSearchField
              v-model="filter"
              label="Filter…"
              hidden-label
              placeholder="Filter…"
            />
            <div class="bvd-dir"><ChevronDown :size="10" /><FileIcon kind="folder-src-open" :size="15" /> src</div>
            <div class="bvd-dir d1"><ChevronDown :size="10" /><FileIcon kind="folder-secure-open" :size="15" /> auth</div>
            <div
              v-for="f in filteredFiles.filter((x) => x.dir === 'auth')"
              :key="f.id"
              class="bvd-fbtn"
              :class="{ active: activeFile === f.id }"
            >
              <FileIcon kind="ts" :size="15" />
              <span class="bvd-fname">{{ f.name }}</span>
              <i class="m-badge">M</i>
            </div>

            <div class="bvd-dir d1"><ChevronDown :size="10" /><FileIcon kind="folder-controller-open" :size="15" /> service</div>
            <div
              v-for="f in filteredFiles.filter((x) => x.dir === 'service')"
              :key="f.id"
              class="bvd-fbtn"
              :class="{ active: activeFile === f.id }"
            >
              <FileIcon kind="ts" :size="15" />
              <span class="bvd-fname">{{ f.name }}</span>
              <i class="m-badge">M</i>
            </div>

            <div class="bvd-foot">
              <span class="bvd-draft-btn">{{ revised ? 'Added to feedback' : 'Add to feedback' }}</span>
            </div>
          </aside>
        </div>
      </div>
    </template>
  </BSplitView>
</template>

<style scoped>
.bvd-split { flex: 1; min-height: 0; background: var(--au-surface); }
.bvd-chat-col, .bvd-ws { flex: 1; display: flex; flex-direction: column; min-width: 0; min-height: 0; background: var(--au-surface); }

.bvd-head {
  flex: none;
  min-height: 54px;
  padding: 12px 14px 10px 20px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.bvd-title { display: grid; gap: 2px; min-width: 0; }
.bvd-title strong { font-size: 14px; font-weight: 560; color: var(--au-text); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; letter-spacing: -0.01em; }
.bvd-title span { font-size: 12px; color: var(--au-text-tertiary); }
.bvd-actions { display: inline-flex; gap: 2px; color: var(--au-text-secondary); }

.bvd-scroll { flex: 1; min-height: 0; }
.bvd-chat { padding: 8px 24px 10px; display: flex; flex-direction: column; gap: 11px; min-width: 0; }
.bvd-agent-badge { width: 28px; height: 28px; border-radius: 7px; background: var(--au-surface-muted); display: inline-grid; place-items: center; }
.bvd-p { margin: 0; font-size: 14px; color: var(--au-text); }
.bvd-list { margin: 0; padding-left: 18px; display: grid; gap: 8px; font-size: 13.5px; line-height: 1.66; color: var(--au-text); }
.bvd-list strong { color: var(--au-text); font-weight: 580; }
.bvd-list code { font-family: var(--au-font-mono); font-size: 12px; padding: 1.5px 5px; border-radius: 5px; background: var(--au-surface-code); color: var(--au-text); }

.bvd-code-card { border-radius: 10px; border: 1px solid var(--au-line); background: var(--au-surface-raised); overflow: hidden; }
.bvd-code-head {
  display: flex; align-items: center; justify-content: space-between;
  padding: 6px 12px; background: var(--au-surface-muted); border-bottom: 1px solid var(--au-line);
  font-size: 12px; color: var(--au-text-secondary);
}
.bvd-copy { display: inline-flex; align-items: center; gap: 5px; font-size: 12px; }
.bvd-code-card pre { margin: 0; padding: 10px 13px; font-family: var(--au-font-mono); font-size: 11.5px; line-height: 1.65; overflow: hidden; }

.bvd-changes { border-radius: 12px; border: 1px solid var(--au-line); background: var(--au-surface-raised); overflow: hidden; }
.bvd-ch-head { display: flex; align-items: center; gap: 8px; padding: 9px 13px; border-bottom: 1px solid var(--au-line); font-size: 13.5px; color: var(--au-text); }
.bvd-ch-ic { color: var(--au-text-secondary); }
.bvd-ch-pill { margin-left: auto; font-size: 12px; padding: 4px 10px; border-radius: 8px; border: 1px solid var(--au-control-border); color: var(--au-text); background: var(--au-surface); }
.bvd-ch-file { padding: 8px 13px; font-size: 13px; color: var(--au-text-secondary); }
.bvd-ch-file strong { color: var(--au-text); font-weight: 550; }

.bvd-mtools { display: flex; gap: 10px; color: var(--au-text-tertiary); padding-left: 2px; }
.bvd-meta { display: flex; align-items: center; gap: 6px; font-size: 12px; color: var(--au-text-tertiary); }
.bvd-revised-note {
  display: flex; align-items: flex-start; gap: 8px; padding: 9px 11px;
  border-radius: 10px; background: var(--au-accent-subtle); border: 1px solid var(--au-accent-border);
  font-size: 12.5px; line-height: 1.5; color: var(--au-text);
}

.bvd-comp-wrap { flex: none; padding: 6px 18px 14px; display: grid; gap: 6px; min-width: 0; }
.bvd-br-row { display: flex; align-items: center; gap: 10px; font-size: 12px; color: var(--au-text-secondary); padding-inline: 2px; min-width: 0; }
.bvd-git-group { display: inline-flex; align-items: center; gap: 6px; min-width: 0; flex: none; }
.bvd-br-trigger { display: inline-flex; align-items: center; gap: 4px; white-space: nowrap; }
.bvd-br-name { color: var(--au-accent); font-weight: 600; }
.bvd-br-ch { opacity: 0.65; margin-left: -1px; flex: none; }
.bvd-br-mod { color: var(--au-warning, #d97706); white-space: nowrap; }
.bvd-usage { display: inline-flex; align-items: center; gap: 12px; min-width: 0; }
.bvd-metric { display: inline-flex; align-items: center; gap: 5px; white-space: nowrap; }
.bvd-ring { width: 14px; height: 14px; flex: none; fill: none; stroke: currentColor; stroke-width: 2; }
.bvd-ring-track { opacity: 0.25; }
.bvd-ring-fill { stroke-linecap: round; }
.bvd-elapsed { margin-left: auto; display: inline-flex; align-items: center; gap: 5px; white-space: nowrap; flex: none; }
.bvd-comp {
  padding: 13px 14px 10px; border-radius: 16px; background: var(--au-surface-raised);
  border: 1px solid var(--au-control-border); display: grid; gap: 14px; min-width: 0;
}
.bvd-ph { font-size: 14px; color: var(--au-text-tertiary); }
.bvd-comp-bar { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-width: 0; }
.bvd-cl { display: inline-flex; align-items: center; gap: 4px; flex: none; color: var(--au-text-secondary); }
.bvd-cr { display: inline-flex; align-items: center; gap: 6px; min-width: 0; flex: 0 1 auto; }
.bvd-tbtn {
  height: 28px; padding: 0 8px; border-radius: 7px;
  display: inline-flex; align-items: center; gap: 5px;
  font-size: 12.5px; color: var(--au-text-secondary); white-space: nowrap;
}
.bvd-tbtn-ch { opacity: 0.75; }
.bvd-tbtn.ic { width: 28px; padding: 0; justify-content: center; }
.bvd-mpill {
  display: inline-flex; align-items: center; gap: 5px; height: 28px; padding: 0 9px;
  border-radius: 999px; background: color-mix(in srgb, var(--au-text) 6%, transparent);
  color: var(--au-text); font-size: 12px; font-weight: 450;
  min-width: 0; max-width: 100%; overflow: hidden;
}
.bvd-mpill-label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.bvd-send { flex: none; width: 30px; height: 30px; border-radius: 50%; background: var(--au-surface-muted); color: var(--au-text-secondary); display: inline-grid; place-items: center; }

/* Right Diff Workspace (exact match to diff-light.webp) */
.bvd-ws-top {
  flex: none; height: 52px; padding: 0 14px; border-bottom: 1px solid var(--au-line);
  display: flex; align-items: center; justify-content: space-between; gap: 8px;
}
.bvd-ws-tabs { display: flex; align-items: center; gap: 4px; }
.bvd-wtab {
  display: inline-flex; align-items: center; gap: 6px;
  height: 30px; padding: 0 10px; border-radius: 8px; font-size: 13px; font-weight: 500; color: var(--au-text-secondary);
}
.bvd-wtab.active { background: var(--au-surface-muted); color: var(--au-text); }
.bvd-tx { opacity: 0.65; }
.bvd-wplus { color: var(--au-text-tertiary); margin-left: 2px; }
.bvd-ws-tools { display: inline-flex; align-items: center; gap: 11px; color: var(--au-text-tertiary); }
.bvd-ws-pin { width: 28px; height: 28px; border-radius: 8px; background: var(--au-selection-surface); color: var(--au-text); display: inline-grid; place-items: center; }

.bvd-subbar {
  flex: none; height: 42px; padding: 0 12px; border-bottom: 1px solid var(--au-line);
  display: flex; align-items: center; justify-content: space-between; gap: 8px;
}
.bvd-sub-l { display: inline-flex; align-items: center; gap: 8px; }
.bvd-mode-pill {
  display: inline-flex; align-items: center; gap: 5px; height: 28px; padding: 0 10px;
  border-radius: 8px; background: var(--au-surface-muted); font-size: 12.5px; font-weight: 500; color: var(--au-text);
}
.bvd-delta { font-family: var(--au-font-mono); font-size: 12px; font-weight: 600; display: inline-flex; gap: 5px; }
.bvd-delta i { font-style: normal; }
.bvd-delta .add { color: #15803d; }
.bvd-delta .del { color: #c23b2b; }
.bvd-m2-pill {
  padding: 2px 8px; border-radius: 99px; background: var(--au-accent-subtle);
  font-family: var(--au-font-mono); font-size: 11.5px; font-weight: 600; color: var(--au-accent-text);
}
.bvd-sub-group {
  display: inline-flex; align-items: center; gap: 2px; padding: 2px;
  border-radius: 99px; border: 1px solid var(--au-line); background: var(--au-surface-raised);
}
.bvd-sg-ic {
  width: 26px; height: 26px; border-radius: 99px;
  display: inline-grid; place-items: center; color: var(--au-text-secondary);
}
.bvd-sg-ic.active { background: var(--au-surface-muted); color: var(--au-text); }
.bvd-sg-ic.pinned { background: var(--au-selection-surface); color: var(--au-accent-text); }

.bvd-body { flex: 1; display: grid; grid-template-columns: minmax(0, 1fr) 170px; min-height: 0; }
.bvd-diff-scroll { min-height: 0; }
.bvd-wrap { padding: 12px; }

.bvd-card {
  border-radius: 12px; border: 1px solid var(--au-line); background: var(--au-surface-raised);
  overflow: hidden;
}
.bvd-chead {
  display: flex; align-items: center; gap: 7px; padding: 10px 12px;
  border-bottom: 1px solid var(--au-line); font-size: 12.5px;
}
.bvd-path { color: var(--au-text-tertiary); font-size: 12px; }
.bvd-chead .bvd-delta { margin-left: auto; }
.bvd-nav-ic { display: inline-flex; gap: 4px; color: var(--au-text-tertiary); margin-left: 6px; }

.bvd-fold {
  padding: 6px 12px; background: var(--au-surface-muted); border-bottom: 1px solid var(--au-line);
  font-size: 11.5px; color: var(--au-text-tertiary); display: flex; align-items: center; gap: 8px;
}
.bvd-fold code { color: var(--au-text-secondary); font-family: var(--au-font-mono); }

.bvd-code { padding: 4px 0 10px; font-family: var(--au-font-mono); font-size: 12px; line-height: 1.72; }
.dl {
  display: grid; grid-template-columns: 34px minmax(0, 1fr);
  padding: 1px 12px 1px 4px; color: var(--au-text);
}
.dl code { white-space: pre-wrap; overflow-wrap: anywhere; }
.dl .ln { font-style: normal; text-align: right; padding-right: 12px; color: var(--au-text-tertiary); opacity: 0.72; user-select: none; }
.dl.del { background: rgba(194, 59, 43, 0.09); box-shadow: inset 3px 0 0 #d93829; }
.dl.add { background: rgba(21, 128, 61, 0.09); box-shadow: inset 3px 0 0 #16a34a; }
.dl.rev-new { background: var(--au-accent-subtle); box-shadow: inset 3px 0 0 var(--au-accent); }
.m-del { background: rgba(194, 59, 43, 0.16); color: inherit; border-radius: 3px; padding: 0 2px; }
.m-add { background: rgba(21, 128, 61, 0.17); color: inherit; border-radius: 3px; padding: 0 2px; }

.bvd-plus-bar {
  margin: 4px 0 0;
  padding: 4px 12px;
  background: var(--au-surface-muted);
  border-top: 1px solid var(--au-line);
}
.bvd-dark-plus {
  display: inline-grid;
  place-items: center;
  width: 18px;
  height: 18px;
  border-radius: 5px;
  background: var(--au-text);
  color: var(--au-surface);
  font-family: var(--au-font);
  font-size: 13px;
  font-weight: 600;
  line-height: 1;
}

.bvd-cbox {
  padding: 10px 14px 12px;
  background: var(--au-surface);
  border-bottom: 1px solid var(--au-line);
  display: grid;
  gap: 9px;
  font-family: var(--au-font);
}
.bvd-cb-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 12px; color: var(--au-text-secondary); }
.bvd-cb-links { display: inline-flex; gap: 12px; font-size: 12px; color: var(--au-text-secondary); }
.bvd-textarea-box {
  padding: 10px 12px;
  border-radius: 10px;
  border: 1.5px solid var(--au-accent);
  background: var(--au-surface-raised);
  font-size: 13px;
  line-height: 1.55;
  color: var(--au-text);
}
.bvd-cb-foot { display: flex; align-items: center; justify-content: flex-end; gap: 10px; }
.bvd-rev-chip { margin-right: auto; font-size: 11.5px; font-weight: 560; color: #15803d; }
.bvd-rev-chip.busy { color: var(--au-accent-text); }
.bvd-add-btn {
  display: inline-flex; align-items: center; height: 30px; padding: 0 12px;
  border-radius: 8px; border: 1px solid var(--au-control-border); background: var(--au-surface-raised);
  font-size: 12.5px; font-weight: 500; color: var(--au-text);
}

.bvd-tree {
  border-left: 1px solid var(--au-line); padding: 10px 8px; display: flex; flex-direction: column;
  gap: 3px; font-size: 12px; min-width: 0;
}
.bvd-dir { display: flex; align-items: center; gap: 5px; padding: 3.5px 4px; color: var(--au-text-secondary); }
.bvd-dir.d1 { padding-left: 12px; }
.bvd-fbtn {
  display: flex; align-items: center; gap: 6px;
  padding: 5.5px 7px 5.5px 20px; border-radius: 7px; font-size: 12px; color: var(--au-text-secondary);
}
.bvd-fname { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.bvd-fbtn.active { background: var(--au-selection-surface); color: var(--au-text); font-weight: 520; }
.m-badge { margin-left: auto; font-style: normal; font-family: var(--au-font-mono); font-size: 11px; font-weight: 700; color: var(--au-accent-text); }

.bvd-foot { margin-top: auto; padding-top: 10px; }
.bvd-draft-btn {
  display: flex; align-items: center; justify-content: center; width: 100%; height: 32px;
  border-radius: 9px; border: 1px solid var(--au-control-border); background: var(--au-surface-raised);
  font-size: 12.5px; font-weight: 500; color: var(--au-text);
}

.kw { color: var(--kona-syn-kw); font-weight: 500; }
.str { color: var(--kona-syn-str); }
.fn { color: var(--kona-syn-fn); }

@media (max-width: 1040px) {
  .bvd-body { grid-template-columns: minmax(0, 1fr); }
  .bvd-tree { display: none; }
}

@media (max-width: 820px) {
  .bvd-chat-col { display: none; }
}
</style>
