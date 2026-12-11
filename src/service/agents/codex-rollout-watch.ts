import { watch, type FSWatcher } from 'node:fs'

/** A short-lived wake-up signal for the selected transcript. Content still comes
 * from the project- and account-bound history reader. */
export class CodexRolloutWatch {
  private selected?: { sessionId: string; path: string; watcher: FSWatcher }
  private expiry?: ReturnType<typeof setTimeout>

  constructor(private changed: (sessionId: string) => void) {}

  observe(sessionId: string, path: string): void {
    if (this.selected?.sessionId !== sessionId || this.selected.path !== path) {
      this.close()
      try {
        const watcher = watch(path, { persistent: false }, event => {
          if (this.selected?.watcher !== watcher) return
          if (event === 'rename') this.close()
          this.changed(sessionId)
        })
        watcher.on('error', () => { if (this.selected?.watcher === watcher) this.close() })
        this.selected = { sessionId, path, watcher }
      } catch { return } // Polling also covers deleted files and unsupported filesystems.
    }
    clearTimeout(this.expiry)
    this.expiry = setTimeout(() => this.close(), 15000)
    this.expiry.unref()
  }

  close(): void {
    clearTimeout(this.expiry)
    this.selected?.watcher.close()
    delete this.selected
  }
}
