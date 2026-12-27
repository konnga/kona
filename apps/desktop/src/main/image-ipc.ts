import { t } from '@kona/shared/i18n'
import { app, BrowserWindow, dialog, ipcMain, shell, type IpcMainInvokeEvent } from 'electron'
import { realpath } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path'
import { z } from 'zod'
import { imageLocationSchema } from '@kona/shared/image-location-schema'
import { isSvgText, MAX_PREVIEW_IMAGE_BYTES, PREVIEW_IMAGE_MIMES, previewImageMime } from '@kona/shared/image-actions'
import type { ServiceClient } from './service-client'
import { writeFileCopy } from './file-copy'

const imageCopySchema = z.strictObject({
  name: z.string().min(1).max(255).regex(/^[^<>:"/\\|?*\x00-\x1f\x7f]+$/).refine(name => name !== '.' && name !== '..'),
  mime: z.enum(PREVIEW_IMAGE_MIMES),
  data: z.string().min(1).max(Math.ceil(MAX_PREVIEW_IMAGE_BYTES / 3) * 4),
})

function callerWindow(event: IpcMainInvokeEvent): BrowserWindow {
  const window = BrowserWindow.fromWebContents(event.sender)
  if (!window || window.webContents !== event.sender || event.senderFrame !== event.sender.mainFrame) throw new Error('Invalid caller')
  return window
}

export function registerImageIPC(service: Pick<ServiceClient, 'call'>) {
  ipcMain.handle('image:open', async (event, value: unknown) => {
    callerWindow(event)
    const input = imageLocationSchema.parse(value)
    const path = await service.call({ method: 'internal.image-path', input })
    if (typeof path !== 'string' || !isAbsolute(path)) throw new Error(t('无法打开图片文件。'))
    const failure = await shell.openPath(path)
    if (failure) throw new Error(failure)
  })
  ipcMain.handle('image:reveal', async (event, value: unknown) => {
    callerWindow(event)
    const input = imageLocationSchema.parse(value)
    const path = await service.call({ method: 'internal.image-path', input })
    if (typeof path !== 'string' || !isAbsolute(path)) throw new Error(t('无法定位图片文件。'))
    shell.showItemInFolder(path)
  })
  ipcMain.handle('image:save-copy', async (event, value: unknown): Promise<boolean> => {
    const window = callerWindow(event)
    const { name, mime, data } = imageCopySchema.parse(value)
    const bytes = Buffer.from(data, 'base64')
    const valid = mime === 'image/svg+xml'
      ? !bytes.includes(0) && Buffer.from(bytes.toString('utf8')).equals(bytes) && isSvgText(bytes.toString('utf8'))
      : previewImageMime(bytes) === mime
    if (bytes.length > MAX_PREVIEW_IMAGE_BYTES || bytes.toString('base64') !== data || !valid) {
      throw new Error(t('图片数据无效。'))
    }
    const choice = await dialog.showSaveDialog(window, {
      title: t('下载图片副本'), defaultPath: join(app.getPath('downloads'), name), properties: ['showOverwriteConfirmation'],
    })
    if (choice.canceled || !choice.filePath) return false
    const parent = await realpath(dirname(choice.filePath))
    const target = join(parent, basename(choice.filePath))
    const rel = relative(await realpath(app.getPath('userData')), target)
    if (!rel || !isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep)) {
      throw new Error(t('请选择 Kona 数据目录之外的保存位置。'))
    }
    await writeFileCopy(parent, target, bytes)
    return true
  })
}
