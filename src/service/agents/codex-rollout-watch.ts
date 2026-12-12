import { watch, type FSWatcher } from 'node:fs'

/** A short-lived wake-up signal for the selected transcript. Content still comes
 * from the project- and account-bound history reader. */
export class CodexRolloutWatch {
  private selected?: { sessionId: string; key: string; watchers: FSWatcher[] }
  private expiry?: ReturnType<typeof setTimeout>

  constructor(private changed: (sessionId: string) => void) {}

  observe(sessionId: string, target: string | readonly string[]): void {
    const paths = (typeof target === 'string' ? [target] : [...new Set(target)]).filter(Boolean)
    if (!paths.length) return
    const key = paths.join('\0')
    if (this.selected?.sessionId !== sessionId || this.selected.key !== key) {
      this.close()
      const watchers: FSWatcher[] = []
      const entry = { sessionId, key, watchers }
      this.selected = entry
      for (const path of paths) {
        try {
          const watcher = watch(path, { persistent: false }, event => {
            if (this.selected !== entry) return
            if (event === 'rename' && paths.length === 1) this.close()
            this.changed(sessionId)
          })
          watcher.on('error', () => { if (this.selected === entry) this.close() })
          watchers.push(watcher)
        } catch { /* Polling also covers deleted files and unsupported filesystems. */ }
      }
      if (!watchers.length) { delete this.selected; return }
    }
    clearTimeout(this.expiry)
    this.expiry = setTimeout(() => this.close(), 15000)
    this.expiry.unref()
  }

  close(): void {
    clearTimeout(this.expiry)
    for (const watcher of this.selected?.watchers ?? []) watcher.close()
    delete this.selected
  }
}
