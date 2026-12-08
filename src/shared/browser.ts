export interface BrowserTab {
  id: string; title: string; url: string; loading: boolean; canGoBack: boolean; canGoForward: boolean; error: string | null
}
export interface BrowserState { tabs: BrowserTab[]; activeId: string | null; revision: number }
export interface BrowserViewport { sequence: number; tabId: string | null; bounds: { x: number; y: number; width: number; height: number } | null }
export type BrowserAction = 'back' | 'forward' | 'reload' | 'stop'
export interface BrowserBridge {
  browserState(): Promise<BrowserState>
  browserOpen(url?: string): Promise<BrowserState>
  browserNavigate(id: string, url: string): Promise<BrowserState>
  browserSelect(id: string): Promise<BrowserState>
  browserClose(id: string): Promise<BrowserState>
  browserAction(id: string, action: BrowserAction): Promise<BrowserState>
  browserViewport(viewport: BrowserViewport): Promise<void>
  onBrowserChange(listener: (state: BrowserState) => void): () => void
}

export function browserURL(input: string): string {
  const value = input.trim()
  if (!value || value.length > 8192 || /^[/?#]/.test(value) || /[\u0000-\u0020\u007f\\]/.test(value)) throw new Error('请输入有效的 HTTP／HTTPS 网址。')
  const local = /^(?:localhost|127(?:\.\d{1,3}){3}|\[::1\])(?::\d+)?(?:[/?#]|$)/i.test(value)
  const explicit = /^[a-z][a-z\d+.-]*:/i.test(value) && !local && !/^[^/:]+\.\w+:\d+(?:[/?#]|$)/.test(value)
  let url: URL
  try { url = new URL(explicit ? value : `${local ? 'http' : 'https'}://${value}`) }
  catch { throw new Error('请输入有效的 HTTP／HTTPS 网址。') }
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || !url.hostname) throw new Error('仅支持不含账号密码的 HTTP／HTTPS 网址。')
  return url.href
}
