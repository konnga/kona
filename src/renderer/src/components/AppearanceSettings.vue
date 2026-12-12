<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { AlertTriangle, Check, Copy, Download, Plus, RotateCcw, Upload, X } from '@lucide/vue'
import {
  BButton,
  BColorPicker,
  BDisclosureGroup,
  BSegmentedControl,
  BSelectButton,
  BSlider,
  BSwitch,
  BTextArea,
  BTextField,
} from '@buddy-ui/vue'
import {
  APPEARANCE_PRESETS,
  CODE_FONTS,
  DEFAULT_APPEARANCE,
  UI_FONTS,
  appearanceStyle,
  contrastRatio,
  contrastingText,
  formatCustomFontStack,
  isInterfaceDefault,
  isPaletteDefault,
  matchesPreset,
  parseAppearanceThemeImport,
  parseColorInput,
  readableForeground,
  serializeAppearanceTheme,
  type AppearanceDensity,
  type AppearanceMode,
  type AppearancePalette,
  type AppearancePreferences,
  type SavedAppearanceTheme,
} from '../appearance'
import { useAppToast } from '../toast'
import { TERMINAL_THEMES, isTerminalThemeId } from '../terminal-themes'
import { workbenchPreferences, type UiZoomScale, type UsageDisplayMode } from '../workbench-preferences'

const props = defineProps<{ effectiveTheme: AppearanceMode }>()
const theme = defineModel<'system' | 'light' | 'dark'>('theme', { required: true })
const preferences = defineModel<AppearancePreferences>('preferences', { required: true })

const toast = useAppToast()

const modeMeta: Record<AppearanceMode, { id: AppearanceMode; label: string }> = {
  light: { id: 'light', label: '浅色主题' },
  dark: { id: 'dark', label: '深色主题' },
}
const activeMode = computed(() => modeMeta[props.effectiveTheme])
const activePalette = computed(() => preferences.value[activeMode.value.id])
const previewStyle = computed(() => appearanceStyle(activeMode.value.id, preferences.value))

const presetsForMode = computed(() => APPEARANCE_PRESETS.filter(preset => preset.mode === activeMode.value.id))
const customThemesForMode = computed(() => preferences.value.customThemes.filter(item => item.mode === activeMode.value.id))

const paletteAtDefault = computed(() => isPaletteDefault(activeMode.value.id, activePalette.value))
const interfaceAtDefault = computed(() =>
  isInterfaceDefault(preferences.value)
  && workbenchPreferences.uiZoom === 1
  && workbenchPreferences.reducedMotion === false
  && workbenchPreferences.usageDisplayMode === 'remaining',
)

const currentContrast = computed(() => contrastRatio(activePalette.value.background, activePalette.value.foreground))
const lowContrast = computed(() => currentContrast.value < 4.5)

const importOpen = reactive<Record<AppearanceMode, boolean>>({ light: false, dark: false })
const importJson = reactive<Record<AppearanceMode, string>>({ light: '', dark: '' })
const feedback = reactive<Record<AppearanceMode, string>>({ light: '', dark: '' })
const copiedMode = ref<AppearanceMode | null>(null)
let copiedTimer: ReturnType<typeof setTimeout> | undefined

const savingTheme = ref(false)
const newThemeName = ref('')
const customFontOpen = reactive<{ ui: boolean; code: boolean }>({ ui: false, code: false })
const customFontDraft = reactive<{ ui: string; code: string }>({ ui: '', code: '' })
const fileInput = ref<HTMLInputElement>()
const dragActive = ref(false)

const colorDrafts = reactive({ accent: '', background: '', foreground: '' })
watch(activePalette, palette => {
  colorDrafts.accent = palette.accent.toUpperCase()
  colorDrafts.background = palette.background.toUpperCase()
  colorDrafts.foreground = palette.foreground.toUpperCase()
}, { immediate: true })

const swatches = ['#006adc', '#635bff', '#00916f', '#d97706', '#dc3545', '#1d1d1f', '#ffffff']
const densityOptions: { value: AppearanceDensity; label: string }[] = [
  { value: 'compact', label: '紧凑' },
  { value: 'comfortable', label: '舒适' },
  { value: 'spacious', label: '宽松' },
]

const uiZoomOptions: { value: string; label: string }[] = [
  { value: '0.9', label: '90%' },
  { value: '1', label: '100%' },
  { value: '1.1', label: '110%' },
  { value: '1.25', label: '125%' },
]

const usageDisplayOptions: { value: UsageDisplayMode; label: string }[] = [
  { value: 'remaining', label: '剩余 %' },
  { value: 'used', label: '已用 %' },
]

function updateUiZoom(value: string) {
  const num = Number(value)
  if (num === 0.9 || num === 1 || num === 1.1 || num === 1.25) {
    workbenchPreferences.uiZoom = num as UiZoomScale
  }
}

function primaryFontName(stack: string): string {
  const first = stack.split(',')[0]?.trim() ?? ''
  return first.replace(/^['"]|['"]$/g, '')
}

const terminalThemeOptions = TERMINAL_THEMES.map(item => ({ value: item.id, label: item.label }))
function updateTerminalTheme(value: string) {
  if (isTerminalThemeId(value)) workbenchPreferences.terminalTheme = value
}

const uiFontOptions = computed(() => {
  const current = activePalette.value.uiFont
  if (UI_FONTS.some(item => item.value === current)) return UI_FONTS
  return [...UI_FONTS, { value: current, label: `自定义：${primaryFontName(current)}` }]
})

const codeFontOptions = computed(() => {
  const current = activePalette.value.codeFont
  if (CODE_FONTS.some(item => item.value === current)) return CODE_FONTS
  return [...CODE_FONTS, { value: current, label: `自定义：${primaryFontName(current)}` }]
})

function updatePalette(mode: AppearanceMode, patch: Partial<AppearancePalette>) {
  const nextPalette: AppearancePalette = {
    ...preferences.value[mode],
    ...patch,
  }
  if (!('presetId' in patch) && ('accent' in patch || 'background' in patch || 'foreground' in patch)) {
    delete nextPalette.presetId
  }
  preferences.value = { ...preferences.value, [mode]: nextPalette }
}

function updateGlobal<K extends 'uiFontSize' | 'codeFontSize' | 'pointerCursors' | 'density' | 'codeLigatures'>(
  key: K,
  value: AppearancePreferences[K],
) {
  preferences.value = { ...preferences.value, [key]: value }
}

function clonePalette(palette: AppearancePalette): AppearancePalette {
  return {
    ...palette,
    ...(palette.syntax ? { syntax: { ...palette.syntax } } : {}),
  }
}

function applyPresetPalette(mode: AppearanceMode, palette: AppearancePalette, name: string) {
  const prev = clonePalette(preferences.value[mode])
  preferences.value = {
    ...preferences.value,
    [mode]: {
      ...clonePalette(palette),
      uiFont: preferences.value[mode].uiFont,
      codeFont: preferences.value[mode].codeFont,
      translucentSidebar: preferences.value[mode].translucentSidebar,
    },
  }
  feedback[mode] = ''
  toast.notify({
    title: `已应用「${name}」`,
    duration: 4000,
    action: { label: '撤销', altText: '撤销切换预设主题' },
    onAction: () => {
      preferences.value = { ...preferences.value, [mode]: prev }
    },
  })
}

function saveCustomTheme() {
  const name = newThemeName.value.trim().slice(0, 40)
  if (!name) return
  const mode = activeMode.value.id
  const entry: SavedAppearanceTheme = {
    id: `custom-${Date.now().toString(36)}`,
    name,
    mode,
    palette: clonePalette(preferences.value[mode]),
  }
  preferences.value = {
    ...preferences.value,
    customThemes: [...preferences.value.customThemes, entry].slice(-24),
  }
  newThemeName.value = ''
  savingTheme.value = false
  toast.notify({ title: `已保存主题「${name}」`, tone: 'success', duration: 3000 })
}

function deleteCustomTheme(item: SavedAppearanceTheme) {
  const prev = [...preferences.value.customThemes]
  preferences.value = {
    ...preferences.value,
    customThemes: preferences.value.customThemes.filter(themeItem => themeItem.id !== item.id),
  }
  toast.notify({
    title: `已删除主题「${item.name}」`,
    duration: 5000,
    action: { label: '撤销', altText: '撤销删除自定义主题' },
    onAction: () => {
      preferences.value = { ...preferences.value, customThemes: prev }
    },
  })
}

function fixForegroundContrast() {
  const mode = activeMode.value.id
  const prev = preferences.value[mode].foreground
  const fixed = readableForeground(preferences.value[mode].background, prev)
  updatePalette(mode, { foreground: fixed })
  toast.notify({
    title: '已自动校正前景色以提升可读性',
    duration: 4500,
    action: { label: '撤销', altText: '撤销前景色校正' },
    onAction: () => updatePalette(mode, { foreground: prev }),
  })
}

function commitColorDraft(key: 'accent' | 'background' | 'foreground') {
  const parsed = parseColorInput(colorDrafts[key])
  if (parsed) {
    updatePalette(activeMode.value.id, { [key]: parsed })
    colorDrafts[key] = parsed.toUpperCase()
  } else {
    colorDrafts[key] = activePalette.value[key].toUpperCase()
  }
}

function resetColorDraft(key: 'accent' | 'background' | 'foreground') {
  colorDrafts[key] = activePalette.value[key].toUpperCase()
}

function openCustomFont(kind: 'ui' | 'code') {
  customFontOpen[kind] = !customFontOpen[kind]
  if (customFontOpen[kind]) {
    const current = kind === 'code' ? activePalette.value.codeFont : activePalette.value.uiFont
    customFontDraft[kind] = primaryFontName(current)
  }
}

function applyCustomFont(kind: 'ui' | 'code') {
  const stack = formatCustomFontStack(customFontDraft[kind], kind)
  updatePalette(activeMode.value.id, kind === 'code' ? { codeFont: stack } : { uiFont: stack })
  customFontOpen[kind] = false
}

function resetContrast(mode: AppearanceMode) {
  const prev = preferences.value[mode].contrast
  const target = DEFAULT_APPEARANCE[mode].contrast
  if (prev === target) return
  updatePalette(mode, { contrast: target })
  toast.notify({
    title: `对比度已重置为 ${target}`,
    duration: 4000,
    action: { label: '撤销', altText: '撤销重置对比度' },
    onAction: () => updatePalette(mode, { contrast: prev }),
  })
}

function resetFontSize(key: 'uiFontSize' | 'codeFontSize', label: string) {
  const prev = preferences.value[key]
  const target = DEFAULT_APPEARANCE[key]
  if (prev === target) return
  updateGlobal(key, target)
  toast.notify({
    title: `${label}已重置为 ${target} px`,
    duration: 4000,
    action: { label: '撤销', altText: `撤销重置${label}` },
    onAction: () => updateGlobal(key, prev),
  })
}

function resetPalette(mode: AppearanceMode) {
  const prev = clonePalette(preferences.value[mode])
  preferences.value = { ...preferences.value, [mode]: clonePalette(DEFAULT_APPEARANCE[mode]) }
  feedback[mode] = '已恢复默认外观。'
  toast.notify({
    title: `已恢复默认${modeMeta[mode].label}`,
    duration: 5000,
    action: { label: '撤销', altText: '撤销恢复默认主题' },
    onAction: () => {
      preferences.value = { ...preferences.value, [mode]: prev }
      feedback[mode] = ''
    },
  })
}

function resetInterface() {
  const prev = {
    uiFontSize: preferences.value.uiFontSize,
    codeFontSize: preferences.value.codeFontSize,
    pointerCursors: preferences.value.pointerCursors,
    density: preferences.value.density,
    codeLigatures: preferences.value.codeLigatures,
    uiZoom: workbenchPreferences.uiZoom,
    reducedMotion: workbenchPreferences.reducedMotion,
    usageDisplayMode: workbenchPreferences.usageDisplayMode,
  }
  preferences.value = {
    ...preferences.value,
    uiFontSize: DEFAULT_APPEARANCE.uiFontSize,
    codeFontSize: DEFAULT_APPEARANCE.codeFontSize,
    pointerCursors: DEFAULT_APPEARANCE.pointerCursors,
    density: DEFAULT_APPEARANCE.density,
    codeLigatures: DEFAULT_APPEARANCE.codeLigatures,
  }
  workbenchPreferences.uiZoom = 1
  workbenchPreferences.reducedMotion = false
  workbenchPreferences.usageDisplayMode = 'remaining'
  toast.notify({
    title: '界面设置已恢复默认',
    duration: 5000,
    action: { label: '撤销', altText: '撤销恢复界面默认设置' },
    onAction: () => {
      preferences.value = {
        ...preferences.value,
        uiFontSize: prev.uiFontSize,
        codeFontSize: prev.codeFontSize,
        pointerCursors: prev.pointerCursors,
        density: prev.density,
        codeLigatures: prev.codeLigatures,
      }
      workbenchPreferences.uiZoom = prev.uiZoom
      workbenchPreferences.reducedMotion = prev.reducedMotion
      workbenchPreferences.usageDisplayMode = prev.usageDisplayMode
    },
  })
}

async function copyTheme(mode: AppearanceMode) {
  const text = serializeAppearanceTheme(mode, preferences.value, false)
  try {
    await navigator.clipboard.writeText(text)
    feedback[mode] = ''
    copiedMode.value = mode
    clearTimeout(copiedTimer)
    copiedTimer = setTimeout(() => {
      if (copiedMode.value === mode) copiedMode.value = null
    }, 1600)
  } catch {
    feedback[mode] = '无法访问剪贴板，请使用下方的导入与导出区域。'
    importOpen[mode] = true
    importJson[mode] = text
  }
}

function exportTheme(mode: AppearanceMode, paired = false) {
  importJson[mode] = serializeAppearanceTheme(mode, preferences.value, paired)
  feedback[mode] = paired ? '已展开浅色与深色配色对，可复制或下载。' : '配置已展开，可手动复制。'
}

function downloadTheme(mode: AppearanceMode, paired = false) {
  const text = serializeAppearanceTheme(mode, preferences.value, paired)
  const blob = new Blob([text], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = paired ? 'kona-theme-pair.json' : `kona-theme-${mode}.json`
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
  toast.notify({ title: paired ? '已导出浅深配色对文件' : '已导出主题配置文件', tone: 'success', duration: 3000 })
}

function applyImportText(mode: AppearanceMode, raw: string) {
  const result = parseAppearanceThemeImport(raw, mode, preferences.value)
  if (!result.ok) {
    feedback[mode] = result.message
    return
  }
  const prevLight = clonePalette(preferences.value.light)
  const prevDark = clonePalette(preferences.value.dark)
  if (result.kind === 'paired') {
    preferences.value = { ...preferences.value, light: result.light, dark: result.dark }
    feedback[mode] = '浅色与深色配色对已应用。'
    toast.notify({
      title: '已导入浅色与深色配色对',
      tone: 'success',
      duration: 5000,
      action: { label: '撤销', altText: '撤销导入主题' },
      onAction: () => {
        preferences.value = { ...preferences.value, light: prevLight, dark: prevDark }
      },
    })
  } else {
    preferences.value = { ...preferences.value, [result.mode]: result.palette }
    feedback[mode] = '主题配置已应用。'
    toast.notify({
      title: '主题配置已导入',
      tone: 'success',
      duration: 5000,
      action: { label: '撤销', altText: '撤销导入主题' },
      onAction: () => {
        preferences.value = { ...preferences.value, [result.mode]: result.mode === 'light' ? prevLight : prevDark }
      },
    })
  }
}

function importTheme(mode: AppearanceMode) {
  applyImportText(mode, importJson[mode])
}

async function handleFileLoad(file: File | undefined) {
  if (!file) return
  if (file.size > 128 * 1024) {
    feedback[activeMode.value.id] = '文件过大，请选择有效的主题 JSON 文件。'
    return
  }
  const text = await file.text()
  importJson[activeMode.value.id] = text
  applyImportText(activeMode.value.id, text)
}

function onFileChange(event: Event) {
  const input = event.target as HTMLInputElement
  void handleFileLoad(input.files?.[0])
  input.value = ''
}

function onDrop(event: DragEvent) {
  dragActive.value = false
  const file = event.dataTransfer?.files?.[0]
  if (file) void handleFileLoad(file)
}
</script>

<template>
  <div class="appearance-settings">
    <section class="appearance-theme-mode" data-setting-id="appearance-mode">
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

    <section :key="activeMode.id" class="appearance-theme-panel" :aria-label="activeMode.label">
      <header class="appearance-theme-heading">
        <h2>{{ activeMode.label }}</h2>
        <div class="appearance-heading-actions">
          <BButton size="sm" variant="ghost" :disabled="paletteAtDefault" @click="resetPalette(activeMode.id)">
            <RotateCcw aria-hidden="true" />恢复默认
          </BButton>
          <BButton size="sm" variant="ghost" class="appearance-copy-btn" @click="copyTheme(activeMode.id)">
            <Check v-if="copiedMode === activeMode.id" aria-hidden="true" />
            <Copy v-else aria-hidden="true" />
            <span>{{ copiedMode === activeMode.id ? '已复制' : '复制配置' }}</span>
          </BButton>
        </div>
      </header>

      <div class="appearance-presets" data-setting-id="appearance-presets" role="group" aria-label="主题预设">
        <button
          v-for="preset in presetsForMode"
          :key="preset.id"
          type="button"
          class="appearance-preset-chip"
          :aria-pressed="matchesPreset(activePalette, preset.palette)"
          @click="applyPresetPalette(activeMode.id, preset.palette, preset.name)"
        >
          <span class="appearance-preset-dots" aria-hidden="true">
            <i :style="{ background: preset.palette.background }" />
            <i :style="{ background: preset.palette.foreground }" />
            <i :style="{ background: preset.palette.accent }" />
          </span>
          <span>{{ preset.name }}</span>
        </button>

        <div
          v-for="saved in customThemesForMode"
          :key="saved.id"
          class="appearance-preset-chip appearance-preset-custom"
          :data-active="matchesPreset(activePalette, saved.palette) || undefined"
        >
          <button
            type="button"
            class="appearance-preset-apply"
            :aria-pressed="matchesPreset(activePalette, saved.palette)"
            @click="applyPresetPalette(activeMode.id, saved.palette, saved.name)"
          >
            <span class="appearance-preset-dots" aria-hidden="true">
              <i :style="{ background: saved.palette.background }" />
              <i :style="{ background: saved.palette.foreground }" />
              <i :style="{ background: saved.palette.accent }" />
            </span>
            <span>{{ saved.name }}</span>
          </button>
          <button
            type="button"
            class="appearance-preset-remove"
            :aria-label="`删除主题 ${saved.name}`"
            @click="deleteCustomTheme(saved)"
          >
            <X aria-hidden="true" />
          </button>
        </div>

        <button
          v-if="!savingTheme"
          type="button"
          class="appearance-preset-chip appearance-preset-add"
          @click="savingTheme = true"
        >
          <Plus aria-hidden="true" />
          <span>保存当前</span>
        </button>
      </div>

      <form v-if="savingTheme" class="appearance-save-form" @submit.prevent="saveCustomTheme">
        <BTextField v-model="newThemeName" label="主题名称" placeholder="输入自定义主题名称" hidden-label clearable />
        <BButton size="sm" type="submit" :disabled="!newThemeName.trim()">保存</BButton>
        <BButton size="sm" variant="ghost" type="button" @click="savingTheme = false; newThemeName = ''">取消</BButton>
      </form>

      <div class="appearance-workbench-preview" :style="previewStyle" :data-theme="activeMode.id" data-layout="desktop">
        <aside class="mini-sidebar" :data-translucent="activePalette.translucentSidebar || undefined" aria-hidden="true">
          <div class="mini-traffic"><i /><i /><i /></div>
          <span class="mini-nav-item is-active" />
          <span class="mini-nav-item" />
          <span class="mini-nav-item short" />
        </aside>
        <div class="mini-main">
          <div class="mini-message">
            <span class="mini-message-text">主题实时预览 · 语法高亮与界面层次</span>
            <span class="mini-accent-btn">发送</span>
          </div>
          <div class="appearance-code-preview">
            <code><span class="tok-kw">const</span> <span class="tok-fn">theme</span> = &#123;</code>
            <code>  accent: <b :style="{ background: activePalette.accent, color: contrastingText(activePalette.accent) }">{{ activePalette.accent }}</b>,</code>
            <code>  background: <b :style="{ background: activePalette.background, color: contrastingText(activePalette.background) }">{{ activePalette.background }}</b>,</code>
            <code>  foreground: <b :style="{ background: activePalette.foreground, color: contrastingText(activePalette.foreground) }">{{ activePalette.foreground }}</b>,</code>
            <code>  <span class="tok-str">'ligatures'</span>: <span class="tok-num">100</span> !== <span class="tok-num">0</span> =&gt; <span class="tok-kw">true</span></code>
            <code>&#125;</code>
          </div>
          <div class="mini-diff" aria-hidden="true">
            <span class="mini-diff-del">- border: transparent;</span>
            <span class="mini-diff-add">+ border: 1px solid var(--au-line);</span>
          </div>
        </div>
      </div>

      <div v-if="lowContrast" class="appearance-contrast-warning" role="status">
        <AlertTriangle aria-hidden="true" />
        <span>背景与前景对比度为 {{ currentContrast.toFixed(1) }}:1，低于 4.5:1 可读标准</span>
        <BButton size="sm" variant="ghost" @click="fixForegroundContrast">自动校正前景色</BButton>
      </div>

      <div class="appearance-theme-fields">
        <div class="appearance-setting-row" data-setting-id="appearance-accent">
          <span>强调色</span>
          <BColorPicker :model-value="activePalette.accent" label="强调色" :swatches="swatches" presentation="well" @update:model-value="updatePalette(activeMode.id, { accent: $event })" />
          <input
            v-model="colorDrafts.accent"
            class="appearance-hex-input"
            type="text"
            aria-label="强调色色值"
            spellcheck="false"
            @blur="commitColorDraft('accent')"
            @keydown.enter.prevent="commitColorDraft('accent')"
            @keydown.esc.prevent="resetColorDraft('accent')"
          >
        </div>
        <div class="appearance-setting-row" data-setting-id="appearance-background">
          <span>背景</span>
          <BColorPicker :model-value="activePalette.background" label="背景" :swatches="swatches" presentation="well" @update:model-value="updatePalette(activeMode.id, { background: $event })" />
          <input
            v-model="colorDrafts.background"
            class="appearance-hex-input"
            type="text"
            aria-label="背景色值"
            spellcheck="false"
            @blur="commitColorDraft('background')"
            @keydown.enter.prevent="commitColorDraft('background')"
            @keydown.esc.prevent="resetColorDraft('background')"
          >
        </div>
        <div class="appearance-setting-row" data-setting-id="appearance-foreground">
          <span>前景</span>
          <BColorPicker :model-value="activePalette.foreground" label="前景" :swatches="swatches" presentation="well" @update:model-value="updatePalette(activeMode.id, { foreground: $event })" />
          <input
            v-model="colorDrafts.foreground"
            class="appearance-hex-input"
            type="text"
            aria-label="前景色值"
            spellcheck="false"
            @blur="commitColorDraft('foreground')"
            @keydown.enter.prevent="commitColorDraft('foreground')"
            @keydown.esc.prevent="resetColorDraft('foreground')"
          >
        </div>
        <div class="appearance-setting-row appearance-font-row" data-setting-id="appearance-ui-font">
          <div class="appearance-row-label">
            <span>界面字体</span>
            <span class="appearance-font-sample" :style="{ fontFamily: activePalette.uiFont }">Aa 界面预览 0123</span>
          </div>
          <div class="appearance-font-controls">
            <BSelectButton :model-value="activePalette.uiFont" label="界面字体" :options="uiFontOptions" @update:model-value="updatePalette(activeMode.id, { uiFont: $event })" />
            <BButton size="sm" variant="ghost" @click="openCustomFont('ui')">{{ customFontOpen.ui ? '收起' : '自定义' }}</BButton>
          </div>
          <form v-if="customFontOpen.ui" class="appearance-custom-font-form" @submit.prevent="applyCustomFont('ui')">
            <BTextField v-model="customFontDraft.ui" label="自定义界面字体" placeholder="输入本机已安装字体名称，如 PingFang SC" hidden-label />
            <BButton size="sm" type="submit">应用</BButton>
          </form>
        </div>
        <div class="appearance-setting-row appearance-font-row" data-setting-id="appearance-code-font">
          <div class="appearance-row-label">
            <span>代码字体</span>
            <code class="appearance-font-sample mono" :style="{ fontFamily: activePalette.codeFont, fontVariantLigatures: preferences.codeLigatures ? 'normal' : 'none' }">0O 1lI =&gt; !== === -&gt;</code>
          </div>
          <div class="appearance-font-controls">
            <BSelectButton :model-value="activePalette.codeFont" label="代码字体" :options="codeFontOptions" @update:model-value="updatePalette(activeMode.id, { codeFont: $event })" />
            <BButton size="sm" variant="ghost" @click="openCustomFont('code')">{{ customFontOpen.code ? '收起' : '自定义' }}</BButton>
          </div>
          <form v-if="customFontOpen.code" class="appearance-custom-font-form" @submit.prevent="applyCustomFont('code')">
            <BTextField v-model="customFontDraft.code" label="自定义代码字体" placeholder="输入本机等宽字体，如 Maple Mono" hidden-label />
            <BButton size="sm" type="submit">应用</BButton>
          </form>
        </div>
        <div class="appearance-setting-row" data-setting-id="appearance-code-ligatures">
          <span>代码连字</span>
          <BSwitch :model-value="preferences.codeLigatures" label="代码连字" @update:model-value="updateGlobal('codeLigatures', $event)" />
        </div>
        <div class="appearance-setting-row" data-setting-id="appearance-terminal-theme">
          <span>终端配色</span>
          <BSelectButton :model-value="workbenchPreferences.terminalTheme" label="终端配色" :options="terminalThemeOptions" @update:model-value="updateTerminalTheme" />
        </div>
        <div
          class="appearance-setting-row appearance-contrast-row"
          data-setting-id="appearance-contrast"
          title="双击滑块恢复默认对比度"
          @dblclick="resetContrast(activeMode.id)"
        >
          <BSlider :model-value="activePalette.contrast" label="对比度" :min="0" :max="100" :step="5" :value-text="String(activePalette.contrast)" @update:model-value="updatePalette(activeMode.id, { contrast: $event })" />
        </div>
        <div class="appearance-setting-row" data-setting-id="appearance-translucent-sidebar">
          <div class="appearance-row-label">
            <span>半透明侧边栏</span>
            <p class="appearance-row-hint">在 macOS 上启用系统级毛玻璃侧边栏材质</p>
          </div>
          <BSwitch :model-value="activePalette.translucentSidebar" label="半透明侧边栏" @update:model-value="updatePalette(activeMode.id, { translucentSidebar: $event })" />
        </div>
        <div class="appearance-import-row" data-setting-id="appearance-import-export">
          <BDisclosureGroup v-model:open="importOpen[activeMode.id]" label="导入与导出主题" variant="plain" class="appearance-import-disclosure">
            <div
              class="appearance-import"
              :data-drag="dragActive || undefined"
              @dragover.prevent="dragActive = true"
              @dragleave.self="dragActive = false"
              @drop.prevent="onDrop"
            >
              <input ref="fileInput" type="file" accept="application/json,.json" hidden @change="onFileChange">
              <div class="appearance-import-toolbar">
                <BButton size="sm" variant="ghost" @click="fileInput?.click()"><Upload aria-hidden="true" />导入文件</BButton>
                <BButton size="sm" variant="ghost" @click="downloadTheme(activeMode.id, false)"><Download aria-hidden="true" />下载当前</BButton>
                <BButton size="sm" variant="ghost" @click="downloadTheme(activeMode.id, true)"><Download aria-hidden="true" />下载配色对</BButton>
                <BButton size="sm" variant="ghost" @click="exportTheme(activeMode.id, false)">生成配置</BButton>
              </div>
              <BTextArea v-model="importJson[activeMode.id]" label="主题 JSON" hidden-label placeholder="粘贴单主题或浅/深配色对 JSON，或将 .json 文件拖放到此处" :rows="5" class="appearance-json-input" />
              <div class="appearance-import-footer">
                <span v-if="feedback[activeMode.id]" class="appearance-import-status" role="status">{{ feedback[activeMode.id] }}</span>
                <BButton size="sm" variant="primary" :disabled="!importJson[activeMode.id].trim()" @click="importTheme(activeMode.id)">导入并应用</BButton>
              </div>
            </div>
          </BDisclosureGroup>
        </div>
      </div>
    </section>

    <section class="appearance-global-settings">
      <header class="appearance-theme-heading">
        <h2>界面</h2>
        <BButton size="sm" variant="ghost" :disabled="interfaceAtDefault" @click="resetInterface">
          <RotateCcw aria-hidden="true" />恢复默认
        </BButton>
      </header>
      <div class="appearance-theme-fields">
        <div class="appearance-setting-row" data-setting-id="appearance-density">
          <span>界面密度</span>
          <BSegmentedControl :model-value="preferences.density" label="界面密度" :options="densityOptions" @update:model-value="updateGlobal('density', $event as AppearanceDensity)" />
        </div>
        <div class="appearance-setting-row" data-setting-id="appearance-ui-zoom">
          <span>界面缩放</span>
          <BSegmentedControl :model-value="String(workbenchPreferences.uiZoom)" label="界面缩放" :options="uiZoomOptions" @update:model-value="updateUiZoom" />
        </div>
        <div
          class="appearance-setting-row appearance-contrast-row"
          data-setting-id="appearance-ui-font-size"
          title="双击滑块恢复默认字号"
          @dblclick="resetFontSize('uiFontSize', '界面字号')"
        >
          <BSlider :model-value="preferences.uiFontSize" label="界面字号" :min="12" :max="20" :step="1" :value-text="preferences.uiFontSize + ' px'" @update:model-value="updateGlobal('uiFontSize', $event)" />
        </div>
        <div
          class="appearance-setting-row appearance-contrast-row"
          data-setting-id="appearance-code-font-size"
          title="双击滑块恢复默认代码字号"
          @dblclick="resetFontSize('codeFontSize', '代码字号')"
        >
          <BSlider :model-value="preferences.codeFontSize" label="代码字号" :min="10" :max="20" :step="1" :value-text="preferences.codeFontSize + ' px'" @update:model-value="updateGlobal('codeFontSize', $event)" />
        </div>
        <div class="appearance-setting-row" data-setting-id="appearance-usage-display">
          <span>状态栏额度显示</span>
          <BSegmentedControl v-model="workbenchPreferences.usageDisplayMode" label="状态栏额度显示" :options="usageDisplayOptions" />
        </div>
        <div class="appearance-setting-row" data-setting-id="appearance-reduced-motion">
          <span>减少动态效果</span>
          <BSwitch v-model="workbenchPreferences.reducedMotion" label="减少动态效果" />
        </div>
        <div class="appearance-setting-row" data-setting-id="appearance-pointer-cursors">
          <span>交互控件使用指针光标</span>
          <BSwitch :model-value="preferences.pointerCursors" label="交互控件使用指针光标" @update:model-value="updateGlobal('pointerCursors', $event)" />
        </div>
      </div>
    </section>
  </div>
</template>

<style scoped>
.appearance-settings { display: grid; gap: 24px; }
.appearance-settings h2 { margin: 0 0 12px; font-size: 13px; font-weight: 600; color: var(--au-text-secondary); }
.appearance-theme-mode, .appearance-theme-panel, .appearance-global-settings { min-width: 0; }
.appearance-theme-heading { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 10px; }
.appearance-theme-heading h2 { margin: 0; }
.appearance-heading-actions { display: flex; align-items: center; gap: 4px; }
.appearance-copy-btn { min-width: 88px; justify-content: center; }
.appearance-modes { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px; }
.appearance-choice.au-button { flex-direction: column; gap: 10px; min-width: 0; height: auto; padding: 0; border: 0; background: transparent; box-shadow: none; white-space: normal; font-weight: 400; }
.appearance-choice.au-button:hover, .appearance-choice.au-button:active { background: transparent; }
.appearance-frame { display: block; width: 100%; padding: 3px; border: 2px solid transparent; border-radius: 14px; transition: border-color 140ms ease; }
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

.appearance-presets { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-bottom: 14px; }
.appearance-preset-chip {
  display: inline-flex; align-items: center; gap: 6px;
  height: 30px; padding: 0 10px;
  border: 1px solid var(--au-line); border-radius: 999px;
  background: var(--au-surface); color: var(--au-text-secondary);
  font: 12px/1 var(--au-font); cursor: pointer;
  transition: border-color 140ms ease, background-color 140ms ease, color 140ms ease;
}
.appearance-preset-chip:hover { border-color: var(--au-text-tertiary); color: var(--au-text); }
.appearance-preset-chip[aria-pressed='true'],
.appearance-preset-custom[data-active] {
  border-color: var(--au-accent);
  background: var(--au-accent-subtle, var(--au-selection-surface));
  color: var(--au-text);
  font-weight: 600;
}
.appearance-preset-custom { padding: 0 4px 0 10px; gap: 2px; }
.appearance-preset-apply { display: inline-flex; align-items: center; gap: 6px; height: 100%; padding: 0; border: 0; background: transparent; color: inherit; font: inherit; cursor: pointer; }
.appearance-preset-remove { display: inline-flex; align-items: center; justify-content: center; width: 20px; height: 20px; padding: 0; border: 0; border-radius: 999px; background: transparent; color: var(--au-text-tertiary); cursor: pointer; }
.appearance-preset-remove:hover { background: var(--au-surface-muted); color: var(--au-text); }
.appearance-preset-remove svg, .appearance-preset-add svg { width: 12px; height: 12px; }
.appearance-preset-add { border-style: dashed; }
.appearance-preset-dots { display: inline-flex; align-items: center; }
.appearance-preset-dots > i { display: block; width: 9px; height: 9px; border-radius: 999px; border: 1px solid color-mix(in srgb, var(--au-text) 22%, transparent); }
.appearance-preset-dots > i + i { margin-left: -3px; }
.appearance-save-form { display: flex; align-items: center; gap: 8px; margin-bottom: 14px; }
.appearance-save-form > :first-child { flex: 1; min-width: 0; }

.appearance-workbench-preview {
  display: grid; grid-template-columns: 76px minmax(0, 1fr);
  margin: 0 0 14px; overflow: hidden;
  border: 1px solid var(--au-line); border-radius: 12px;
  background: var(--au-bg); color: var(--au-text);
  font-family: var(--au-font);
}
.mini-sidebar {
  display: flex; flex-direction: column; gap: 6px; padding: 10px 8px;
  border-right: 1px solid var(--au-line);
  background: var(--au-surface-muted);
}
.mini-sidebar[data-translucent] {
  background: color-mix(in srgb, var(--au-bg) 72%, transparent);
  backdrop-filter: blur(12px);
}
.mini-traffic { display: flex; gap: 4px; margin-bottom: 4px; }
.mini-traffic > i { display: block; width: 6px; height: 6px; border-radius: 999px; background: var(--au-text-tertiary); opacity: .45; }
.mini-nav-item { display: block; height: 7px; border-radius: 4px; background: var(--au-line); }
.mini-nav-item.is-active { background: var(--au-accent); opacity: .85; }
.mini-nav-item.short { width: 64%; }
.mini-main { display: grid; gap: 8px; padding: 10px 12px; background: var(--au-surface); min-width: 0; }
.mini-message { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 12px; color: var(--au-text); }
.mini-message-text { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mini-accent-btn {
  flex: none; padding: 2px 8px; border-radius: 6px;
  background: var(--au-accent); color: var(--au-on-accent, #ffffff);
  font-size: 11px; font-weight: 500;
}
.appearance-code-preview {
  display: grid; gap: 3px; padding: 8px 10px;
  border: 1px solid var(--au-line); border-radius: 8px;
  background: var(--au-bg); color: var(--au-text-secondary);
  font: var(--kona-code-font-size, 12px)/1.5 var(--au-font-mono);
  font-variant-ligatures: var(--kona-code-ligatures, normal);
}
.appearance-code-preview code { white-space: pre-wrap; word-break: break-word; }
.appearance-code-preview code b {
  padding: 1px 5px; border-radius: 4px;
  border: 1px solid color-mix(in srgb, currentColor 22%, transparent);
  font-weight: 500;
}
.appearance-code-preview .tok-kw { color: var(--kona-code-keyword); }
.appearance-code-preview .tok-str { color: var(--kona-code-string); }
.appearance-code-preview .tok-num { color: var(--kona-code-number); }
.appearance-code-preview .tok-fn { color: var(--kona-code-function); }
.mini-diff { display: grid; gap: 2px; font: 11px/1.45 var(--au-font-mono); }
.mini-diff-del { padding: 1px 6px; border-radius: 4px; background: color-mix(in srgb, #e5484d 14%, transparent); color: var(--au-text); }
.mini-diff-add { padding: 1px 6px; border-radius: 4px; background: color-mix(in srgb, #30a46c 16%, transparent); color: var(--au-text); }

.appearance-contrast-warning {
  display: flex; align-items: center; gap: 8px; flex-wrap: wrap;
  margin-bottom: 14px; padding: 8px 12px;
  border: 1px solid color-mix(in srgb, #d97706 40%, var(--au-line));
  border-radius: 10px;
  background: color-mix(in srgb, #d97706 10%, var(--au-surface));
  color: var(--au-text); font-size: 12px;
}
.appearance-contrast-warning svg { flex: none; width: 15px; height: 15px; color: #d97706; }
.appearance-contrast-warning > span { flex: 1; min-width: 180px; }

.appearance-theme-fields { overflow: hidden; border: 1px solid var(--au-line); border-radius: 12px; background: var(--au-surface); }
.appearance-setting-row { display: flex; align-items: center; justify-content: space-between; gap: 14px; min-height: 54px; padding: 10px 14px; border-bottom: 1px solid var(--au-line); }
.appearance-setting-row:last-child { border-bottom: 0; }
.appearance-setting-row > span:first-child { flex: 1; min-width: 0; }
.appearance-row-label { display: grid; gap: 2px; flex: 1; min-width: 0; }
.appearance-row-hint { margin: 0; color: var(--au-text-secondary); font-size: 12px; line-height: 1.4; }
.appearance-font-sample { color: var(--au-text-secondary); font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.appearance-font-row { flex-wrap: wrap; }
.appearance-font-controls { display: flex; align-items: center; gap: 6px; flex: none; max-width: 64%; }
.appearance-font-controls > .au-select-button { width: min(230px, 100%); }
.appearance-custom-font-form { display: flex; align-items: center; gap: 8px; flex: 1 0 100%; padding-top: 6px; }
.appearance-custom-font-form > :first-child { flex: 1; min-width: 0; }
.appearance-hex-input {
  flex: none; width: 78px; height: 28px; padding: 0 7px;
  border: 1px solid transparent; border-radius: 6px;
  background: transparent; color: var(--au-text-secondary);
  font: 12px var(--au-font-mono); text-align: right;
  transition: border-color 140ms ease, background-color 140ms ease, color 140ms ease, box-shadow 140ms ease;
}
.appearance-hex-input:hover { border-color: var(--au-line); background: var(--au-surface-muted); color: var(--au-text); }
.appearance-hex-input:focus { outline: none; border-color: var(--au-accent); background: var(--au-bg); color: var(--au-text); box-shadow: var(--au-control-focus-shadow); }
.appearance-setting-row > .au-color-picker[data-presentation='well'] { flex: none; }
.appearance-setting-row > :deep(.au-color-picker[data-presentation='well'] > .au-field-label) { display: none; }
.appearance-setting-row > .au-select-button { width: min(280px, 56%); }
.appearance-contrast-row { min-height: 76px; }
.appearance-contrast-row .au-slider { width: 100%; }
.appearance-import-row { min-width: 0; }
.appearance-import-disclosure :deep(> .au-disclosure-trigger) {
  min-height: 50px;
  padding: 10px 14px;
  border-radius: 0;
  font-weight: 400;
  color: var(--au-text);
}
.appearance-import-disclosure :deep(> .au-disclosure-content) {
  padding: 2px 14px 14px;
}
.appearance-import {
  display: grid;
  gap: 10px;
  border-radius: 8px;
  transition: background-color 140ms ease;
}
.appearance-import[data-drag] {
  padding: 10px;
  outline: 1.5px dashed var(--au-accent);
  outline-offset: -1px;
  background: var(--au-accent-subtle, var(--au-selection-surface));
}
.appearance-import-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
  margin-inline-start: -8px;
}
.appearance-import-toolbar .lucide {
  width: 14px;
  height: 14px;
}
.appearance-json-input :deep(textarea) {
  font: 12px/1.55 var(--au-font-mono);
  background: var(--au-bg);
}
.appearance-import-footer {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 10px;
}
.appearance-import-status {
  margin-inline-end: auto;
  color: var(--au-text-secondary);
  font-size: 12px;
}

@media (max-width: 767px) {
  .appearance-modes { gap: 8px; }
  .appearance-choice.au-button { gap: 6px; }
  .appearance-label { font-size: 13px; }
  .appearance-window > span { height: 3px; }
  .appearance-workbench-preview { grid-template-columns: 52px minmax(0, 1fr); }
  .appearance-setting-row { gap: 9px; padding-inline: 10px; font-size: 13px; }
  .appearance-import-disclosure :deep(> .au-disclosure-trigger) { padding-inline: 10px; font-size: 13px; }
  .appearance-import-disclosure :deep(> .au-disclosure-content) { padding: 0 10px 10px; }
  .appearance-font-controls { max-width: 100%; }
  .appearance-setting-row > .au-select-button { width: 64%; font-size: 12px; }
}
@media (prefers-reduced-motion: reduce) {
  .appearance-frame, .appearance-preset-chip, .appearance-hex-input, .appearance-import { transition: none; }
}
</style>
