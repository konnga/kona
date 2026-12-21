<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { BButton, BChip, BList, BListRow, BPopover, BScrollArea, BSearchField, BSplitView } from '@buddy-ui/vue'
import {
  ArrowUp,
  Check,
  ChevronDown,
  Clock3,
  Coins,
  Columns2,
  Copy,
  Database,
  Ellipsis,
  FileDiff,
  Folder,
  GitBranch,
  Globe,
  Link,
  Maximize2,
  PanelRight,
  Plus,
  Quote,
  RefreshCw,
  Search,
  Shield,
  Users,
  X,
} from '@lucide/vue'
import type { Locale, WorkbenchShotId } from '../../i18n/content'
import BrandSvg from './BrandSvg.vue'
import FileIcon, { type FileIconKind } from './FileIcon.vue'

const props = defineProps<{
  lang: Locale
  demoStep?: number
}>()

const emit = defineEmits<{
  selectTab: [tab: WorkbenchShotId]
}>()

const split = ref(47)
const activeFile = ref<'worktree' | 'refresh' | 'test'>('worktree')
const fileQuery = ref('')
const delegateOpen = ref(false)
const delegatedMsg = ref('')
const copied = ref(false)
const draft = ref('')
const followups = ref<{ q: string; a: string }[]>([])

watch(
  () => props.demoStep ?? 0,
  (step) => {
    if (step === 0) {
      activeFile.value = 'worktree'
      delegatedMsg.value = ''
    } else if (step === 1) {
      activeFile.value = 'refresh'
      delegatedMsg.value = ''
    } else {
      activeFile.value = 'test'
      delegatedMsg.value = '✓ Codex → worktree/auth-race'
    }
  },
  { immediate: true },
)

const FILES: {
  id: 'refresh' | 'worktree' | 'test'
  name: string
  dir: 'auth' | 'service' | 'tests'
  icon: FileIconKind
  crumb: string
}[] = [
  { id: 'refresh', name: 'refresh-queue.ts', dir: 'auth', icon: 'ts', crumb: 'kona › src › auth › refresh-queue.ts' },
  { id: 'worktree', name: 'worktree.ts', dir: 'service', icon: 'ts', crumb: 'kona › src › service › worktree.ts' },
  { id: 'test', name: 'auth-refresh.test.ts', dir: 'tests', icon: 'test-ts', crumb: 'kona › tests › auth-refresh.test.ts' },
]

const filteredFiles = computed(() => {
  const q = fileQuery.value.trim().toLowerCase()
  return q ? FILES.filter((f) => f.name.toLowerCase().includes(q) || f.dir.includes(q)) : FILES
})

const currentFile = computed(() => FILES.find((f) => f.id === activeFile.value) ?? FILES[1]!)

function copySnippet() {
  copied.value = true
  setTimeout(() => { copied.value = false }, 1400)
}

function dispatch(agent: string, branch: string) {
  delegateOpen.value = false
  delegatedMsg.value = `✓ ${agent} → ${branch}`
}

function sendPrompt() {
  const text = draft.value.trim()
  if (!text) return
  followups.value.push({
    q: text,
    a: 'Verified in the active worktree and added regression coverage — 2/2 tests passing.',
  })
  draft.value = ''
}
</script>

<template>
  <BSplitView
    v-model="split"
    class="bvw-split"
    label="Conversation and code split"
    primary-label="Conversation"
    secondary-label="Code workspace"
    :min="38"
    :max="62"
    :responsive="false"
  >
    <!-- Center Conversation Column (1:1 real Kona desktop surface & typography) -->
    <template #primary>
      <div class="bvw-col">
        <div class="bvw-head">
          <div class="bvw-title">
            <strong>Fix token refresh race &amp; worktree cleanup guards</strong>
            <span>kona</span>
          </div>
          <div class="bvw-actions">
            <BButton variant="ghost" size="sm" icon-only aria-label="More" @click="emit('selectTab', 'routing')">
              <Ellipsis :size="15" />
            </BButton>
            <BButton variant="ghost" size="sm" icon-only aria-label="Preview browser" @click="emit('selectTab', 'terminal')">
              <Globe :size="15" />
            </BButton>
            <BButton variant="ghost" size="sm" icon-only aria-label="Review changes" @click="emit('selectTab', 'diff')">
              <PanelRight :size="15" />
            </BButton>
          </div>
        </div>

        <BScrollArea class="bvw-scroll" label="Conversation">
          <div class="bvw-chat">
            <div class="bvw-agent-badge">
              <BrandSvg brand="claude" :size="19" />
            </div>

            <p class="bvw-p">Applied both fixes and added path safety guards:</p>

            <ol class="bvw-list">
              <li>
                <code>RefreshQueue</code> <strong>in-flight deduplication</strong>
                (<code>src/auth/refresh-queue.ts</code>): caches the active <code>inflight</code> Promise so concurrent callers reuse one refresh and safely clears it inside <code>finally</code>.
              </li>
              <li>
                <code>cleanupWorktree</code> <strong>path guard</strong>
                (<code>src/service/worktree.ts</code>): checks <code>entry.managedByKona</code> and verifies the <code>.kona/worktrees/</code> prefix via <code>resolve()</code>, reclaiming via <code>git worktree remove --force</code> to avoid touching manual directories.
              </li>
            </ol>

            <div class="bvw-code-card">
              <div class="bvw-code-head">
                <span>TypeScript</span>
                <button type="button" class="bvw-copy-btn" @click="copySnippet">
                  <Check v-if="copied" :size="12" />
                  <Copy v-else :size="12" />
                  <span>{{ copied ? 'Copied' : 'Copy' }}</span>
                </button>
              </div>
              <BScrollArea orientation="horizontal" label="Code snippet">
                <pre><code><span class="kw">const</span> managedRoot = <span class="fn">resolve</span>(<span class="fn">join</span>(entry.repoRoot, <span class="str">'.kona'</span>, <span class="str">'worktrees'</span>))
<span class="kw">if</span> (!<span class="fn">resolve</span>(entry.dir).<span class="fn">startsWith</span>(<span class="str">`${managedRoot}/`</span>)) <span class="kw">return</span></code></pre>
              </BScrollArea>
            </div>

            <!-- Flat TurnFileChangesCard -->
            <div class="bvw-changes">
              <div class="bvw-ch-head">
                <FileDiff :size="15" class="bvw-ch-ic" />
                <strong>2 files changed</strong>
                <button type="button" class="bvw-ch-cta" @click="emit('selectTab', 'diff')">
                  Review diff
                </button>
              </div>
              <button type="button" class="bvw-ch-file" @click="activeFile = 'worktree'">
                <span>src/service/<strong>worktree.ts</strong></span>
              </button>
              <button type="button" class="bvw-ch-file" @click="activeFile = 'refresh'">
                <span>src/auth/<strong>refresh-queue.ts</strong></span>
              </button>
            </div>

            <div class="bvw-msg-tools">
              <button type="button" class="bvw-mtool" aria-label="Copy reply" @click="copySnippet"><Copy :size="14" /></button>
              <button type="button" class="bvw-mtool" aria-label="Quote reply"><Quote :size="14" /></button>
            </div>

            <div class="bvw-meta tabular">
              <span class="bvw-meta-l"><Database :size="12" /> Usage 15.5k tok · 18:15 · 22s</span>
              <BChip v-if="delegatedMsg" :label="delegatedMsg" tone="success" class="bvw-toast-chip" />
            </div>

            <template v-for="(turn, i) in followups" :key="i">
              <div class="bvw-user-bubble">{{ turn.q }}</div>
              <div class="bvw-ai-reply">
                <BrandSvg brand="claude" :size="15" />
                <span>{{ turn.a }}</span>
              </div>
            </template>
          </div>
        </BScrollArea>

        <!-- Real Kona Composer (zero clipping, crisp macOS geometry) -->
        <div class="bvw-comp-wrap">
          <div class="bvw-br-row">
            <span class="bvw-git-group">
              <span class="bvw-br-trigger">
                <GitBranch :size="13" />
                <span class="bvw-br-name">main*</span>
                <ChevronDown :size="12" class="bvw-br-ch" />
              </span>
              <span class="bvw-br-mod tabular">M2</span>
            </span>
            <span class="bvw-usage">
              <span class="bvw-metric">
                <span>Context</span>
                <svg class="bvw-ring" viewBox="0 0 16 16" aria-hidden="true">
                  <circle class="bvw-ring-track" cx="8" cy="8" r="6" />
                  <circle class="bvw-ring-fill" cx="8" cy="8" r="6" pathLength="100" stroke-dasharray="18 100" transform="rotate(-90 8 8)" />
                </svg>
                <span class="tabular">18%</span>
              </span>
              <span class="bvw-metric">
                <Coins :size="13" />
                <span class="tabular">15.5k tok</span>
              </span>
            </span>
            <span class="bvw-elapsed tabular"><Clock3 :size="13" /> Ran 22s</span>
          </div>

          <form class="bvw-comp" @submit.prevent="sendPrompt">
            <input
              v-model="draft"
              type="text"
              class="bvw-input"
              placeholder="Describe your task… (/ commands, @ mention)"
            />
            <div class="bvw-comp-bar">
              <div class="bvw-comp-l">
                <button type="button" class="bvw-tbtn ic" aria-label="Attach"><Plus :size="15" /></button>
                <button type="button" class="bvw-tbtn" @click="emit('selectTab', 'worktrees')">
                  <Shield :size="14" />
                  <span>Approval</span>
                  <ChevronDown :size="12" class="bvw-tbtn-ch" />
                </button>

                <BPopover
                  v-model:open="delegateOpen"
                  title="Delegate Sub-agent (Worktree)"
                  side="top"
                  align="start"
                  :width="276"
                >
                  <template #trigger>
                    <button type="button" class="bvw-tbtn ic" aria-label="Delegate" data-buddy-delegate-trigger>
                      <Users :size="14" />
                    </button>
                  </template>
                  <BList>
                    <BListRow interactive @click="dispatch('Codex', 'worktree/auth-race')">
                      <span class="bvw-pop-row"><BrandSvg brand="codex" :size="15" /> <strong>Codex</strong></span>
                      <template #trailing><BChip label="worktree" tone="accent" /></template>
                    </BListRow>
                    <BListRow interactive @click="dispatch('Pi', 'worktree/usage-heatmap')">
                      <span class="bvw-pop-row"><BrandSvg brand="pi" :size="15" /> <strong>Pi</strong></span>
                      <template #trailing><BChip label="worktree" tone="accent" /></template>
                    </BListRow>
                    <BListRow interactive @click="dispatch('DeepSeek Harness', 'readonly/git-audit')">
                      <span class="bvw-pop-row"><BrandSvg brand="deepseek" :size="15" /> <strong>DeepSeek Harness</strong></span>
                      <template #trailing><BChip label="readonly" tone="neutral" /></template>
                    </BListRow>
                  </BList>
                </BPopover>
              </div>

              <div class="bvw-comp-r">
                <span class="bvw-mpill">
                  <BrandSvg brand="claude" :size="14" />
                  <span class="bvw-mpill-label">Claude Code · claude-sonnet-4-5</span>
                </span>
                <button
                  type="submit"
                  class="bvw-send"
                  :class="{ ready: Boolean(draft.trim()) }"
                  aria-label="Send"
                >
                  <ArrowUp :size="14" />
                </button>
              </div>
            </div>
          </form>
        </div>
      </div>
    </template>

    <!-- Right Workspace Column (1:1 real Kona desktop editor + file tree) -->
    <template #secondary>
      <div class="bvw-col bvw-ws">
        <div class="bvw-ws-top">
          <div class="bvw-ws-tabs">
            <span class="bvw-wtab active"><Folder :size="13" /> <span>kona</span> <X :size="11" class="bvw-tx" /></span>
            <button type="button" class="bvw-wtab ghost" @click="emit('selectTab', 'diff')">
              <GitBranch :size="12" />
              <span>Changes</span>
            </button>
            <button type="button" class="bvw-wplus" aria-label="New tab">
              <Plus :size="14" />
            </button>
          </div>
          <div class="bvw-ws-tools">
            <Ellipsis :size="14" />
            <Columns2 :size="14" />
            <Maximize2 :size="13" />
            <span class="bvw-ws-pin"><PanelRight :size="14" /></span>
          </div>
        </div>

        <div class="bvw-ftabs">
          <span class="bvw-ftab">
            <FileIcon :kind="currentFile.icon" :size="15" />
            <span>{{ currentFile.name }}</span>
            <X :size="11" class="bvw-tx" />
          </span>
          <div class="bvw-ft-tools">
            <Link :size="13" />
            <Search :size="13" />
            <Ellipsis :size="13" />
            <PanelRight :size="13" />
          </div>
        </div>

        <div class="bvw-crumb-bar">
          <span class="bvw-crumb">{{ currentFile.crumb }}</span>
          <RefreshCw :size="12" class="bvw-ref" />
        </div>

        <div class="bvw-ws-body">
          <BScrollArea class="bvw-editor" label="Code editor">
            <div v-if="activeFile === 'worktree'" class="bvw-lines">
              <div class="hl-cur"><i class="ln">1</i><i class="fd" /><code><span class="caret" /><span class="kw">import</span> &#123; join, resolve &#125; <span class="kw">from</span> <span class="str">'node:path'</span></code></div>
              <div><i class="ln">2</i><i class="fd" /><code><span class="kw">import</span> &#123; git &#125; <span class="kw">from</span> <span class="str">'./git'</span></code></div>
              <div><i class="ln">3</i><i class="fd" /><code> </code></div>
              <div><i class="ln">4</i><i class="fd">⌄</i><code><span class="kw">export interface</span> <span class="fn">WorktreeEntry</span> &#123;</code></div>
              <div><i class="ln">5</i><i class="fd" /><code>  id: <span class="kw">string</span></code></div>
              <div><i class="ln">6</i><i class="fd" /><code>  dir: <span class="kw">string</span></code></div>
              <div><i class="ln">7</i><i class="fd" /><code>  repoRoot: <span class="kw">string</span></code></div>
              <div><i class="ln">8</i><i class="fd" /><code>  branch: <span class="kw">string</span></code></div>
              <div><i class="ln">9</i><i class="fd" /><code>  managedByKona: <span class="kw">boolean</span></code></div>
              <div><i class="ln">10</i><i class="fd" /><code>&#125;</code></div>
              <div><i class="ln">11</i><i class="fd" /><code> </code></div>
              <div><i class="ln">12</i><i class="fd">⌄</i><code><span class="kw">export async function</span> <span class="fn">cleanupWorktree</span>(entry: WorktreeEntry): Promise&lt;<span class="kw">void</span>&gt; &#123;</code></div>
              <div><i class="ln">13</i><i class="fd" /><code>  <span class="kw">if</span> (!entry.managedByKona) <span class="kw">return</span></code></div>
              <div><i class="ln">14</i><i class="fd" /><code>  <span class="kw">const</span> managedRoot = <span class="fn">resolve</span>(<span class="fn">join</span>(entry.repoRoot, <span class="str">'.kona'</span>, <span class="str">'worktrees'</span>))</code></div>
              <div><i class="ln">15</i><i class="fd" /><code>  <span class="kw">if</span> (!<span class="fn">resolve</span>(entry.dir).<span class="fn">startsWith</span>(<span class="str">`${managedRoot}/`</span>)) <span class="kw">return</span></code></div>
              <div><i class="ln">16</i><i class="fd" /><code>  <span class="kw">await</span> <span class="fn">git</span>([<span class="str">'worktree'</span>, <span class="str">'remove'</span>, <span class="str">'--force'</span>, entry.dir], &#123; cwd: entry.repoRoot &#125;)</code></div>
              <div><i class="ln">17</i><i class="fd" /><code>  <span class="kw">await</span> <span class="fn">pruneEmptyBranches</span>(entry.repoRoot)</code></div>
              <div><i class="ln">18</i><i class="fd" /><code>&#125;</code></div>
              <div><i class="ln">19</i><i class="fd" /><code> </code></div>
              <div><i class="ln">20</i><i class="fd">⌄</i><code><span class="kw">export async function</span> <span class="fn">pruneEmptyBranches</span>(repoRoot: <span class="kw">string</span>): Promise&lt;<span class="kw">void</span>&gt; &#123;</code></div>
              <div><i class="ln">21</i><i class="fd" /><code>  <span class="kw">await</span> <span class="fn">git</span>([<span class="str">'worktree'</span>, <span class="str">'prune'</span>], &#123; cwd: repoRoot &#125;)</code></div>
              <div><i class="ln">22</i><i class="fd" /><code>&#125;</code></div>
            </div>

            <div v-else-if="activeFile === 'refresh'" class="bvw-lines">
              <div class="hl-cur"><i class="ln">1</i><i class="fd">⌄</i><code><span class="caret" /><span class="kw">export class</span> <span class="fn">RefreshQueue</span> &#123;</code></div>
              <div><i class="ln">2</i><i class="fd" /><code>  <span class="kw">private</span> inflight: Promise&lt;<span class="kw">string</span>&gt; | <span class="kw">null</span> = <span class="kw">null</span></code></div>
              <div><i class="ln">3</i><i class="fd" /><code> </code></div>
              <div><i class="ln">4</i><i class="fd">⌄</i><code>  <span class="kw">async</span> <span class="fn">refresh</span>(loader: () =&gt; Promise&lt;<span class="kw">string</span>&gt;) &#123;</code></div>
              <div><i class="ln">5</i><i class="fd" /><code>    <span class="kw">if</span> (<span class="kw">this</span>.inflight) <span class="kw">return this</span>.inflight</code></div>
              <div><i class="ln">6</i><i class="fd" /><code>    <span class="kw">this</span>.inflight = <span class="fn">loader</span>().<span class="fn">finally</span>(() =&gt; &#123;</code></div>
              <div><i class="ln">7</i><i class="fd" /><code>      <span class="kw">this</span>.inflight = <span class="kw">null</span></code></div>
              <div><i class="ln">8</i><i class="fd" /><code>    &#125;)</code></div>
              <div><i class="ln">9</i><i class="fd" /><code>    <span class="kw">return this</span>.inflight</code></div>
              <div><i class="ln">10</i><i class="fd" /><code>  &#125;</code></div>
              <div><i class="ln">11</i><i class="fd" /><code>&#125;</code></div>
            </div>

            <div v-else class="bvw-lines">
              <div class="hl-cur"><i class="ln">1</i><i class="fd" /><code><span class="caret" /><span class="kw">import</span> assert <span class="kw">from</span> <span class="str">'node:assert/strict'</span></code></div>
              <div><i class="ln">2</i><i class="fd" /><code><span class="kw">import</span> &#123; describe, it &#125; <span class="kw">from</span> <span class="str">'node:test'</span></code></div>
              <div><i class="ln">3</i><i class="fd" /><code><span class="kw">import</span> &#123; RefreshQueue &#125; <span class="kw">from</span> <span class="str">'../src/auth/refresh-queue'</span></code></div>
              <div><i class="ln">4</i><i class="fd" /><code> </code></div>
              <div><i class="ln">5</i><i class="fd">⌄</i><code><span class="fn">describe</span>(<span class="str">'RefreshQueue'</span>, () =&gt; &#123;</code></div>
              <div><i class="ln">6</i><i class="fd">⌄</i><code>  <span class="fn">it</span>(<span class="str">'deduplicates concurrent refreshes'</span>, <span class="kw">async</span> () =&gt; &#123;</code></div>
              <div><i class="ln">7</i><i class="fd" /><code>    <span class="kw">const</span> queue = <span class="kw">new</span> <span class="fn">RefreshQueue</span>()</code></div>
              <div><i class="ln">8</i><i class="fd" /><code>    <span class="kw">let</span> calls = <span class="num">0</span></code></div>
              <div><i class="ln">9</i><i class="fd" /><code>    <span class="kw">const</span> [a, b] = <span class="kw">await</span> Promise.<span class="fn">all</span>([</code></div>
              <div><i class="ln">10</i><i class="fd" /><code>      queue.<span class="fn">refresh</span>(<span class="kw">async</span> () =&gt; <span class="str">`tok_${++calls}`</span>),</code></div>
              <div><i class="ln">11</i><i class="fd" /><code>      queue.<span class="fn">refresh</span>(<span class="kw">async</span> () =&gt; <span class="str">`tok_${++calls}`</span>),</code></div>
              <div><i class="ln">12</i><i class="fd" /><code>    ])</code></div>
              <div><i class="ln">13</i><i class="fd" /><code>    assert.<span class="fn">equal</span>(a, b)</code></div>
              <div><i class="ln">14</i><i class="fd" /><code>    assert.<span class="fn">equal</span>(calls, <span class="num">1</span>)</code></div>
              <div><i class="ln">15</i><i class="fd" /><code>  &#125;)</code></div>
              <div><i class="ln">16</i><i class="fd" /><code>&#125;)</code></div>
            </div>
          </BScrollArea>

          <div class="bvw-ftree">
            <BSearchField
              v-model="fileQuery"
              label="Search files"
              hidden-label
              placeholder="Search files…"
              class="bvw-fsearch"
            />
            <div class="bvw-fdir"><ChevronDown :size="10" /> kona</div>
            <div class="bvw-fdir d1"><ChevronDown :size="10" /><FileIcon kind="folder-src-open" :size="15" /> src</div>
            <div class="bvw-fdir d2"><ChevronDown :size="10" /><FileIcon kind="folder-secure-open" :size="15" /> auth</div>
            <button
              v-for="f in filteredFiles.filter((x) => x.dir === 'auth')"
              :key="f.id"
              type="button"
              class="bvw-ffile d3"
              :class="{ active: activeFile === f.id }"
              @click="activeFile = f.id"
            >
              <FileIcon :kind="f.icon" :size="15" />
              <span class="bvw-fname">{{ f.name }}</span>
            </button>
            <div class="bvw-fdir d2"><ChevronDown :size="10" /><FileIcon kind="folder-controller-open" :size="15" /> service</div>
            <button
              v-for="f in filteredFiles.filter((x) => x.dir === 'service')"
              :key="f.id"
              type="button"
              class="bvw-ffile d3"
              :class="{ active: activeFile === f.id }"
              @click="activeFile = f.id"
            >
              <FileIcon :kind="f.icon" :size="15" />
              <span class="bvw-fname">{{ f.name }}</span>
            </button>
            <div class="bvw-fdir d1"><ChevronDown :size="10" /><FileIcon kind="folder-test-open" :size="15" /> tests</div>
            <button
              v-for="f in filteredFiles.filter((x) => x.dir === 'tests')"
              :key="f.id"
              type="button"
              class="bvw-ffile d2"
              :class="{ active: activeFile === f.id }"
              @click="activeFile = f.id"
            >
              <FileIcon :kind="f.icon" :size="15" />
              <span class="bvw-fname">{{ f.name }}</span>
            </button>
          </div>
        </div>
      </div>
    </template>
  </BSplitView>
</template>

<style scoped>
.bvw-split { flex: 1; min-height: 0; background: var(--au-surface); }
.bvw-col { flex: 1; display: flex; flex-direction: column; min-width: 0; min-height: 0; background: var(--au-surface); }

/* Real Kona borderless conversation header with subtle gradient fade */
.bvw-head {
  position: relative;
  z-index: 2;
  flex: none;
  min-height: 56px;
  padding: 12px 14px 10px 20px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  background: var(--au-surface);
}
.bvw-head::after {
  content: '';
  position: absolute;
  left: 0;
  right: 0;
  bottom: -16px;
  height: 16px;
  pointer-events: none;
  background: linear-gradient(to bottom, var(--au-surface), transparent);
}

.bvw-title { display: grid; gap: 2px; min-width: 0; }
.bvw-title strong { font-size: 14px; font-weight: 560; color: var(--au-text); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; letter-spacing: -0.01em; }
.bvw-title span { font-size: 12px; color: var(--au-text-tertiary); }
.bvw-actions { display: inline-flex; gap: 2px; color: var(--au-text-secondary); }

.bvw-scroll { flex: 1; min-height: 0; }
.bvw-chat { padding: 8px 26px 10px; display: flex; flex-direction: column; gap: 11px; min-width: 0; }
.bvw-agent-badge {
  width: 28px;
  height: 28px;
  border-radius: 7px;
  background: var(--au-surface-muted);
  display: inline-grid;
  place-items: center;
}

.bvw-p { margin: 0; font-size: 14px; line-height: 1.65; color: var(--au-text); font-weight: 400; }
.bvw-list {
  margin: 0;
  padding-left: 20px;
  display: grid;
  gap: 9px;
  font-size: 13.8px;
  line-height: 1.68;
  color: var(--au-text);
  font-weight: 400;
}
.bvw-list strong { color: var(--au-text); font-weight: 580; }
.bvw-list code {
  font-family: var(--au-font-mono);
  font-size: 12px;
  padding: 1.5px 5.5px;
  border-radius: 5px;
  background: var(--au-surface-code);
  color: var(--au-text);
}

.bvw-code-card {
  border-radius: 10px;
  border: 1px solid var(--au-line);
  background: var(--au-surface-raised);
  overflow: hidden;
  min-width: 0;
}
.bvw-code-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6px 10px 6px 13px;
  background: var(--au-surface-muted);
  border-bottom: 1px solid var(--au-line);
  font-size: 12px;
  color: var(--au-text-secondary);
}
.bvw-copy-btn {
  border: 0;
  background: transparent;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 12px;
  color: var(--au-text-secondary);
  cursor: pointer;
  padding: 2px 6px;
  border-radius: 6px;
}
.bvw-copy-btn:hover { background: var(--au-control-hover); color: var(--au-text); }
.bvw-code-card pre {
  margin: 0;
  padding: 11px 14px;
  font-family: var(--au-font-mono);
  font-size: 12px;
  line-height: 1.68;
}

.bvw-changes {
  border-radius: 12px;
  border: 1px solid var(--au-line);
  background: var(--au-surface-raised);
  overflow: hidden;
}
.bvw-ch-head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 14px;
  border-bottom: 1px solid var(--au-line);
  font-size: 13.5px;
  color: var(--au-text);
}
.bvw-ch-head strong { font-weight: 560; }
.bvw-ch-ic { color: var(--au-text-secondary); }
.bvw-ch-cta {
  margin-left: auto;
  height: 28px;
  padding: 0 11px;
  border-radius: 8px;
  border: 1px solid var(--au-control-border);
  background: var(--au-surface);
  font-size: 12.5px;
  font-weight: 500;
  color: var(--au-text);
  cursor: pointer;
}
.bvw-ch-cta:hover { background: var(--au-control-hover); }
.bvw-ch-file {
  width: 100%;
  border: 0;
  background: transparent;
  display: flex;
  align-items: center;
  padding: 8px 14px;
  font-size: 13px;
  color: var(--au-text-secondary);
  text-align: left;
  cursor: pointer;
}
.bvw-ch-file:hover { background: var(--au-control-hover); }
.bvw-ch-file strong { color: var(--au-text); font-weight: 550; }

.bvw-msg-tools { display: flex; align-items: center; gap: 6px; }
.bvw-mtool {
  border: 0;
  background: transparent;
  padding: 4px;
  border-radius: 6px;
  color: var(--au-text-tertiary);
  display: inline-flex;
  cursor: pointer;
}
.bvw-mtool:hover { background: var(--au-control-hover); color: var(--au-text); }

.bvw-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 12px;
  color: var(--au-text-tertiary);
}
.bvw-meta-l { display: inline-flex; align-items: center; gap: 6px; }
.bvw-toast-chip { transform: scale(0.86); transform-origin: right center; }

.bvw-user-bubble {
  align-self: flex-end;
  padding: 8px 13px;
  border-radius: 12px;
  background: var(--au-selection-surface);
  color: var(--au-text);
  font-size: 13.5px;
}
.bvw-ai-reply {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 10px 12px;
  border-radius: 10px;
  background: var(--au-surface-raised);
  border: 1px solid var(--au-line);
  font-size: 13px;
  color: var(--au-text-secondary);
}

/* Composer (aligned with Kona desktop SessionStatusBar + AgentComposer) */
.bvw-comp-wrap { flex: none; padding: 6px 20px 16px; display: grid; gap: 6px; min-width: 0; }
.bvw-br-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding-inline: 2px;
  font-size: 12px;
  color: var(--au-text-secondary);
  min-width: 0;
}
.bvw-git-group { display: inline-flex; align-items: center; gap: 6px; min-width: 0; flex: none; }
.bvw-br-trigger { display: inline-flex; align-items: center; gap: 4px; white-space: nowrap; }
.bvw-br-name { color: var(--au-accent); font-weight: 600; }
.bvw-br-ch { opacity: 0.65; margin-left: -1px; flex: none; }
.bvw-br-mod { color: var(--au-warning, #d97706); white-space: nowrap; }
.bvw-usage { display: inline-flex; align-items: center; gap: 12px; min-width: 0; }
.bvw-metric { display: inline-flex; align-items: center; gap: 5px; white-space: nowrap; }
.bvw-ring { width: 14px; height: 14px; flex: none; fill: none; stroke: currentColor; stroke-width: 2; }
.bvw-ring-track { opacity: 0.25; }
.bvw-ring-fill { stroke-linecap: round; }
.bvw-elapsed { margin-left: auto; display: inline-flex; align-items: center; gap: 5px; white-space: nowrap; flex: none; }

.bvw-comp {
  padding: 13px 14px 10px;
  border-radius: 16px;
  background: var(--au-surface-raised);
  border: 1px solid var(--au-control-border);
  display: grid;
  gap: 14px;
  min-width: 0;
}
.bvw-input { width: 100%; min-width: 0; border: 0; outline: 0; background: transparent; font: inherit; font-size: 14px; color: var(--au-text); }
.bvw-input::placeholder { color: var(--au-text-tertiary); }

.bvw-comp-bar { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-width: 0; }
.bvw-pop-row { display: inline-flex; align-items: center; gap: 8px; white-space: nowrap; }
.bvw-comp-l { display: inline-flex; align-items: center; gap: 4px; flex: none; }
.bvw-comp-r { display: inline-flex; align-items: center; gap: 6px; min-width: 0; flex: 0 1 auto; }

.bvw-tbtn {
  border: 0;
  background: transparent;
  height: 28px;
  padding: 0 8px;
  border-radius: 7px;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 12.5px;
  color: var(--au-text-secondary);
  cursor: pointer;
  white-space: nowrap;
}
.bvw-tbtn-ch { opacity: 0.75; }
.bvw-tbtn.ic { width: 28px; padding: 0; justify-content: center; }
.bvw-tbtn:hover { background: var(--au-control-hover); color: var(--au-text); }

.bvw-mpill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 28px;
  padding: 0 9px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--au-text) 6%, transparent);
  font-size: 12px;
  font-weight: 450;
  color: var(--au-text);
  min-width: 0;
  max-width: 100%;
  overflow: hidden;
}
.bvw-mpill-label {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.bvw-send {
  flex: none;
  width: 30px;
  height: 30px;
  border-radius: 50%;
  border: 0;
  background: var(--au-surface-muted);
  color: var(--au-text-secondary);
  display: inline-grid;
  place-items: center;
  cursor: pointer;
  transition: background-color 140ms ease, color 140ms ease;
}
.bvw-send.ready { background: var(--au-accent); color: #fff; }
.bvw-send:hover { filter: brightness(0.95); }

/* Right Workspace */
.bvw-ws-top {
  flex: none;
  height: 52px;
  padding: 0 14px;
  border-bottom: 1px solid var(--au-line);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.bvw-ws-tabs { display: flex; align-items: center; gap: 4px; }
.bvw-wtab {
  border: 1px solid transparent;
  background: transparent;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 30px;
  padding: 0 10px;
  border-radius: 8px;
  font-size: 13px;
  font-weight: 500;
  color: var(--au-text-secondary);
  cursor: pointer;
}
.bvw-wtab.active { background: var(--au-surface-muted); color: var(--au-text); }
.bvw-wtab.ghost:hover { background: var(--au-control-hover); color: var(--au-text); }
.bvw-tx { color: var(--au-text-tertiary); opacity: 0.7; }
.bvw-wplus { border: 0; background: transparent; color: var(--au-text-tertiary); display: inline-flex; padding: 5px; cursor: pointer; }
.bvw-ws-tools { display: inline-flex; align-items: center; gap: 11px; color: var(--au-text-tertiary); }
.bvw-ws-pin {
  width: 28px;
  height: 28px;
  border-radius: 8px;
  background: var(--au-selection-surface);
  color: var(--au-text);
  display: inline-grid;
  place-items: center;
}

.bvw-ftabs {
  flex: none;
  height: 38px;
  padding: 0 12px;
  border-bottom: 1px solid var(--au-line);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}
.bvw-ftab {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 26px;
  padding: 0 10px;
  border-radius: 7px;
  background: var(--au-surface-muted);
  font-size: 12.5px;
  font-weight: 500;
  color: var(--au-text);
  white-space: nowrap;
}
.bvw-ft-tools { display: inline-flex; align-items: center; gap: 11px; color: var(--au-text-tertiary); }

.bvw-crumb-bar {
  flex: none;
  height: 32px;
  padding: 0 14px;
  border-bottom: 1px solid var(--au-line);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.bvw-crumb { font-size: 12px; color: var(--au-text-tertiary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.bvw-ref { color: var(--au-text-tertiary); flex: none; }

.bvw-ws-body {
  flex: 1;
  display: grid;
  grid-template-columns: minmax(0, 1fr) 172px;
  min-height: 0;
}
.bvw-editor { border-right: 1px solid var(--au-line); min-height: 0; background: var(--au-surface); }
.bvw-lines {
  padding: 12px 0;
  font-family: var(--au-font-mono);
  font-size: 12px;
  line-height: 1.76;
}
.bvw-lines > div {
  display: grid;
  grid-template-columns: 30px 14px minmax(0, 1fr);
  padding: 0 14px 0 6px;
}
.bvw-lines > div.hl-cur { background: var(--au-control-hover); }
.bvw-lines .ln { font-style: normal; text-align: right; padding-right: 6px; color: var(--au-text-tertiary); opacity: 0.72; user-select: none; }
.bvw-lines .fd { font-style: normal; text-align: center; font-size: 10px; color: var(--au-text-tertiary); opacity: 0.6; user-select: none; }
.bvw-lines code { white-space: pre-wrap; overflow-wrap: anywhere; color: var(--au-text); }
.caret {
  display: inline-block;
  width: 1.5px;
  height: 13px;
  background: var(--au-text);
  vertical-align: -2px;
  margin-right: 1px;
}

.kw { color: var(--kona-syn-kw); font-weight: 500; }
.str { color: var(--kona-syn-str); }
.num { color: var(--kona-syn-num); }
.fn { color: var(--kona-syn-fn); }

.bvw-ftree { padding: 10px 8px; display: flex; flex-direction: column; gap: 3px; font-size: 12.5px; min-width: 0; background: var(--au-surface); }
.bvw-fsearch { margin-bottom: 5px; }
.bvw-fdir { display: flex; align-items: center; gap: 5px; padding: 3.5px 4px; color: var(--au-text-secondary); }
.bvw-fdir.d1 { padding-left: 10px; }
.bvw-fdir.d2 { padding-left: 18px; }

.bvw-ffile {
  width: 100%;
  border: 0;
  background: transparent;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 5.5px 7px 5.5px 22px;
  border-radius: 7px;
  font-size: 12.5px;
  color: var(--au-text-secondary);
  text-align: left;
  cursor: pointer;
}
.bvw-ffile.d3 { padding-left: 28px; }
.bvw-ffile:hover { background: var(--au-control-hover); color: var(--au-text); }
.bvw-ffile.active { background: var(--au-selection-surface); color: var(--au-text); font-weight: 520; }
.bvw-fname { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

@media (max-width: 960px) {
  .bvw-ws { display: none; }
}

@media (max-width: 560px) {
  .bvw-mpill { display: none; }
}
</style>
