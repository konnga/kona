import { t } from './i18n'
import type { BrowserBridge, BrowserState, BrowserTab } from '@kona/shared/browser'
import type { WorkspaceTab } from './workspace-tabs'
import { workspaceTabLabels } from './workspace-tabs'

type BrowserContent = Extract<WorkspaceTab, { kind: 'browser' }>
export interface WorkspaceBrowserState { creating: boolean; errors: Map<string, string> }
interface BrowserHost {
  bridge(): Pick<BrowserBridge, 'browserState' | 'browserOpen' | 'browserClose' | 'onBrowserChange'>
  tabs(): BrowserContent[]
  restore(page: BrowserTab): BrowserContent | undefined
  failed(tab: BrowserContent, message: string): void
  error(message: string): void
}
function failure(cause: unknown): string {
  return cause instanceof Error ? cause.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : t('工作区操作失败。')
}

/** One owner for native browser updates; the component owns tab selection and the single viewport. */
export class WorkspaceBrowsers {
  private latest: BrowserState | null = null
  private opening: BrowserContent | null = null
  private closing = new Map<string, Promise<boolean>>()
  private rejected = new Set<string>()
  private unsubscribe: (() => void) | undefined
  private disposed = false
  constructor(readonly state: WorkspaceBrowserState, private host: BrowserHost) {}
  async start(): Promise<void> {
    if (this.disposed || this.unsubscribe) return
    try {
      const bridge = this.host.bridge()
      this.unsubscribe = bridge.onBrowserChange(state => this.accept(state))
      this.accept(await bridge.browserState())
    }
    catch (cause) { if (!this.disposed) this.host.error(failure(cause)) }
  }
  private accept(state: BrowserState): void {
    if (this.disposed || this.latest && state.revision < this.latest.revision) return
    this.latest = state
    for (const page of state.tabs) {
      let tab = this.host.tabs().find(tab => tab.browserId === page.id)
      // Open responses identify their own page. An unrelated popup must not consume the pending tab.
      if (!tab && this.opening) continue
      if (!tab && !this.rejected.has(page.id)) tab = this.host.restore(page)
      if (!tab) {
        if (!this.rejected.has(page.id)) {
          this.rejected.add(page.id)
          void this.host.bridge().browserClose(page.id).catch(cause => {
            this.rejected.delete(page.id)
            if (!this.disposed) this.host.error(failure(cause))
          })
        }
        continue
      }
      tab.browserId = page.id
      tab.title = page.url ? page.title : workspaceTabLabels.browser
    }
    for (const id of this.rejected) if (!state.tabs.some(page => page.id === id)) this.rejected.delete(id)
  }
  async open(tab: BrowserContent, url?: string): Promise<void> {
    if (this.disposed || this.state.creating) return
    this.opening = tab
    this.state.creating = true
    try {
      const result = await this.host.bridge().browserOpen(url)
      if (this.disposed) return
      const page = result.tabs.find(page => page.id === result.activeId)
      if (!page) throw new Error(t('未能确认新网页，请重试。'))
      tab.browserId = page.id
      this.opening = null
      this.accept(this.latest && this.latest.revision > result.revision ? this.latest : result)
    } catch (cause) {
      if (!this.disposed) this.host.failed(tab, failure(cause))
    } finally {
      this.opening = null
      if (!this.disposed) {
        this.state.creating = false
        if (this.latest) this.accept(this.latest)
      }
    }
  }
  close(tab: BrowserContent): Promise<boolean> {
    if (this.disposed || this.opening?.id === tab.id) return Promise.resolve(false)
    const pending = this.closing.get(tab.id)
    if (pending) return pending
    if (!tab.browserId) return Promise.resolve(true)
    const browserId = tab.browserId
    const job = Promise.resolve().then(async () => {
      try {
        await this.host.bridge().browserClose(browserId)
        if (this.disposed) return false
        this.state.errors.delete(tab.id)
        return true
      } catch (cause) {
        // A lost response can follow a successful native close. Confirm absence before retrying.
        try {
          const state = await this.host.bridge().browserState()
          if (!this.disposed && !state.tabs.some(page => page.id === browserId)) {
            this.state.errors.delete(tab.id)
            return true
          }
        } catch { /* Keep the binding until native state can confirm removal. */ }
        if (!this.disposed) this.state.errors.set(tab.id, failure(cause))
        return false
      }
    }).finally(() => { this.closing.delete(tab.id) })
    this.closing.set(tab.id, job)
    return job
  }
  dispose(): void {
    this.disposed = true
    this.unsubscribe?.()
    this.unsubscribe = undefined
    this.latest = null
    this.state.errors.clear()
    this.rejected.clear()
  }
}
