<script setup lang="ts">
import { BButton } from '@buddy-ui/vue'
import { Blocks, GitBranch, Settings, Terminal } from '@lucide/vue'
import type { Locale, WorkbenchShotId } from '../../i18n/content'
import BrandSvg from './BrandSvg.vue'

export type PresetId = '' | 'paper' | 'mist' | 'sage' | 'warm' | 'midnight'

const props = defineProps<{
  lang: Locale
  pendingCount: number
  preset: PresetId
  hideSwatches?: boolean
}>()

const emit = defineEmits<{
  selectTab: [tab: WorkbenchShotId]
  togglePreset: [preset: Exclude<PresetId, ''>]
}>()

const zh = props.lang === 'zh'
</script>

<template>
  <footer class="bst">
    <div class="bst-left">
      <BButton variant="ghost" size="sm" icon-only class="bst-gear" :aria-label="zh ? '模型供应商' : 'Model Providers'" @click="emit('selectTab', 'routing')">
        <Settings :size="13" />
      </BButton>

      <button type="button" class="bst-agent" @click="emit('selectTab', 'orchestrate')">
        <BrandSvg brand="claude" :size="13" />
        <b>Claude Code</b>
        <span v-if="pendingCount > 0" class="bst-dot amber" />
        <em>{{ zh ? '未读取' : 'Idle' }}</em>
      </button>

      <button type="button" class="bst-agent" @click="emit('selectTab', 'diff')">
        <BrandSvg brand="codex" :size="13" />
        <b>Codex</b>
        <em>{{ zh ? '未读取' : 'Idle' }}</em>
      </button>

      <button type="button" class="bst-agent" @click="emit('selectTab', 'usage')">
        <BrandSvg brand="pi" :size="13" />
        <b>Pi</b>
        <em>{{ zh ? '未提供额度' : 'No quota' }}</em>
      </button>

      <button type="button" class="bst-agent hide-md" @click="emit('selectTab', 'routing')">
        <BrandSvg brand="deepseek" :size="13" />
        <b>DeepSeek Harness</b>
        <em>{{ zh ? '未读取' : 'Idle' }}</em>
      </button>

      <button type="button" class="bst-agent hide-lg" @click="emit('selectTab', 'worktrees')">
        <BrandSvg brand="antigravity" :size="13" />
        <b>Antigravity</b>
        <em>{{ zh ? '未读取' : 'Idle' }}</em>
      </button>

      <button type="button" class="bst-agent hide-xl" @click="emit('selectTab', 'routing')">
        <BrandSvg brand="workbuddy" :size="13" />
        <b>WorkBuddy</b>
        <em>{{ zh ? '未读取' : 'Idle' }}</em>
      </button>
    </div>

    <div class="bst-right">
      <button type="button" class="bst-util hide-md" @click="emit('selectTab', 'diff')">
        <GitBranch :size="12" />
        <span>Git</span>
      </button>

      <button type="button" class="bst-util" @click="emit('selectTab', 'terminal')">
        <Terminal :size="12" />
        <span>{{ zh ? '终端' : 'Terminal' }}</span>
        <span class="bst-badge">1</span>
      </button>

      <button type="button" class="bst-util hide-sm" @click="emit('selectTab', 'routing')">
        <Blocks :size="12" />
        <span>Skills &amp; MCP</span>
      </button>
    </div>
  </footer>
</template>

<style scoped>
.bst {
  flex: none;
  height: 34px;
  padding: 0 12px;
  border-top: 1px solid var(--au-line);
  background: var(--au-bg);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  user-select: none;
}

.bst-left,
.bst-right {
  display: flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
}

.bst-gear {
  min-height: 24px;
  height: 24px;
  width: 24px;
  color: var(--au-text-secondary);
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
  font-size: 12px;
  color: var(--au-text-secondary);
  cursor: pointer;
  white-space: nowrap;
  transition: background-color 120ms ease, color 120ms ease;
}

.bst-agent:hover,
.bst-util:hover {
  background: var(--au-control-hover);
  color: var(--au-text);
}

.bst-agent b {
  font-weight: 500;
  color: var(--au-text);
}

.bst-agent em {
  font-style: normal;
  font-size: 11.5px;
  color: var(--au-text-tertiary);
}

.bst-dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
}

.bst-dot.amber {
  background: var(--au-accent);
}

.bst-badge {
  display: inline-grid;
  place-items: center;
  min-width: 16px;
  height: 16px;
  padding: 0 4px;
  border-radius: 99px;
  background: var(--au-surface-muted);
  font-size: 10.5px;
  font-weight: 600;
  color: var(--au-text-secondary);
}

@media (max-width: 1240px) {
  .hide-xl { display: none; }
}

@media (max-width: 1080px) {
  .hide-lg { display: none; }
}

@media (max-width: 920px) {
  .hide-md { display: none; }
}

@media (max-width: 640px) {
  .hide-sm { display: none; }
  .bst-agent em { display: none; }
}
</style>
