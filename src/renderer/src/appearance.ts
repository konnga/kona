export type AppearanceMode = 'light' | 'dark'
export type ThemeMode = 'system' | AppearanceMode

export interface AppearancePalette {
  accent: string
  background: string
  foreground: string
  uiFont: string
  codeFont: string
  contrast: number
  translucentSidebar: boolean
}

export interface AppearancePreferences {
  light: AppearancePalette
  dark: AppearancePalette
  uiFontSize: number
  codeFontSize: number
  pointerCursors: boolean
}

export const UI_FONTS = [
  { value: "-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif", label: '系统默认' },
  { value: "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif", label: 'Inter' },
  { value: "Arial, 'Helvetica Neue', sans-serif", label: 'Arial' },
  { value: "Georgia, 'Times New Roman', serif", label: 'Georgia' },
  { value: "'SF Pro Text', -apple-system, sans-serif", label: 'SF Pro Text' },
]

export const CODE_FONTS = [
  { value: 'ui-monospace, SFMono-Regular, Menlo, monospace', label: '系统等宽' },
  { value: "'SF Mono', Menlo, Monaco, monospace", label: 'SF Mono' },
  { value: "'JetBrains Mono', Menlo, monospace", label: 'JetBrains Mono' },
  { value: "'Fira Code', Menlo, monospace", label: 'Fira Code' },
  { value: "Consolas, 'Cascadia Code', monospace", label: 'Consolas' },
]

export const DEFAULT_APPEARANCE: AppearancePreferences = {
  light: {
    accent: '#006adc', background: '#f7f7f8', foreground: '#242424',
    uiFont: UI_FONTS[0]!.value, codeFont: CODE_FONTS[0]!.value, contrast: 45, translucentSidebar: false,
  },
  dark: {
    accent: '#409cff', background: '#181818', foreground: '#ededed',
    uiFont: UI_FONTS[0]!.value, codeFont: CODE_FONTS[0]!.value, contrast: 60, translucentSidebar: false,
  },
  uiFontSize: 15,
  codeFontSize: 12,
  pointerCursors: true,
}

const colorValue = /^#[0-9a-f]{6}$/i
const clamp = (value: unknown, minimum: number, maximum: number, fallback: number) =>
  typeof value === 'number' && Number.isFinite(value) ? Math.min(maximum, Math.max(minimum, Math.round(value))) : fallback

export function sanitizeAppearancePalette(value: unknown, fallback: AppearancePalette): AppearancePalette {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { ...fallback }
  const input = value as Record<string, unknown>
  const color = (key: 'accent' | 'background' | 'foreground') => typeof input[key] === 'string' && colorValue.test(input[key] as string) ? (input[key] as string).toLowerCase() : fallback[key]
  return {
    accent: color('accent'),
    background: color('background'),
    foreground: color('foreground'),
    uiFont: typeof input.uiFont === 'string' && UI_FONTS.some(font => font.value === input.uiFont) ? input.uiFont : fallback.uiFont,
    codeFont: typeof input.codeFont === 'string' && CODE_FONTS.some(font => font.value === input.codeFont) ? input.codeFont : fallback.codeFont,
    contrast: clamp(input.contrast, 0, 100, fallback.contrast),
    translucentSidebar: typeof input.translucentSidebar === 'boolean' ? input.translucentSidebar : fallback.translucentSidebar,
  }
}

export function sanitizeAppearance(value: unknown): AppearancePreferences {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return structuredClone(DEFAULT_APPEARANCE)
  const input = value as Record<string, unknown>
  return {
    light: sanitizeAppearancePalette(input.light, DEFAULT_APPEARANCE.light),
    dark: sanitizeAppearancePalette(input.dark, DEFAULT_APPEARANCE.dark),
    uiFontSize: clamp(input.uiFontSize, 12, 20, DEFAULT_APPEARANCE.uiFontSize),
    codeFontSize: clamp(input.codeFontSize, 10, 20, DEFAULT_APPEARANCE.codeFontSize),
    pointerCursors: typeof input.pointerCursors === 'boolean' ? input.pointerCursors : DEFAULT_APPEARANCE.pointerCursors,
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

function luminance(hex: string): number {
  return rgb(hex).map(value => value / 255).map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4).reduce((total, value, index) => total + value * [0.2126, 0.7152, 0.0722][index]!, 0)
}

function contrastingText(hex: string): string {
  const lightRatio = 1.05 / (luminance(hex) + 0.05)
  const darkRatio = (luminance(hex) + 0.05) / 0.05
  return lightRatio >= darkRatio ? '#ffffff' : '#000000'
}

export function appearanceStyle(mode: AppearanceMode, preferences: AppearancePreferences): Record<string, string> {
  const palette = preferences[mode]
  const light = mode === 'light'
  const secondaryInk = 55 + palette.contrast * 0.22
  const tertiaryInk = secondaryInk - 10
  const lineInk = 5 + palette.contrast * 0.08
  const surfaceInk = light ? 3 : 8
  const onAccent = contrastingText(palette.accent)
  return {
    '--au-accent': palette.accent,
    '--au-accent-text': onAccent,
    '--au-on-accent': onAccent,
    '--au-bg': palette.background,
    '--au-surface': 'color-mix(in srgb, ' + palette.background + ' ' + (100 - surfaceInk) + '%, ' + palette.foreground + ' ' + surfaceInk + '%)',
    '--au-surface-muted': 'color-mix(in srgb, ' + palette.background + ' ' + (light ? 93 : 88) + '%, ' + palette.foreground + ' ' + (light ? 7 : 12) + '%)',
    '--au-surface-raised': 'color-mix(in srgb, ' + palette.background + ' ' + (100 - surfaceInk / 2) + '%, ' + palette.foreground + ' ' + surfaceInk / 2 + '%)',
    '--au-text': palette.foreground,
    '--au-text-secondary': 'color-mix(in srgb, ' + palette.foreground + ' ' + secondaryInk + '%, ' + palette.background + ')',
    '--au-text-tertiary': 'color-mix(in srgb, ' + palette.foreground + ' ' + tertiaryInk + '%, ' + palette.background + ')',
    '--au-line': 'color-mix(in srgb, ' + palette.foreground + ' ' + lineInk + '%, transparent)',
    '--au-selection-surface': 'color-mix(in srgb, ' + palette.accent + ' 11%, ' + palette.background + ')',
    '--au-focus': 'color-mix(in srgb, ' + palette.accent + ' 65%, transparent)',
    '--au-control-surface': 'color-mix(in srgb, ' + palette.background + ' 96%, ' + palette.foreground + ' 4%)',
    '--au-control-border': 'color-mix(in srgb, ' + palette.foreground + ' ' + (lineInk + 2) + '%, transparent)',
    '--au-popover-surface': 'color-mix(in srgb, ' + palette.background + ' 94%, ' + palette.foreground + ' 6%)',
    '--au-picker-surface': 'color-mix(in srgb, ' + palette.background + ' 94%, ' + palette.foreground + ' 6%)',
    '--au-font': palette.uiFont,
    '--au-font-mono': palette.codeFont,
    '--au-type-body': preferences.uiFontSize + 'px',
    '--au-type-control': preferences.uiFontSize + 'px',
    '--au-type-caption': Math.max(11, preferences.uiFontSize - 2) + 'px',
    '--kona-code-font-size': preferences.codeFontSize + 'px',
  }
}

export function appearanceRootStyle(preferences: AppearancePreferences): Record<string, string> {
  const style: Record<string, string> = {
    '--kona-ui-font-size': preferences.uiFontSize + 'px',
    '--kona-code-font-size': preferences.codeFontSize + 'px',
  }
  for (const mode of ['light', 'dark'] as const) {
    for (const [key, value] of Object.entries(appearanceStyle(mode, preferences))) {
      if (key.startsWith('--au-')) style['--kona-' + mode + '-' + key.slice(5)] = value
    }
  }
  return style
}
