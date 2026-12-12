import type { InjectionKey } from 'vue'

export const openSubagentViewKey: InjectionKey<(subagentId: string) => void> = Symbol('open-subagent-view')
