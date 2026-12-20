import { onMounted, onUnmounted } from 'vue'
import { formatShortcut, matchWorkbenchShortcut, shortcutKeys, type Shortcut, type WorkbenchShortcut } from '../../shared/keyboard-shortcuts'

const mac = window.desktop?.isMac ?? navigator.platform.startsWith('Mac')
export const shortcutText = (id: Shortcut) => formatShortcut(id, mac)
export const shortcutAria = (id: Shortcut) => shortcutKeys(id, mac)

interface Command {
  run: () => unknown
  when?: () => boolean
}

function overlayOwnsKeyboard(action: WorkbenchShortcut) {
  const allowInNavigation = ['newConversation', 'searchSessions', 'settings', 'shortcuts', 'toggleNavigation'].includes(action)
  return Array.from(document.querySelectorAll('[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]'))
    .some(el => el.getClientRects().length && !(allowInNavigation && el.matches('.navigation-sheet')))
}

export function useWorkbenchShortcuts(commands: Record<WorkbenchShortcut, Command>, activeBrowserId: () => string | null | undefined) {
  function run(action: WorkbenchShortcut, event?: KeyboardEvent) {
    const command = commands[action]
    if (overlayOwnsKeyboard(action) || command.when?.() === false) return
    event?.preventDefault()
    event?.stopPropagation()
    if (!event?.repeat) void command.run()
  }

  function keydown(event: KeyboardEvent) {
    if (event.defaultPrevented || event.keyCode === 229 || event.getModifierState('AltGraph')) return
    const action = matchWorkbenchShortcut(event, mac)
    if (!action) return
    // Ctrl+letter is shell input. Command+K and Command+F belong to the focused terminal.
    const target = event.target instanceof Element ? event.target : null
    if (target?.closest('.global-terminal-dock, .terminal-panel') && (action === 'searchSessions' || action === 'findMessages')) return
    if (target?.closest('.xterm') && event.ctrlKey && !event.shiftKey && /^[a-z]$/i.test(event.key)) return
    // Let CodeMirror own editor-standard chords (find, select all occurrences, toggle comment, Cmd+K chords).
    if (target?.closest('.cm-editor') && (action === 'findMessages' || action === 'cycleTheme' || action === 'shortcuts' || action === 'searchSessions')) return
    if (action === 'findMessages' && target?.closest('.session-workspace, .floating-workspace')) return
    run(action, event)
  }

  // xterm consumes keydown on its textarea. Claim only workbench chords before that point.
  // For other controls, including CodeMirror, let local bindings handle the event first.
  function terminalKeydown(event: KeyboardEvent) {
    if (event.target instanceof Element && event.target.closest('.xterm')) keydown(event)
  }

  let unsubscribe: (() => void) | undefined
  onMounted(() => {
    window.addEventListener('keydown', terminalKeydown, true)
    window.addEventListener('keydown', keydown)
    unsubscribe = window.desktop?.onBrowserShortcut?.((action, tabId) => {
      if (tabId === activeBrowserId()) run(action)
    })
  })
  onUnmounted(() => {
    window.removeEventListener('keydown', terminalKeydown, true)
    window.removeEventListener('keydown', keydown)
    unsubscribe?.()
  })
}
