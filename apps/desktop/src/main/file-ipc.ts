import { t } from '@kona/shared/i18n'
import { BrowserWindow, ipcMain, shell, type IpcMainInvokeEvent } from 'electron'
import { isAbsolute } from 'node:path'
import { z } from 'zod'
import type { ServiceClient } from './service-client'

const revealSchema = z.strictObject({
  id: z.string().min(1).max(200),
  path: z.string().max(4096),
})

const trashSchema = z.strictObject({
  id: z.string().min(1).max(200),
  path: z.string().min(1).max(4096),
})

function callerWindow(event: IpcMainInvokeEvent): BrowserWindow {
  const window = BrowserWindow.fromWebContents(event.sender)
  if (!window || window.webContents !== event.sender || event.senderFrame !== event.sender.mainFrame) throw new Error('Invalid caller')
  return window
}

export function registerFileIPC(service: Pick<ServiceClient, 'call'>) {
  ipcMain.handle('files:reveal', async (event, value: unknown) => {
    callerWindow(event)
    const { id, path } = revealSchema.parse(value)
    const target = await service.call({ method: 'internal.file-reveal-path', id, path })
    if (typeof target !== 'string' || !isAbsolute(target)) throw new Error(t('无法定位目标路径。'))
    if (!path) {
      const failure = await shell.openPath(target)
      if (failure) throw new Error(failure)
      return
    }
    shell.showItemInFolder(target)
  })

  ipcMain.handle('files:trash', async (event, value: unknown) => {
    callerWindow(event)
    const { id, path } = trashSchema.parse(value)
    const target = await service.call({ method: 'internal.file-trash-prepare', id, path })
    if (typeof target !== 'string' || !isAbsolute(target)) throw new Error(t('无法删除目标路径。'))
    await shell.trashItem(target)
    await service.call({ method: 'internal.file-mutated', id }).catch(() => {})
  })
}
