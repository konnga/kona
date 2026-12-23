import type { BrowserWindow, Input, WebContentsView } from 'electron'
import { matchWorkbenchShortcut } from '@kona/shared/keyboard-shortcuts'

function actionFor(input: Input) {
  return matchWorkbenchShortcut({
    key: input.key, code: input.code, ctrlKey: input.control, altKey: input.alt,
    shiftKey: input.shift, metaKey: input.meta, isComposing: input.isComposing,
  }, process.platform === 'darwin')
}

export function attachWindowShortcuts(window: BrowserWindow) {
  const contents = window.webContents
  let workspaceVisible = false
  contents.ipc.on('window:workspace-tabs-visible', (event, visible: unknown) => {
    if (event.senderFrame === contents.mainFrame) workspaceVisible = visible === true
  })
  contents.on('did-navigate', () => { workspaceVisible = false })
  contents.on('before-input-event', (_event, input) => {
    // Let the focused renderer handle this chord before Electron's Close Window menu item.
    contents.setIgnoreMenuShortcuts((workspaceVisible || input.isAutoRepeat) && actionFor(input) === 'closeTab')
  })
}

export function attachBrowserShortcuts(window: BrowserWindow, view: WebContentsView, tabId: string) {
  const contents = view.webContents
  contents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown' || !view.getVisible() || !contents.isFocused()) return
    const action = actionFor(input)
    if (!action || action === 'findMessages') return
    event.preventDefault()
    if (input.isAutoRepeat) return
    // Native page input does not bubble to Vue. Only forward a recognized command to its owner.
    window.webContents.focus()
    window.webContents.send('window:browser-shortcut', action, tabId)
  })
}
