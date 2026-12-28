<script setup lang="ts">
import { t } from '../i18n'
import { computed, onUnmounted, ref, watch } from 'vue'
import { Check, Palette } from '@lucide/vue'
import { BButton, BPopover } from '@buddy-ui/vue'
import type { AppearanceMode, AppearancePreferences } from '../appearance'
import {
  TERMINAL_THEMES,
  resolveTerminalTheme,
  resolveTerminalThemeFromAppearance,
  terminalThemePreview,
  type ResolvedTerminalTheme,
  type TerminalThemeId,
  type TerminalThemePreset,
} from '../terminal-themes'
import { setTerminalThemeForMode, terminalThemeForMode } from '../workbench-preferences'

const props = withDefaults(defineProps<{
  mode: AppearanceMode
  variant?: 'popover' | 'settings'
  appearance?: AppearancePreferences
}>(), {
  variant: 'popover',
})

const open = ref(false)
const hoveredId = ref<TerminalThemeId | null>(null)
const styleTick = ref(0)

const selectedId = computed(() => terminalThemeForMode(props.mode))
const displayId = computed<TerminalThemeId>(() => hoveredId.value ?? selectedId.value)

function resolveOption(id: TerminalThemeId): ResolvedTerminalTheme {
  void styleTick.value
  if (props.appearance) {
    return resolveTerminalThemeFromAppearance(id, props.mode, props.appearance)
  }
  const source = typeof document !== 'undefined'
    ? (document.querySelector('.workspace') ?? document.documentElement)
    : null
  const style = source ? getComputedStyle(source) : null
  return resolveTerminalTheme(id, style, props.mode === 'dark')
}

interface ThemeCardItem {
  preset: TerminalThemePreset
  resolved: ResolvedTerminalTheme
  swatches: readonly [string, string, string, string, string]
}

const items = computed<ThemeCardItem[]>(() =>
  TERMINAL_THEMES.map(preset => {
    const resolved = resolveOption(preset.id)
    const swatches: readonly [string, string, string, string, string] = preset.swatches ?? [
      resolved.theme.red ?? '#ff7b72',
      resolved.theme.green ?? '#3fb950',
      resolved.theme.yellow ?? '#d29922',
      resolved.theme.blue ?? '#58a6ff',
      resolved.theme.magenta ?? '#bc8cff',
    ]
    return { preset, resolved, swatches }
  }),
)

const activePreview = computed(() => resolveOption(displayId.value))

let lastPointerX = -1
let lastPointerY = -1

function startPreview(id: TerminalThemeId) {
  hoveredId.value = id
  terminalThemePreview.value = id
}

function previewOnPointerMove(id: TerminalThemeId, event: PointerEvent) {
  if (event.clientX === lastPointerX && event.clientY === lastPointerY) return
  lastPointerX = event.clientX
  lastPointerY = event.clientY
  if (hoveredId.value !== id) startPreview(id)
}

function clearPreview() {
  lastPointerX = -1
  lastPointerY = -1
  if (hoveredId.value !== null) {
    if (terminalThemePreview.value === hoveredId.value) {
      terminalThemePreview.value = null
    }
    hoveredId.value = null
  }
}

function choose(id: TerminalThemeId) {
  setTerminalThemeForMode(props.mode, id)
  clearPreview()
  open.value = false
}

watch(open, isOpen => {
  if (isOpen) styleTick.value++
  else clearPreview()
})

watch(() => props.mode, () => {
  styleTick.value++
  clearPreview()
})

onUnmounted(clearPreview)
</script>

<template>
  <BPopover
    v-if="variant === 'popover'"
    v-model:open="open"
    :label="t('终端主题')"
    side="top"
    align="end"
    :width="256"
  >
    <template #trigger>
      <BButton
        size="sm"
        variant="ghost"
        icon-only
        :aria-label="t('终端主题')"
        :title="t('终端主题')"
        :aria-expanded="open"
      >
        <Palette aria-hidden="true" />
      </BButton>
    </template>
    <div
      class="terminal-theme-list"
      role="radiogroup"
      :aria-label="t('终端主题')"
      @mouseleave="clearPreview"
    >
      <template v-for="(item, index) in items" :key="item.preset.id">
        <span
          v-if="index > 0 && item.preset.appearance !== items[index - 1]!.preset.appearance"
          class="terminal-theme-divider"
          aria-hidden="true"
        />
        <button
          type="button"
          role="radio"
          class="terminal-theme-row"
          :aria-checked="selectedId === item.preset.id"
          :data-active="selectedId === item.preset.id || undefined"
          @mouseenter="startPreview(item.preset.id)"
          @focus="startPreview(item.preset.id)"
          @click="choose(item.preset.id)"
        >
          <span
            class="terminal-theme-thumb"
            aria-hidden="true"
            :style="{
              background: item.resolved.chrome.background,
              borderColor: item.resolved.chrome.border,
            }"
          >
            <span class="terminal-theme-thumb-head" :style="{ background: item.resolved.chrome.headerBg }">
              <i :style="{ background: item.resolved.theme.red }" />
              <i :style="{ background: item.resolved.theme.yellow }" />
              <i :style="{ background: item.resolved.theme.green }" />
            </span>
            <span class="terminal-theme-thumb-lines">
              <span class="terminal-theme-thumb-line">
                <i :style="{ background: item.resolved.chrome.accent, width: '32%' }" />
                <i :style="{ background: item.resolved.chrome.foreground, width: '44%', opacity: 0.78 }" />
              </span>
              <span class="terminal-theme-thumb-line">
                <i :style="{ background: item.resolved.theme.green, width: '24%' }" />
                <i :style="{ background: item.resolved.chrome.muted, width: '50%', opacity: 0.72 }" />
              </span>
            </span>
          </span>
          <span class="terminal-theme-meta">
            <span class="terminal-theme-name">{{ item.preset.label }}</span>
            <span class="terminal-theme-dots" aria-hidden="true">
              <i v-for="(color, colorIndex) in item.swatches" :key="colorIndex" :style="{ background: color }" />
            </span>
          </span>
          <Check v-if="selectedId === item.preset.id" class="terminal-theme-check" aria-hidden="true" />
        </button>
      </template>
    </div>
  </BPopover>

  <div v-else class="terminal-theme-settings">
    <div
      class="terminal-theme-grid"
      role="radiogroup"
      :aria-label="t('终端配色')"
      @mouseleave="clearPreview"
    >
      <button
        v-for="item in items"
        :key="item.preset.id"
        type="button"
        role="radio"
        class="terminal-theme-card"
        :aria-checked="selectedId === item.preset.id"
        :data-active="selectedId === item.preset.id || undefined"
        @pointermove="previewOnPointerMove(item.preset.id, $event)"
        @focus="startPreview(item.preset.id)"
        @click="choose(item.preset.id)"
      >
        <span
          class="terminal-theme-card-thumb"
          aria-hidden="true"
          :style="{
            background: item.resolved.chrome.background,
            borderColor: item.resolved.chrome.border,
          }"
        >
          <span class="terminal-theme-thumb-head" :style="{ background: item.resolved.chrome.headerBg }">
            <i :style="{ background: item.resolved.theme.red }" />
            <i :style="{ background: item.resolved.theme.yellow }" />
            <i :style="{ background: item.resolved.theme.green }" />
          </span>
          <span class="terminal-theme-thumb-lines">
            <span class="terminal-theme-thumb-line">
              <i :style="{ background: item.resolved.chrome.accent, width: '30%' }" />
              <i :style="{ background: item.resolved.chrome.foreground, width: '48%', opacity: 0.8 }" />
            </span>
            <span class="terminal-theme-thumb-line">
              <i :style="{ background: item.resolved.theme.green, width: '26%' }" />
              <i :style="{ background: item.resolved.theme.magenta, width: '36%', opacity: 0.85 }" />
            </span>
          </span>
        </span>
        <span class="terminal-theme-card-foot">
          <span class="terminal-theme-name">{{ item.preset.label }}</span>
          <span class="terminal-theme-dots" aria-hidden="true">
            <i v-for="(color, index) in item.swatches" :key="index" :style="{ background: color }" />
          </span>
        </span>
      </button>
    </div>

    <div
      class="terminal-theme-stage"
      aria-hidden="true"
      :style="{
        background: activePreview.chrome.background,
        borderColor: activePreview.chrome.border,
        color: activePreview.chrome.foreground,
      }"
    >
      <div
        class="terminal-theme-stage-bar"
        :style="{
          background: activePreview.chrome.headerBg,
          borderBottomColor: activePreview.chrome.border,
        }"
      >
        <span
          class="terminal-theme-stage-tab"
          :style="{
            background: activePreview.chrome.tabActiveBg,
            borderColor: activePreview.chrome.border,
            color: activePreview.chrome.foreground,
          }"
        >
          kona
        </span>
        <span class="terminal-theme-stage-path" :style="{ color: activePreview.chrome.muted }">
          ~/workspace/kona
        </span>
      </div>
      <div class="terminal-theme-stage-body">
        <div class="terminal-theme-stage-line">
          <span :style="{ color: activePreview.theme.blue }">~/kona</span>
          <span :style="{ color: activePreview.theme.magenta }">main</span>
          <span :style="{ color: activePreview.chrome.muted }">$</span>
          <span>git status -s</span>
        </div>
        <div class="terminal-theme-stage-line">
          <span :style="{ color: activePreview.theme.yellow }">M</span>
          <span>src/terminal-themes.ts</span>
          <span :style="{ color: activePreview.theme.green }">+42</span>
          <span :style="{ color: activePreview.theme.red }">-12</span>
        </div>
        <div class="terminal-theme-stage-line">
          <span :style="{ color: activePreview.theme.green }">✓</span>
          <span :style="{ color: activePreview.theme.cyan }">18 passed</span>
          <span :style="{ color: activePreview.theme.brightBlack }">(340ms)</span>
        </div>
        <div class="terminal-theme-stage-line">
          <span :style="{ color: activePreview.chrome.accent }">$</span>
          <span>pnpm </span>
          <span
            class="terminal-theme-stage-selection"
            :style="{
              background: activePreview.theme.selectionBackground,
              color: activePreview.theme.selectionForeground ?? activePreview.chrome.foreground,
            }"
          >dev</span>
          <span
            class="terminal-theme-stage-cursor"
            :style="{
              background: activePreview.theme.cursor,
              color: activePreview.theme.cursorAccent ?? activePreview.chrome.background,
            }"
          >&nbsp;</span>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.terminal-theme-list {
  display: grid;
  gap: 2px;
}

.terminal-theme-divider {
  display: block;
  height: 1px;
  margin: 3px 6px;
  background: var(--au-line);
}

.terminal-theme-row {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 5px 7px;
  border: 1px solid transparent;
  border-radius: var(--au-radius-small);
  background: transparent;
  color: var(--au-text);
  font: 12px/1.3 var(--au-font);
  text-align: left;
  cursor: pointer;
  transition: background-color 120ms ease, border-color 120ms ease;
}

.terminal-theme-row:hover,
.terminal-theme-row:focus-visible {
  background: var(--au-surface-muted);
  outline: none;
}

.terminal-theme-row[data-active] {
  border-color: color-mix(in srgb, var(--au-accent) 42%, var(--au-line));
  background: color-mix(in srgb, var(--au-accent) 8%, transparent);
}

.terminal-theme-thumb {
  display: flex;
  flex-direction: column;
  flex: none;
  width: 44px;
  height: 30px;
  overflow: hidden;
  border: 1px solid;
  border-radius: 6px;
}

.terminal-theme-thumb-head {
  display: flex;
  align-items: center;
  gap: 2px;
  height: 8px;
  padding: 0 4px;
}

.terminal-theme-thumb-head > i {
  display: block;
  width: 3px;
  height: 3px;
  border-radius: 999px;
}

.terminal-theme-thumb-lines {
  display: flex;
  flex: 1;
  flex-direction: column;
  justify-content: center;
  gap: 3px;
  padding: 3px 5px;
}

.terminal-theme-thumb-line {
  display: flex;
  align-items: center;
  gap: 3px;
}

.terminal-theme-thumb-line > i {
  display: block;
  height: 2.5px;
  border-radius: 2px;
}

.terminal-theme-meta {
  display: grid;
  gap: 4px;
  flex: 1;
  min-width: 0;
}

.terminal-theme-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-weight: 500;
}

.terminal-theme-dots {
  display: inline-flex;
  align-items: center;
  gap: 3px;
}

.terminal-theme-dots > i {
  display: block;
  width: 7px;
  height: 7px;
  border-radius: 999px;
}

.terminal-theme-check {
  flex: none;
  width: 14px;
  height: 14px;
  color: var(--au-accent);
}

.terminal-theme-settings {
  display: grid;
  gap: 10px;
  width: 100%;
}

.terminal-theme-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(126px, 1fr));
  gap: 8px;
}

.terminal-theme-card {
  display: grid;
  gap: 7px;
  padding: 7px;
  border: 1px solid var(--au-line);
  border-radius: 10px;
  background: var(--au-bg);
  color: var(--au-text);
  font: 12px/1.3 var(--au-font);
  text-align: left;
  cursor: pointer;
  transition: border-color 140ms ease, background-color 140ms ease, box-shadow 140ms ease;
}

.terminal-theme-card:hover {
  border-color: var(--au-text-tertiary);
}

.terminal-theme-card:focus-visible {
  outline: none;
  border-color: var(--au-accent);
  box-shadow: var(--au-control-focus-shadow);
}

.terminal-theme-card[data-active] {
  border-color: var(--au-accent);
  box-shadow: inset 0 0 0 1px var(--au-accent);
}

.terminal-theme-card-thumb {
  display: flex;
  flex-direction: column;
  height: 40px;
  overflow: hidden;
  border: 1px solid;
  border-radius: 6px;
}

.terminal-theme-card-foot {
  display: grid;
  gap: 4px;
  min-width: 0;
}

.terminal-theme-stage {
  overflow: hidden;
  border: 1px solid;
  border-radius: 10px;
  font: var(--kona-code-font-size, 12px)/1.55 var(--au-font-mono);
  transition: background-color 140ms ease, border-color 140ms ease, color 140ms ease;
}

.terminal-theme-stage-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 5px 8px;
  border-bottom: 1px solid;
  font: 11px/1 var(--au-font);
}

.terminal-theme-stage-tab {
  padding: 3px 8px;
  border: 1px solid;
  border-radius: 5px;
  font-weight: 500;
}

.terminal-theme-stage-path {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-family: var(--au-font-mono);
}

.terminal-theme-stage-body {
  display: grid;
  gap: 2px;
  padding: 9px 12px;
}

.terminal-theme-stage-line {
  display: flex;
  align-items: center;
  gap: 6px;
  white-space: nowrap;
  overflow: hidden;
}

.terminal-theme-stage-selection {
  padding: 0 2px;
  border-radius: 2px;
}

.terminal-theme-stage-cursor {
  display: inline-block;
  width: 7px;
  height: 14px;
  border-radius: 1px;
}
</style>
