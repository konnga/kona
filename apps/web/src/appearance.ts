import { t, liveI18n } from './i18n'
export type AppearanceMode = 'light' | 'dark'
export type ThemeMode = 'system' | AppearanceMode
export type AppearanceDensity = 'compact' | 'comfortable' | 'spacious'

export interface AppearanceSyntaxPalette {
  keyword: string
  string: string
  number: string
  function: string
}

export interface AppearancePalette {
  accent: string
  background: string
  foreground: string
  uiFont: string
  codeFont: string
  contrast: number
  presetId?: string | undefined
  syntax?: AppearanceSyntaxPalette | undefined
}

export interface SavedAppearanceTheme {
  id: string
  name: string
  mode: AppearanceMode
  palette: AppearancePalette
}

export interface AppearancePreset {
  id: string
  name: string
  mode: AppearanceMode
  palette: AppearancePalette
}

export interface AppearancePreferences {
  light: AppearancePalette
  dark: AppearancePalette
  uiFontSize: number
  codeFontSize: number
  pointerCursors: boolean
  density: AppearanceDensity
  codeLigatures: boolean
  customThemes: SavedAppearanceTheme[]
}

export const UI_FONTS = liveI18n(() => ([
  { value: "-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif", label: t('系统默认') },
  { value: "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif", label: 'Inter' },
  { value: "Arial, 'Helvetica Neue', sans-serif", label: 'Arial' },
  { value: "Georgia, 'Times New Roman', serif", label: 'Georgia' },
  { value: "'SF Pro Text', -apple-system, sans-serif", label: 'SF Pro Text' },
]))

export const CODE_FONTS = liveI18n(() => ([
  { value: 'ui-monospace, SFMono-Regular, Menlo, monospace', label: t('系统等宽') },
  { value: "'SF Mono', Menlo, Monaco, monospace", label: 'SF Mono' },
  { value: "'JetBrains Mono', Menlo, monospace", label: 'JetBrains Mono' },
  { value: "'Fira Code', Menlo, monospace", label: 'Fira Code' },
  { value: "Consolas, 'Cascadia Code', monospace", label: 'Consolas' },
]))

const DEFAULT_LIGHT_SYNTAX: AppearanceSyntaxPalette = {
  keyword: '#8a349b',
  string: '#237a47',
  number: '#b35c14',
  function: '#2563c9',
}

const DEFAULT_DARK_SYNTAX: AppearanceSyntaxPalette = {
  keyword: '#d48be6',
  string: '#6bd197',
  number: '#f0ab5e',
  function: '#7db7ff',
}

export const DEFAULT_APPEARANCE: AppearancePreferences = {
  light: {
    accent: '#006adc', background: '#f7f7f8', foreground: '#242424',
    uiFont: UI_FONTS[0]!.value, codeFont: CODE_FONTS[0]!.value, contrast: 45,
    presetId: 'light-default', syntax: { ...DEFAULT_LIGHT_SYNTAX },
  },
  dark: {
    accent: '#409cff', background: '#181818', foreground: '#ededed',
    uiFont: UI_FONTS[0]!.value, codeFont: CODE_FONTS[0]!.value, contrast: 60,
    presetId: 'dark-default', syntax: { ...DEFAULT_DARK_SYNTAX },
  },
  uiFontSize: 15,
  codeFontSize: 12,
  pointerCursors: true,
  density: 'comfortable',
  codeLigatures: true,
  customThemes: [],
}

export const APPEARANCE_PRESETS: readonly AppearancePreset[] = liveI18n(() => ([
  {
    id: 'light-default',
    name: t('默认浅色'),
    mode: 'light',
    palette: { ...DEFAULT_APPEARANCE.light, presetId: 'light-default', syntax: { ...DEFAULT_LIGHT_SYNTAX } },
  },
  {
    id: 'light-paper',
    name: t('暖纸'),
    mode: 'light',
    palette: {
      accent: '#b45309', background: '#f6f2ea', foreground: '#292524',
      uiFont: UI_FONTS[0]!.value, codeFont: CODE_FONTS[0]!.value, contrast: 50,
      presetId: 'light-paper',
      syntax: { keyword: '#9a3412', string: '#2f6f4e', number: '#b45309', function: '#1d5f8a' },
    },
  },
  {
    id: 'light-mist',
    name: t('清雾蓝'),
    mode: 'light',
    palette: {
      accent: '#2563eb', background: '#f3f6fb', foreground: '#1e293b',
      uiFont: UI_FONTS[0]!.value, codeFont: CODE_FONTS[0]!.value, contrast: 50,
      presetId: 'light-mist',
      syntax: { keyword: '#7c3aed', string: '#0f766e', number: '#c2410c', function: '#1d4ed8' },
    },
  },
  {
    id: 'light-sage',
    name: t('护眼微绿'),
    mode: 'light',
    palette: {
      accent: '#15803d', background: '#f1f6f2', foreground: '#1b2a22',
      uiFont: UI_FONTS[0]!.value, codeFont: CODE_FONTS[0]!.value, contrast: 50,
      presetId: 'light-sage',
      syntax: { keyword: '#7e3af2', string: '#15803d', number: '#b45309', function: '#0369a1' },
    },
  },
  {
    id: 'light-high-contrast',
    name: t('高对比浅色'),
    mode: 'light',
    palette: {
      accent: '#0050c8', background: '#ffffff', foreground: '#0a0a0a',
      uiFont: UI_FONTS[0]!.value, codeFont: CODE_FONTS[0]!.value, contrast: 85,
      presetId: 'light-high-contrast',
      syntax: { keyword: '#7c1fa2', string: '#0b6b33', number: '#a64400', function: '#0047ab' },
    },
  },
  {
    id: 'dark-default',
    name: t('默认深色'),
    mode: 'dark',
    palette: { ...DEFAULT_APPEARANCE.dark, presetId: 'dark-default', syntax: { ...DEFAULT_DARK_SYNTAX } },
  },
  {
    id: 'dark-midnight',
    name: t('暗夜蓝'),
    mode: 'dark',
    palette: {
      accent: '#60a5fa', background: '#111827', foreground: '#e5edf8',
      uiFont: UI_FONTS[0]!.value, codeFont: CODE_FONTS[0]!.value, contrast: 65,
      presetId: 'dark-midnight',
      syntax: { keyword: '#c084fc', string: '#5eead4', number: '#fbbf24', function: '#60a5fa' },
    },
  },
  {
    id: 'dark-oled',
    name: t('纯黑 OLED'),
    mode: 'dark',
    palette: {
      accent: '#38bdf8', background: '#000000', foreground: '#f5f5f5',
      uiFont: UI_FONTS[0]!.value, codeFont: CODE_FONTS[0]!.value, contrast: 75,
      presetId: 'dark-oled',
      syntax: { keyword: '#e879f9', string: '#4ade80', number: '#fb923c', function: '#38bdf8' },
    },
  },
  {
    id: 'dark-warm',
    name: t('暖碳'),
    mode: 'dark',
    palette: {
      accent: '#f59e0b', background: '#1c1917', foreground: '#f5f0e6',
      uiFont: UI_FONTS[0]!.value, codeFont: CODE_FONTS[0]!.value, contrast: 60,
      presetId: 'dark-warm',
      syntax: { keyword: '#f472b6', string: '#86efac', number: '#fbbf24', function: '#93c5fd' },
    },
  },
  {
    id: 'dark-high-contrast',
    name: t('高对比深色'),
    mode: 'dark',
    palette: {
      accent: '#66b2ff', background: '#0a0a0a', foreground: '#ffffff',
      uiFont: UI_FONTS[0]!.value, codeFont: CODE_FONTS[0]!.value, contrast: 90,
      presetId: 'dark-high-contrast',
      syntax: { keyword: '#e5a4ff', string: '#7ef2ad', number: '#ffc370', function: '#88c9ff' },
    },
  },
]))

const colorValue = /^#[0-9a-f]{6}$/i
const clamp = (value: unknown, minimum: number, maximum: number, fallback: number) =>
  typeof value === 'number' && Number.isFinite(value) ? Math.min(maximum, Math.max(minimum, Math.round(value))) : fallback

export function sanitizeFontFamily(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback
  const trimmed = value.trim()
  if (!trimmed || trimmed.length > 160 || /[;{}<>\\]/.test(trimmed)) return fallback
  return trimmed
}

export function formatCustomFontStack(fontName: string, kind: 'ui' | 'code'): string {
  const clean = fontName.trim().replace(/["';{}<>\\]/g, '')
  if (!clean) return kind === 'code' ? CODE_FONTS[0]!.value : UI_FONTS[0]!.value
  if (clean.includes(',')) return sanitizeFontFamily(clean, kind === 'code' ? CODE_FONTS[0]!.value : UI_FONTS[0]!.value)
  const quoted = /\s/.test(clean) ? `'${clean}'` : clean
  return kind === 'code'
    ? `${quoted}, ui-monospace, SFMono-Regular, Menlo, monospace`
    : `${quoted}, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif`
}

export function parseColorInput(raw: string): string | null {
  const trimmed = raw.trim()
  if (/^#[0-9a-f]{6}$/i.test(trimmed)) return trimmed.toLowerCase()
  if (/^[0-9a-f]{6}$/i.test(trimmed)) return '#' + trimmed.toLowerCase()
  const short = /^#?([0-9a-f]{3})$/i.exec(trimmed)
  if (short) {
    const [r, g, b] = short[1]!.split('')
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase()
  }
  const rgbMatch = /^rgba?\(\s*(\d{1,3})\s*[, ]\s*(\d{1,3})\s*[, ]\s*(\d{1,3})(?:\s*[,/]\s*[\d.%]+)?\s*\)$/i.exec(trimmed)
  if (rgbMatch) {
    const channels = [rgbMatch[1], rgbMatch[2], rgbMatch[3]].map(Number)
    if (channels.every(c => Number.isFinite(c) && c >= 0 && c <= 255)) {
      return '#' + channels.map(c => c.toString(16).padStart(2, '0')).join('')
    }
  }
  return null
}

function sanitizeSyntax(value: unknown, fallback?: AppearanceSyntaxPalette): AppearanceSyntaxPalette | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return fallback ? { ...fallback } : undefined
  const input = value as Record<string, unknown>
  const base = fallback ?? DEFAULT_LIGHT_SYNTAX
  const pick = (key: keyof AppearanceSyntaxPalette) =>
    typeof input[key] === 'string' && colorValue.test(input[key] as string) ? (input[key] as string).toLowerCase() : base[key]
  return { keyword: pick('keyword'), string: pick('string'), number: pick('number'), function: pick('function') }
}

export function sanitizeAppearancePalette(value: unknown, fallback: AppearancePalette): AppearancePalette {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { ...fallback, ...(fallback.syntax ? { syntax: { ...fallback.syntax } } : {}) }
  const input = value as Record<string, unknown>
  const color = (key: 'accent' | 'background' | 'foreground') => typeof input[key] === 'string' && colorValue.test(input[key] as string) ? (input[key] as string).toLowerCase() : fallback[key]
  const presetId = typeof input.presetId === 'string' && input.presetId.trim() ? input.presetId.trim().slice(0, 64) : undefined
  const syntax = sanitizeSyntax(input.syntax, fallback.syntax)
  return {
    accent: color('accent'),
    background: color('background'),
    foreground: color('foreground'),
    uiFont: sanitizeFontFamily(input.uiFont, fallback.uiFont),
    codeFont: sanitizeFontFamily(input.codeFont, fallback.codeFont),
    contrast: clamp(input.contrast, 0, 100, fallback.contrast),
    ...(presetId ? { presetId } : {}),
    ...(syntax ? { syntax } : {}),
  }
}

function sanitizeSavedThemes(value: unknown): SavedAppearanceTheme[] {
  if (!Array.isArray(value)) return []
  const result: SavedAppearanceTheme[] = []
  const seen = new Set<string>()
  for (const item of value) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const record = item as Record<string, unknown>
    const id = typeof record.id === 'string' ? record.id.trim().slice(0, 64) : ''
    const name = typeof record.name === 'string' ? record.name.trim().slice(0, 40) : ''
    const mode = record.mode === 'light' || record.mode === 'dark' ? record.mode : null
    if (!id || !name || !mode || seen.has(id)) continue
    seen.add(id)
    result.push({ id, name, mode, palette: sanitizeAppearancePalette(record.palette, DEFAULT_APPEARANCE[mode]) })
    if (result.length >= 24) break
  }
  return result
}

export function sanitizeAppearance(value: unknown): AppearancePreferences {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return structuredClone(DEFAULT_APPEARANCE)
  const input = value as Record<string, unknown>
  const density: AppearanceDensity = input.density === 'compact' || input.density === 'spacious' ? input.density : 'comfortable'
  return {
    light: sanitizeAppearancePalette(input.light, DEFAULT_APPEARANCE.light),
    dark: sanitizeAppearancePalette(input.dark, DEFAULT_APPEARANCE.dark),
    uiFontSize: clamp(input.uiFontSize, 12, 20, DEFAULT_APPEARANCE.uiFontSize),
    codeFontSize: clamp(input.codeFontSize, 10, 20, DEFAULT_APPEARANCE.codeFontSize),
    pointerCursors: typeof input.pointerCursors === 'boolean' ? input.pointerCursors : DEFAULT_APPEARANCE.pointerCursors,
    density,
    codeLigatures: typeof input.codeLigatures === 'boolean' ? input.codeLigatures : DEFAULT_APPEARANCE.codeLigatures,
    customThemes: sanitizeSavedThemes(input.customThemes),
  }
}

export function readAppearance(): AppearancePreferences {
  try {
    const saved = localStorage.getItem('kona.appearance')
    return saved ? sanitizeAppearance(JSON.parse(saved)) : structuredClone(DEFAULT_APPEARANCE)
  } catch {
    return structuredClone(DEFAULT_APPEARANCE)
  }
}

function rgb(hex: string): [number, number, number] {
  return [1, 3, 5].map(offset => Number.parseInt(hex.slice(offset, offset + 2), 16)) as [number, number, number]
}

export function luminance(hex: string): number {
  return rgb(hex).map(value => value / 255).map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4).reduce((total, value, index) => total + value * [0.2126, 0.7152, 0.0722][index]!, 0)
}

export function contrastRatio(hexA: string, hexB: string): number {
  const lumA = luminance(hexA)
  const lumB = luminance(hexB)
  const lighter = Math.max(lumA, lumB)
  const darker = Math.min(lumA, lumB)
  return (lighter + 0.05) / (darker + 0.05)
}

export function contrastingText(hex: string): string {
  const lightRatio = 1.05 / (luminance(hex) + 0.05)
  const darkRatio = (luminance(hex) + 0.05) / 0.05
  return lightRatio >= darkRatio ? '#ffffff' : '#000000'
}

export function readableForeground(background: string, currentForeground: string): string {
  if (contrastRatio(background, currentForeground) >= 4.5) return currentForeground
  const preferLight = luminance(background) < 0.25
  const candidates = preferLight ? ['#ededed', '#f5f5f5', '#ffffff'] : ['#242424', '#161616', '#000000']
  return candidates.find(candidate => contrastRatio(background, candidate) >= 7) ?? contrastingText(background)
}

export function isPaletteDefault(mode: AppearanceMode, palette: AppearancePalette): boolean {
  const base = DEFAULT_APPEARANCE[mode]
  return palette.accent === base.accent
    && palette.background === base.background
    && palette.foreground === base.foreground
    && palette.uiFont === base.uiFont
    && palette.codeFont === base.codeFont
    && palette.contrast === base.contrast
}

export function isInterfaceDefault(preferences: AppearancePreferences): boolean {
  return preferences.uiFontSize === DEFAULT_APPEARANCE.uiFontSize
    && preferences.codeFontSize === DEFAULT_APPEARANCE.codeFontSize
    && preferences.pointerCursors === DEFAULT_APPEARANCE.pointerCursors
    && preferences.density === DEFAULT_APPEARANCE.density
    && preferences.codeLigatures === DEFAULT_APPEARANCE.codeLigatures
}

export function matchesPreset(palette: AppearancePalette, preset: AppearancePalette): boolean {
  return palette.accent === preset.accent
    && palette.background === preset.background
    && palette.foreground === preset.foreground
    && palette.contrast === preset.contrast
}

export function serializeAppearanceTheme(mode: AppearanceMode, preferences: AppearancePreferences, paired = false): string {
  if (paired) {
    return JSON.stringify({
      format: 'kona-appearance-theme',
      version: 2,
      light: preferences.light,
      dark: preferences.dark,
    }, null, 2)
  }
  return JSON.stringify({
    format: 'kona-appearance-theme',
    version: 1,
    mode,
    settings: preferences[mode],
  }, null, 2)
}

export type AppearanceImportResult =
  | { ok: true; kind: 'single'; mode: AppearanceMode; palette: AppearancePalette }
  | { ok: true; kind: 'paired'; light: AppearancePalette; dark: AppearancePalette }
  | { ok: false; message: string }

export function parseAppearanceThemeImport(raw: string, expectedMode: AppearanceMode, current: AppearancePreferences): AppearanceImportResult {
  try {
    const payload = JSON.parse(raw) as Record<string, unknown>
    if (!payload || typeof payload !== 'object' || payload.format !== 'kona-appearance-theme') {
      return { ok: false, message: t('配置格式不匹配，需要 kona-appearance-theme JSON。') }
    }
    if (payload.version === 2 && payload.light && typeof payload.light === 'object' && payload.dark && typeof payload.dark === 'object') {
      return {
        ok: true,
        kind: 'paired',
        light: sanitizeAppearancePalette(payload.light, current.light),
        dark: sanitizeAppearancePalette(payload.dark, current.dark),
      }
    }
    if (payload.version === 1 && payload.mode === expectedMode && payload.settings && typeof payload.settings === 'object') {
      return {
        ok: true,
        kind: 'single',
        mode: expectedMode,
        palette: sanitizeAppearancePalette(payload.settings, current[expectedMode]),
      }
    }
    return { ok: false, message: t('配置版本或主题类型不匹配（当前为') + (expectedMode === 'dark' ? t('深色') : t('浅色')) + t('主题）。') }
  } catch {
    return { ok: false, message: t('配置无法读取，请检查 JSON 格式。') }
  }
}

export function appearanceSyntax(mode: AppearanceMode, palette: AppearancePalette): AppearanceSyntaxPalette {
  return palette.syntax ?? (mode === 'dark' ? DEFAULT_DARK_SYNTAX : DEFAULT_LIGHT_SYNTAX)
}

export function terminalThemeColors(mode: AppearanceMode, preferences: AppearancePreferences) {
  const palette = preferences[mode]
  const dark = mode === 'dark'
  const syntax = appearanceSyntax(mode, palette)
  return {
    background: palette.background,
    foreground: palette.foreground,
    cursor: palette.accent,
    cursorAccent: contrastingText(palette.accent),
    selectionBackground: dark ? `${palette.accent}44` : `${palette.accent}33`,
    black: dark ? '#262626' : '#1f2328',
    red: dark ? '#ff7b72' : '#cf222e',
    green: syntax.string,
    yellow: syntax.number,
    blue: syntax.function,
    magenta: syntax.keyword,
    cyan: dark ? '#56d4dd' : '#1b7c83',
    white: dark ? '#d4d4d4' : '#6e7781',
    brightBlack: dark ? '#6e7681' : '#57606a',
    brightRed: dark ? '#ffa198' : '#a40e26',
    brightGreen: dark ? '#7ee787' : '#1a7f37',
    brightYellow: dark ? '#f2cc60' : '#9a6700',
    brightBlue: dark ? '#79c0ff' : '#0969da',
    brightMagenta: dark ? '#d2a8ff' : '#8250df',
    brightCyan: dark ? '#76e3ea' : '#3192aa',
    brightWhite: dark ? '#ffffff' : '#24292f',
  }
}

export function appearanceStyle(mode: AppearanceMode, preferences: AppearancePreferences): Record<string, string> {
  const palette = preferences[mode]
  const light = mode === 'light'
  const c = clamp(palette.contrast, 0, 100, light ? 45 : 60) / 100
  const primaryInk = Math.round(82 + c * 18)
  const secondaryInk = Math.round(38 + c * 52)
  const tertiaryInk = Math.round(28 + c * 50)
  const lineInk = Number((2 + c * 6 + c * c * 26).toFixed(1))
  const controlBorderInk = Number((lineInk + 3 + c * 9).toFixed(1))
  const controlHoverBorderInk = Number((lineInk + 10 + c * 14).toFixed(1))
  const choiceBorderInk = Math.round(16 + c * 42)
  const surfaceInk = Number((2 + c * 12).toFixed(1))
  const surfaceMutedInk = Number(((light ? 3 : 5) + c * (light ? 11 : 15)).toFixed(1))
  const surfaceRaisedInk = Number((4 + c * 17).toFixed(1))
  const lightSurfaceWhite = Math.round(18 + c * 74)
  const lightRaisedWhite = Math.round(32 + c * 64)
  const selectionAlpha = Math.round((light ? 8 : 13) + c * (light ? 12 : 16))
  const hoverInk = Number(((light ? 2.5 : 4) + c * (light ? 5 : 8)).toFixed(1))
  const pressedInk = Number(((light ? 6 : 10) + c * (light ? 7 : 10)).toFixed(1))
  const itemHoverInk = Number(((light ? 3.5 : 5) + c * (light ? 7 : 10)).toFixed(1))
  const onAccent = contrastingText(palette.accent)
  const syntax = appearanceSyntax(mode, palette)
  const text = primaryInk >= 100
    ? palette.foreground
    : 'color-mix(in srgb, ' + palette.foreground + ' ' + primaryInk + '%, ' + palette.background + ')'
  const surface = light
    ? 'color-mix(in srgb, ' + palette.background + ' ' + (100 - lightSurfaceWhite) + '%, #ffffff ' + lightSurfaceWhite + '%)'
    : 'color-mix(in srgb, ' + palette.background + ' ' + (100 - surfaceInk) + '%, ' + palette.foreground + ' ' + surfaceInk + '%)'
  const surfaceMuted = 'color-mix(in srgb, ' + palette.background + ' ' + (100 - surfaceMutedInk) + '%, ' + palette.foreground + ' ' + surfaceMutedInk + '%)'
  const surfaceRaised = light
    ? 'color-mix(in srgb, ' + palette.background + ' ' + (100 - lightRaisedWhite) + '%, #ffffff ' + lightRaisedWhite + '%)'
    : 'color-mix(in srgb, ' + palette.background + ' ' + (100 - surfaceRaisedInk) + '%, ' + palette.foreground + ' ' + surfaceRaisedInk + '%)'
  const menuSurface = light
    ? 'color-mix(in srgb, ' + palette.background + ' ' + Math.round(62 - c * 42) + '%, #ffffff ' + Math.round(38 + c * 42) + '%)'
    : surfaceRaised
  return {
    '--au-accent': palette.accent,
    '--au-accent-hover': 'color-mix(in srgb, ' + palette.accent + ' 88%, ' + (light ? '#000000' : '#ffffff') + ')',
    '--au-accent-subtle': 'color-mix(in srgb, ' + palette.accent + ' ' + (light ? 12 : 18) + '%, ' + palette.background + ')',
    '--au-accent-border': 'color-mix(in srgb, ' + palette.accent + ' ' + Math.round(24 + c * 26) + '%, transparent)',
    '--au-accent-text': 'color-mix(in srgb, ' + palette.accent + ' 88%, ' + (light ? '#000000' : '#ffffff') + ')',
    '--au-on-accent': onAccent,
    '--au-action-accent-start': 'color-mix(in srgb, ' + palette.accent + ' 96%, #ffffff)',
    '--au-action-accent-end': 'color-mix(in srgb, ' + palette.accent + ' 82%, #000000)',
    '--au-action-foreground': onAccent,
    '--au-bg': palette.background,
    '--au-surface': surface,
    '--au-surface-muted': surfaceMuted,
    '--au-surface-raised': surfaceRaised,
    '--au-surface-inset': surfaceMuted,
    '--au-surface-code': 'color-mix(in srgb, ' + palette.foreground + ' ' + Number(((light ? 3 : 5) + c * (light ? 4 : 6)).toFixed(1)) + '%, ' + surface + ')',
    '--au-field-inactive-surface': surfaceMuted,
    '--au-text': text,
    '--au-text-secondary': 'color-mix(in srgb, ' + palette.foreground + ' ' + secondaryInk + '%, ' + palette.background + ')',
    '--au-text-tertiary': 'color-mix(in srgb, ' + palette.foreground + ' ' + tertiaryInk + '%, ' + palette.background + ')',
    '--au-line': 'color-mix(in srgb, ' + palette.foreground + ' ' + lineInk + '%, transparent)',
    '--au-selection-surface': 'color-mix(in srgb, ' + palette.accent + ' ' + selectionAlpha + '%, ' + surface + ')',
    '--au-focus': 'color-mix(in srgb, ' + palette.accent + ' ' + Math.round(52 + c * 32) + '%, transparent)',
    '--au-control-focus-shadow': '0 0 0 3px color-mix(in srgb, ' + palette.accent + ' ' + (light ? 18 : 22) + '%, transparent)',
    '--au-control-surface': surface,
    '--au-control-border': 'color-mix(in srgb, ' + palette.foreground + ' ' + controlBorderInk + '%, transparent)',
    '--au-control-hover': 'color-mix(in srgb, ' + palette.foreground + ' ' + hoverInk + '%, ' + surface + ')',
    '--au-control-hover-border': 'color-mix(in srgb, ' + palette.foreground + ' ' + controlHoverBorderInk + '%, transparent)',
    '--au-control-pressed': 'color-mix(in srgb, ' + palette.foreground + ' ' + pressedInk + '%, ' + surface + ')',
    '--au-control-track': surfaceMuted,
    '--au-progress-track': 'color-mix(in srgb, ' + palette.foreground + ' ' + Math.round((light ? 7 : 10) + c * (light ? 9 : 14)) + '%, ' + palette.background + ')',
    '--au-avatar-surface': 'color-mix(in srgb, ' + palette.foreground + ' ' + Math.round((light ? 8 : 12) + c * (light ? 8 : 12)) + '%, ' + palette.background + ')',
    '--au-choice-border': 'color-mix(in srgb, ' + palette.foreground + ' ' + choiceBorderInk + '%, ' + surface + ')',
    '--au-card-hover': 'color-mix(in srgb, ' + palette.foreground + ' ' + Number(((light ? 2 : 4) + c * (light ? 4 : 6)).toFixed(1)) + '%, ' + surface + ')',
    '--au-item-hover': 'color-mix(in srgb, ' + palette.foreground + ' ' + itemHoverInk + '%, transparent)',
    '--au-menu-surface': menuSurface,
    '--au-menu-hover': 'color-mix(in srgb, ' + palette.accent + ' ' + Math.round((light ? 8 : 13) + c * (light ? 8 : 12)) + '%, ' + menuSurface + ')',
    '--au-popover-surface': menuSurface,
    '--au-picker-surface': menuSurface,
    '--au-calendar-range': 'color-mix(in srgb, ' + palette.accent + ' ' + selectionAlpha + '%, ' + surface + ')',
    '--au-font': palette.uiFont,
    '--au-font-mono': palette.codeFont,
    '--au-type-body': preferences.uiFontSize + 'px',
    '--au-type-control': preferences.uiFontSize + 'px',
    '--au-type-caption': Math.max(12, preferences.uiFontSize - 2) + 'px',
    '--kona-code-font-size': preferences.codeFontSize + 'px',
    '--kona-code-ligatures': preferences.codeLigatures ? 'normal' : 'none',
    '--kona-code-keyword': syntax.keyword,
    '--kona-code-string': syntax.string,
    '--kona-code-number': syntax.number,
    '--kona-code-function': syntax.function,
  }
}

export function appearanceRootStyle(preferences: AppearancePreferences): Record<string, string> {
  const style: Record<string, string> = {
    '--kona-ui-font-size': preferences.uiFontSize + 'px',
    '--kona-code-font-size': preferences.codeFontSize + 'px',
    '--kona-code-ligatures': preferences.codeLigatures ? 'normal' : 'none',
  }
  for (const mode of ['light', 'dark'] as const) {
    for (const [key, value] of Object.entries(appearanceStyle(mode, preferences))) {
      if (key.startsWith('--au-')) style['--kona-' + mode + '-' + key.slice(5)] = value
    }
  }
  return style
}
