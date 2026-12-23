import { BrowserWindow, ipcMain } from 'electron'

function visible(window: BrowserWindow): boolean {
  return !window.isDestroyed() && window.isVisible() && !window.isMinimized()
}

/** Occlusion is not a user request to stop watching a chat. Only hide/minimize pauses it. */
export function attachWindowVisibility(window: BrowserWindow): void {
  const publish = () => {
    if (!window.isDestroyed() && !window.webContents.isDestroyed()) window.webContents.send('window:visibility', visible(window))
  }
  window.on('show', publish)
  window.on('hide', publish)
  window.on('minimize', publish)
  window.on('restore', publish)
  window.on('focus', publish)
  window.webContents.on('did-finish-load', publish)
}
export function registerWindowVisibilityIPC(): void {
  ipcMain.handle('window:visible', event => {
    const window = BrowserWindow.fromWebContents(event.sender)
    if (!window || event.sender !== window.webContents || event.senderFrame !== event.sender.mainFrame) throw new Error('Invalid caller')
    return visible(window)
  })
}
