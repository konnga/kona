import type { DesktopBridge } from '@kona/shared/desktop'

declare global {
  interface Window {
    desktop?: DesktopBridge
  }
}
