import { BrowserWindow, WebContentsView, ipcMain, session } from 'electron'
import type { IpcMainInvokeEvent } from 'electron'
import { randomUUID } from 'node:crypto'
import { attachBrowserShortcuts } from './window-shortcuts'
import { z } from 'zod'
import { browserURL, type BrowserAction, type BrowserState, type BrowserTab, type BrowserViewport } from '../shared/browser'

interface Tab { view: WebContentsView; state: BrowserTab }
const owners = new Map<number, BrowserController>()
const partition = 'persist:kona-browser'
let secured = false
function allowed(url: string) { try { return browserURL(url) === new URL(url).href } catch { return false } }

class BrowserController {
  private tabs = new Map<string, Tab>()
  private activeId: string | null = null
  private revision = 0
  private viewport: BrowserViewport = { sequence: -1, tabId: null, bounds: null }
  private lastFrame = 0
  private disposed = false
  private ownerId: number
  private timer: ReturnType<typeof setInterval>
  constructor(readonly window: BrowserWindow) {
    this.ownerId = window.webContents.id
    this.timer = setInterval(() => { if (Date.now() - this.lastFrame > 2500) this.hide() }, 1000)
    this.timer.unref()
    window.on('resize', () => this.hide())
    window.on('hide', () => this.hide())
    window.on('minimize', () => this.hide())
    window.webContents.on('did-start-loading', () => { this.hide(); this.viewport.sequence = -1; this.lastFrame = 0 })
    window.webContents.on('render-process-gone', () => this.hide())
    window.on('closed', () => this.dispose())
  }
  state(): BrowserState { return { tabs: [...this.tabs.values()].map(tab => ({ ...tab.state })), activeId: this.activeId, revision: this.revision } }
  private publish() {
    if (this.disposed) return
    this.revision++
    if (!this.window.webContents.isDestroyed()) this.window.webContents.send('browser:changed', this.state())
  }
  private tab(id: string) { const tab = this.tabs.get(id); if (!tab) throw new Error('浏览器标签已关闭。'); return tab }
  private update(tab: Tab) {
    if (this.disposed || !this.tabs.has(tab.state.id) || tab.view.webContents.isDestroyed()) return
    const contents = tab.view.webContents
    tab.state.canGoBack = contents.navigationHistory.canGoBack()
    tab.state.canGoForward = contents.navigationHistory.canGoForward()
    tab.state.loading = contents.isLoading()
    const title = contents.getTitle().trim()
    if (title && !tab.state.loading) tab.state.title = title.slice(0, 200)
    this.publish()
  }
  open(input?: string) {
    const url = input ? browserURL(input) : ''
    if (this.tabs.size >= 12) throw new Error('最多打开 12 个网页，请先关闭不需要的标签。')
    const view = new WebContentsView({ webPreferences: {
      partition, contextIsolation: true, sandbox: true, nodeIntegration: false, nodeIntegrationInSubFrames: false,
      webSecurity: true, allowRunningInsecureContent: false, webviewTag: false, navigateOnDragDrop: false,
      // Remote pages never receive Kona's preload or a native bridge.
    } })
    view.setVisible(false)
    const tab: Tab = { view, state: { id: randomUUID(), title: '新标签页', url: '', loading: false, canGoBack: false, canGoForward: false, error: null } }
    attachBrowserShortcuts(this.window, view, tab.state.id)
    this.tabs.set(tab.state.id, tab)
    this.window.contentView.addChildView(view)
    const contents = view.webContents
    const guard = (event: { preventDefault(): void }, destination: string) => {
      if (allowed(destination)) return
      event.preventDefault(); tab.state.error = '此链接不能在内置浏览器中打开。'; this.publish()
    }
    contents.on('will-navigate', event => guard(event, event.url))
    contents.on('will-redirect', event => guard(event, event.url))
    contents.on('will-frame-navigate', event => {
      if (!event.isMainFrame && /^(?:about:blank|data:|blob:)/.test(event.url)) return
      guard(event, event.url)
    })
    contents.on('will-attach-webview', event => event.preventDefault())
    contents.setWindowOpenHandler(({ url: target }) => {
      try { this.open(browserURL(target)) } catch { tab.state.error = '无法打开新标签，请检查网址或关闭多余标签。'; this.publish() }
      return { action: 'deny' }
    })
    contents.on('did-start-navigation', (_event, url, _inPlace, isMainFrame) => {
      if (isMainFrame) { if (allowed(url)) tab.state.url = url; tab.state.error = null; this.update(tab) }
    })
    const update = () => this.update(tab)
    contents.on('did-start-loading', update)
    contents.on('did-stop-loading', update)
    contents.on('did-navigate', (_event, url) => { if (allowed(url)) tab.state.url = url; update() })
    contents.on('did-navigate-in-page', (_event, url, isMainFrame) => { if (isMainFrame && allowed(url)) tab.state.url = url; update() })
    contents.on('page-title-updated', update)
    contents.on('did-fail-load', (_event, code, _description, destination, isMainFrame) => {
      if (isMainFrame && code !== -3 && (!destination || destination === tab.state.url)) {
        tab.state.error = `网页加载失败（${code}），请检查地址或重新加载。`; tab.state.loading = false; this.publish()
      }
    })
    contents.on('render-process-gone', () => { tab.state.loading = false; tab.state.error = '网页进程已停止，请重新加载。'; view.setVisible(false); this.publish() })
    this.select(tab.state.id)
    if (url) this.navigate(tab.state.id, url)
    return this.state()
  }
  navigate(id: string, input: string) {
    const url = browserURL(input), tab = this.tab(id)
    tab.state.url = url; tab.state.title = new URL(url).host; tab.state.error = null; tab.state.loading = true
    // Return immediately so stop/navigation remain available while a page is loading.
    void tab.view.webContents.loadURL(url).catch(() => { /* did-fail-load reports a sanitized error. */ })
    this.publish(); return this.state()
  }
  select(id: string) { this.tab(id); this.hide(); this.activeId = id; this.publish(); return this.state() }
  close(id: string) {
    const tab = this.tab(id), keys = [...this.tabs.keys()], at = keys.indexOf(id)
    this.tabs.delete(id); this.window.contentView.removeChildView(tab.view); tab.view.webContents.close({ waitForBeforeUnload: false })
    if (this.activeId === id) this.activeId = keys[at + 1] ?? keys[at - 1] ?? null
    this.hide(); this.publish(); return this.state()
  }
  action(id: string, action: BrowserAction) {
    const tab = this.tab(id), contents = tab.view.webContents
    if (action === 'back' && contents.navigationHistory.canGoBack()) contents.navigationHistory.goBack()
    if (action === 'forward' && contents.navigationHistory.canGoForward()) contents.navigationHistory.goForward()
    if (action === 'reload' && tab.state.url) {
      if (tab.state.error) return this.navigate(id, tab.state.url)
      contents.reload()
    }
    if (action === 'stop') {
      contents.stop()
      const current = contents.getURL()
      if (allowed(current)) tab.state.url = current
    }
    this.update(tab); return this.state()
  }
  frame(value: BrowserViewport) {
    if (value.sequence <= this.viewport.sequence) return
    this.viewport = value; this.lastFrame = Date.now()
    if (!value.bounds || value.tabId !== this.activeId || this.window.isMinimized() || !this.window.isVisible()) { this.hide(); return }
    const tab = this.tabs.get(value.tabId ?? '')
    if (!tab?.state.url || tab.state.error) { this.hide(); return }
    for (const other of this.tabs.values()) if (other !== tab && !other.view.webContents.isDestroyed()) other.view.setVisible(false)
    const scale = this.window.webContents.getZoomFactor(), [width = 0, height = 0] = this.window.getContentSize(), b = value.bounds
    const x = Math.max(0, Math.round(b.x * scale)), y = Math.max(0, Math.round(b.y * scale))
    const right = Math.min(width, Math.round((b.x + b.width) * scale)), bottom = Math.min(height, Math.round((b.y + b.height) * scale))
    if (right - x < 1 || bottom - y < 1) { this.hide(); return }
    tab.view.setBounds({ x, y, width: right - x, height: bottom - y }); tab.view.setVisible(true)
  }
  hide() { for (const tab of this.tabs.values()) if (!tab.view.webContents.isDestroyed()) tab.view.setVisible(false) }
  blockedDownload(contentsId: number) {
    const tab = [...this.tabs.values()].find(tab => tab.view.webContents.id === contentsId)
    if (tab) { tab.state.error = '请使用“在系统浏览器打开”下载此文件。'; this.publish() }
  }
  dispose() {
    if (this.disposed) return
    this.disposed = true; clearInterval(this.timer); owners.delete(this.ownerId)
    for (const tab of this.tabs.values()) if (!tab.view.webContents.isDestroyed()) tab.view.webContents.close({ waitForBeforeUnload: false })
    this.tabs.clear()
  }
}

export function attachBrowser(window: BrowserWindow) {
  if (!secured) {
    secured = true
    const profile = session.fromPartition(partition)
    profile.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
    profile.setPermissionCheckHandler(() => false)
    profile.setDevicePermissionHandler(() => false)
    profile.setDisplayMediaRequestHandler((_request, callback) => callback({}))
    profile.on('will-download', (event, _item, contents) => { event.preventDefault(); for (const owner of owners.values()) owner.blockedDownload(contents.id) })
    profile.webRequest.onBeforeRequest((details, callback) => {
      try { callback({ cancel: !['http:', 'https:', 'ws:', 'wss:', 'data:', 'blob:', 'about:'].includes(new URL(details.url).protocol) }) }
      catch { callback({ cancel: true }) }
    })
  }
  owners.set(window.webContents.id, new BrowserController(window))
}

export function registerBrowserIPC() {
  const owner = (event: IpcMainInvokeEvent) => {
    const controller = owners.get(event.sender.id)
    if (!controller || event.senderFrame !== controller.window.webContents.mainFrame || event.sender !== controller.window.webContents) throw new Error('Invalid browser caller')
    return controller
  }
  const id = z.string().uuid(), url = z.string().max(8192)
  ipcMain.handle('browser:state', event => owner(event).state())
  ipcMain.handle('browser:open', (event, input: unknown) => owner(event).open(url.optional().parse(input)))
  ipcMain.handle('browser:navigate', (event, input: unknown) => { const value = z.object({ id, url }).strict().parse(input); return owner(event).navigate(value.id, value.url) })
  ipcMain.handle('browser:select', (event, input: unknown) => owner(event).select(id.parse(input)))
  ipcMain.handle('browser:close', (event, input: unknown) => owner(event).close(id.parse(input)))
  ipcMain.handle('browser:action', (event, input: unknown) => { const value = z.object({ id, action: z.enum(['back', 'forward', 'reload', 'stop']) }).strict().parse(input); return owner(event).action(value.id, value.action) })
  const coordinate = z.number().finite().min(-100000).max(100000)
  ipcMain.handle('browser:viewport', (event, input: unknown) => owner(event).frame(z.object({ sequence: z.number().int().nonnegative(), tabId: id.nullable(), bounds: z.object({ x: coordinate, y: coordinate, width: coordinate.nonnegative(), height: coordinate.nonnegative() }).strict().nullable() }).strict().parse(input)))
}
