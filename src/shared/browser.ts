import { t } from './i18n'
export interface BrowserTab {
  id: string; title: string; url: string; loading: boolean; canGoBack: boolean; canGoForward: boolean; error: string | null
  issueCount?: number
  designMode?: boolean
}
export interface BrowserDesignElement {
  tag: string
  selector: string
  text: string
  html: string
  styles: Record<string, string>
  rect: { width: number; height: number }
  url: string
  title: string
}
export interface BrowserConsoleEntry {
  level: 'warning' | 'error'
  message: string
  source: string
  line: number
  timestamp: number
}
export interface BrowserNetworkFailure {
  url: string
  method: string
  error: string
  statusCode: number | null
  timestamp: number
}
export interface BrowserDiagnostics {
  console: BrowserConsoleEntry[]
  network: BrowserNetworkFailure[]
}
export interface BrowserCapture {
  name: string
  data: string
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
  browserDiagnostics(id: string): Promise<BrowserDiagnostics>
  browserCapture(id: string): Promise<BrowserCapture>
  browserSetDesignMode(id: string, enabled: boolean): Promise<BrowserState>
  onBrowserDesignPick(listener: (tabId: string, element: BrowserDesignElement) => void): () => void
  onBrowserChange(listener: (state: BrowserState) => void): () => void
}

export function isFileBrowserURL(input: string): boolean {
  try { return new URL(input).protocol === 'file:' } catch { return false }
}

export function browserURLTitle(url: string): string {
  try {
    const parsed = new URL(url)
    if (parsed.protocol === 'file:') {
      const name = decodeURIComponent(parsed.pathname).split('/').filter(Boolean).at(-1)
      return name || t('本地文件')
    }
    return parsed.host || url
  } catch {
    return url
  }
}

export function browserURL(input: string): string {
  const value = input.trim()
  if (!value || value.length > 8192 || /^[/?#]/.test(value) || /[\u0000-\u001f\u007f]/.test(value)) {
    throw new Error(t('请输入有效的 HTTP／HTTPS 网址或本地 file:// 地址。'))
  }
  if (/^file:/i.test(value)) {
    if (value.includes('\\')) throw new Error(t('请输入有效的本地 file:// 文件地址。'))
    let url: URL
    try { url = new URL(value) }
    catch { throw new Error(t('请输入有效的本地 file:// 文件地址。')) }
    if (
      url.protocol !== 'file:'
      || url.username
      || url.password
      || (url.hostname && url.hostname.toLowerCase() !== 'localhost')
      || !url.pathname
      || url.pathname === '/'
    ) {
      throw new Error(t('仅支持本机绝对路径的 file:// 文件地址。'))
    }
    if (url.hostname) url.hostname = ''
    return url.href
  }
  if (/[\s\\]/.test(value)) throw new Error(t('请输入有效的 HTTP／HTTPS 网址或本地 file:// 地址。'))
  const local = /^(?:localhost|127(?:\.\d{1,3}){3}|\[::1\])(?::\d+)?(?:[/?#]|$)/i.test(value)
  const explicit = /^[a-z][a-z\d+.-]*:/i.test(value) && !local && !/^[^/:]+\.\w+:\d+(?:[/?#]|$)/.test(value)
  let url: URL
  try { url = new URL(explicit ? value : `${local ? 'http' : 'https'}://${value}`) }
  catch { throw new Error(t('请输入有效的 HTTP／HTTPS 网址或本地 file:// 地址。')) }
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || !url.hostname) {
    throw new Error(t('仅支持不含账号密码的 HTTP／HTTPS 或本地 file:// 地址。'))
  }
  return url.href
}
