import { reactive, watch } from 'vue'
import { changeDiffDisplay } from './change-workspace'
import { isTerminalThemeId, type TerminalThemeId } from './terminal-themes'

export type SendShortcutMode = 'enter' | 'mod-enter'
export type DiffViewMode = 'unified' | 'split'
export type DefaultWorkspaceView = 'closed' | 'files' | 'commit' | 'terminal'

export interface WorkbenchPreferences {
  sendShortcut: SendShortcutMode
  expandProcessByDefault: boolean
  codeWrap: boolean
  codeLineNumbers: boolean
  diffViewMode: DiffViewMode
  defaultWorkspaceView: DefaultWorkspaceView
  desktopNotifications: boolean
  terminalTheme: TerminalThemeId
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
}

const STORAGE_KEY = 'kona.workbenchPreferences'

function sanitize(raw: unknown): WorkbenchPreferences {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ...DEFAULT_WORKBENCH_PREFERENCES }
  const input = raw as Record<string, unknown>
  const sendShortcut: SendShortcutMode = input.sendShortcut === 'mod-enter' ? 'mod-enter' : 'enter'
  const diffViewMode: DiffViewMode = input.diffViewMode === 'split' ? 'split' : 'unified'
  const defaultWorkspaceView: DefaultWorkspaceView =
    input.defaultWorkspaceView === 'files' || input.defaultWorkspaceView === 'commit' || input.defaultWorkspaceView === 'terminal'
      ? input.defaultWorkspaceView
      : 'closed'
  return {
    sendShortcut,
    expandProcessByDefault: typeof input.expandProcessByDefault === 'boolean' ? input.expandProcessByDefault : DEFAULT_WORKBENCH_PREFERENCES.expandProcessByDefault,
    codeWrap: typeof input.codeWrap === 'boolean' ? input.codeWrap : DEFAULT_WORKBENCH_PREFERENCES.codeWrap,
    codeLineNumbers: typeof input.codeLineNumbers === 'boolean' ? input.codeLineNumbers : DEFAULT_WORKBENCH_PREFERENCES.codeLineNumbers,
    diffViewMode,
    defaultWorkspaceView,
    desktopNotifications: typeof input.desktopNotifications === 'boolean' ? input.desktopNotifications : DEFAULT_WORKBENCH_PREFERENCES.desktopNotifications,
    terminalTheme: isTerminalThemeId(input.terminalTheme) ? input.terminalTheme : DEFAULT_WORKBENCH_PREFERENCES.terminalTheme,
  }
}

function readPreferences(): WorkbenchPreferences {
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    return saved ? sanitize(JSON.parse(saved)) : { ...DEFAULT_WORKBENCH_PREFERENCES }
  } catch {
    return { ...DEFAULT_WORKBENCH_PREFERENCES }
  }
}

export const workbenchPreferences = reactive<WorkbenchPreferences>(readPreferences())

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
