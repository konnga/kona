import { t, liveI18n } from './i18n'
// Mod is Command on macOS and Control on Windows and Linux.
export const workbenchShortcuts = liveI18n(() => ({
  newConversation: { group: t('会话与任务'), label: t('新建会话'), keys: 'Mod+N' },
  splitPane: { group: t('会话与任务'), label: t('拆分对话面板'), keys: 'Mod+\\' },
  newTask: { group: t('会话与任务'), label: t('新建任务'), keys: 'Mod+Shift+N' },
  searchSessions: { group: t('会话与任务'), label: t('搜索项目与会话'), keys: 'Mod+K' },
  findMessages: { group: t('会话与任务'), label: t('搜索当前会话的消息'), keys: 'Mod+F' },
  toggleNavigation: { group: t('导航与设置'), label: t('展开或收起会话导航'), keys: 'Mod+B' },
  commandPalette: { group: t('导航与设置'), label: t('打开命令面板'), keys: 'Mod+Shift+P' },
  cycleTheme: { group: t('导航与设置'), label: t('切换外观主题'), keys: 'Mod+Shift+L' },
  settings: { group: t('导航与设置'), label: t('打开设置'), keys: 'Mod+,' },
  shortcuts: { group: t('导航与设置'), label: t('查看键盘快捷键'), keys: 'Mod+/' },
  toggleWorkspace: { group: t('工作区'), label: t('打开或关闭工作区'), keys: 'Mod+Shift+B' },
  searchFiles: { group: t('工作区'), label: t('搜索工作区文件'), keys: 'Mod+P' },
  searchText: { group: t('工作区'), label: t('在项目中搜索文件内容'), keys: 'Mod+Shift+F' },
  toggleTerminal: { group: t('工作区'), label: t('显示或隐藏终端'), keys: 'Control+`' },
  newTab: { group: t('工作区'), label: t('新建标签页'), keys: 'Mod+T' },
  closeTab: { group: t('工作区'), label: t('关闭当前标签页'), keys: 'Mod+W' },
  nextTab: { group: t('工作区'), label: t('下一个标签页'), keys: 'Control+Tab' },
  previousTab: { group: t('工作区'), label: t('上一个标签页'), keys: 'Control+Shift+Tab' },
} as const))

// These bindings are handled locally by the composer, task dialog and editor.
export const keyboardShortcuts = liveI18n(() => ({
  ...workbenchShortcuts,
  sendMessage: { group: t('消息输入框'), label: t('发送消息'), keys: 'Enter' },
  lineBreak: { group: t('消息输入框'), label: t('换行'), keys: 'Shift+Enter' },
  createTask: { group: t('新建任务弹窗'), label: t('创建任务'), keys: 'Mod+Enter' },
  findInFile: { group: t('代码编辑器'), label: t('查找文件内容'), keys: 'Mod+F' },
  saveFile: { group: t('代码编辑器'), label: t('保存文件'), keys: 'Mod+S' },
} as const))

export type WorkbenchShortcut = keyof typeof workbenchShortcuts
export type Shortcut = keyof typeof keyboardShortcuts

export function shortcutKeys(id: Shortcut, mac: boolean): string {
  return keyboardShortcuts[id].keys.replace('Mod', mac ? 'Meta' : 'Control')
}

export function formatShortcut(id: Shortcut, mac: boolean): string {
  const keys = shortcutKeys(id, mac)
  if (!mac) return keys.replace('Control', 'Ctrl')
  const parts = keys.split('+')
  const key = parts.pop()!
  return (parts.includes('Control') ? '⌃' : '') + (parts.includes('Shift') ? '⇧' : '')
    + (parts.includes('Meta') ? '⌘' : '') + ({ Enter: '↩', Tab: '⇥' }[key] ?? key)
}

export interface ShortcutInput {
  key: string
  code: string
  metaKey: boolean
  ctrlKey: boolean
  altKey: boolean
  shiftKey: boolean
  isComposing: boolean
}

function bindings(mac: boolean) {
  const actions = Object.keys(workbenchShortcuts) as WorkbenchShortcut[]
  return new Map(actions.map(id => [shortcutKeys(id, mac), id]))
}
const macBindings = bindings(true), pcBindings = bindings(false)

export function matchWorkbenchShortcut(input: ShortcutInput, mac: boolean): WorkbenchShortcut | undefined {
  if (input.isComposing || input.altKey || !(input.metaKey || input.ctrlKey)) return
  let key = input.key
  if (key.length === 1) {
    key = key.normalize('NFKC')
    // A non-Latin input layout can still report the underlying Latin command key.
    if (!/^[\x20-\x7e]$/.test(key) && /^Key[A-Z]$/.test(input.code)) key = input.code.slice(3)
    key = key.toUpperCase()
  }
  const chord = [input.metaKey && 'Meta', input.ctrlKey && 'Control', input.shiftKey && 'Shift', key].filter(Boolean).join('+')
  return (mac ? macBindings : pcBindings).get(chord)
}
