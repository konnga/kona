import { shallowReactive } from 'vue'
import type { AgentModel } from '@kona/shared/agent-models'
import type { AgentInfo } from '@kona/shared/protocol'

// Share catalogs across pickers in this window, never their selections.
const MAX_CATALOG_CACHE = 40
const catalogs = shallowReactive(new Map<string, AgentModel[]>())

export function modelEnvironment(agent: AgentInfo | undefined): string {
  return agent ? [agent.command, agent.version, agent.accountRevision, agent.accountConnected].join('\0') : ''
}

export function getCachedCatalog(key: string) {
  return catalogs.get(key)
}

export function rememberCatalog(key: string, items: AgentModel[]) {
  catalogs.delete(key)
  catalogs.set(key, items)
  if (catalogs.size > MAX_CATALOG_CACHE) {
    const oldest = catalogs.keys().next().value
    if (oldest !== undefined) catalogs.delete(oldest)
  }
}
