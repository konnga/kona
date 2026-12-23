import { t, liveI18n } from './i18n'
import { ref } from 'vue'
import type { ITheme } from '@xterm/xterm'
import {
  contrastingText,
  terminalThemeColors,
  type AppearanceMode,
  type AppearancePreferences,
} from './appearance'

export type TerminalThemeId =
  | 'auto'
  | 'tokyo-night'
  | 'gruvbox-dark'
  | 'catppuccin-mocha'
  | 'github-dark'
  | 'catppuccin-latte'
  | 'rose-pine-dawn'

export interface TerminalChromeTokens {
  appearance: AppearanceMode
  background: string
  headerBg: string
  tabActiveBg: string
  border: string
  foreground: string
  muted: string
  accent: string
  hover: string
  scrollbarThumb: string
}

export interface TerminalThemePreset {
  id: TerminalThemeId
  label: string
  appearance: 'auto' | AppearanceMode
  swatches?: readonly [string, string, string, string, string]
  chrome?: TerminalChromeTokens
  theme?: ITheme
}

export interface ResolvedTerminalTheme {
  id: TerminalThemeId
  isAuto: boolean
  theme: ITheme
  background: string
  chrome: TerminalChromeTokens
}

/** Shared transient hover/focus preview for live terminal feedback. */
export const terminalThemePreview = ref<TerminalThemeId | null>(null)

export const TERMINAL_THEMES: readonly TerminalThemePreset[] = liveI18n(() => ([
  {
    id: 'auto',
    label: t('跟随应用主题'),
    appearance: 'auto',
  },
  {
    id: 'tokyo-night',
    label: 'Tokyo Night',
    appearance: 'dark',
    swatches: ['#f7768e', '#9ece6a', '#e0af68', '#7aa2f7', '#bb9af7'],
    chrome: {
      appearance: 'dark',
      background: '#1a1b26',
      headerBg: '#16161e',
      tabActiveBg: '#1a1b26',
      border: '#292e42',
      foreground: '#d5defc',
      muted: '#828bb8',
      accent: '#7aa2f7',
      hover: '#24283b',
      scrollbarThumb: '#565f89',
    },
    theme: {
      background: '#1a1b26',
      foreground: '#d5defc',
      cursor: '#7aa2f7',
      cursorAccent: '#1a1b26',
      selectionBackground: '#33467caa',
      selectionForeground: '#e4ebff',
      black: '#15161e',
      red: '#f7768e',
      green: '#9ece6a',
      yellow: '#e0af68',
      blue: '#7aa2f7',
      magenta: '#bb9af7',
      cyan: '#7dcfff',
      white: '#b4bce0',
      brightBlack: '#68719c',
      brightRed: '#ff899d',
      brightGreen: '#9fe044',
      brightYellow: '#faba4a',
      brightBlue: '#8db0ff',
      brightMagenta: '#c7a9ff',
      brightCyan: '#a4daff',
      brightWhite: '#e4ebff',
    },
  },
  {
    id: 'gruvbox-dark',
    label: 'Gruvbox Dark',
    appearance: 'dark',
    swatches: ['#fb4934', '#b8bb26', '#fabd2f', '#83a598', '#d3869b'],
    chrome: {
      appearance: 'dark',
      background: '#282828',
      headerBg: '#1d2021',
      tabActiveBg: '#282828',
      border: '#3c3836',
      foreground: '#f2e5bc',
      muted: '#bdae93',
      accent: '#fabd2f',
      hover: '#32302f',
      scrollbarThumb: '#665c54',
    },
    theme: {
      background: '#282828',
      foreground: '#f2e5bc',
      cursor: '#fabd2f',
      cursorAccent: '#282828',
      selectionBackground: '#504945cc',
      selectionForeground: '#fbf1c7',
      black: '#282828',
      red: '#fb4934',
      green: '#b8bb26',
      yellow: '#fabd2f',
      blue: '#83a598',
      magenta: '#d3869b',
      cyan: '#8ec07c',
      white: '#d5c4a1',
      brightBlack: '#a89984',
      brightRed: '#ff6c59',
      brightGreen: '#c8cc38',
      brightYellow: '#ffd14c',
      brightBlue: '#95b9ac',
      brightMagenta: '#e298ad',
      brightCyan: '#a2d390',
      brightWhite: '#fbf1c7',
    },
  },
  {
    id: 'catppuccin-mocha',
    label: 'Catppuccin Mocha',
    appearance: 'dark',
    swatches: ['#f38ba8', '#a6e3a1', '#f9e2af', '#89b4fa', '#cba6f7'],
    chrome: {
      appearance: 'dark',
      background: '#1e1e2e',
      headerBg: '#181825',
      tabActiveBg: '#1e1e2e',
      border: '#313244',
      foreground: '#dce3fa',
      muted: '#9ba2bd',
      accent: '#cba6f7',
      hover: '#2a2b3d',
      scrollbarThumb: '#585b70',
    },
    theme: {
      background: '#1e1e2e',
      foreground: '#dce3fa',
      cursor: '#f5e0dc',
      cursorAccent: '#1e1e2e',
      selectionBackground: '#585b7099',
      selectionForeground: '#eff2ff',
      black: '#45475a',
      red: '#f38ba8',
      green: '#a6e3a1',
      yellow: '#f9e2af',
      blue: '#89b4fa',
      magenta: '#f5c2e7',
      cyan: '#94e2d5',
      white: '#bac2de',
      brightBlack: '#7f849c',
      brightRed: '#ff9ab6',
      brightGreen: '#b7f0b2',
      brightYellow: '#fce9be',
      brightBlue: '#9ec2ff',
      brightMagenta: '#ffd0f0',
      brightCyan: '#a6ede1',
      brightWhite: '#eff2ff',
    },
  },
  {
    id: 'github-dark',
    label: 'GitHub Dark',
    appearance: 'dark',
    swatches: ['#ff7b72', '#3fb950', '#d29922', '#58a6ff', '#bc8cff'],
    chrome: {
      appearance: 'dark',
      background: '#0d1117',
      headerBg: '#010409',
      tabActiveBg: '#0d1117',
      border: '#21262d',
      foreground: '#e6edf3',
      muted: '#8b949e',
      accent: '#58a6ff',
      hover: '#161b22',
      scrollbarThumb: '#484f58',
    },
    theme: {
      background: '#0d1117',
      foreground: '#e6edf3',
      cursor: '#58a6ff',
      cursorAccent: '#0d1117',
      selectionBackground: '#388bfd55',
      selectionForeground: '#f0f6fc',
      black: '#21262d',
      red: '#ff7b72',
      green: '#3fb950',
      yellow: '#d29922',
      blue: '#58a6ff',
      magenta: '#bc8cff',
      cyan: '#39c5cf',
      white: '#b1bac4',
      brightBlack: '#7d8590',
      brightRed: '#ffa198',
      brightGreen: '#56d364',
      brightYellow: '#e3b341',
      brightBlue: '#79c0ff',
      brightMagenta: '#d2a8ff',
      brightCyan: '#56d4dd',
      brightWhite: '#f0f6fc',
    },
  },
  {
    id: 'catppuccin-latte',
    label: 'Catppuccin Latte',
    appearance: 'light',
    swatches: ['#d1242f', '#2e8540', '#b36b00', '#1a5ce5', '#8250df'],
    chrome: {
      appearance: 'light',
      background: '#f5f6f9',
      headerBg: '#ebedf2',
      tabActiveBg: '#f5f6f9',
      border: '#d4d8e2',
      foreground: '#272a3a',
      muted: '#5c6078',
      accent: '#6f42c1',
      hover: '#e2e5ee',
      scrollbarThumb: '#9da3b5',
    },
    theme: {
      background: '#f5f6f9',
      foreground: '#272a3a',
      cursor: '#1a5ce5',
      cursorAccent: '#f5f6f9',
      selectionBackground: '#1a5ce533',
      selectionForeground: '#1b1e2b',
      black: '#272a3a',
      red: '#d1242f',
      green: '#2e8540',
      yellow: '#b36b00',
      blue: '#1a5ce5',
      magenta: '#8250df',
      cyan: '#0f7b82',
      white: '#6e738d',
      brightBlack: '#5c6078',
      brightRed: '#b51d27',
      brightGreen: '#1f7030',
      brightYellow: '#945700',
      brightBlue: '#0e49c7',
      brightMagenta: '#6c3cc7',
      brightCyan: '#0a656b',
      brightWhite: '#1b1e2b',
    },
  },
  {
    id: 'rose-pine-dawn',
    label: 'Rosé Pine Dawn',
    appearance: 'light',
    swatches: ['#b4637a', '#286983', '#ea9d34', '#56949f', '#907aa9'],
    chrome: {
      appearance: 'light',
      background: '#faf4ed',
      headerBg: '#f2e9e1',
      tabActiveBg: '#faf4ed',
      border: '#dfdad9',
      foreground: '#312b48',
      muted: '#6e6a86',
      accent: '#b4637a',
      hover: '#ebe2da',
      scrollbarThumb: '#b5aec2',
    },
    theme: {
      background: '#faf4ed',
      foreground: '#312b48',
      cursor: '#b4637a',
      cursorAccent: '#faf4ed',
      selectionBackground: '#dfdad9cc',
      selectionForeground: '#241e38',
      black: '#312b48',
      red: '#b4637a',
      green: '#286983',
      yellow: '#c87f17',
      blue: '#2d768c',
      magenta: '#7f5ea1',
      cyan: '#c46c67',
      white: '#797593',
      brightBlack: '#6e6a86',
      brightRed: '#9e4e66',
      brightGreen: '#1e546b',
      brightYellow: '#a8670c',
      brightBlue: '#215f73',
      brightMagenta: '#6a4a8c',
      brightCyan: '#ab5450',
      brightWhite: '#241e38',
    },
  },
]))

const VALID_IDS = new Set<string>(TERMINAL_THEMES.map(item => item.id))

export function isTerminalThemeId(value: unknown): value is TerminalThemeId {
  return typeof value === 'string' && VALID_IDS.has(value)
}

export function findTerminalThemePreset(id: TerminalThemeId): TerminalThemePreset | undefined {
  return TERMINAL_THEMES.find(item => item.id === id)
}

export function resolveTerminalTheme(
  id: TerminalThemeId,
  style: CSSStyleDeclaration | null,
  dark: boolean,
): ResolvedTerminalTheme {
  const preset = id === 'auto' ? undefined : findTerminalThemePreset(id)
  if (preset?.theme && preset.chrome) {
    return {
      id: preset.id,
      isAuto: false,
      theme: preset.theme,
      background: preset.chrome.background,
      chrome: preset.chrome,
    }
  }
  const token = (name: string, fallback: string) => style?.getPropertyValue(name).trim() || fallback
  const background = token('--au-surface', dark ? '#181818' : '#ffffff')
  const foreground = token('--au-text', dark ? '#ededed' : '#202020')
  const accent = token('--au-accent', dark ? '#409cff' : '#006adc')
  const headerBg = token('--au-bg', dark ? '#141414' : '#f7f7f8')
  const border = token('--au-line', dark ? '#2c2c2e' : '#e5e5ea')
  const muted = token('--au-text-secondary', dark ? '#98989d' : '#636366')
  const hover = token('--au-surface-muted', dark ? '#242426' : '#efeff2')
  const scrollbarThumb = token('--au-text-tertiary', dark ? '#636366' : '#aeaeb2')
  const selectionBackground = token('--au-selection-surface', dark ? '#409cff44' : '#006adc2e')

  return {
    id: 'auto',
    isAuto: true,
    background,
    chrome: {
      appearance: dark ? 'dark' : 'light',
      background,
      headerBg,
      tabActiveBg: background,
      border,
      foreground,
      muted,
      accent,
      hover,
      scrollbarThumb,
    },
    theme: {
      background,
      foreground,
      cursor: accent,
      cursorAccent: /^#[\da-f]{6}$/i.test(accent) ? contrastingText(accent) : background,
      selectionBackground,
      selectionForeground: foreground,
      black: dark ? '#262626' : '#1f2328',
      red: dark ? '#ff7b72' : '#cf222e',
      green: token('--kona-code-string', dark ? '#6bd197' : '#237a47'),
      yellow: token('--kona-code-number', dark ? '#f0ab5e' : '#b35c14'),
      blue: token('--kona-code-function', dark ? '#7db7ff' : '#2563c9'),
      magenta: token('--kona-code-keyword', dark ? '#d48be6' : '#8a349b'),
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
    },
  }
}

export function resolveTerminalThemeFromAppearance(
  id: TerminalThemeId,
  mode: AppearanceMode,
  preferences: AppearancePreferences,
): ResolvedTerminalTheme {
  const preset = id === 'auto' ? undefined : findTerminalThemePreset(id)
  if (preset?.theme && preset.chrome) {
    return {
      id: preset.id,
      isAuto: false,
      theme: preset.theme,
      background: preset.chrome.background,
      chrome: preset.chrome,
    }
  }
  const palette = preferences[mode]
  const dark = mode === 'dark'
  const colors = terminalThemeColors(mode, preferences)
  const background = colors.background
  const headerBg = dark
    ? `color-mix(in srgb, ${background} 86%, #000000)`
    : `color-mix(in srgb, ${background} 94%, ${palette.foreground})`
  const border = `color-mix(in srgb, ${palette.foreground} ${dark ? 14 : 12}%, ${background})`
  const muted = `color-mix(in srgb, ${palette.foreground} 62%, ${background})`
  const hover = `color-mix(in srgb, ${palette.foreground} ${dark ? 10 : 7}%, ${background})`
  const scrollbarThumb = `color-mix(in srgb, ${palette.foreground} 36%, ${background})`
  return {
    id: 'auto',
    isAuto: true,
    background,
    chrome: {
      appearance: mode,
      background,
      headerBg,
      tabActiveBg: background,
      border,
      foreground: palette.foreground,
      muted,
      accent: palette.accent,
      hover,
      scrollbarThumb,
    },
    theme: {
      ...colors,
      selectionForeground: palette.foreground,
    },
  }
}

export function terminalChromeStyle(resolved: ResolvedTerminalTheme): Record<string, string> {
  if (resolved.isAuto) return {}
  const { chrome } = resolved
  return {
    '--kona-terminal-bg': chrome.background,
    '--kona-terminal-header-bg': chrome.headerBg,
    '--kona-terminal-tab-bg': chrome.tabActiveBg,
    '--kona-terminal-border': chrome.border,
    '--kona-terminal-fg': chrome.foreground,
    '--kona-terminal-muted': chrome.muted,
    '--kona-terminal-accent': chrome.accent,
    '--kona-terminal-hover': chrome.hover,
    '--kona-terminal-scrollbar': chrome.scrollbarThumb,
  }
}
