<script setup lang="ts">
import { computed, ref } from 'vue'
import { BButton, BChip, BScrollArea, BSearchField, BTextField } from '@buddy-ui/vue'
import { ChevronDown, Folder, GitBranch } from '@lucide/vue'
import type { Locale } from '../../i18n/content'
import BrandSvg from './BrandSvg.vue'

const props = defineProps<{
  lang: Locale
}>()

const zh = props.lang === 'zh'
const activeFile = ref<'refresh' | 'worktree'>('refresh')
const filter = ref('')
const comment = ref(
  zh
    ? '同时在 finally 中清理超时锁，并在错误分支透传原始异常，避免调用方丢失上下文。'
    : 'Also clear the timeout lock inside finally and rethrow the original error so callers keep context.',
)
const revising = ref(false)
const revised = ref(false)
const stagedIds = ref<Record<string, boolean>>({
  r1: true,
  r2: true,
  r3: true,
  r4: true,
  r5: false,
  rRev: true,
  w1: true,
  w2: true,
  w3: true,
  w4: false,
})

const stagedCount = computed(() => {
  const keys = activeFile.value === 'refresh'
    ? (revised.value ? ['r1', 'rRev', 'r2', 'r3', 'r4', 'r5'] : ['r1', 'r2', 'r3', 'r4', 'r5'])
    : ['w1', 'w2', 'w3', 'w4']
  return keys.filter((k) => stagedIds.value[k]).length
})

const FILES = [
  { id: 'refresh' as const, name: 'refresh-queue.ts', dir: 'auth' },
  { id: 'worktree' as const, name: 'worktree.ts', dir: 'service' },
]

const filteredFiles = computed(() => {
  const q = filter.value.trim().toLowerCase()
  return q ? FILES.filter((f) => f.name.toLowerCase().includes(q)) : FILES
})

function toggleStage(id: string) {
  stagedIds.value[id] = !stagedIds.value[id]
}

function sendComment() {
  if (revising.value) return
  activeFile.value = 'refresh'
  if (!revised.value) {
    revising.value = true
    setTimeout(() => {
      revising.value = false
      revised.value = true
    }, 450)
  } else {
    revised.value = false
  }
}
</script>

<template>
  <div class="bvd">
    <div class="bvd-top">
      <div class="bvd-top-l">
        <span class="bvd-pill"><GitBranch :size="12" /> <strong>{{ zh ? '会话变更' : 'Session changes' }}</strong></span>
        <span class="bvd-delta tabular"><i class="add">+{{ revised ? 11 : 10 }}</i> <i class="del">-3</i></span>
        <BChip label="M2" tone="accent" class="bvd-sm-chip" />
        <BChip
          :label="zh ? `已暂存 ${stagedCount} 行` : `Staged ${stagedCount} lines`"
          tone="success"
          class="bvd-sm-chip"
        />
      </div>

      <BButton variant="primary" size="sm" :loading="revising" data-buddy-send-review @click="sendComment">
        <BrandSvg v-if="!revising" brand="claude" :size="13" />
        <span>
          {{
            revising
              ? (zh ? 'Claude Code 修订中…' : 'Revising…')
              : revised
                ? (zh ? '撤销修订' : 'Undo revision')
                : (zh ? '发送批注给 Claude Code' : 'Send comment to Claude Code')
          }}
        </span>
      </BButton>
    </div>

    <div class="bvd-body">
      <BScrollArea class="bvd-diff-scroll" :label="zh ? '代码变更审阅' : 'Code diff review'">
        <div class="bvd-wrap">
          <div v-if="activeFile === 'refresh'" class="bvd-card">
            <div class="bvd-chead">
              <span class="ts-tag">TS</span>
              <strong>refresh-queue.ts</strong>
              <span class="bvd-path">src/auth</span>
              <span class="bvd-delta tabular"><i class="add">+{{ revised ? 6 : 5 }}</i> <i class="del">-1</i></span>
            </div>

            <div class="bvd-fold">↕ {{ zh ? '1 行未改动' : '1 unchanged line' }} <code>export class RefreshQueue &#123;</code></div>

            <div class="bvd-code">
              <div class="dl ctx"><i class="ln">2</i><i class="mk" /><code>  private inflight: Promise&lt;string&gt; | null = null</code></div>
              <div class="dl ctx"><i class="ln">4</i><i class="mk" /><code>  async refresh(loader: () =&gt; Promise&lt;string&gt;): Promise&lt;string&gt; &#123;</code></div>

              <div class="bvd-cbox">
                <div class="bvd-cb-head">
                  <strong>{{ zh ? '当前文件第 5 行 · 行内批注' : 'Line 5 · Inline comment' }}</strong>
                  <BChip v-if="revised" :label="zh ? '✓ Claude Code 已按批注修订' : '✓ Revised by Claude Code'" tone="success" class="bvd-sm-chip" />
                </div>
                <BTextField
                  v-model="comment"
                  :label="zh ? '行内批注内容' : 'Review comment'"
                  hidden-label
                />
              </div>

              <div class="dl del"><i class="ln">5</i><i class="mk">-</i><code>    return loader()</code></div>
              <button type="button" class="dl add stageable" :data-staged="stagedIds.r1" @click="toggleStage('r1')"><i class="ln">5</i><i class="mk">+</i><code>    if (this.inflight) return this.inflight</code></button>
              <button v-if="revised" type="button" class="dl add stageable revised" :data-staged="stagedIds.rRev" @click="toggleStage('rRev')"><i class="ln">6</i><i class="mk">+</i><code>    const task = loader().catch((err) =&gt; &#123; this.inflight = null; throw err &#125;)</code></button>
              <button type="button" class="dl add stageable" :data-staged="stagedIds.r2" @click="toggleStage('r2')"><i class="ln">6</i><i class="mk">+</i><code>    this.inflight = loader().finally(() =&gt; &#123;</code></button>
              <button type="button" class="dl add stageable" :data-staged="stagedIds.r3" @click="toggleStage('r3')"><i class="ln">7</i><i class="mk">+</i><code>      this.inflight = null</code></button>
              <button type="button" class="dl add stageable" :data-staged="stagedIds.r4" @click="toggleStage('r4')"><i class="ln">8</i><i class="mk">+</i><code>    &#125;)</code></button>
              <button type="button" class="dl add stageable" :data-staged="stagedIds.r5" @click="toggleStage('r5')"><i class="ln">9</i><i class="mk">+</i><code>    return this.inflight</code></button>
              <div class="dl ctx"><i class="ln">10</i><i class="mk" /><code>  &#125;</code></div>
              <div class="dl ctx"><i class="ln">11</i><i class="mk" /><code>&#125;</code></div>
            </div>
          </div>

          <div v-else class="bvd-card">
            <div class="bvd-chead">
              <span class="ts-tag">TS</span>
              <strong>worktree.ts</strong>
              <span class="bvd-path">src/service</span>
              <span class="bvd-delta tabular"><i class="add">+5</i> <i class="del">-2</i></span>
            </div>

            <div class="bvd-fold">↕ {{ zh ? '10 行未改动' : '10 unchanged lines' }} <code>export async function cleanupWorktree(entry) &#123;</code></div>

            <div class="bvd-code">
              <div class="dl del"><i class="ln">12</i><i class="mk">-</i><code>  await rm(entry.dir, &#123; recursive: true, force: true &#125;)</code></div>
              <button type="button" class="dl add stageable" :data-staged="stagedIds.w1" @click="toggleStage('w1')"><i class="ln">12</i><i class="mk">+</i><code>  if (!entry.managedByKona) return</code></button>
              <button type="button" class="dl add stageable" :data-staged="stagedIds.w2" @click="toggleStage('w2')"><i class="ln">13</i><i class="mk">+</i><code>  const managedRoot = resolve(join(entry.repoRoot, '.kona', 'worktrees'))</code></button>
              <button type="button" class="dl add stageable" :data-staged="stagedIds.w3" @click="toggleStage('w3')"><i class="ln">14</i><i class="mk">+</i><code>  if (!resolve(entry.dir).startsWith(`${managedRoot}/`)) return</code></button>
              <button type="button" class="dl add stageable" :data-staged="stagedIds.w4" @click="toggleStage('w4')"><i class="ln">15</i><i class="mk">+</i><code>  await git(['worktree', 'remove', '--force', entry.dir])</code></button>
              <div class="dl ctx"><i class="ln">16</i><i class="mk" /><code>  await pruneEmptyBranches(entry.repoRoot)</code></div>
            </div>
          </div>
        </div>
      </BScrollArea>

      <aside class="bvd-tree">
        <BSearchField
          v-model="filter"
          :label="zh ? '筛选变更文件' : 'Filter changed files'"
          hidden-label
          :placeholder="zh ? '筛选…' : 'Filter…'"
        />
        <div class="bvd-dir"><ChevronDown :size="10" /><Folder :size="11" class="fi-g" /> src</div>
        <button
          v-for="f in filteredFiles"
          :key="f.id"
          type="button"
          class="bvd-fbtn"
          :class="{ active: activeFile === f.id }"
          @click="activeFile = f.id"
        >
          <span class="ts-tag">TS</span>
          <span>{{ f.name }}</span>
          <i class="m-badge">M</i>
        </button>

        <div class="bvd-foot">
          <BButton variant="secondary" size="sm" class="bvd-full-btn" @click="sendComment">
            <GitBranch :size="12" />
            <span>{{ zh ? '加入反馈草稿' : 'Add to feedback' }}</span>
          </BButton>
        </div>
      </aside>
    </div>
  </div>
</template>

<style scoped>
.bvd {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  background: var(--au-bg);
}

.bvd-top {
  flex: none;
  min-height: 44px;
  padding: 6px 16px;
  border-bottom: 1px solid var(--au-line);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}
.bvd-top-l { display: inline-flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.bvd-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 10px;
  border-radius: 8px;
  background: var(--au-surface);
  border: 1px solid var(--au-line);
  font-size: 12px;
  color: var(--au-text);
}
.bvd-delta { font-family: var(--au-font-mono); font-size: 11.5px; font-weight: 600; display: inline-flex; gap: 5px; }
.bvd-delta i { font-style: normal; }
.bvd-delta .add { color: #15803d; }
.bvd-delta .del { color: #c23b2b; }
.bvd-sm-chip { transform: scale(0.88); transform-origin: left center; }

.bvd-body {
  flex: 1;
  display: grid;
  grid-template-columns: minmax(0, 1fr) 196px;
  min-height: 0;
}
.bvd-diff-scroll { min-height: 0; }
.bvd-wrap { padding: 14px 16px; }

.bvd-card {
  border-radius: 12px;
  border: 1px solid var(--au-line);
  background: var(--au-surface);
  overflow: hidden;
  box-shadow: var(--au-shadow-card);
}
.bvd-chead {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 9px 13px;
  border-bottom: 1px solid var(--au-line);
  font-size: 12px;
}
.bvd-path { color: var(--au-text-tertiary); font-size: 11.5px; }
.bvd-chead .bvd-delta { margin-left: auto; }

.bvd-fold {
  padding: 5px 13px;
  background: var(--au-surface-muted);
  border-bottom: 1px solid var(--au-line);
  font-size: 11px;
  color: var(--au-text-tertiary);
  display: flex;
  gap: 8px;
}

.bvd-code { padding: 4px 0 8px; font-family: var(--au-font-mono); font-size: 11.5px; line-height: 1.72; }
.dl {
  width: 100%;
  border: 0;
  background: transparent;
  display: grid;
  grid-template-columns: 36px 20px minmax(0, 1fr);
  padding: 1px 12px 1px 0;
  font: inherit;
  text-align: left;
  color: var(--au-text);
}
.dl code { white-space: pre-wrap; word-break: break-word; }
.dl .ln { font-style: normal; text-align: right; padding-right: 10px; color: var(--au-text-tertiary); opacity: 0.7; user-select: none; }
.dl .mk { font-style: normal; text-align: center; font-weight: 700; }
.dl.del { background: rgba(194, 59, 43, 0.11); color: #c23b2b; box-shadow: inset 3px 0 0 #c23b2b; }
.dl.add { background: rgba(21, 128, 61, 0.11); color: #15803d; }
.dl.stageable { cursor: pointer; }
.dl.stageable[data-staged='true'] { box-shadow: inset 3px 0 0 #15803d; }
.dl.stageable[data-staged='false'] { opacity: 0.56; }
.dl.revised { background: var(--au-accent-subtle); box-shadow: inset 3px 0 0 var(--au-accent); }

.bvd-cbox {
  margin: 9px 14px;
  padding: 10px 12px;
  border-radius: 10px;
  border: 1.5px solid var(--au-accent-border);
  background: var(--au-surface-raised);
  display: grid;
  gap: 7px;
  font-family: var(--au-font);
}
.bvd-cb-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 11.5px; color: var(--au-text); }

.bvd-tree {
  border-left: 1px solid var(--au-line);
  padding: 10px 9px;
  display: flex;
  flex-direction: column;
  gap: 5px;
  font-size: 11.5px;
}
.bvd-dir { display: flex; align-items: center; gap: 5px; padding: 3px 4px; color: var(--au-text-secondary); }
.fi-g { color: #16a34a; }
.bvd-fbtn {
  width: 100%;
  border: 0;
  background: transparent;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 5.5px 7px 5.5px 14px;
  border-radius: 7px;
  font-size: 11.5px;
  color: var(--au-text-secondary);
  text-align: left;
  cursor: pointer;
}
.bvd-fbtn span:nth-child(2) { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.bvd-fbtn:hover { background: var(--au-control-hover); color: var(--au-text); }
.bvd-fbtn.active { background: var(--au-selection-surface); color: var(--au-text); font-weight: 600; }
.m-badge { margin-left: auto; font-style: normal; font-family: var(--au-font-mono); font-size: 10.5px; font-weight: 700; color: var(--au-accent-text); }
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

.bvd-foot { margin-top: auto; padding-top: 8px; border-top: 1px solid var(--au-line); }
.bvd-full-btn { width: 100%; justify-content: center; }

@media (max-width: 820px) {
  .bvd-body { grid-template-columns: minmax(0, 1fr); }
  .bvd-tree { display: none; }
}
</style>
