// Isolated desktop renderer for development HMR. No Agent execution backend.
import { app, BrowserWindow, ipcMain } from 'electron'
import { fileURLToPath } from 'node:url'
void (async () => {
const url = new URL(process.env.KONA_HMR_URL)
if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1') throw new Error('Expected a local Vite server')
app.setName('Kona HMR Verification'); app.setPath('userData', process.env.KONA_HOME)
await app.whenReady()
ipcMain.handle('runtime:status', () => ({ state: 'connected', detail: '', canRestart: false }))
ipcMain.handle('runtime:call', (_event, input) => {
  if (input.method !== 'snapshot') throw new Error('HMR fixture does not execute tasks')
  return { projects: [{ id: 'hmr-project', name: 'HMR verification', path: process.env.KONA_HOME, createdAt: 1 }], sessions: [], agents: [{ id: 'claude', name: 'HMR fixture', command: null, version: null, installed: true, supported: true, detail: '', probe: null, transport: 'claude' }] }
})
const window = new BrowserWindow({ width: 1180, height: 800, show: false, webPreferences: { preload: fileURLToPath(new URL('../../out/preload/index.cjs', import.meta.url)), contextIsolation: true, sandbox: true, nodeIntegration: false } })
await window.loadURL(url.href)
})().catch(error => { console.error(error); app.exit(1) })
