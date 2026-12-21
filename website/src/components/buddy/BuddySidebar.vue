<script setup lang="ts">
import { ref } from 'vue'
import { BButton, BScrollArea, BSearchField } from '@buddy-ui/vue'
import { withBase } from '../../utils/url'
import {
  ArrowLeft,
  ArrowUpDown,
  Bell,
  Bot,
  ChartColumn,
  ChartNoAxesCombined,
  ChevronDown,
  ClipboardCheck,
  Columns2,
  Ellipsis,
  FolderOpen,
  FolderPlus,
  Globe,
  Info,
  Keyboard,
  LayoutDashboard,
  ListTodo,
  Palette,
  PanelLeft,
  Plus,
  Search,
  Server,
  Settings,
  ShieldCheck,
  SquarePen,
  Terminal,
} from '@lucide/vue'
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
const settingsSearch = ref('')
</script>

<template>
  <!-- Settings Sidebar (matches real Kona when viewing Model Providers) -->
  <aside v-if="activeTab === 'routing'" class="bsb bsb-settings" aria-label="Kona settings navigation">
    <div class="bsb-mac-lights" aria-hidden="true">
      <span class="mac-dot r" /><span class="mac-dot a" /><span class="mac-dot g" />
    </div>

    <button type="button" class="bsb-back" @click="emit('selectTab', 'orchestrate')">
      <ArrowLeft :size="13" />
      <span>{{ zh ? '返回应用' : 'Back to App' }}</span>
    </button>

    <div class="bsb-ssearch">
      <BSearchField
        v-model="settingsSearch"
        :label="zh ? '搜索设置' : 'Search settings'"
        hidden-label
        :placeholder="zh ? '搜索设置' : 'Search settings'"
      />
    </div>

    <BScrollArea class="bsb-tree-scroll" :label="zh ? '设置导航' : 'Settings navigation'">
      <div class="bsb-sgroups">
        <div class="bsb-sg-title">{{ zh ? '应用' : 'App' }}</div>
        <button type="button" class="bsb-sitem"><Settings :size="14" /><span>{{ zh ? '通用' : 'General' }}</span></button>
        <button type="button" class="bsb-sitem"><Palette :size="14" /><span>{{ zh ? '外观' : 'Appearance' }}</span></button>
        <button type="button" class="bsb-sitem"><Bell :size="14" /><span>{{ zh ? '通知' : 'Notifications' }}</span></button>
        <button type="button" class="bsb-sitem"><Keyboard :size="14" /><span>{{ zh ? '键盘快捷键' : 'Keyboard Shortcuts' }}</span></button>

        <div class="bsb-sg-title">{{ zh ? '工作台' : 'Workbench' }}</div>
        <button type="button" class="bsb-sitem" @click="emit('selectTab', 'orchestrate')"><PanelLeft :size="14" /><span>{{ zh ? '工作区' : 'Workspace' }}</span></button>
        <button type="button" class="bsb-sitem" @click="emit('selectTab', 'terminal')"><Terminal :size="14" /><span>{{ zh ? '终端与 Git' : 'Terminal & Git' }}</span></button>
        <button type="button" class="bsb-sitem"><FolderOpen :size="14" /><span>{{ zh ? '项目' : 'Projects' }}</span></button>
        <button type="button" class="bsb-sitem"><ClipboardCheck :size="14" /><span>{{ zh ? '治理与巡检' : 'Governance & Inspection' }}</span></button>

        <div class="bsb-sg-title">{{ zh ? 'Agent 与计费' : 'Agent & Billing' }}</div>
        <button type="button" class="bsb-sitem"><Bot :size="14" /><span>Agent</span></button>
        <button type="button" class="bsb-sitem active"><Server :size="14" /><span>{{ zh ? '模型供应商' : 'Model Providers' }}</span></button>
        <button type="button" class="bsb-sitem" @click="emit('selectTab', 'worktrees')"><ShieldCheck :size="14" /><span>{{ zh ? '审批与协作' : 'Approvals & Collaboration' }}</span></button>
        <button type="button" class="bsb-sitem" @click="emit('selectTab', 'usage')"><ChartColumn :size="14" /><span>{{ zh ? '用量与价格' : 'Usage & Pricing' }}</span></button>

        <div class="bsb-sg-title">{{ zh ? '系统' : 'System' }}</div>
        <button type="button" class="bsb-sitem"><Globe :size="14" /><span>{{ zh ? '网络与远程' : 'Network & Remote' }}</span></button>
        <button type="button" class="bsb-sitem"><Info :size="14" /><span>{{ zh ? '关于' : 'About' }}</span></button>
      </div>
    </BScrollArea>
  </aside>

  <!-- Main Kona Desktop App Sidebar (matches workbench-light.webp 1:1) -->
  <aside v-else class="bsb" aria-label="Kona navigation">
    <div class="bsb-mac-row">
      <div class="bsb-mac-lights" aria-hidden="true">
        <span class="mac-dot r" /><span class="mac-dot a" /><span class="mac-dot g" />
      </div>
      <BButton variant="ghost" size="sm" icon-only :aria-label="zh ? '切换侧栏' : 'Toggle sidebar'" @click="emit('openSearch')">
        <PanelLeft :size="14" />
      </BButton>
    </div>

    <div class="bsb-head">
      <div class="bsb-brand">
        <img :src="withBase('kona-logo.png')" alt="" width="32" height="32" />
        <strong>Kona</strong>
      </div>
      <div class="bsb-tools">
        <BButton variant="ghost" size="sm" icon-only :aria-label="zh ? '新会话' : 'New session'" @click="emit('selectTab', 'orchestrate')">
          <SquarePen :size="14" />
        </BButton>
      </div>
    </div>

    <div class="bsb-primary">
      <button type="button" class="bsb-nav" :class="{ active: activeTab === 'worktrees' }" @click="emit('selectTab', 'worktrees')">
        <LayoutDashboard :size="14" />
        <span>{{ zh ? '总览' : 'Overview' }}</span>
        <span v-if="pendingCount > 0" class="bsb-num tabular">{{ pendingCount }}</span>
      </button>

      <button type="button" class="bsb-nav" :class="{ active: activeTab === 'diff' }" @click="emit('selectTab', 'diff')">
        <ListTodo :size="14" />
        <span>{{ zh ? '任务' : 'Tasks' }}</span>
      </button>

      <button type="button" class="bsb-nav" :class="{ active: activeTab === 'usage' }" @click="emit('selectTab', 'usage')">
        <ChartNoAxesCombined :size="14" />
        <span>{{ zh ? '用量' : 'Usage' }}</span>
      </button>
    </div>

    <div class="bsb-sec">
      <span class="bsb-sec-l"><ChevronDown :size="12" /> {{ zh ? '项目' : 'Projects' }}</span>
      <div class="bsb-sec-tools">
        <button type="button" class="bsb-mini-ic" :aria-label="zh ? '搜索' : 'Search'" @click="emit('openSearch')">
          <Search :size="13" />
        </button>
        <ArrowUpDown :size="13" />
        <FolderPlus :size="13" />
      </div>
    </div>

    <BScrollArea class="bsb-tree-scroll" :label="zh ? '项目会话树' : 'Project sessions'">
      <div class="bsb-tree">
        <div class="bsb-folder">
          <ChevronDown :size="12" class="bsb-ch" />
          <span class="bsb-folder-label">
            <FolderOpen :size="16" class="bsb-fic" />
            <span>kona</span>
          </span>
          <span class="bsb-fright">
            <Ellipsis :size="14" />
            <Plus :size="14" />
          </span>
        </div>

        <div class="bsb-group">
          <div class="bsb-ag"><ChevronDown :size="11" class="bsb-ch" /><BrandSvg brand="claude" :size="14" /><span>Claude Code</span><Plus :size="14" class="bsb-ap" /></div>
          <button
            v-if="pendingCount > 0 && activeTab === 'worktrees'"
            type="button"
            class="bsb-sess"
            @click="emit('selectTab', 'worktrees')"
          >
            <div class="bsb-srow">
              <span class="bsb-st">worktree/rel…</span>
              <span class="bsb-dot amber" />
            </div>
            <span class="bsb-sub">{{ zh ? '独立副本' : 'Worktree' }}</span>
          </button>
          <button
            type="button"
            class="bsb-sess"
            :class="{ active: activeTab === 'orchestrate' || activeTab === 'split' || activeTab === 'diff' || activeTab === 'terminal' }"
            @click="emit('selectTab', 'orchestrate')"
          >
            <div class="bsb-srow">
              <span class="bsb-st">{{ activeTab === 'split' ? (zh ? '并发与回归审计…' : 'Audit concurr…') : (zh ? '排查认证刷新…' : 'Fix token refresh…') }}</span>
              <Columns2 v-if="activeTab === 'split'" :size="12" class="bsb-split-ic" />
            </div>
          </button>

          <div class="bsb-ag"><ChevronDown :size="11" class="bsb-ch" /><BrandSvg brand="codex" :size="14" /><span>Codex</span><Plus :size="14" class="bsb-ap" /></div>
          <button type="button" class="bsb-sess" @click="emit('selectTab', 'diff')">
            <span class="bsb-st">worktree/auth…</span>
            <span class="bsb-sub">{{ zh ? '独立副本' : 'Worktree' }}</span>
          </button>

          <div class="bsb-ag"><ChevronDown :size="11" class="bsb-ch" /><BrandSvg brand="pi" :size="14" /><span>Pi</span><Plus :size="14" class="bsb-ap" /></div>
          <button type="button" class="bsb-sess" @click="emit('selectTab', 'usage')">
            <span class="bsb-st">worktree/usag…</span>
            <span class="bsb-sub">{{ zh ? '独立副本' : 'Worktree' }}</span>
          </button>

          <div class="bsb-ag"><ChevronDown :size="11" class="bsb-ch" /><BrandSvg brand="deepseek" :size="14" /><span>DeepSeek Harn…</span><Plus :size="14" class="bsb-ap" /></div>
          <button
            type="button"
            class="bsb-sess"
            :class="{ active: activeTab === 'split' }"
            @click="emit('selectTab', 'split')"
          >
            <div class="bsb-srow">
              <span class="bsb-st">{{ activeTab === 'split' ? (zh ? '实现 RefreshQ…' : 'Implement Ref…') : (zh ? '审查 Git 单行…' : 'Audit Git staging…') }}</span>
              <Columns2 v-if="activeTab === 'split'" :size="12" class="bsb-split-ic" />
            </div>
            <span v-if="activeTab === 'split'" class="bsb-sub">{{ zh ? '独立副本' : 'Worktree' }}</span>
          </button>
        </div>
      </div>
    </BScrollArea>

    <div class="bsb-roster">
      <div class="bsb-rhead">
        <span class="bsb-sec-l"><ChevronDown :size="12" /> Agent</span>
        <LayoutDashboard :size="14" class="bsb-rg" />
      </div>

      <div v-if="pendingCount > 0" class="bsb-rgroup">
        <div class="bsb-rsub pend">
          <span>{{ zh ? '待处理' : 'Pending' }}</span>
          <span class="bsb-rcount">{{ pendingCount }}</span>
        </div>
        <button type="button" class="bsb-rrow" @click="emit('selectTab', 'worktrees')">
          <BrandSvg brand="claude" :size="14" />
          <span class="bsb-rproj">kona</span>
          <span class="bsb-time">{{ zh ? '刚刚' : 'now' }}</span>
          <span class="bsb-rind"><span class="bsb-dot amber" /></span>
        </button>
      </div>

      <div class="bsb-rgroup">
        <div class="bsb-rsub">
          <span>{{ zh ? '空闲' : 'Idle' }}</span>
          <span class="bsb-rcount">4</span>
        </div>
        <div class="bsb-rrow">
          <BrandSvg brand="deepseek" :size="14" />
          <span class="bsb-rproj">kona</span>
          <span class="bsb-time">{{ zh ? '刚刚' : 'now' }}</span>
          <span class="bsb-rind"><span class="bsb-dot ring" /></span>
        </div>
        <div class="bsb-rrow">
          <BrandSvg brand="pi" :size="14" />
          <span class="bsb-rproj">kona</span>
          <span class="bsb-time">{{ zh ? '刚刚' : 'now' }}</span>
          <span class="bsb-rind"><span class="bsb-dot ring" /></span>
        </div>
        <div class="bsb-rrow">
          <BrandSvg brand="codex" :size="14" />
          <span class="bsb-rproj">kona</span>
          <span class="bsb-time">{{ zh ? '刚刚' : 'now' }}</span>
          <span class="bsb-rind"><span class="bsb-dot ring" /></span>
        </div>
        <button type="button" class="bsb-rrow active" @click="emit('selectTab', 'orchestrate')">
          <BrandSvg brand="claude" :size="14" />
          <span class="bsb-rproj">kona</span>
          <span class="bsb-time">{{ zh ? '刚刚' : 'now' }}</span>
          <span class="bsb-rind"><span class="bsb-dot ring" /></span>
        </button>
      </div>
    </div>
  </aside>
</template>

<style scoped>
.bsb {
  display: flex;
  flex-direction: column;
  background: var(--au-bg);
  border-right: 1px solid var(--au-line);
  min-width: 0;
  min-height: 0;
  user-select: none;
}

.bsb-mac-row {
  padding: 11px 12px 0 14px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  color: var(--au-text-secondary);
}

.bsb-mac-lights {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 2px 0 4px 2px;
}

.mac-dot {
  width: 11px;
  height: 11px;
  border-radius: 50%;
  box-shadow: inset 0 0 0 0.5px rgba(0, 0, 0, 0.16);
}
.mac-dot.r { background: #ef6b5e; }
.mac-dot.a { background: #f4be4f; }
.mac-dot.g { background: #62c554; }

.bsb-head {
  padding: 4px 12px 6px 14px;
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.bsb-brand {
  display: inline-flex;
  align-items: center;
  gap: 9px;
  font-size: 19px;
  font-weight: 650;
  color: var(--au-text);
  letter-spacing: -0.025em;
}
.bsb-brand img { display: block; width: 32px; height: 32px; object-fit: contain; }
.bsb-tools { display: inline-flex; gap: 2px; color: var(--au-text-secondary); }

.bsb-primary {
  padding: 2px 10px 6px;
  display: grid;
  gap: 1px;
}

.bsb-nav {
  width: 100%;
  border: 0;
  background: transparent;
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 6px 10px;
  border-radius: 8px;
  font-size: 13.5px;
  font-weight: 400;
  color: var(--au-text);
  text-align: left;
  cursor: pointer;
  transition: background-color 120ms ease, color 120ms ease;
}
.bsb-nav svg { color: var(--au-text-secondary); }
.bsb-nav:hover { background: var(--au-control-hover); }
.bsb-nav.active { background: var(--au-selection-surface); font-weight: 500; }
.bsb-num { margin-left: auto; font-size: 12px; color: var(--au-text-secondary); }

.bsb-sec {
  padding: 10px 16px 4px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 12px;
  font-weight: 500;
  color: var(--au-text-secondary);
}
.bsb-sec-l { display: inline-flex; align-items: center; gap: 4px; }
.bsb-sec-tools { display: inline-flex; align-items: center; gap: 8px; color: var(--au-text-secondary); }
.bsb-mini-ic { border: 0; background: transparent; padding: 0; color: inherit; display: inline-flex; cursor: pointer; }
.bsb-mini-ic:hover { color: var(--au-text); }

.bsb-tree-scroll { flex: 1; min-height: 0; }
.bsb-tree { padding: 2px 10px 10px; }

.bsb-folder {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 5px 6px;
  color: var(--au-text-secondary);
}
.bsb-folder-label {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
  font-size: 16px;
  font-weight: 500;
  color: var(--au-text-secondary);
}
.bsb-folder-label > span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.bsb-ch { color: var(--au-text-tertiary); flex: none; }
.bsb-fic { color: var(--au-text-secondary); flex: none; stroke-width: 1.8; }
.bsb-fright {
  margin-left: auto;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--au-text-secondary);
}

.bsb-group { display: grid; gap: 1px; }
.bsb-ag {
  position: relative;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 6px 4px 18px;
  font-size: 13px;
  font-weight: 500;
  color: var(--au-text-secondary);
}
.bsb-ag::before {
  content: '';
  position: absolute;
  left: 11px;
  top: 0;
  bottom: 0;
  width: 1px;
  background: var(--au-line);
}
.bsb-ag span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.bsb-ap { margin-left: auto; flex: none; color: var(--au-text-secondary); }

.bsb-sess {
  position: relative;
  width: 100%;
  border: 0;
  background: transparent;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 2px;
  min-height: 36px;
  padding: 5px 10px 5px 38px;
  border-radius: 8px;
  text-align: left;
  cursor: pointer;
  font-weight: 400;
  color: var(--au-text);
  transition: background-color 120ms ease, color 120ms ease;
}
.bsb-sess::before,
.bsb-sess::after {
  content: '';
  position: absolute;
  top: 0;
  bottom: 0;
  width: 1px;
  background: var(--au-line);
  pointer-events: none;
}
.bsb-sess::before { left: 11px; }
.bsb-sess::after { left: 23px; }
.bsb-sess:hover { background: var(--au-control-hover); }
.bsb-sess.active { background: var(--au-selection-surface); color: var(--au-text); font-weight: 400; }
.bsb-srow { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
.bsb-split-ic { flex: none; color: var(--au-accent); opacity: 0.85; }
.bsb-st { font-size: 13px; line-height: 16px; font-weight: 400; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.bsb-sub { font-size: 12px; line-height: 16px; color: var(--au-text-secondary); font-weight: 400; }

.bsb-roster {
  padding: 6px 10px 10px;
  border-top: 1px solid var(--au-line);
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.bsb-rhead {
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: 26px;
  padding: 0 6px;
  font-size: 12px;
  font-weight: 500;
  color: var(--au-text-secondary);
}
.bsb-rg { color: var(--au-text-secondary); }
.bsb-rgroup {
  display: flex;
  flex-direction: column;
  gap: 1px;
}
.bsb-rsub {
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 3px 6px 2px;
  font-size: 11px;
  font-weight: 500;
  line-height: 1.3;
  color: var(--au-text-secondary);
}
.bsb-rsub.pend { color: var(--au-warning); }
.bsb-rcount {
  font-variant-numeric: tabular-nums;
  opacity: 0.72;
  font-weight: 400;
}

.bsb-rrow {
  width: 100%;
  min-height: 28px;
  border: 0;
  background: transparent;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 0 6px;
  border-radius: 8px;
  font-size: 12.5px;
  line-height: 1.3;
  color: var(--au-text);
  text-align: left;
}
.bsb-rproj {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--au-text);
  font-weight: 500;
}
button.bsb-rrow { cursor: pointer; }
button.bsb-rrow:hover { background: color-mix(in srgb, var(--au-selection-surface) 75%, transparent); }
.bsb-rrow.active { background: var(--au-selection-surface); }
.bsb-time { flex: none; font-size: 11px; font-variant-numeric: tabular-nums; color: var(--au-text-tertiary); opacity: 0.78; }
.bsb-rind { flex: none; width: 14px; height: 14px; display: inline-flex; align-items: center; justify-content: center; }
.bsb-dot { width: 7px; height: 7px; border-radius: 50%; flex: none; }
.bsb-dot.amber { background: var(--au-warning); }
.bsb-dot.ring { width: 9px; height: 9px; border: 1.5px solid color-mix(in srgb, var(--au-text-secondary) 46%, transparent); }

/* Settings sidebar mode */
.bsb-settings { padding: 10px 8px; gap: 8px; }
.bsb-back {
  border: 0;
  background: transparent;
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 6px 8px;
  border-radius: 8px;
  font-size: 12.5px;
  font-weight: 540;
  color: var(--au-text-secondary);
  cursor: pointer;
}
.bsb-back:hover { background: var(--au-control-hover); color: var(--au-text); }
.bsb-ssearch { padding: 0 2px; }
.bsb-sgroups { padding: 2px 2px 10px; display: grid; gap: 2px; }
.bsb-sg-title {
  padding: 10px 9px 4px;
  font-size: 11px;
  font-weight: 560;
  color: var(--au-text-tertiary);
}
.bsb-sitem {
  width: 100%;
  border: 0;
  background: transparent;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 9px;
  border-radius: 8px;
  font-size: 12.5px;
  color: var(--au-text-secondary);
  text-align: left;
  cursor: pointer;
}
.bsb-sitem:hover { background: var(--au-control-hover); color: var(--au-text); }
.bsb-sitem.active { background: var(--au-selection-surface); color: var(--au-text); font-weight: 600; }

@media (max-width: 960px) {
  .bsb { display: none; }
}
</style>
