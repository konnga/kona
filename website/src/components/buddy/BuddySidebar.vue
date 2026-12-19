<script setup lang="ts">
import { BButton, BChip, BScrollArea } from '@buddy-ui/vue'
import { BarChart3, ChevronDown, Folder, GitPullRequest, Layers, Plus, Search, SquarePen } from '@lucide/vue'
import type { Locale, WorkbenchShotId } from '../../i18n/content'
import BrandSvg from './BrandSvg.vue'

const props = defineProps<{
  lang: Locale
  activeTab: WorkbenchShotId
  pendingCount: number
}>()

const emit = defineEmits<{
  selectTab: [tab: WorkbenchShotId]
  openSearch: []
}>()

const zh = props.lang === 'zh'
</script>

<template>
  <aside class="bsb" aria-label="Kona navigation">
    <div class="bsb-head">
      <div class="bsb-brand">
        <img src="/kona-icon.png" alt="" width="24" height="24" />
        <strong>Kona</strong>
      </div>
      <div class="bsb-tools">
        <BButton variant="ghost" size="sm" icon-only :aria-label="zh ? '搜索' : 'Search'" @click="emit('openSearch')">
          <Search :size="14" />
        </BButton>
        <BButton variant="ghost" size="sm" icon-only :aria-label="zh ? '新会话' : 'New session'" @click="emit('selectTab', 'orchestrate')">
          <SquarePen :size="14" />
        </BButton>
      </div>
    </div>

    <div class="bsb-primary">
      <button type="button" class="bsb-nav" :class="{ active: activeTab === 'worktrees' }" @click="emit('selectTab', 'worktrees')">
        <Layers :size="14" />
        <span>{{ zh ? '总览' : 'Overview' }}</span>
        <BChip v-if="pendingCount > 0" :label="String(pendingCount)" tone="accent" class="bsb-chip" />
      </button>

      <button type="button" class="bsb-nav" :class="{ active: activeTab === 'diff' }" @click="emit('selectTab', 'diff')">
        <GitPullRequest :size="14" />
        <span>{{ zh ? '变更' : 'Changes' }}</span>
        <span class="bsb-num tabular">2</span>
      </button>

      <button type="button" class="bsb-nav" :class="{ active: activeTab === 'usage' }" @click="emit('selectTab', 'usage')">
        <BarChart3 :size="14" />
        <span>{{ zh ? '用量' : 'Usage' }}</span>
      </button>
    </div>

    <div class="bsb-sec">
      <span class="bsb-sec-l"><ChevronDown :size="11" /> {{ zh ? '项目' : 'Projects' }}</span>
      <Plus :size="13" class="bsb-plus" />
    </div>

    <BScrollArea class="bsb-tree-scroll" :label="zh ? '项目会话树' : 'Project sessions'">
      <div class="bsb-tree">
        <div class="bsb-folder">
          <ChevronDown :size="11" class="bsb-ch" />
          <Folder :size="13" class="bsb-fic" />
          <strong>kona</strong>
          <Plus :size="12" class="bsb-fplus" />
        </div>

        <div class="bsb-group">
          <div class="bsb-ag"><ChevronDown :size="10" class="bsb-ch" /><BrandSvg brand="claude" :size="13" /><span>Claude Code</span></div>
          <button type="button" class="bsb-sess" :class="{ active: activeTab === 'orchestrate' }" @click="emit('selectTab', 'orchestrate')">
            <span class="bsb-st">{{ zh ? '排查认证刷新竞态…' : 'Fix token refresh race…' }}</span>
          </button>

          <div class="bsb-ag"><ChevronDown :size="10" class="bsb-ch" /><BrandSvg brand="codex" :size="13" /><span>Codex</span></div>
          <button type="button" class="bsb-sess" :class="{ active: activeTab === 'diff' }" @click="emit('selectTab', 'diff')">
            <span class="bsb-st">worktree/auth-race</span>
            <span class="bsb-sub">{{ zh ? '独立副本' : 'Worktree' }}</span>
          </button>

          <div class="bsb-ag"><ChevronDown :size="10" class="bsb-ch" /><BrandSvg brand="pi" :size="13" /><span>Pi</span></div>
          <button type="button" class="bsb-sess" :class="{ active: activeTab === 'usage' }" @click="emit('selectTab', 'usage')">
            <span class="bsb-st">worktree/usage-heat…</span>
            <span class="bsb-sub">{{ zh ? '独立副本' : 'Worktree' }}</span>
          </button>
        </div>
      </div>
    </BScrollArea>

    <div class="bsb-roster">
      <div class="bsb-rhead">
        <span class="bsb-sec-l"><ChevronDown :size="11" /> Agent</span>
        <span v-if="pendingCount > 0" class="bsb-rpend">{{ zh ? `待处理 ${pendingCount}` : `${pendingCount} pending` }}</span>
      </div>

      <button
        type="button"
        class="bsb-rrow"
        :class="{ pending: pendingCount > 0 }"
        @click="emit('selectTab', 'worktrees')"
      >
        <BrandSvg brand="claude" :size="12" />
        <span>kona</span>
        <span class="bsb-time">{{ zh ? '刚刚' : 'now' }}</span>
        <span class="bsb-dot" :class="pendingCount > 0 ? 'amber' : 'ring'" />
      </button>

      <div class="bsb-rrow">
        <BrandSvg brand="codex" :size="12" />
        <span>kona</span>
        <span class="bsb-time">{{ zh ? '刚刚' : 'now' }}</span>
        <span class="bsb-dot ring" />
      </div>

      <div class="bsb-rrow">
        <BrandSvg brand="pi" :size="12" />
        <span>kona</span>
        <span class="bsb-time">{{ zh ? '刚刚' : 'now' }}</span>
        <span class="bsb-dot ring" />
      </div>
    </div>
  </aside>
</template>

<style scoped>
.bsb {
  display: flex;
  flex-direction: column;
  background: var(--au-sidebar-bg, var(--au-surface-inset));
  border-right: 1px solid var(--au-line);
  padding: 12px 10px 10px;
  min-height: 0;
  user-select: none;
}

.bsb-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 4px 10px;
}

.bsb-brand {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 14.5px;
  font-weight: 760;
  letter-spacing: -0.02em;
  color: var(--au-text);
}
.bsb-brand img { border-radius: 6px; }

.bsb-tools { display: inline-flex; gap: 2px; }

.bsb-primary {
  display: grid;
  gap: 2px;
  padding-bottom: 10px;
  border-bottom: 1px solid var(--au-line);
}

.bsb-nav {
  width: 100%;
  border: 0;
  background: transparent;
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 6.5px 9px;
  border-radius: 8px;
  font-size: 12.5px;
  font-weight: 500;
  color: var(--au-text-secondary);
  text-align: left;
  cursor: pointer;
  transition: background-color 140ms ease, color 140ms ease;
}
.bsb-nav:hover { background: var(--au-control-hover); color: var(--au-text); }
.bsb-nav.active {
  background: var(--au-selection-surface);
  color: var(--au-text);
  font-weight: 620;
}

.bsb-chip {
  margin-left: auto;
  transform: scale(0.84);
  transform-origin: right center;
}
.bsb-num {
  margin-left: auto;
  font-family: var(--au-font-mono);
  font-size: 11px;
  color: var(--au-text-tertiary);
}

.bsb-sec {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 11px 6px 5px;
  font-size: 11px;
  font-weight: 600;
  color: var(--au-text-tertiary);
}
.bsb-sec-l { display: inline-flex; align-items: center; gap: 4px; }
.bsb-plus { opacity: 0.65; }

.bsb-tree-scroll {
  flex: 1;
  min-height: 0;
}
.bsb-tree { display: grid; gap: 2px; padding-right: 2px; }

.bsb-folder {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 4px 6px;
  font-size: 12.5px;
  color: var(--au-text);
}
.bsb-ch { color: var(--au-text-tertiary); }
.bsb-fic { color: var(--au-text-tertiary); }
.bsb-fplus { margin-left: auto; color: var(--au-text-tertiary); opacity: 0.6; }

.bsb-group { padding-left: 10px; display: grid; gap: 2px; }
.bsb-ag {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 5px 6px 2px;
  font-size: 11.5px;
  font-weight: 550;
  color: var(--au-text-secondary);
}

.bsb-sess {
  width: 100%;
  border: 0;
  background: transparent;
  padding: 5.5px 9px 5.5px 20px;
  border-radius: 8px;
  display: grid;
  gap: 1px;
  text-align: left;
  cursor: pointer;
  transition: background-color 140ms ease;
}
.bsb-sess:hover { background: var(--au-control-hover); }
.bsb-sess.active { background: var(--au-selection-surface); }

.bsb-st {
  font-size: 12px;
  font-weight: 500;
  color: var(--au-text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.bsb-sess.active .bsb-st { font-weight: 620; }
.bsb-sub { font-size: 10.5px; color: var(--au-text-tertiary); }

.bsb-roster {
  margin-top: auto;
  padding-top: 9px;
  border-top: 1px solid var(--au-line);
  display: grid;
  gap: 2px;
}
.bsb-rhead {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 6px 4px;
  font-size: 11px;
  font-weight: 600;
  color: var(--au-text-tertiary);
}
.bsb-rpend { color: var(--au-accent-text); font-weight: 650; font-size: 10.5px; }

.bsb-rrow {
  width: 100%;
  border: 0;
  background: transparent;
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 4.5px 7px;
  border-radius: 7px;
  font-size: 11.5px;
  color: var(--au-text-secondary);
  text-align: left;
  cursor: pointer;
}
.bsb-rrow.pending {
  background: var(--au-accent-subtle);
  color: var(--au-text);
  font-weight: 550;
}
.bsb-time { margin-left: auto; font-size: 10.5px; color: var(--au-text-tertiary); }
.bsb-dot { width: 6px; height: 6px; border-radius: 50%; flex: none; }
.bsb-dot.amber { background: var(--au-accent); }
.bsb-dot.ring { border: 1.5px solid var(--au-text-tertiary); opacity: 0.6; }

@media (max-width: 960px) {
  .bsb { display: none; }
}
</style>
