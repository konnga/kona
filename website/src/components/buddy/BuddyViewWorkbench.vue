<script setup lang="ts">
import { computed, ref } from 'vue'
import { BButton, BChip, BList, BListRow, BPopover, BScrollArea, BSearchField, BSplitView } from '@buddy-ui/vue'
import { ArrowUp, Check, ChevronDown, Copy, Folder, GitBranch, Layers, Plus, ShieldCheck, Terminal } from '@lucide/vue'
import type { Locale, WorkbenchShotId } from '../../i18n/content'
import BrandSvg from './BrandSvg.vue'

const props = defineProps<{
  lang: Locale
}>()

const emit = defineEmits<{
  selectTab: [tab: WorkbenchShotId]
}>()

const zh = props.lang === 'zh'
const split = ref(50)
const activeFile = ref<'worktree' | 'refresh' | 'test'>('worktree')
const fileQuery = ref('')
const delegateOpen = ref(false)
const delegatedMsg = ref('')
const copied = ref(false)
const draft = ref('')
const followups = ref<{ q: string; a: string }[]>([])

const FILES = [
  { id: 'refresh' as const, name: 'refresh-queue.ts', dir: 'auth', crumb: 'kona › src › auth › refresh-queue.ts' },
  { id: 'worktree' as const, name: 'worktree.ts', dir: 'service', crumb: 'kona › src › service › worktree.ts' },
  { id: 'test' as const, name: 'auth-refresh.test.ts', dir: 'tests', crumb: 'kona › tests › auth-refresh.test.ts' },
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
    a: zh
      ? '已在当前 worktree 校验上下文并补充对应断言，测试 2/2 通过。'
      : 'Verified context in the active worktree and added assertions — 2/2 tests passing.',
  })
  draft.value = ''
}
</script>

<template>
  <BSplitView
    v-model="split"
    class="bvw-split"
    :label="zh ? '对话与代码分栏' : 'Conversation and code split'"
    :primary-label="zh ? '对话流' : 'Conversation'"
    :secondary-label="zh ? '代码工作区' : 'Code workspace'"
    :min="38"
    :max="64"
    :responsive="false"
  >
    <!-- Left / Center Conversation Column -->
    <template #primary>
      <div class="bvw-col">
        <div class="bvw-head">
          <div class="bvw-title">
            <strong>{{ zh ? '排查认证刷新竞态与 Worktree 清理边界' : 'Fix token refresh race & worktree cleanup guards' }}</strong>
            <span>kona</span>
          </div>
          <div class="bvw-actions">
            <BButton variant="ghost" size="sm" icon-only :aria-label="zh ? '终端' : 'Terminal'" @click="emit('selectTab', 'terminal')">
              <Terminal :size="13" />
            </BButton>
            <BButton variant="ghost" size="sm" icon-only :aria-label="zh ? '查看变更' : 'Changes'" @click="emit('selectTab', 'diff')">
              <GitBranch :size="13" />
            </BButton>
          </div>
        </div>

        <BScrollArea class="bvw-scroll" :label="zh ? '对话内容' : 'Conversation'">
          <div class="bvw-chat">
            <BrandSvg brand="claude" :size="17" />

            <p class="bvw-p">{{ zh ? '已完成两处修复并补充边界保护：' : 'Applied both fixes and added path safety guards:' }}</p>
            <ol class="bvw-list">
              <li>
                <strong><code>RefreshQueue</code> {{ zh ? '并发合流' : 'in-flight deduplication' }}</strong>
                <span>{{ zh ? '（src/auth/refresh-queue.ts）：缓存进行中的 inflight Promise，并发请求复用同一次刷新并在 finally 中安全释放。' : ' (src/auth/refresh-queue.ts): caches the active inflight Promise so concurrent callers share one refresh.' }}</span>
              </li>
              <li>
                <strong><code>cleanupWorktree</code> {{ zh ? '路径护栏' : 'path guard' }}</strong>
                <span>{{ zh ? '（src/service/worktree.ts）：校验 entry.managedByKona 并核对 .kona/worktrees/ 前缀，改用 git worktree remove 回收。' : ' (src/service/worktree.ts): verifies entry.managedByKona and the .kona/worktrees/ prefix before removal.' }}</span>
              </li>
            </ol>

            <div class="bvw-code-card">
              <div class="bvw-code-head">
                <span>TypeScript</span>
                <BButton variant="ghost" size="sm" @click="copySnippet">
                  <Check v-if="copied" :size="12" />
                  <Copy v-else :size="12" />
                  <span>{{ copied ? (zh ? '已复制' : 'Copied') : (zh ? '复制' : 'Copy') }}</span>
                </BButton>
              </div>
              <pre><code><span class="kw">const</span> managedRoot = <span class="fn">resolve</span>(<span class="fn">join</span>(entry.repoRoot, <span class="str">'.kona'</span>, <span class="str">'worktrees'</span>))
<span class="kw">if</span> (!<span class="fn">resolve</span>(entry.dir).<span class="fn">startsWith</span>(<span class="str">`${managedRoot}/`</span>)) <span class="kw">return</span></code></pre>
            </div>

            <!-- TurnFileChangesCard -->
            <div class="bvw-changes">
              <div class="bvw-ch-head">
                <span class="bvw-pm">±</span>
                <strong>{{ zh ? '改动 2 个文件' : '2 files changed' }}</strong>
                <BButton variant="secondary" size="sm" class="bvw-ch-cta" @click="emit('selectTab', 'diff')">
                  {{ zh ? '查看变更' : 'Review diff' }}
                </BButton>
              </div>
              <button type="button" class="bvw-ch-file" @click="activeFile = 'worktree'">
                <span>src/service/<strong>worktree.ts</strong></span>
                <span class="bvw-stat"><i class="add">+5</i> <i class="del">-2</i></span>
              </button>
              <button type="button" class="bvw-ch-file" @click="activeFile = 'refresh'">
                <span>src/auth/<strong>refresh-queue.ts</strong></span>
                <span class="bvw-stat"><i class="add">+5</i> <i class="del">-1</i></span>
              </button>
            </div>

            <div class="bvw-meta tabular">
              <span>{{ zh ? '用量 15.5k tok · 18:15 · 22 秒' : '15.5k tok · 18:15 · 22s' }}</span>
              <BChip v-if="delegatedMsg" :label="delegatedMsg" tone="success" class="bvw-toast-chip" />
            </div>

            <!-- Live Follow-up Turns -->
            <template v-for="(turn, i) in followups" :key="i">
              <div class="bvw-user-bubble">{{ turn.q }}</div>
              <div class="bvw-ai-reply">
                <BrandSvg brand="claude" :size="14" />
                <span>{{ turn.a }}</span>
              </div>
            </template>
          </div>
        </BScrollArea>

        <!-- Buddy UI Composer with Real BPopover Sub-Agent Delegation -->
        <div class="bvw-comp-wrap">
          <div class="bvw-br-row">
            <span class="bvw-br"><GitBranch :size="11" /> main* <b>M2</b></span>
            <span class="bvw-ctx">{{ zh ? '上下文' : 'Context' }} <i class="bvw-ring" /> 15.5k</span>
            <span class="bvw-elapsed">{{ zh ? '已运行 22s' : 'Ran 22s' }}</span>
          </div>

          <form class="bvw-comp" @submit.prevent="sendPrompt">
            <input
              v-model="draft"
              type="text"
              class="bvw-input"
              :placeholder="zh ? '描述你的任务… (/ 命令，@ 引用，或回车体验对话)' : 'Describe your task… (/ commands, @ mention, or press Enter)'"
            />
            <div class="bvw-comp-bar">
              <div class="bvw-comp-l">
                <BButton variant="ghost" size="sm" icon-only :aria-label="zh ? '添加' : 'Add'">
                  <Plus :size="13" />
                </BButton>
                <BButton variant="ghost" size="sm" @click="emit('selectTab', 'worktrees')">
                  <ShieldCheck :size="12" />
                  <span>{{ zh ? '审批' : 'Approve' }}</span>
                </BButton>

                <BPopover
                  v-model:open="delegateOpen"
                  :title="zh ? '委派子 Agent（独立 Worktree）' : 'Delegate Sub-agent (Worktree)'"
                  side="top"
                  align="start"
                  :width="276"
                >
                  <template #trigger>
                    <BButton variant="ghost" size="sm" data-buddy-delegate-trigger>
                      <Layers :size="12" />
                      <span>{{ zh ? '@ 委派' : '@ Delegate' }}</span>
                    </BButton>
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
                  <BrandSvg brand="claude" :size="12" />
                  <span>Claude Code · sonnet-4-5</span>
                </span>
                <BButton :variant="draft.trim() ? 'primary' : 'secondary'" size="sm" icon-only type="submit" :aria-label="zh ? '发送' : 'Send'">
                  <ArrowUp :size="13" />
                </BButton>
              </div>
            </div>
          </form>
        </div>
      </div>
    </template>

    <!-- Right Workspace Column: Code Editor + BSearchField File Tree -->
    <template #secondary>
      <div class="bvw-col bvw-ws">
        <div class="bvw-ws-top">
          <span class="bvw-wtab active"><Folder :size="12" /> <span>kona</span></span>
          <BButton variant="ghost" size="sm" @click="emit('selectTab', 'diff')">
            <GitBranch :size="12" />
            <span>{{ zh ? '变更' : 'Changes' }}</span>
          </BButton>
        </div>

        <div class="bvw-ftabs">
          <span class="bvw-ftab">
            <span class="ts-tag">TS</span>
            <span>{{ currentFile.name }}</span>
          </span>
          <span class="bvw-crumb">{{ currentFile.crumb }}</span>
        </div>

        <div class="bvw-ws-body">
          <BScrollArea class="bvw-editor" :label="zh ? '代码编辑器' : 'Code editor'">
            <div v-if="activeFile === 'worktree'" class="bvw-lines">
              <div class="hl-cur"><i class="ln">1</i><code><span class="kw">import</span> &#123; join, resolve &#125; <span class="kw">from</span> <span class="str">'node:path'</span></code></div>
              <div><i class="ln">2</i><code><span class="kw">import</span> &#123; git &#125; <span class="kw">from</span> <span class="str">'./git'</span></code></div>
              <div><i class="ln">3</i><code> </code></div>
              <div><i class="ln">4</i><code><span class="kw">export interface</span> <span class="fn">WorktreeEntry</span> &#123;</code></div>
              <div><i class="ln">5</i><code>  id: <span class="kw">string</span></code></div>
              <div><i class="ln">6</i><code>  dir: <span class="kw">string</span></code></div>
              <div><i class="ln">7</i><code>  repoRoot: <span class="kw">string</span></code></div>
              <div><i class="ln">8</i><code>  managedByKona: <span class="kw">boolean</span></code></div>
              <div><i class="ln">9</i><code>&#125;</code></div>
              <div><i class="ln">10</i><code> </code></div>
              <div class="hl"><i class="ln">11</i><code><span class="kw">export async function</span> <span class="fn">cleanupWorktree</span>(entry: WorktreeEntry) &#123;</code></div>
              <div class="hl"><i class="ln">12</i><code>  <span class="kw">if</span> (!entry.managedByKona) <span class="kw">return</span></code></div>
              <div class="hl"><i class="ln">13</i><code>  <span class="kw">const</span> root = <span class="fn">resolve</span>(<span class="fn">join</span>(entry.repoRoot, <span class="str">'.kona'</span>, <span class="str">'worktrees'</span>))</code></div>
              <div class="hl"><i class="ln">14</i><code>  <span class="kw">if</span> (!<span class="fn">resolve</span>(entry.dir).<span class="fn">startsWith</span>(<span class="str">`${root}/`</span>)) <span class="kw">return</span></code></div>
              <div><i class="ln">15</i><code>  <span class="kw">await</span> <span class="fn">git</span>([<span class="str">'worktree'</span>, <span class="str">'remove'</span>, <span class="str">'--force'</span>, entry.dir])</code></div>
              <div><i class="ln">16</i><code>  <span class="kw">await</span> <span class="fn">pruneEmptyBranches</span>(entry.repoRoot)</code></div>
              <div><i class="ln">17</i><code>&#125;</code></div>
            </div>

            <div v-else-if="activeFile === 'refresh'" class="bvw-lines">
              <div class="hl-cur"><i class="ln">1</i><code><span class="kw">export class</span> <span class="fn">RefreshQueue</span> &#123;</code></div>
              <div><i class="ln">2</i><code>  <span class="kw">private</span> inflight: Promise&lt;<span class="kw">string</span>&gt; | <span class="kw">null</span> = <span class="kw">null</span></code></div>
              <div><i class="ln">3</i><code> </code></div>
              <div><i class="ln">4</i><code>  <span class="kw">async</span> <span class="fn">refresh</span>(loader: () =&gt; Promise&lt;<span class="kw">string</span>&gt;) &#123;</code></div>
              <div class="hl"><i class="ln">5</i><code>    <span class="kw">if</span> (<span class="kw">this</span>.inflight) <span class="kw">return this</span>.inflight</code></div>
              <div class="hl"><i class="ln">6</i><code>    <span class="kw">this</span>.inflight = <span class="fn">loader</span>().<span class="fn">finally</span>(() =&gt; &#123;</code></div>
              <div class="hl"><i class="ln">7</i><code>      <span class="kw">this</span>.inflight = <span class="kw">null</span></code></div>
              <div class="hl"><i class="ln">8</i><code>    &#125;)</code></div>
              <div><i class="ln">9</i><code>    <span class="kw">return this</span>.inflight</code></div>
              <div><i class="ln">10</i><code>  &#125;</code></div>
              <div><i class="ln">11</i><code>&#125;</code></div>
            </div>

            <div v-else class="bvw-lines">
              <div class="hl-cur"><i class="ln">1</i><code><span class="kw">import</span> assert <span class="kw">from</span> <span class="str">'node:assert/strict'</span></code></div>
              <div><i class="ln">2</i><code><span class="kw">import</span> &#123; describe, it &#125; <span class="kw">from</span> <span class="str">'node:test'</span></code></div>
              <div><i class="ln">3</i><code><span class="kw">import</span> &#123; RefreshQueue &#125; <span class="kw">from</span> <span class="str">'../src/auth/refresh-queue'</span></code></div>
              <div><i class="ln">4</i><code> </code></div>
              <div><i class="ln">5</i><code><span class="fn">describe</span>(<span class="str">'RefreshQueue'</span>, () =&gt; &#123;</code></div>
              <div><i class="ln">6</i><code>  <span class="fn">it</span>(<span class="str">'deduplicates concurrent refreshes'</span>, <span class="kw">async</span> () =&gt; &#123;</code></div>
              <div><i class="ln">7</i><code>    <span class="kw">const</span> queue = <span class="kw">new</span> <span class="fn">RefreshQueue</span>()</code></div>
              <div><i class="ln">8</i><code>    <span class="kw">let</span> calls = <span class="num">0</span></code></div>
              <div class="hl"><i class="ln">9</i><code>    <span class="kw">const</span> [a, b] = <span class="kw">await</span> Promise.<span class="fn">all</span>([</code></div>
              <div class="hl"><i class="ln">10</i><code>      queue.<span class="fn">refresh</span>(<span class="kw">async</span> () =&gt; <span class="str">`tok_${++calls}`</span>),</code></div>
              <div class="hl"><i class="ln">11</i><code>      queue.<span class="fn">refresh</span>(<span class="kw">async</span> () =&gt; <span class="str">`tok_${++calls}`</span>),</code></div>
              <div><i class="ln">12</i><code>    ])</code></div>
              <div><i class="ln">13</i><code>    assert.<span class="fn">equal</span>(a, b)</code></div>
              <div><i class="ln">14</i><code>    assert.<span class="fn">equal</span>(calls, <span class="num">1</span>)</code></div>
              <div><i class="ln">15</i><code>  &#125;)</code></div>
              <div><i class="ln">16</i><code>&#125;)</code></div>
            </div>
          </BScrollArea>

          <div class="bvw-ftree">
            <BSearchField
              v-model="fileQuery"
              :label="zh ? '搜索文件' : 'Search files'"
              hidden-label
              :placeholder="zh ? '筛选文件…' : 'Filter…'"
              class="bvw-fsearch"
            />
            <div class="bvw-fdir"><ChevronDown :size="10" /> kona</div>
            <div class="bvw-fdir d1"><ChevronDown :size="10" /><Folder :size="11" class="fi-g" /> src</div>
            <button
              v-for="f in filteredFiles"
              :key="f.id"
              type="button"
              class="bvw-ffile"
              :class="{ active: activeFile === f.id }"
              @click="activeFile = f.id"
            >
              <span class="ts-tag">TS</span>
              <span class="bvw-fname">{{ f.name }}</span>
            </button>
          </div>
        </div>
      </div>
    </template>
  </BSplitView>
</template>

<style scoped>
.bvw-split {
  flex: 1;
  min-height: 0;
  background: var(--au-bg);
}

.bvw-col {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  background: var(--au-bg);
}

.bvw-head,
.bvw-ws-top {
  flex: none;
  height: 44px;
  padding: 0 14px;
  border-bottom: 1px solid var(--au-line);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.bvw-ws-top { justify-content: flex-start; gap: 6px; padding-inline: 12px; }

.bvw-title { display: grid; gap: 1px; min-width: 0; }
.bvw-title strong { font-size: 13px; font-weight: 650; color: var(--au-text); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.bvw-title span { font-size: 11px; color: var(--au-text-tertiary); }
.bvw-actions { display: inline-flex; gap: 2px; }

.bvw-scroll { flex: 1; min-height: 0; }
.bvw-chat { padding: 14px 18px 10px; display: flex; flex-direction: column; gap: 10px; }

.bvw-p { margin: 0; font-size: 12.5px; color: var(--au-text); }
.bvw-list {
  margin: 0;
  padding-left: 18px;
  display: grid;
  gap: 6px;
  font-size: 12px;
  line-height: 1.56;
  color: var(--au-text-secondary);
}
.bvw-list strong { color: var(--au-text); font-weight: 620; }
.bvw-list code { font-size: 11px; padding: 1px 5px; border-radius: 4px; background: var(--au-surface-muted); color: var(--au-text); }

.bvw-code-card {
  border-radius: 10px;
  border: 1px solid var(--au-line);
  background: var(--au-surface);
  overflow: hidden;
}
.bvw-code-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 2px 6px 2px 11px;
  background: var(--au-surface-muted);
  border-bottom: 1px solid var(--au-line);
  font-size: 10.5px;
  color: var(--au-text-tertiary);
}
.bvw-code-card pre {
  margin: 0;
  padding: 9px 11px;
  font-family: var(--au-font-mono);
  font-size: 10.5px;
  line-height: 1.62;
  overflow-x: auto;
}

.bvw-changes {
  border-radius: 11px;
  border: 1px solid var(--au-line);
  background: var(--au-surface);
  overflow: hidden;
}
.bvw-ch-head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 10px;
  border-bottom: 1px solid var(--au-line);
  font-size: 12px;
}
.bvw-pm {
  width: 20px;
  height: 20px;
  border-radius: 5px;
  background: var(--au-surface-muted);
  display: inline-grid;
  place-items: center;
  font-family: var(--au-font-mono);
  font-size: 11px;
}
.bvw-ch-cta { margin-left: auto; }
.bvw-ch-file {
  width: 100%;
  border: 0;
  background: transparent;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6px 11px;
  font-size: 11.5px;
  color: var(--au-text-secondary);
  text-align: left;
  cursor: pointer;
}
.bvw-ch-file:hover { background: var(--au-control-hover); }
.bvw-ch-file strong { color: var(--au-text); font-weight: 600; }
.bvw-stat { font-family: var(--au-font-mono); font-size: 10.5px; }
.bvw-stat i { font-style: normal; }
.bvw-stat .add { color: #15803d; }
.bvw-stat .del { color: #c23b2b; }

.bvw-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 10.5px;
  color: var(--au-text-tertiary);
}
.bvw-toast-chip { transform: scale(0.86); transform-origin: right center; }

.bvw-user-bubble {
  align-self: flex-end;
  padding: 6px 11px;
  border-radius: 12px;
  background: var(--au-selection-surface);
  color: var(--au-text);
  font-size: 12px;
}
.bvw-ai-reply {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 8px 10px;
  border-radius: 10px;
  background: var(--au-surface);
  border: 1px solid var(--au-line);
  font-size: 12px;
  color: var(--au-text-secondary);
}

/* Composer */
.bvw-comp-wrap {
  flex: none;
  padding: 6px 16px 13px;
  display: grid;
  gap: 5px;
}
.bvw-br-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding-inline: 4px;
  font-size: 11px;
  color: var(--au-text-tertiary);
}
.bvw-br { display: inline-flex; align-items: center; gap: 4px; color: var(--au-accent-text); font-weight: 600; font-family: var(--au-font-mono); }
.bvw-ctx { display: inline-flex; align-items: center; gap: 5px; }
.bvw-ring { width: 10px; height: 10px; border-radius: 50%; border: 1.5px solid var(--au-control-border); display: inline-block; }
.bvw-elapsed { margin-left: auto; }

.bvw-comp {
  padding: 10px 12px 8px;
  border-radius: 15px;
  background: var(--au-surface);
  border: 1px solid var(--au-control-border);
  box-shadow: var(--au-shadow-card);
  display: grid;
  gap: 8px;
}
.bvw-input {
  width: 100%;
  border: 0;
  outline: 0;
  background: transparent;
  font: inherit;
  font-size: 12.5px;
  color: var(--au-text);
}
.bvw-input::placeholder { color: var(--au-text-tertiary); }

.bvw-comp-bar { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
.bvw-pop-row { display: inline-flex; align-items: center; gap: 8px; white-space: nowrap; }
.bvw-comp-l, .bvw-comp-r { display: inline-flex; align-items: center; gap: 2px; }
.bvw-mpill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 4px 9px;
  border-radius: 99px;
  background: var(--au-surface-muted);
  font-size: 10.5px;
  font-weight: 600;
  color: var(--au-text);
  margin-right: 4px;
  white-space: nowrap;
  flex-shrink: 0;
}

/* Right Workspace */
.bvw-wtab {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 28px;
  padding: 0 10px;
  border-radius: 7px;
  background: var(--au-surface-muted);
  border: 1px solid var(--au-line);
  font-size: 11.5px;
  font-weight: 600;
  color: var(--au-text);
}

.bvw-ftabs {
  flex: none;
  height: 34px;
  padding: 0 12px;
  border-bottom: 1px solid var(--au-line);
  display: flex;
  align-items: center;
  gap: 10px;
}
.bvw-ftab {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 24px;
  padding: 0 8px;
  border-radius: 6px;
  background: var(--au-surface-muted);
  font-size: 11.5px;
  font-weight: 600;
  color: var(--au-text);
  white-space: nowrap;
}
.bvw-crumb { font-size: 11px; color: var(--au-text-tertiary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

.bvw-ws-body {
  flex: 1;
  display: grid;
  grid-template-columns: minmax(0, 1fr) 150px;
  min-height: 0;
}
.bvw-editor { border-right: 1px solid var(--au-line); min-height: 0; }
.bvw-lines {
  padding: 8px 0;
  font-family: var(--au-font-mono);
  font-size: 11px;
  line-height: 1.66;
}
.bvw-lines > div {
  display: grid;
  grid-template-columns: 30px minmax(0, 1fr);
  padding: 0 10px 0 4px;
}
.bvw-lines > div.hl-cur { background: var(--au-control-hover); }
.bvw-lines > div.hl { background: var(--au-accent-subtle); }
.bvw-lines .ln { font-style: normal; text-align: right; padding-right: 10px; color: var(--au-text-tertiary); opacity: 0.7; user-select: none; }
.bvw-lines code { white-space: pre-wrap; word-break: break-word; color: var(--au-text); }

.kw { color: var(--kona-syn-kw); font-weight: 500; }
.str { color: var(--kona-syn-str); }
.num { color: var(--kona-syn-num); }
.fn { color: var(--kona-syn-fn); }

.bvw-ftree {
  padding: 8px;
  display: flex;
  flex-direction: column;
  gap: 3px;
  font-size: 11px;
  min-width: 0;
}
.bvw-fsearch { margin-bottom: 4px; }
.bvw-fdir { display: flex; align-items: center; gap: 4px; padding: 2px 4px; color: var(--au-text-secondary); }
.bvw-fdir.d1 { padding-left: 10px; }
.fi-g { color: #16a34a; }

.bvw-ffile {
  width: 100%;
  border: 0;
  background: transparent;
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 5px 6px 5px 16px;
  border-radius: 6px;
  font-size: 11px;
  color: var(--au-text-secondary);
  text-align: left;
  cursor: pointer;
}
.bvw-ffile:hover { background: var(--au-control-hover); color: var(--au-text); }
.bvw-ffile.active { background: var(--au-selection-surface); color: var(--au-text); font-weight: 600; }
.bvw-fname { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

.ts-tag {
  flex: none;
  padding: 0 3.5px;
  border-radius: 3px;
  background: #2563eb;
  color: #fff;
  font-family: var(--au-font-mono);
  font-size: 8.5px;
  font-weight: 700;
  line-height: 14px;
}

@media (max-width: 960px) {
  .bvw-ws { display: none; }
}
</style>
