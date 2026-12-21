<script setup lang="ts">
import { ref, watch } from 'vue'
import { BButton, BScrollArea } from '@buddy-ui/vue'
import {
  ArrowUp,
  ChevronDown,
  Clock3,
  Coins,
  Columns2,
  Copy,
  Database,
  Ellipsis,
  FileDiff,
  GitBranch,
  Globe,
  Maximize2,
  Palette,
  PanelRight,
  Plus,
  Quote,
  Search,
  Shield,
  Terminal,
  Users,
  X,
} from '@lucide/vue'
import type { Locale, WorkbenchShotId } from '../../i18n/content'
import BrandSvg from './BrandSvg.vue'

const props = defineProps<{
  lang: Locale
  demoStep?: number
}>()

defineEmits<{
  selectTab: [tab: WorkbenchShotId]
}>()

interface TermLine {
  cls: 'cmd' | 'ok' | 'err' | 'dim' | 'sp'
  text: string
}

const lines = ref<TermLine[]>([])

watch(
  () => props.demoStep ?? 0,
  (step) => {
    const base: TermLine[] = [
      { cls: 'cmd', text: 'git status -sb' },
      { cls: 'ok', text: '## main' },
      { cls: 'err', text: ' M src/auth/refresh-queue.ts' },
      { cls: 'err', text: ' M src/service/worktree.ts' },
    ]
    if (step >= 1) {
      base.push(
        { cls: 'sp', text: '' },
        { cls: 'cmd', text: 'pnpm test tests/auth-refresh.test.ts' },
        { cls: 'ok', text: '  RefreshQueue > deduplicates concurrent token refreshes (14ms)' },
        { cls: 'ok', text: '  worktree > guards .kona/worktrees prefix (8ms)' },
        { cls: 'dim', text: '2 passing  main untouched' },
      )
    }
    if (step >= 2) {
      base.push(
        { cls: 'sp', text: '' },
        { cls: 'cmd', text: 'kona status' },
        { cls: 'ok', text: '● daemon pid 48219 · active (survives window close)' },
        { cls: 'dim', text: '● 3 isolated worktrees · 1 PTY attached' },
      )
    }
    lines.value = base
  },
  { immediate: true },
)
</script>

<template>
  <div class="bvt">
    <!-- Upper Conversation Area (centered column matching terminal-light.webp 1:1) -->
    <div class="bvt-upper">
      <div class="bvt-head">
        <div class="bvt-title">
          <strong>Fix token refresh race &amp; worktree cleanup guards</strong>
          <span>kona</span>
        </div>
        <div class="bvt-actions">
          <BButton variant="ghost" size="sm" icon-only aria-label="More"><Ellipsis :size="15" /></BButton>
          <BButton variant="ghost" size="sm" icon-only aria-label="Preview"><Globe :size="15" /></BButton>
          <BButton variant="ghost" size="sm" icon-only aria-label="Workspace"><PanelRight :size="15" /></BButton>
        </div>
      </div>

      <div class="bvt-conv">
        <div class="bvt-fade-code">
          <code><span class="kw">const</span> managedRoot = <span class="fn">resolve</span>(<span class="fn">join</span>(entry.repoRoot, <span class="str">'.kona'</span>, <span class="str">'worktrees'</span>))</code>
          <code><span class="kw">if</span> (!<span class="fn">resolve</span>(entry.dir).<span class="fn">startsWith</span>(<span class="str">`${managedRoot}/`</span>)) <span class="kw">return</span></code>
        </div>

        <div class="bvt-card">
          <div class="bvt-crow">
            <FileDiff :size="15" class="bvt-ch-ic" />
            <strong>2 files changed</strong>
            <span class="bvt-cbtn">Review diff</span>
          </div>
          <div class="bvt-cfile">src/service/<strong>worktree.ts</strong></div>
          <div class="bvt-cfile">src/auth/<strong>refresh-queue.ts</strong></div>
        </div>

        <div class="bvt-mtools">
          <Copy :size="14" />
          <Quote :size="14" />
        </div>

        <div class="bvt-meta tabular">
          <Database :size="12" />
          <span>Usage 15.5k tok · 18:15 · 22s</span>
        </div>

        <div class="bvt-comp-wrap">
          <div class="bvt-br-row">
            <span class="bvt-git-group">
              <span class="bvt-br-trigger">
                <GitBranch :size="13" />
                <span class="bvt-br-name">main*</span>
                <ChevronDown :size="12" class="bvt-br-ch" />
              </span>
              <span class="bvt-br-mod tabular">M2</span>
            </span>
            <span class="bvt-usage">
              <span class="bvt-metric">
                <span>Context</span>
                <svg class="bvt-ring" viewBox="0 0 16 16" aria-hidden="true">
                  <circle class="bvt-ring-track" cx="8" cy="8" r="6" />
                  <circle class="bvt-ring-fill" cx="8" cy="8" r="6" pathLength="100" stroke-dasharray="18 100" transform="rotate(-90 8 8)" />
                </svg>
                <span class="tabular">18%</span>
              </span>
              <span class="bvt-metric">
                <Coins :size="13" />
                <span class="tabular">15.5k tok</span>
              </span>
            </span>
            <span class="bvt-elapsed tabular"><Clock3 :size="13" /> Ran 22s</span>
          </div>
          <div class="bvt-mcomp">
            <span class="bvt-ph">Describe your task… (/ commands, @ mention)</span>
            <div class="bvt-mcomp-bar">
              <div class="bvt-ml">
                <span class="bvt-tbtn ic"><Plus :size="15" /></span>
                <span class="bvt-tbtn"><Shield :size="14" /><span>Approval</span><ChevronDown :size="12" class="bvt-tbtn-ch" /></span>
                <span class="bvt-tbtn ic"><Users :size="14" /></span>
              </div>
              <div class="bvt-mr">
                <span class="bvt-mpill"><BrandSvg brand="claude" :size="14" /><span class="bvt-mpill-label">Claude Code · claude-sonnet-4-5</span></span>
                <span class="bvt-send"><ArrowUp :size="14" /></span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- Docked Real PTY Terminal Drawer (exact match to terminal-light.webp) -->
    <div class="bvt-drawer">
      <div class="bvt-tabbar">
        <div class="bvt-tabs-l">
          <span class="bvt-tab">
            <Terminal :size="12" />
            <strong>kona</strong>
            <X :size="11" class="bvt-tx" />
          </span>
          <Plus :size="14" class="bvt-plus" />
        </div>

        <div class="bvt-tabs-r">
          <code class="bvt-cwd">~/Documents/code/ai/kona</code>
          <div class="bvt-ticons">
            <Columns2 :size="13" />
            <Search :size="13" />
            <Palette :size="13" />
            <Maximize2 :size="12" />
            <ChevronDown :size="13" />
          </div>
        </div>
      </div>

      <BScrollArea class="bvt-scroll" label="Terminal output">
        <div class="bvt-screen">
          <div v-for="(l, idx) in lines" :key="idx" :class="l.cls">
            <template v-if="l.cls === 'cmd'"><span class="pr">$</span> {{ l.text }}</template>
            <template v-else-if="l.cls !== 'sp'">{{ l.text }}</template>
          </div>
          <div class="bvt-live-prompt">
            <span class="p-dir">kona</span>
            <span class="p-br">main</span>
            <span class="p-arr">›</span>
            <span class="p-cursor" />
          </div>
        </div>
      </BScrollArea>
    </div>
  </div>
</template>

<style scoped>
.bvt {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  background: var(--au-surface);
}

.bvt-upper {
  flex: none;
  display: flex;
  flex-direction: column;
  border-bottom: 1px solid var(--au-line);
}

.bvt-head {
  min-height: 54px;
  padding: 12px 18px 8px 22px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.bvt-title { display: grid; gap: 2px; min-width: 0; }
.bvt-title strong { font-size: 14px; font-weight: 560; color: var(--au-text); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; letter-spacing: -0.01em; }
.bvt-title span { font-size: 12px; color: var(--au-text-tertiary); }
.bvt-actions { display: inline-flex; gap: 2px; color: var(--au-text-secondary); }

.bvt-conv {
  padding: 4px 24px 18px;
  display: grid;
  gap: 11px;
  max-width: 680px;
  width: 100%;
  margin: 0 auto;
}

.bvt-fade-code {
  padding: 10px 14px;
  border-radius: 10px;
  border: 1px solid var(--au-line);
  background: var(--au-surface-raised);
  font-family: var(--au-font-mono);
  font-size: 11.5px;
  line-height: 1.65;
  display: grid;
  mask-image: linear-gradient(to bottom, transparent 0%, #000 62%);
  -webkit-mask-image: linear-gradient(to bottom, transparent 0%, #000 62%);
}

.bvt-card {
  border-radius: 12px;
  border: 1px solid var(--au-line);
  background: var(--au-surface-raised);
  overflow: hidden;
}
.bvt-crow { display: flex; align-items: center; gap: 8px; padding: 10px 14px; border-bottom: 1px solid var(--au-line); font-size: 13.5px; color: var(--au-text); }
.bvt-ch-ic { color: var(--au-text-secondary); }
.bvt-cbtn {
  margin-left: auto; height: 28px; padding: 0 11px; border-radius: 8px;
  border: 1px solid var(--au-control-border); background: var(--au-surface);
  font-size: 12.5px; font-weight: 500; display: inline-flex; align-items: center;
}
.bvt-cfile { padding: 8px 14px; font-size: 13px; color: var(--au-text-secondary); }
.bvt-cfile strong { color: var(--au-text); font-weight: 550; }

.bvt-mtools { display: flex; gap: 10px; color: var(--au-text-tertiary); padding-left: 2px; }
.bvt-meta { display: flex; align-items: center; gap: 6px; font-size: 12px; color: var(--au-text-tertiary); }

.bvt-comp-wrap { display: grid; gap: 6px; margin-top: 2px; min-width: 0; }
.bvt-br-row { display: flex; align-items: center; gap: 10px; font-size: 12px; color: var(--au-text-secondary); padding-inline: 2px; min-width: 0; }
.bvt-git-group { display: inline-flex; align-items: center; gap: 6px; min-width: 0; flex: none; }
.bvt-br-trigger { display: inline-flex; align-items: center; gap: 4px; white-space: nowrap; }
.bvt-br-name { color: var(--au-accent); font-weight: 600; }
.bvt-br-ch { opacity: 0.65; margin-left: -1px; flex: none; }
.bvt-br-mod { color: var(--au-warning, #d97706); white-space: nowrap; }
.bvt-usage { display: inline-flex; align-items: center; gap: 12px; min-width: 0; }
.bvt-metric { display: inline-flex; align-items: center; gap: 5px; white-space: nowrap; }
.bvt-ring { width: 14px; height: 14px; flex: none; fill: none; stroke: currentColor; stroke-width: 2; }
.bvt-ring-track { opacity: 0.25; }
.bvt-ring-fill { stroke-linecap: round; }
.bvt-elapsed { margin-left: auto; display: inline-flex; align-items: center; gap: 5px; white-space: nowrap; flex: none; }

.bvt-mcomp {
  padding: 13px 14px 10px;
  border-radius: 16px;
  border: 1px solid var(--au-control-border);
  background: var(--au-surface-raised);
  display: grid;
  gap: 14px;
  min-width: 0;
}
.bvt-ph { font-size: 14px; color: var(--au-text-tertiary); }
.bvt-mcomp-bar { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-width: 0; }
.bvt-ml { display: inline-flex; align-items: center; gap: 4px; flex: none; color: var(--au-text-secondary); }
.bvt-mr { display: inline-flex; align-items: center; gap: 6px; min-width: 0; flex: 0 1 auto; }
.bvt-tbtn {
  height: 28px; padding: 0 8px; border-radius: 7px;
  display: inline-flex; align-items: center; gap: 5px;
  font-size: 12.5px; color: var(--au-text-secondary); white-space: nowrap;
}
.bvt-tbtn-ch { opacity: 0.75; }
.bvt-tbtn.ic { width: 28px; padding: 0; justify-content: center; }
.bvt-mpill {
  display: inline-flex; align-items: center; gap: 5px; height: 28px; padding: 0 9px;
  border-radius: 999px; background: color-mix(in srgb, var(--au-text) 6%, transparent); color: var(--au-text);
  font-size: 12px; font-weight: 450; min-width: 0; max-width: 100%; overflow: hidden;
}
.bvt-mpill-label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.bvt-send { flex: none; width: 30px; height: 30px; border-radius: 50%; background: var(--au-surface-muted); color: var(--au-text-secondary); display: inline-grid; place-items: center; }

/* Docked Terminal (exact match to terminal-light.webp) */
.bvt-drawer {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-height: 0;
  background: var(--au-surface-raised);
}
.bvt-tabbar {
  flex: none;
  height: 38px;
  padding: 0 14px;
  border-bottom: 1px solid var(--au-line);
  background: var(--au-bg);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 12.5px;
}
.bvt-tabs-l, .bvt-tabs-r { display: inline-flex; align-items: center; gap: 10px; }
.bvt-tab {
  display: inline-flex; align-items: center; gap: 7px; height: 26px; padding: 0 10px;
  border-radius: 7px; background: var(--au-surface-raised); border: 1px solid var(--au-line); color: var(--au-text);
}
.bvt-tx { opacity: 0.6; }
.bvt-plus { color: var(--au-text-tertiary); }
.bvt-cwd { font-size: 12px; color: var(--au-text-tertiary); }
.bvt-ticons { display: inline-flex; align-items: center; gap: 12px; color: var(--au-text-secondary); padding-left: 6px; }

.bvt-scroll { flex: 1; min-height: 0; }
.bvt-screen {
  padding: 16px 20px;
  font-family: var(--au-font-mono);
  font-size: 12.5px;
  line-height: 1.78;
  color: var(--au-text);
  display: flex;
  flex-direction: column;
  gap: 1px;
}
.bvt-screen .pr { color: var(--au-accent); margin-right: 6px; font-weight: 700; }
.bvt-screen .ok { color: #16a34a; }
.bvt-screen .err { color: #dc2626; }
.bvt-screen .dim { color: var(--au-text-secondary); }
.bvt-screen .sp { height: 10px; }

.bvt-live-prompt {
  margin-top: 6px;
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-weight: 600;
}
.p-dir { color: #2563eb; }
.p-br { color: var(--au-accent); }
.p-arr { color: var(--au-text-tertiary); }
.p-cursor {
  display: inline-block;
  width: 8px;
  height: 15px;
  background: var(--au-accent);
  border-radius: 1px;
}

.kw { color: var(--kona-syn-kw); font-weight: 500; }
.str { color: var(--kona-syn-str); }
.fn { color: var(--kona-syn-fn); }

@media (max-width: 820px) {
  .bvt-cwd, .bvt-ticons, .bvt-mpill { display: none; }
}
</style>
