<script setup lang="ts">
import { reactive } from 'vue'
import { BButton, BColorPicker, BDisclosureGroup, BSelectButton, BSlider, BSwitch, BTextArea } from '@buddy-ui/vue'
import {
  CODE_FONTS,
  DEFAULT_APPEARANCE,
  UI_FONTS,
  sanitizeAppearancePalette,
  type AppearanceMode,
  type AppearancePalette,
  type AppearancePreferences,
} from '../appearance'

const theme = defineModel<'system' | 'light' | 'dark'>('theme', { required: true })
const preferences = defineModel<AppearancePreferences>('preferences', { required: true })
const modes: Array<{ id: AppearanceMode; label: string; layers: string[] }> = [
  { id: 'light', label: '浅色主题', layers: ['light'] },
  { id: 'dark', label: '深色主题', layers: ['dark'] },
]
const importOpen = reactive<Record<AppearanceMode, boolean>>({ light: false, dark: false })
const importJson = reactive<Record<AppearanceMode, string>>({ light: '', dark: '' })
const feedback = reactive<Record<AppearanceMode, string>>({ light: '', dark: '' })
const swatches = ['#006adc', '#635bff', '#00916f', '#d97706', '#dc3545', '#1d1d1f', '#ffffff']

function updatePalette(mode: AppearanceMode, patch: Partial<AppearancePalette>) {
  preferences.value = { ...preferences.value, [mode]: { ...preferences.value[mode], ...patch } }
}

function updateGlobal(key: 'uiFontSize' | 'codeFontSize' | 'pointerCursors', value: number | boolean) {
  preferences.value = { ...preferences.value, [key]: value }
}

function resetPalette(mode: AppearanceMode) {
  updatePalette(mode, { ...DEFAULT_APPEARANCE[mode] })
  feedback[mode] = '已恢复默认外观。'
}

function resetInterface() {
  preferences.value = {
    ...preferences.value,
    uiFontSize: DEFAULT_APPEARANCE.uiFontSize,
    codeFontSize: DEFAULT_APPEARANCE.codeFontSize,
    pointerCursors: DEFAULT_APPEARANCE.pointerCursors,
  }
}

async function copyTheme(mode: AppearanceMode) {
  const payload = { format: 'kona-appearance-theme', version: 1, mode, settings: preferences.value[mode] }
  try {
    await navigator.clipboard.writeText(JSON.stringify(payload, null, 2))
    feedback[mode] = '主题配置已复制。'
  } catch {
    feedback[mode] = '无法访问剪贴板，请使用下方的导入和复制区域。'
  }
}

function exportTheme(mode: AppearanceMode) {
  const payload = { format: 'kona-appearance-theme', version: 1, mode, settings: preferences.value[mode] }
  importJson[mode] = JSON.stringify(payload, null, 2)
  feedback[mode] = '配置已展开，可手动复制。'
}

function importTheme(mode: AppearanceMode) {
  try {
    const payload = JSON.parse(importJson[mode]) as Record<string, unknown>
    if (payload.format !== 'kona-appearance-theme' || payload.version !== 1 || payload.mode !== mode || !payload.settings || typeof payload.settings !== 'object') {
      feedback[mode] = '配置格式或主题类型不匹配。'
      return
    }
    updatePalette(mode, sanitizeAppearancePalette(payload.settings, preferences.value[mode]))
    feedback[mode] = '主题配置已应用。'
  } catch {
    feedback[mode] = '配置无法读取，请检查 JSON 格式。'
  }
}
</script>

<template>
  <div class="appearance-settings">
    <section class="appearance-theme-mode">
      <h2>主题</h2>
      <div class="appearance-modes" role="group" aria-label="外观模式">
        <BButton v-for="mode in [
          { value: 'system', label: '跟随系统', layers: ['light', 'dark'] },
          { value: 'light', label: '浅色', layers: ['light'] },
          { value: 'dark', label: '深色', layers: ['dark'] },
        ]" :key="mode.value" variant="ghost" class="appearance-choice" :aria-pressed="theme === mode.value" @click="theme = mode.value as 'system' | 'light' | 'dark'">
          <span class="appearance-frame" aria-hidden="true">
            <span class="appearance-preview" :data-split="mode.value === 'system' || undefined">
              <span v-for="layer in mode.layers" :key="layer" class="appearance-mock" :data-theme="layer" data-layout="desktop">
                <span class="appearance-window"><span /><span /><span /><span /></span>
              </span>
            </span>
          </span>
          <span class="appearance-label">{{ mode.label }}</span>
        </BButton>
      </div>
    </section>

    <section v-for="mode in modes" :key="mode.id" class="appearance-theme-panel" :aria-label="mode.label">
      <header class="appearance-theme-heading">
        <h2>{{ mode.label }}</h2>
        <div class="appearance-heading-actions">
          <BButton size="sm" variant="ghost" @click="resetPalette(mode.id)">恢复默认</BButton>
          <BButton size="sm" variant="ghost" @click="copyTheme(mode.id)">复制配置</BButton>
        </div>
      </header>
      <div class="appearance-code-preview" :data-theme="mode.id" data-layout="desktop">
        <code>const theme = {</code>
        <code><span>  accent: </span><b :style="{ background: preferences[mode.id].accent }">{{ preferences[mode.id].accent }}</b></code>
        <code><span>  background: </span><b :style="{ background: preferences[mode.id].background }">{{ preferences[mode.id].background }}</b></code>
        <code><span>  foreground: </span><b :style="{ background: preferences[mode.id].foreground }">{{ preferences[mode.id].foreground }}</b></code>
        <code>};</code>
      </div>
      <div class="appearance-theme-fields">
        <div class="appearance-setting-row">
          <span>强调色</span>
          <BColorPicker :model-value="preferences[mode.id].accent" label="强调色" :swatches="swatches" presentation="well" @update:model-value="updatePalette(mode.id, { accent: $event })" />
          <code>{{ preferences[mode.id].accent.toUpperCase() }}</code>
        </div>
        <div class="appearance-setting-row">
          <span>背景</span>
          <BColorPicker :model-value="preferences[mode.id].background" label="背景" :swatches="swatches" presentation="well" @update:model-value="updatePalette(mode.id, { background: $event })" />
          <code>{{ preferences[mode.id].background.toUpperCase() }}</code>
        </div>
        <div class="appearance-setting-row">
          <span>前景</span>
          <BColorPicker :model-value="preferences[mode.id].foreground" label="前景" :swatches="swatches" presentation="well" @update:model-value="updatePalette(mode.id, { foreground: $event })" />
          <code>{{ preferences[mode.id].foreground.toUpperCase() }}</code>
        </div>
        <div class="appearance-setting-row">
          <span>界面字体</span>
          <BSelectButton :model-value="preferences[mode.id].uiFont" label="界面字体" :options="UI_FONTS" @update:model-value="updatePalette(mode.id, { uiFont: $event })" />
        </div>
        <div class="appearance-setting-row">
          <span>代码字体</span>
          <BSelectButton :model-value="preferences[mode.id].codeFont" label="代码字体" :options="CODE_FONTS" @update:model-value="updatePalette(mode.id, { codeFont: $event })" />
        </div>
        <div class="appearance-setting-row appearance-contrast-row">
          <BSlider :model-value="preferences[mode.id].contrast" label="对比度" :min="0" :max="100" :step="5" :value-text="String(preferences[mode.id].contrast)" @update:model-value="updatePalette(mode.id, { contrast: $event })" />
        </div>
        <div class="appearance-setting-row">
          <span>半透明侧边栏</span>
          <BSwitch :model-value="preferences[mode.id].translucentSidebar" label="半透明侧边栏" @update:model-value="updatePalette(mode.id, { translucentSidebar: $event })" />
        </div>
      </div>
      <BDisclosureGroup v-model:open="importOpen[mode.id]" label="导入主题配置" variant="plain">
        <div class="appearance-import">
          <BTextArea v-model="importJson[mode.id]" label="主题 JSON" :rows="7" />
          <div class="appearance-actions">
            <BButton size="sm" variant="ghost" @click="exportTheme(mode.id)">显示可复制配置</BButton>
            <BButton size="sm" :disabled="!importJson[mode.id].trim()" @click="importTheme(mode.id)">导入并应用</BButton>
          </div>
        </div>
      </BDisclosureGroup>
      <p v-if="feedback[mode.id]" class="muted" role="status">{{ feedback[mode.id] }}</p>
    </section>

    <section class="appearance-global-settings">
      <header class="appearance-theme-heading"><h2>界面</h2><BButton size="sm" variant="ghost" @click="resetInterface">恢复默认</BButton></header>
      <div class="appearance-setting-row appearance-contrast-row">
        <BSlider :model-value="preferences.uiFontSize" label="界面字号" :min="12" :max="20" :step="1" :value-text="preferences.uiFontSize + ' px'" @update:model-value="updateGlobal('uiFontSize', $event)" />
      </div>
      <div class="appearance-setting-row appearance-contrast-row">
        <BSlider :model-value="preferences.codeFontSize" label="代码字号" :min="10" :max="20" :step="1" :value-text="preferences.codeFontSize + ' px'" @update:model-value="updateGlobal('codeFontSize', $event)" />
      </div>
      <div class="appearance-setting-row">
        <span>交互控件使用指针光标</span>
        <BSwitch :model-value="preferences.pointerCursors" label="交互控件使用指针光标" @update:model-value="updateGlobal('pointerCursors', $event)" />
      </div>
    </section>
  </div>
</template>

<style scoped>
.appearance-settings { display: grid; gap: 24px; }
.appearance-settings h2 { margin: 0 0 14px; font-size: 14px; font-weight: 600; }
.appearance-theme-mode, .appearance-theme-panel, .appearance-global-settings { min-width: 0; }
.appearance-theme-heading { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.appearance-theme-heading h2 { margin: 0; }
.appearance-heading-actions { display: flex; align-items: center; gap: 4px; }
.appearance-modes { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px; }
.appearance-choice.au-button { flex-direction: column; gap: 10px; min-width: 0; height: auto; padding: 0; border: 0; background: transparent; box-shadow: none; white-space: normal; font-weight: 400; }
.appearance-choice.au-button:hover, .appearance-choice.au-button:active { background: transparent; }
.appearance-frame { display: block; width: 100%; padding: 3px; border: 2px solid transparent; border-radius: 14px; }
.appearance-choice:hover .appearance-frame { border-color: var(--au-line); }
.appearance-choice[aria-pressed='true'] .appearance-frame { border-color: var(--au-text); }
.appearance-preview { position: relative; display: block; aspect-ratio: 4 / 3; overflow: hidden; border: 1px solid var(--au-line); border-radius: 9px; }
.appearance-mock { position: absolute; inset: 0; display: flex; flex-direction: column; padding: 10% 8% 0; background: var(--au-selection-surface); }
.appearance-mock::before { content: ''; flex: none; width: 34%; height: 4px; margin: 0 auto 8%; border-radius: 4px; background: var(--au-text-tertiary); opacity: .35; }
.appearance-window { display: flex; flex: 1; flex-direction: column; justify-content: space-evenly; padding: 6% 8%; border-radius: 8px 8px 0 0; background: var(--au-surface); }
.appearance-window > span { display: block; height: 5px; width: 76%; border-radius: 1px; background: var(--au-selection-surface); }
.appearance-window > span:first-child { width: 44%; }
.appearance-window > span:nth-child(3) { width: 58%; }
.appearance-window > span:last-child { width: 70%; }
.appearance-preview[data-split] [data-theme='light'] { clip-path: inset(0 50% 0 0); }
.appearance-preview[data-split] [data-theme='dark'] { clip-path: inset(0 0 0 50%); }
.appearance-label { color: var(--au-text-secondary); }
.appearance-choice[aria-pressed='true'] .appearance-label { color: var(--au-text); font-weight: 600; }
.appearance-code-preview { display: grid; gap: 5px; margin: 16px 0; padding: 12px 14px; border: 1px solid var(--au-line); border-radius: 10px; background: var(--au-surface-muted); color: var(--au-text-secondary); font: 12px/1.55 var(--au-font-mono); }
.appearance-code-preview code { white-space: pre-wrap; }
.appearance-code-preview code b { padding: 1px 4px; border-radius: 3px; color: var(--au-text); font-weight: 400; }
.appearance-theme-fields { overflow: hidden; border: 1px solid var(--au-line); border-radius: 12px; }
.appearance-setting-row { display: flex; align-items: center; justify-content: space-between; gap: 14px; min-height: 56px; padding: 10px 14px; border-bottom: 1px solid var(--au-line); }
.appearance-setting-row:last-child { border-bottom: 0; }
.appearance-setting-row > span:first-child { flex: 1; min-width: 0; }
.appearance-setting-row > code { flex: none; color: var(--au-text-secondary); font: 12px var(--au-font-mono); }
.appearance-setting-row > .au-color-picker[data-presentation='well'] { flex: none; }
.appearance-setting-row > :deep(.au-color-picker[data-presentation='well'] > .au-field-label) { display: none; }
.appearance-setting-row > .au-select-button { width: min(280px, 56%); }
.appearance-contrast-row { min-height: 78px; }
.appearance-contrast-row .au-slider { width: 100%; }
.appearance-import { display: grid; gap: 10px; padding: 12px 0; }
.appearance-actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; }
.appearance-theme-panel > .muted { margin: 8px 0 0; }
@media (max-width: 767px) {
  .appearance-modes { gap: 8px; }
  .appearance-choice.au-button { gap: 6px; }
  .appearance-label { font-size: 13px; }
  .appearance-window > span { height: 3px; }
  .appearance-setting-row { gap: 9px; padding-inline: 10px; font-size: 13px; }
  .appearance-setting-row > .au-select-button { width: 64%; font-size: 12px; }
}
</style>
