import { t } from '@kona/shared/i18n'
/** Bound native processes; explicit history reads take precedence over metadata discovery. */
export class HistoryReadQueue {
  private active = 0
  private stopped = false
  private waiting: { priority: boolean; resolve: (release: () => void) => void; reject: (error: Error) => void }[] = []
  constructor(private capacity = 3, private maximumWaiting = 32) {}
  acquire(priority = true): Promise<() => void> {
    if (this.stopped) return Promise.reject(new Error(t('后台正在退出')))
    if (this.active < this.capacity) { this.active++; return Promise.resolve(this.release()) }
    if (this.waiting.length >= this.maximumWaiting) return Promise.reject(new Error(t('等待读取的会话过多，请稍后再试。')))
    return new Promise((resolve, reject) => { this.waiting.push({ priority, resolve, reject }) })
  }
  private release(): () => void {
    let released = false
    return () => {
      if (released) return
      released = true; this.active--
      if (this.stopped || !this.waiting.length) return
      const index = this.waiting.findIndex(job => job.priority), next = this.waiting.splice(index < 0 ? 0 : index, 1)[0]!
      this.active++; next.resolve(this.release())
    }
  }
  close(): void { this.stopped = true; for (const job of this.waiting.splice(0)) job.reject(new Error(t('后台正在退出'))) }
}
