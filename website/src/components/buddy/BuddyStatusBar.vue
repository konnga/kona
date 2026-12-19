<script setup lang="ts">
import { BButton } from '@buddy-ui/vue'
import { Settings, Sparkles, Terminal } from '@lucide/vue'
import type { Locale, WorkbenchShotId } from '../../i18n/content'
import BrandSvg from './BrandSvg.vue'

export type PresetId = '' | 'paper' | 'mist' | 'sage' | 'warm' | 'midnight'

const props = defineProps<{
  lang: Locale
  pendingCount: number
  preset: PresetId
}>()

const emit = defineEmits<{
  selectTab: [tab: WorkbenchShotId]
  togglePreset: [preset: Exclude<PresetId, ''>]
}>()

const zh = props.lang === 'zh'

const PRESETS: { id: Exclude<PresetId, ''>; label: string; bg: string }[] = [
  { id: 'paper', label: zh ? '暖纸' : 'Paper', bg: '#f6f2ea' },
  { id: 'mist', label: zh ? '清雾蓝' : 'Mist', bg: '#edf4ff' },
  { id: 'sage', label: zh ? '护眼绿' : 'Sage', bg: '#ebf5ee' },
  { id: 'warm', label: zh ? '暖碳深' : 'Warm Dark', bg: '#1e1a16' },
  { id: 'midnight', label: zh ? '午夜蓝' : 'Midnight', bg: '#0f172a' },
]
</script>

<template>
  <footer class="bst">
    <div class="bst-left">
      <BButton variant="ghost" size="sm" icon-only :aria-label="zh ? '模型供应商' : 'Model Providers'" @click="emit('selectTab', 'routing')">
        <Settings :size="13" />
      </BButton>

      <button type="button" class="bst-agent active" @click="emit('selectTab', 'orchestrate')">
        <BrandSvg brand="claude" :size="13" />
        <span>Claude Code</span>
        <span class="bst-dot" :class="pendingCount > 0 ? 'amber' : 'green'" />
      </button>

      <button type="button" class="bst-agent" @click="emit('selectTab', 'diff')">
        <BrandSvg brand="codex" :size="13" />
        <span>Codex</span>
      </button>

      <button type="button" class="bst-agent" @click="emit('selectTab', 'usage')">
        <BrandSvg brand="pi" :size="13" />
        <span>Pi</span>
      </button>

      <button type="button" class="bst-agent hide-md" @click="emit('selectTab', 'routing')">
        <BrandSvg brand="deepseek" :size="13" />
        <span>DeepSeek</span>
      </button>

      <button type="button" class="bst-agent hide-md" @click="emit('selectTab', 'worktrees')">
        <BrandSvg brand="antigravity" :size="13" />
        <span>Antigravity</span>
      </button>
    </div>

    <div class="bst-right">
      <div class="bst-swatches" role="group" :aria-label="zh ? '切换 Kona 内置主题' : 'Switch Kona theme preset'">
        <button
          v-for="p in PRESETS"
          :key="p.id"
          type="button"
          class="bst-sw"
          :class="{ active: preset === p.id }"
          :style="{ background: p.bg }"
          :title="p.label"
          :aria-label="p.label"
          @click="emit('togglePreset', p.id)"
        />
      </div>

      <span class="bst-sep" />

      <button type="button" class="bst-util" @click="emit('selectTab', 'terminal')">
        <Terminal :size="12" />
        <span>{{ zh ? '终端' : 'Terminal' }}</span>
        <span class="bst-badge">1</span>
      </button>

      <button type="button" class="bst-util hide-sm" @click="emit('selectTab', 'routing')">
        <Sparkles :size="12" />
        <span>Skills &amp; MCP</span>
      </button>
    </div>
  </footer>
</template>

<style scoped>
.bst {
  flex: none;
  height: 36px;
  padding: 0 10px;
  border-top: 1px solid var(--au-line);
  background: var(--au-sidebar-bg, var(--au-surface-inset));
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 11.5px;
  color: var(--au-text-secondary);
  user-select: none;
}

.bst-left,
.bst-right {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  min-width: 0;
}

.bst-agent,
.bst-util {
  border: 0;
  background: transparent;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 24px;
  padding: 0 7px;
  border-radius: 6px;
  font-size: 11.5px;
  font-weight: 500;
  color: var(--au-text-secondary);
  white-space: nowrap;
  cursor: pointer;
  transition: background-color 130ms ease, color 130ms ease;
}
.bst-agent:hover,
.bst-util:hover { background: var(--au-control-hover); color: var(--au-text); }
.bst-agent.active {
  background: var(--au-selection-surface);
  color: var(--au-text);
  font-weight: 600;
}

.bst-dot { width: 5.5px; height: 5.5px; border-radius: 50%; }
.bst-dot.amber { background: var(--au-accent); }
.bsb-dot.green, .bst-dot.green { background: #16a34a; }

.bst-swatches {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 0 4px;
}
.bst-sw {
  width: 12px;
  height: 12px;
  border-radius: 50%;
  border: 1.5px solid var(--au-control-border);
  padding: 0;
  cursor: pointer;
  transition: transform 140ms ease, box-shadow 140ms ease, border-color 140ms ease;
}
.bst-sw:hover { transform: scale(1.2); }
.bst-sw.active {
  border-color: var(--au-accent);
  box-shadow: 0 0 0 2px var(--au-accent-subtle);
  transform: scale(1.16);
}

.bst-sep { width: 1px; height: 14px; background: var(--au-line); margin-inline: 2px; }
.bst-badge {
  padding: 0 5px;
  border-radius: 4px;
  background: var(--au-surface-muted);
  font-family: var(--au-font-mono);
  font-size: 10px;
  font-weight: 650;
  color: var(--au-text);
}

@media (max-width: 960px) { .hide-md { display: none; } }
@media (max-width: 640px) { .hide-sm, .bst-swatches, .bst-sep { display: none; } }
</style>
