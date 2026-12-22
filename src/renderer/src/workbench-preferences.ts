import { reactive, watch } from 'vue'
import type { AppearanceMode } from './appearance'
import { changeDiffDisplay } from './change-workspace'
import { isTerminalThemeId, type TerminalThemeId } from './terminal-themes'

export type SendShortcutMode = 'enter' | 'mod-enter'
export type DiffViewMode = 'unified' | 'split'
export type DefaultWorkspaceView = 'closed' | 'files' | 'commit' | 'terminal'
export type KeepAwakeMode = 'off' | 'running' | 'always'
export type LinkRoutingMode = 'builtin' | 'system'
export type EditorAutoSaveMode = 'off' | 'delay'
export type TerminalCursorStyle = 'block' | 'bar' | 'underline'
export type UsageDisplayMode = 'remaining' | 'used'
export type UiZoomScale = 0.9 | 1 | 1.1 | 1.25
export type EditorTabSize = 2 | 4
export type TerminalScrollbackLines = 1000 | 5000 | 10000

export interface WorkbenchPreferences {
  sendShortcut: SendShortcutMode
  expandProcessByDefault: boolean
  codeWrap: boolean
  codeLineNumbers: boolean
  diffViewMode: DiffViewMode
  defaultWorkspaceView: DefaultWorkspaceView
  desktopNotifications: boolean
  terminalTheme: TerminalThemeId
  terminalThemeLight: TerminalThemeId
  terminalThemeDark: TerminalThemeId
  soundEnabled: boolean
  soundOnlyUnfocused: boolean
  keepAwake: KeepAwakeMode
  linkRouting: LinkRoutingMode
  uiZoom: number
  reducedMotion: boolean
  usageDisplayMode: UsageDisplayMode
  editorAutoSave: EditorAutoSaveMode
  editorTabSize: 2 | 4
  editorInsertFinalNewline: boolean
  terminalCursorStyle: TerminalCursorStyle
  terminalScrollback: 1000 | 5000 | 10000
}

export const DEFAULT_WORKBENCH_PREFERENCES: WorkbenchPreferences = {
  sendShortcut: 'enter',
  expandProcessByDefault: false,
  codeWrap: true,
  codeLineNumbers: true,
  diffViewMode: 'unified',
  defaultWorkspaceView: 'closed',
  desktopNotifications: true,
  terminalTheme: 'auto',
  terminalThemeLight: 'auto',
  terminalThemeDark: 'auto',
  soundEnabled: false,
  soundOnlyUnfocused: true,
  keepAwake: 'off',
  linkRouting: 'builtin',
  uiZoom: 1,
  reducedMotion: false,
  usageDisplayMode: 'remaining',
  editorAutoSave: 'delay',
  editorTabSize: 2,
  editorInsertFinalNewline: false,
  terminalCursorStyle: 'block',
  terminalScrollback: 1000,
}

const STORAGE_KEY = 'kona.workbenchPreferences'

export function sanitizeWorkbenchPreferences(raw: unknown): WorkbenchPreferences {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ...DEFAULT_WORKBENCH_PREFERENCES }
  const input = raw as Record<string, unknown>
  const sendShortcut: SendShortcutMode = input.sendShortcut === 'mod-enter' ? 'mod-enter' : 'enter'
  const diffViewMode: DiffViewMode = input.diffViewMode === 'split' ? 'split' : 'unified'
  const defaultWorkspaceView: DefaultWorkspaceView =
    input.defaultWorkspaceView === 'files' || input.defaultWorkspaceView === 'commit' || input.defaultWorkspaceView === 'terminal'
      ? input.defaultWorkspaceView
      : 'closed'
  const keepAwake: KeepAwakeMode = input.keepAwake === 'running' || input.keepAwake === 'always' ? input.keepAwake : 'off'
  const linkRouting: LinkRoutingMode = input.linkRouting === 'system' ? 'system' : 'builtin'
  const uiZoom = typeof input.uiZoom === 'number' && Number.isFinite(input.uiZoom)
    ? Math.min(1.5, Math.max(0.8, Math.round(input.uiZoom * 100) / 100))
    : DEFAULT_WORKBENCH_PREFERENCES.uiZoom
  const usageDisplayMode: UsageDisplayMode = input.usageDisplayMode === 'used' ? 'used' : 'remaining'
  const editorAutoSave: EditorAutoSaveMode =
    input.editorAutoSave === 'off' || input.editorAutoSave === 'delay'
      ? input.editorAutoSave
      : DEFAULT_WORKBENCH_PREFERENCES.editorAutoSave
  const editorTabSize: 2 | 4 = input.editorTabSize === 4 ? 4 : 2
  const terminalCursorStyle: TerminalCursorStyle =
    input.terminalCursorStyle === 'bar' || input.terminalCursorStyle === 'underline' ? input.terminalCursorStyle : 'block'
  const terminalScrollback: 1000 | 5000 | 10000 =
    input.terminalScrollback === 5000 || input.terminalScrollback === 10000 ? input.terminalScrollback : 1000
  const legacyTerminalTheme: TerminalThemeId = isTerminalThemeId(input.terminalTheme)
    ? input.terminalTheme
    : DEFAULT_WORKBENCH_PREFERENCES.terminalTheme
  const terminalThemeLight: TerminalThemeId = isTerminalThemeId(input.terminalThemeLight)
    ? input.terminalThemeLight
    : legacyTerminalTheme
  const terminalThemeDark: TerminalThemeId = isTerminalThemeId(input.terminalThemeDark)
    ? input.terminalThemeDark
    : legacyTerminalTheme
  return {
    sendShortcut,
    expandProcessByDefault: typeof input.expandProcessByDefault === 'boolean' ? input.expandProcessByDefault : DEFAULT_WORKBENCH_PREFERENCES.expandProcessByDefault,
    codeWrap: typeof input.codeWrap === 'boolean' ? input.codeWrap : DEFAULT_WORKBENCH_PREFERENCES.codeWrap,
    codeLineNumbers: typeof input.codeLineNumbers === 'boolean' ? input.codeLineNumbers : DEFAULT_WORKBENCH_PREFERENCES.codeLineNumbers,
    diffViewMode,
    defaultWorkspaceView,
    desktopNotifications: typeof input.desktopNotifications === 'boolean' ? input.desktopNotifications : DEFAULT_WORKBENCH_PREFERENCES.desktopNotifications,
    terminalTheme: legacyTerminalTheme,
    terminalThemeLight,
    terminalThemeDark,
    soundEnabled: typeof input.soundEnabled === 'boolean' ? input.soundEnabled : DEFAULT_WORKBENCH_PREFERENCES.soundEnabled,
    soundOnlyUnfocused: typeof input.soundOnlyUnfocused === 'boolean' ? input.soundOnlyUnfocused : DEFAULT_WORKBENCH_PREFERENCES.soundOnlyUnfocused,
    keepAwake,
    linkRouting,
    uiZoom,
    reducedMotion: typeof input.reducedMotion === 'boolean' ? input.reducedMotion : DEFAULT_WORKBENCH_PREFERENCES.reducedMotion,
    usageDisplayMode,
    editorAutoSave,
    editorTabSize,
    editorInsertFinalNewline: typeof input.editorInsertFinalNewline === 'boolean' ? input.editorInsertFinalNewline : DEFAULT_WORKBENCH_PREFERENCES.editorInsertFinalNewline,
    terminalCursorStyle,
    terminalScrollback,
  }
}

function readPreferences(): WorkbenchPreferences {
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    return saved ? sanitizeWorkbenchPreferences(JSON.parse(saved)) : { ...DEFAULT_WORKBENCH_PREFERENCES }
  } catch {
    return { ...DEFAULT_WORKBENCH_PREFERENCES }
  }
}

export const workbenchPreferences = reactive<WorkbenchPreferences>(readPreferences())

export function terminalThemeForMode(mode: AppearanceMode): TerminalThemeId {
  return mode === 'dark' ? workbenchPreferences.terminalThemeDark : workbenchPreferences.terminalThemeLight
}

export function setTerminalThemeForMode(mode: AppearanceMode, id: TerminalThemeId) {
  if (mode === 'dark') workbenchPreferences.terminalThemeDark = id
  else workbenchPreferences.terminalThemeLight = id
  workbenchPreferences.terminalTheme = id
}

function syncDiffDisplay() {
  changeDiffDisplay.wrap = workbenchPreferences.codeWrap
  changeDiffDisplay.split = workbenchPreferences.diffViewMode === 'split'
}

syncDiffDisplay()

watch(workbenchPreferences, value => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(value))
  } catch {
    // Ignore storage write failure in restricted contexts.
  }
  syncDiffDisplay()
}, { deep: true })
