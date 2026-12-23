import { app, BrowserWindow, ipcMain } from 'electron'
import { isLocalePreference, type LocaleState } from '@kona/shared/i18n'
import { LocalePreferences } from './locale'

export function registerLocaleIPC(onChange?: (state: LocaleState) => void) {
  const systemLocale = process.env.KONA_LOCALE || app.getSystemLocale() || app.getLocale() || ''
  const preferences = new LocalePreferences(app.getPath('userData'), systemLocale, state => {
    for (const window of BrowserWindow.getAllWindows()) {
      if (!window.webContents.isDestroyed()) window.webContents.send('locale:changed', state)
    }
    onChange?.(state)
  })
  const check = (event: Electron.IpcMainInvokeEvent) => {
    if (BrowserWindow.fromWebContents(event.sender)?.webContents !== event.sender || event.senderFrame !== event.sender.mainFrame) {
      throw new Error('Invalid caller')
    }
  }
  ipcMain.handle('locale:read', event => {
    check(event)
    return preferences.get()
  })
  ipcMain.handle('locale:set', (event, preference: unknown) => {
    check(event)
    if (!isLocalePreference(preference)) throw new Error('Invalid locale')
    return preferences.set(preference)
  })
  return preferences
}
