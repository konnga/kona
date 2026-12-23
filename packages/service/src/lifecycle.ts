import { t } from '@kona/shared/i18n'
export class ServiceLifecycle {
  private operations = 0
  private closing = false
  constructor(private activeRuns: () => number) {}
  enter(): () => void {
    if (this.closing) throw new Error(t('后台正在切换版本，请稍后重试'))
    this.operations++
    let released = false
    return () => { if (!released) { released = true; this.operations-- } }
  }
  status() { return { activeRuns: this.activeRuns(), activeOperations: this.operations, closing: this.closing } }
  requestIdleShutdown(): boolean {
    if (this.closing || this.operations || this.activeRuns()) return false
    this.closing = true
    return true
  }
  close(): void { this.closing = true }
  isClosing(): boolean { return this.closing }
}
