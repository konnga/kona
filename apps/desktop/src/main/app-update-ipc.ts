import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { app, BrowserWindow, ipcMain, powerMonitor, shell } from 'electron'
import { z } from 'zod'
import type { AppUpdateMode } from '@kona/shared/app-update'
import { AppUpdaterService, type AutoUpdaterLike } from './app-updater'
import { canSelfReplaceMacBundle, launchMacSelfReplace, resolveMacAppBundle } from './mac-self-replace'

function isMacDeveloperIdSigned(): Promise<boolean> {
  const bundle = resolveMacAppBundle(process.execPath)
  if (!bundle) return Promise.resolve(false)
  return new Promise(resolve => {
    execFile('/usr/bin/codesign', ['-dv', '--verbose=4', bundle], { timeout: 3000 }, (error, stdout, stderr) => {
      if (error) {
        resolve(false)
        return
      }
      const output = `${stdout ?? ''}\n${stderr ?? ''}`
      resolve(/Authority=Developer ID Application:/i.test(output) && !/Signature=adhoc/i.test(output))
    })
  })
}

async function detectUpdateMode(): Promise<AppUpdateMode> {
  if (!app.isPackaged) return 'manual'
  if (process.platform === 'darwin') {
    const updateConfigPath = join(process.resourcesPath, 'app-update.yml')
    if (existsSync(updateConfigPath) && (await isMacDeveloperIdSigned())) return 'auto'
    const bundle = resolveMacAppBundle(process.execPath)
    return (await canSelfReplaceMacBundle(bundle)) ? 'mac-replace' : 'manual'
  }
  const updateConfigPath = join(process.resourcesPath, 'app-update.yml')
  if (!existsSync(updateConfigPath)) return 'manual'
  if (process.platform === 'win32') {
    const installDir = dirname(process.execPath)
    return existsSync(join(installDir, 'Uninstall Kona.exe')) ? 'auto' : 'manual'
  }
  if (process.platform === 'linux') {
    return process.env.APPIMAGE ? 'auto' : 'manual'
  }
  return 'manual'
}

async function loadElectronAutoUpdater(): Promise<AutoUpdaterLike | null> {
  try {
    const mod = await import('electron-updater') as {
      autoUpdater?: AutoUpdaterLike
      default?: { autoUpdater?: AutoUpdaterLike }
    }
    return mod.autoUpdater ?? mod.default?.autoUpdater ?? null
  } catch {
    return null
  }
}

const checkOptionsSchema = z.object({
  manual: z.boolean().optional(),
}).optional()

const preferencesPatchSchema = z.object({
  autoCheck: z.boolean().optional(),
  autoDownload: z.boolean().optional(),
  includePrerelease: z.boolean().optional(),
})

export function registerAppUpdateIPC(): AppUpdaterService {
  const updater = new AppUpdaterService({
    currentVersion: app.getVersion(),
    userDataDir: app.getPath('userData'),
    downloadsDir: app.getPath('downloads'),
    platform: process.platform,
    arch: process.arch,
    isPackaged: app.isPackaged,
    resourcesPath: process.resourcesPath,
    detectMode: detectUpdateMode,
    disableAutoSchedule: process.env.KONA_TEST_MODE === '1',
    openExternal: url => shell.openExternal(url),
    openPath: filePath => shell.openPath(filePath),
    loadAutoUpdater: loadElectronAutoUpdater,
    applyMacSelfReplace: async zipPath => {
      const targetAppPath = resolveMacAppBundle(process.execPath)
      if (!targetAppPath) throw new Error('Unable to locate current .app bundle')
      await launchMacSelfReplace({
        zipPath,
        targetAppPath,
        workRoot: join(app.getPath('userData'), 'app-updates'),
        parentPid: process.pid,
      })
      app.quit()
    },
    onChange: state => {
      for (const window of BrowserWindow.getAllWindows()) {
        if (!window.webContents.isDestroyed()) {
          window.webContents.send('app-update:changed', state)
        }
      }
    },
  })

  const checkCaller = (event: Electron.IpcMainInvokeEvent) => {
    if (BrowserWindow.fromWebContents(event.sender)?.webContents !== event.sender || event.senderFrame !== event.sender.mainFrame) {
      throw new Error('Invalid caller')
    }
  }

  ipcMain.handle('app-update:state', event => {
    checkCaller(event)
    return updater.getState()
  })

  ipcMain.handle('app-update:check', (event, options: unknown) => {
    checkCaller(event)
    const parsed = checkOptionsSchema.parse(options)
    return updater.check(parsed)
  })

  ipcMain.handle('app-update:download', event => {
    checkCaller(event)
    return updater.download()
  })

  ipcMain.handle('app-update:install', event => {
    checkCaller(event)
    return updater.install()
  })

  ipcMain.handle('app-update:open-release', event => {
    checkCaller(event)
    return updater.openRelease()
  })

  ipcMain.handle('app-update:set-preferences', (event, patch: unknown) => {
    checkCaller(event)
    const parsed = preferencesPatchSchema.parse(patch)
    return updater.setPreferences(parsed)
  })

  const handleForegroundActivity = () => {
    updater.notifyForegroundActivity()
  }
  app.on('browser-window-focus', handleForegroundActivity)
  powerMonitor.on('resume', handleForegroundActivity)
  updater.onClose(() => {
    app.off('browser-window-focus', handleForegroundActivity)
    powerMonitor.off('resume', handleForegroundActivity)
  })

  void updater.init().catch(() => {})
  return updater
}
