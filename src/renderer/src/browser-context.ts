import type { InjectionKey } from 'vue'

export const openBrowserKey: InjectionKey<(url?: string) => Promise<void>> = Symbol('open-browser')
