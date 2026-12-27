import { app, BrowserWindow, ipcMain } from 'electron'
import { z } from 'zod'
import { StarPrompt, ghStarRunner } from './star-prompt'

const countSchema = z.number().int().min(1).max(1000).optional()

export function registerStarPromptIPC(): void {
  const prompt = new StarPrompt(app.getPath('userData'), ghStarRunner())
  const check = (event: Electron.IpcMainInvokeEvent) => {
    if (BrowserWindow.fromWebContents(event.sender)?.webContents !== event.sender || event.senderFrame !== event.sender.mainFrame) throw new Error('Invalid caller')
  }
  ipcMain.handle('star-prompt:run-completed', (event, count: unknown) => { check(event); return prompt.runCompleted(countSchema.parse(count)) })
  ipcMain.handle('star-prompt:dismiss', event => { check(event); return prompt.dismiss() })
  ipcMain.handle('star-prompt:star', event => { check(event); return prompt.star() })
}
