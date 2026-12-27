import { app, BrowserWindow, ipcMain } from 'electron'
import { z } from 'zod'
import { StarPrompt, ghStarRunner } from './star-prompt'

const countSchema = z.number().int().min(1).max(1000).optional()
const runIdsSchema = z.array(z.string().min(1).max(200)).max(1000).optional()

export function registerStarPromptIPC(): void {
  const prompt = new StarPrompt(app.getPath('userData'), ghStarRunner())
  const check = (event: Electron.IpcMainInvokeEvent) => {
    if (BrowserWindow.fromWebContents(event.sender)?.webContents !== event.sender || event.senderFrame !== event.sender.mainFrame) throw new Error('Invalid caller')
  }
  const broadcastResolved = (exclude: Electron.WebContents) => {
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed() && win.webContents !== exclude && !win.webContents.isDestroyed()) {
        win.webContents.send('star-prompt:resolved')
      }
    }
  }
  ipcMain.handle('star-prompt:run-completed', (event, count: unknown, runIds?: unknown) => {
    check(event)
    return prompt.runCompleted(countSchema.parse(count), runIdsSchema.parse(runIds))
  })
  ipcMain.handle('star-prompt:dismiss', async event => {
    check(event)
    await prompt.dismiss()
    broadcastResolved(event.sender)
  })
  ipcMain.handle('star-prompt:star', async event => {
    check(event)
    const starred = await prompt.star()
    if (starred) broadcastResolved(event.sender)
    return starred
  })
}
