import { t } from '@kona/shared/i18n'
import { BrowserWindow, WebContentsView, ipcMain, session } from 'electron'
import type { IpcMainInvokeEvent } from 'electron'
import { randomUUID } from 'node:crypto'
import { attachBrowserShortcuts } from './window-shortcuts'
import { z } from 'zod'
import { browserURL, browserURLTitle, isFileBrowserURL, type BrowserAction, type BrowserCapture, type BrowserConsoleEntry, type BrowserDesignElement, type BrowserDiagnostics, type BrowserNetworkFailure, type BrowserState, type BrowserTab, type BrowserViewport } from '@kona/shared/browser'

const DESIGN_PICK_PREFIX = '__KONA_DESIGN_PICK__:'
const DESIGN_CANCEL_MARKER = '__KONA_DESIGN_CANCEL__'

const DESIGN_MODE_ENABLE_SCRIPT = `(() => {
  if (window.__konaDesignCleanup) window.__konaDesignCleanup();
  const box = document.createElement('div');
  box.setAttribute('data-kona-design-ui', '1');
  Object.assign(box.style, {
    position: 'fixed', pointerEvents: 'none', zIndex: '2147483646',
    border: '2px solid #006adc', background: 'rgba(0, 106, 220, 0.12)',
    borderRadius: '4px', transition: 'all 40ms ease', display: 'none',
  });
  const label = document.createElement('div');
  label.setAttribute('data-kona-design-ui', '1');
  Object.assign(label.style, {
    position: 'fixed', pointerEvents: 'none', zIndex: '2147483647',
    background: '#006adc', color: '#fff', font: '11px/1.4 ui-monospace, Menlo, monospace',
    padding: '2px 6px', borderRadius: '4px', display: 'none', maxWidth: '320px',
    whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
  });
  document.documentElement.appendChild(box);
  document.documentElement.appendChild(label);
  const selectorOf = (el) => {
    if (!el || el.nodeType !== 1) return '';
    if (el.id) return '#' + CSS.escape(el.id);
    const parts = [];
    let cur = el;
    while (cur && cur.nodeType === 1 && parts.length < 4) {
      let part = cur.tagName.toLowerCase();
      if (cur.classList && cur.classList.length) {
        part += '.' + Array.from(cur.classList).slice(0, 2).map(c => CSS.escape(c)).join('.');
      }
      parts.unshift(part);
      if (cur.id) break;
      cur = cur.parentElement;
    }
    return parts.join(' > ');
  };
  let current = null;
  const onMove = (e) => {
    const target = document.elementFromPoint(e.clientX, e.clientY);
    if (!target || target.hasAttribute('data-kona-design-ui')) return;
    current = target;
    const r = target.getBoundingClientRect();
    Object.assign(box.style, { display: 'block', left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
    label.textContent = selectorOf(target) + ' (' + Math.round(r.width) + 'x' + Math.round(r.height) + ')';
    Object.assign(label.style, { display: 'block', left: Math.max(4, r.left) + 'px', top: Math.max(4, r.top - 22) + 'px' });
  };
  const cleanup = () => {
    window.removeEventListener('mousemove', onMove, true);
    window.removeEventListener('click', onClick, true);
    window.removeEventListener('keydown', onKey, true);
    box.remove(); label.remove();
    delete window.__konaDesignCleanup;
  };
  const onKey = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cleanup(); console.debug('${DESIGN_CANCEL_MARKER}'); }
  };
  const onClick = (e) => {
    if (!current) return;
    e.preventDefault(); e.stopPropagation();
    const cs = getComputedStyle(current);
    const r = current.getBoundingClientRect();
    const keys = ['display','position','color','backgroundColor','fontSize','fontFamily','fontWeight','padding','margin','border','borderRadius','gap'];
    const styles = {};
    for (const k of keys) { const v = cs[k]; if (v && v !== 'none' && v !== '0px' && v !== 'normal' && v !== 'rgba(0, 0, 0, 0)') styles[k] = v; }
    const payload = {
      tag: current.tagName.toLowerCase(),
      selector: selectorOf(current),
      text: (current.innerText || '').trim().slice(0, 240),
      html: (current.outerHTML || '').slice(0, 1500),
      styles,
      rect: { width: Math.round(r.width), height: Math.round(r.height) },
    };
    cleanup();
    console.debug('${DESIGN_PICK_PREFIX}' + JSON.stringify(payload));
  };
  window.addEventListener('mousemove', onMove, true);
  window.addEventListener('click', onClick, true);
  window.addEventListener('keydown', onKey, true);
  window.__konaDesignCleanup = cleanup;
})();`

const DESIGN_MODE_DISABLE_SCRIPT = `(() => { if (window.__konaDesignCleanup) window.__konaDesignCleanup(); })();`

const IDLE_HIBERNATE_MS = 5 * 60 * 1000

interface Tab {
  view: WebContentsView | null
  visible: boolean
  hiddenAt: number
  hibernated: boolean
  state: BrowserTab
  console: BrowserConsoleEntry[]
  network: BrowserNetworkFailure[]
}
const owners = new Map<number, BrowserController>()
const partition = 'persist:kona-browser'
let secured = false
function allowed(url: string) { try { return browserURL(url) === new URL(url).href } catch { return false } }
function navigationAllowed(destination: string, fromUrl: string) {
  if (!allowed(destination)) return false
  // Remote web pages must never navigate, redirect, or open popups into local file:// URLs.
  if (isFileBrowserURL(destination)) return Boolean(fromUrl) && isFileBrowserURL(fromUrl)
  return true
}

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
    this.timer = setInterval(() => {
      const now = Date.now()
      if (now - this.lastFrame > 2500) this.hide()
      for (const tab of this.tabs.values()) {
        if (tab.view && !tab.visible && tab.hiddenAt > 0 && now - tab.hiddenAt >= IDLE_HIBERNATE_MS) {
          this.hibernate(tab)
        }
      }
    }, 1000)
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
  private tab(id: string) { const tab = this.tabs.get(id); if (!tab) throw new Error(t('浏览器标签已关闭。')); return tab }
  private update(tab: Tab) {
    if (this.disposed || !this.tabs.has(tab.state.id) || !tab.view || tab.view.webContents.isDestroyed()) return
    const contents = tab.view.webContents
    tab.state.canGoBack = contents.navigationHistory.canGoBack()
    tab.state.canGoForward = contents.navigationHistory.canGoForward()
    tab.state.loading = contents.isLoading()
    const title = contents.getTitle().trim()
    if (title && !tab.state.loading) tab.state.title = title.slice(0, 200)
    this.publish()
  }
  private attachView(tab: Tab): WebContentsView {
    const view = new WebContentsView({ webPreferences: {
      partition, contextIsolation: true, sandbox: true, nodeIntegration: false, nodeIntegrationInSubFrames: false,
      webSecurity: true, allowRunningInsecureContent: false, webviewTag: false, navigateOnDragDrop: false,
      backgroundThrottling: true,
      // Remote pages never receive Kona's preload or a native bridge.
    } })
    view.setVisible(false)
    view.webContents.setBackgroundThrottling(true)
    tab.view = view
    tab.visible = false
    tab.hiddenAt = Date.now()
    attachBrowserShortcuts(this.window, view, tab.state.id)
    this.window.contentView.addChildView(view)
    const contents = view.webContents
    const guard = (event: { preventDefault(): void }, destination: string, fromUrl = tab.state.url) => {
      if (navigationAllowed(destination, fromUrl)) return
      event.preventDefault(); tab.state.error = t('此链接不能在内置浏览器中打开。'); this.publish()
    }
    contents.on('will-navigate', event => guard(event, event.url))
    contents.on('will-redirect', event => guard(event, event.url))
    contents.on('will-frame-navigate', event => {
      if (!event.isMainFrame && /^(?:about:blank|data:|blob:)/.test(event.url)) return
      const frameUrl = !event.isMainFrame && event.frame?.url && !event.frame.url.startsWith('about:')
        ? event.frame.url
        : (!event.isMainFrame && event.frame?.parent?.url ? event.frame.parent.url : tab.state.url)
      guard(event, event.url, frameUrl)
    })
    contents.on('will-attach-webview', event => event.preventDefault())
    contents.setWindowOpenHandler(({ url: target }) => {
      try {
        const normalized = browserURL(target)
        if (!navigationAllowed(normalized, tab.state.url)) throw new Error('blocked')
        this.open(normalized)
      } catch {
        tab.state.error = t('无法打开新标签，请检查网址或关闭多余标签。'); this.publish()
      }
      return { action: 'deny' }
    })
    contents.on('did-start-navigation', (_event, url, inPlace, isMainFrame) => {
      if (isMainFrame) {
        if (!inPlace) { tab.console.length = 0; tab.network.length = 0; tab.state.issueCount = 0; tab.state.designMode = false }
        if (allowed(url)) tab.state.url = url; tab.state.error = null; this.update(tab)
      }
    })
    contents.on('console-message', (event: unknown, legacyLevel?: number, legacyMessage?: string, legacyLine?: number, legacySource?: string) => {
      let level: 'warning' | 'error' | null = null
      let message = ''
      let line = 0
      let source = ''
      if (event && typeof event === 'object' && 'message' in event) {
        const params = event as { level?: string | number; message?: string; lineNumber?: number; sourceId?: string }
        if (params.level === 'warning' || params.level === 2) level = 'warning'
        else if (params.level === 'error' || params.level === 3) level = 'error'
        message = String(params.message ?? '')
        line = Number(params.lineNumber ?? 0) || 0
        source = String(params.sourceId ?? '')
      } else {
        if (legacyLevel === 2) level = 'warning'
        else if (legacyLevel === 3) level = 'error'
        message = String(legacyMessage ?? '')
        line = Number(legacyLine ?? 0) || 0
        source = String(legacySource ?? '')
      }
      if (message === DESIGN_CANCEL_MARKER) {
        tab.state.designMode = false
        this.publish()
        return
      }
      if (message.startsWith(DESIGN_PICK_PREFIX)) {
        tab.state.designMode = false
        this.publish()
        try {
          const parsed = JSON.parse(message.slice(DESIGN_PICK_PREFIX.length)) as Omit<BrowserDesignElement, 'url' | 'title'>
          const element: BrowserDesignElement = {
            ...parsed,
            url: tab.state.url,
            title: tab.state.title,
          }
          if (!this.window.webContents.isDestroyed()) {
            this.window.webContents.send('browser:design-pick', tab.state.id, element)
          }
        } catch {}
        return
      }
      if (!level || !message) return
      tab.console.push({ level, message: message.slice(0, 1200), source: source.slice(0, 400), line, timestamp: Date.now() })
      if (tab.console.length > 50) tab.console.shift()
      tab.state.issueCount = tab.console.length + tab.network.length
      this.publish()
    })
    const update = () => this.update(tab)
    contents.on('did-start-loading', update)
    contents.on('did-stop-loading', update)
    contents.on('did-navigate', (_event, url) => { if (allowed(url)) tab.state.url = url; update() })
    contents.on('did-navigate-in-page', (_event, url, isMainFrame) => { if (isMainFrame && allowed(url)) tab.state.url = url; update() })
    contents.on('page-title-updated', update)
    contents.on('did-fail-load', (_event, code, _description, destination, isMainFrame) => {
      if (isMainFrame && code !== -3 && (!destination || destination === tab.state.url)) {
        tab.state.error = t('网页加载失败（{0}），请检查地址或重新加载。', { 0: code }); tab.state.loading = false; this.publish()
      }
    })
    contents.on('render-process-gone', () => {
      if (tab.view !== view) return
      tab.state.loading = false; tab.state.error = t('网页进程已停止，请重新加载。'); view.setVisible(false); tab.visible = false; this.publish()
    })
    return view
  }
  private hibernate(tab: Tab) {
    const view = tab.view
    if (!view || tab.visible || !tab.state.url || tab.state.loading || tab.state.designMode) return
    if (!view.webContents.isDestroyed() && view.webContents.isCurrentlyAudible()) return
    tab.view = null
    tab.visible = false
    tab.hiddenAt = 0
    tab.hibernated = true
    tab.state.canGoBack = false
    tab.state.canGoForward = false
    tab.console.length = 0
    tab.network.length = 0
    tab.state.issueCount = 0
    try { this.window.contentView.removeChildView(view) } catch {}
    if (!view.webContents.isDestroyed()) view.webContents.close({ waitForBeforeUnload: false })
    this.publish()
  }
  private wake(tab: Tab): WebContentsView {
    if (tab.view && !tab.view.webContents.isDestroyed()) return tab.view
    const view = this.attachView(tab)
    tab.hibernated = false
    if (tab.state.url) {
      tab.state.error = null
      tab.state.loading = true
      void view.webContents.loadURL(tab.state.url).catch(() => { /* did-fail-load reports a sanitized error. */ })
      this.publish()
    }
    return view
  }
  open(input?: string) {
    const url = input ? browserURL(input) : ''
    if (this.tabs.size >= 12) throw new Error(t('最多打开 12 个网页，请先关闭不需要的标签。'))
    const tab: Tab = { view: null, visible: false, hiddenAt: Date.now(), hibernated: false, state: { id: randomUUID(), title: t('新标签页'), url: '', loading: false, canGoBack: false, canGoForward: false, error: null, issueCount: 0, designMode: false }, console: [], network: [] }
    this.tabs.set(tab.state.id, tab)
    this.attachView(tab)
    this.select(tab.state.id)
    if (url) this.navigate(tab.state.id, url)
    return this.state()
  }
  navigate(id: string, input: string) {
    const url = browserURL(input), tab = this.tab(id)
    const view = tab.view && !tab.view.webContents.isDestroyed() ? tab.view : this.attachView(tab)
    tab.hibernated = false
    tab.state.url = url; tab.state.title = browserURLTitle(url); tab.state.error = null; tab.state.loading = true
    // Return immediately so stop/navigation remain available while a page is loading.
    void view.webContents.loadURL(url).catch(() => { /* did-fail-load reports a sanitized error. */ })
    this.publish(); return this.state()
  }
  select(id: string) {
    const tab = this.tab(id)
    this.hide()
    this.activeId = id
    if (tab.hibernated || (tab.state.url && (!tab.view || tab.view.webContents.isDestroyed()))) {
      this.wake(tab)
    }
    this.publish()
    return this.state()
  }
  close(id: string) {
    const tab = this.tab(id), keys = [...this.tabs.keys()], at = keys.indexOf(id)
    this.tabs.delete(id)
    if (tab.view) {
      try { this.window.contentView.removeChildView(tab.view) } catch {}
      if (!tab.view.webContents.isDestroyed()) tab.view.webContents.close({ waitForBeforeUnload: false })
      tab.view = null
    }
    if (this.activeId === id) this.activeId = keys[at + 1] ?? keys[at - 1] ?? null
    this.hide(); this.publish(); return this.state()
  }
  action(id: string, action: BrowserAction) {
    const tab = this.tab(id)
    if (action === 'reload' && tab.state.url) {
      if (tab.state.error || !tab.view || tab.view.webContents.isDestroyed()) return this.navigate(id, tab.state.url)
      tab.view.webContents.reload()
      this.update(tab); return this.state()
    }
    if (!tab.view || tab.view.webContents.isDestroyed()) return this.state()
    const contents = tab.view.webContents
    if (action === 'back' && contents.navigationHistory.canGoBack()) {
      const target = contents.navigationHistory.getEntryAtIndex(contents.navigationHistory.getActiveIndex() - 1)?.url
      if (target && allowed(target)) tab.state.url = target
      contents.navigationHistory.goBack()
    }
    if (action === 'forward' && contents.navigationHistory.canGoForward()) {
      const target = contents.navigationHistory.getEntryAtIndex(contents.navigationHistory.getActiveIndex() + 1)?.url
      if (target && allowed(target)) tab.state.url = target
      contents.navigationHistory.goForward()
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
    const now = Date.now()
    this.viewport = value; this.lastFrame = now
    if (!value.bounds || value.tabId !== this.activeId || this.window.isMinimized() || !this.window.isVisible()) { this.hide(); return }
    const tab = this.tabs.get(value.tabId ?? '')
    if (!tab?.state.url || tab.state.error) { this.hide(); return }
    for (const other of this.tabs.values()) {
      if (other !== tab) {
        if (other.view && !other.view.webContents.isDestroyed()) {
          other.view.setVisible(false)
          other.view.webContents.setBackgroundThrottling(true)
        }
        if (other.visible || !other.hiddenAt) other.hiddenAt = now
        other.visible = false
      }
    }
    const scale = this.window.webContents.getZoomFactor(), [width = 0, height = 0] = this.window.getContentSize(), b = value.bounds
    const x = Math.max(0, Math.round(b.x * scale)), y = Math.max(0, Math.round(b.y * scale))
    const right = Math.min(width, Math.round((b.x + b.width) * scale)), bottom = Math.min(height, Math.round((b.y + b.height) * scale))
    if (right - x < 1 || bottom - y < 1) { this.hide(); return }
    const view = this.wake(tab)
    tab.visible = true
    tab.hiddenAt = 0
    view.webContents.setBackgroundThrottling(false)
    view.setBounds({ x, y, width: right - x, height: bottom - y }); view.setVisible(true)
  }
  hide() {
    const now = Date.now()
    for (const tab of this.tabs.values()) {
      if (tab.view && !tab.view.webContents.isDestroyed()) {
        tab.view.setVisible(false)
        tab.view.webContents.setBackgroundThrottling(true)
      }
      if (tab.visible || !tab.hiddenAt) tab.hiddenAt = now
      tab.visible = false
    }
  }
  blockedDownload(contentsId: number) {
    const tab = [...this.tabs.values()].find(tab => tab.view && !tab.view.webContents.isDestroyed() && tab.view.webContents.id === contentsId)
    if (tab) { tab.state.error = t('请使用“在系统浏览器打开”下载此文件。'); this.publish() }
  }
  recordNetworkFailure(contentsId: number | undefined, entry: BrowserNetworkFailure) {
    if (typeof contentsId !== 'number') return
    const tab = [...this.tabs.values()].find(item => item.view && !item.view.webContents.isDestroyed() && item.view.webContents.id === contentsId)
    if (!tab) return
    tab.network.push(entry)
    if (tab.network.length > 50) tab.network.shift()
    tab.state.issueCount = tab.console.length + tab.network.length
    this.publish()
  }
  diagnostics(id: string): BrowserDiagnostics {
    const tab = this.tab(id)
    return { console: [...tab.console], network: [...tab.network] }
  }
  hasFileTab(contentsId: number | undefined): boolean {
    if (typeof contentsId !== 'number') return false
    const tab = [...this.tabs.values()].find(item => item.view && !item.view.webContents.isDestroyed() && item.view.webContents.id === contentsId)
    return Boolean(tab?.state.url && isFileBrowserURL(tab.state.url))
  }
  async capture(id: string): Promise<BrowserCapture> {
    const tab = this.tab(id)
    if (!tab.state.url || !tab.view || tab.view.webContents.isDestroyed()) throw new Error(t('当前标签没有可截图的网页。'))
    const image = await tab.view.webContents.capturePage()
    const buffer = image.toPNG()
    if (!buffer.length) throw new Error(t('截图失败，请确保网页已加载完成。'))
    const host = browserURLTitle(tab.state.url).replace(/[^a-z0-9.-]/gi, '_') || 'page'
    return { name: `browser-${host}-${Date.now()}.png`, data: buffer.toString('base64') }
  }
  async setDesignMode(id: string, enabled: boolean): Promise<BrowserState> {
    const tab = this.tab(id)
    if (!tab.state.url || !tab.view || tab.view.webContents.isDestroyed()) {
      tab.state.designMode = false
      this.publish()
      return this.state()
    }
    tab.state.designMode = enabled
    try {
      await tab.view.webContents.executeJavaScript(enabled ? DESIGN_MODE_ENABLE_SCRIPT : DESIGN_MODE_DISABLE_SCRIPT, true)
    } catch {
      tab.state.designMode = false
    }
    this.publish()
    return this.state()
  }
  dispose() {
    if (this.disposed) return
    this.disposed = true; clearInterval(this.timer); owners.delete(this.ownerId)
    for (const tab of this.tabs.values()) {
      if (tab.view && !tab.view.webContents.isDestroyed()) tab.view.webContents.close({ waitForBeforeUnload: false })
      tab.view = null
    }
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
      try {
        const protocol = new URL(details.url).protocol
        if (protocol === 'file:') {
          const allowFile = [...owners.values()].some(owner => owner.hasFileTab(details.webContentsId))
          callback({ cancel: !allowFile })
          return
        }
        callback({ cancel: !['http:', 'https:', 'ws:', 'wss:', 'data:', 'blob:', 'about:'].includes(protocol) })
      }
      catch { callback({ cancel: true }) }
    })
    profile.webRequest.onErrorOccurred(details => {
      if (details.error === 'net::ERR_ABORTED') return
      for (const owner of owners.values()) {
        owner.recordNetworkFailure(details.webContentsId, {
          url: details.url.slice(0, 500),
          method: details.method || 'GET',
          error: details.error,
          statusCode: null,
          timestamp: Date.now(),
        })
      }
    })
    profile.webRequest.onCompleted(details => {
      if (details.statusCode < 400) return
      for (const owner of owners.values()) {
        owner.recordNetworkFailure(details.webContentsId, {
          url: details.url.slice(0, 500),
          method: details.method || 'GET',
          error: `HTTP ${details.statusCode}`,
          statusCode: details.statusCode,
          timestamp: Date.now(),
        })
      }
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
  ipcMain.handle('browser:diagnostics', (event, input: unknown) => owner(event).diagnostics(id.parse(input)))
  ipcMain.handle('browser:capture', (event, input: unknown) => owner(event).capture(id.parse(input)))
  ipcMain.handle('browser:design-mode', (event, input: unknown) => {
    const value = z.object({ id, enabled: z.boolean() }).strict().parse(input)
    return owner(event).setDesignMode(value.id, value.enabled)
  })
}
