import { app, BrowserWindow, ipcMain } from 'electron'
import { CurrencyPreferences } from './currency'
export function registerCurrencyIPC() {
  const preferences = new CurrencyPreferences(app.getPath('userData'), app.getSystemLocale() || app.getLocale(), app.getLocaleCountryCode(), value => {
    for (const window of BrowserWindow.getAllWindows()) if (!window.webContents.isDestroyed()) window.webContents.send('currency:changed', value)
  })
  const check = (event: Electron.IpcMainInvokeEvent) => { if (BrowserWindow.fromWebContents(event.sender)?.webContents !== event.sender || event.senderFrame !== event.sender.mainFrame) throw new Error('Invalid caller') }
  ipcMain.handle('currency:read', (event, refresh: unknown) => { check(event); if (refresh !== undefined && typeof refresh !== 'boolean') throw new Error('Invalid refresh'); return preferences.get(refresh === true) })
  ipcMain.handle('currency:set', (event, currency: unknown) => { check(event); if (typeof currency !== 'string') throw new Error('Invalid currency'); return preferences.set(currency) })
  return preferences
}
