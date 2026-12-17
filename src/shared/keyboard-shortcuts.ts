// Mod is Command on macOS and Control on Windows and Linux.
export const workbenchShortcuts = {
  newConversation: { group: '会话与任务', label: '新建会话', keys: 'Mod+N' },
  splitPane: { group: '会话与任务', label: '拆分对话面板', keys: 'Mod+\\' },
  newTask: { group: '会话与任务', label: '新建任务', keys: 'Mod+Shift+N' },
  searchSessions: { group: '会话与任务', label: '搜索项目与会话', keys: 'Mod+K' },
  findMessages: { group: '会话与任务', label: '搜索当前会话的消息', keys: 'Mod+F' },
  toggleNavigation: { group: '导航与设置', label: '展开或收起会话导航', keys: 'Mod+B' },
  commandPalette: { group: '导航与设置', label: '打开命令面板', keys: 'Mod+Shift+P' },
  cycleTheme: { group: '导航与设置', label: '切换外观主题', keys: 'Mod+Shift+L' },
  settings: { group: '导航与设置', label: '打开设置', keys: 'Mod+,' },
  shortcuts: { group: '导航与设置', label: '查看键盘快捷键', keys: 'Mod+/' },
  toggleWorkspace: { group: '工作区', label: '打开或关闭工作区', keys: 'Mod+Shift+B' },
  searchFiles: { group: '工作区', label: '搜索工作区文件', keys: 'Mod+P' },
  searchText: { group: '工作区', label: '在项目中搜索文件内容', keys: 'Mod+Shift+F' },
  toggleTerminal: { group: '工作区', label: '显示或隐藏终端', keys: 'Control+`' },
  newTab: { group: '工作区', label: '新建标签页', keys: 'Mod+T' },
  closeTab: { group: '工作区', label: '关闭当前标签页', keys: 'Mod+W' },
  nextTab: { group: '工作区', label: '下一个标签页', keys: 'Control+Tab' },
  previousTab: { group: '工作区', label: '上一个标签页', keys: 'Control+Shift+Tab' },
} as const

// These bindings are handled locally by the composer, task dialog and editor.
export const keyboardShortcuts = {
  ...workbenchShortcuts,
  sendMessage: { group: '消息输入框', label: '发送消息', keys: 'Enter' },
  lineBreak: { group: '消息输入框', label: '换行', keys: 'Shift+Enter' },
  createTask: { group: '新建任务弹窗', label: '创建任务', keys: 'Mod+Enter' },
  findInFile: { group: '代码编辑器', label: '查找文件内容', keys: 'Mod+F' },
  saveFile: { group: '代码编辑器', label: '保存文件', keys: 'Mod+S' },
} as const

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
