import { t } from './i18n'
import { ref } from 'vue'
import type {
  CapabilityContext,
  CapabilityMcp,
  CapabilityReport,
  CapabilitySkill,
} from '@kona/shared/agent-capabilities'
import type { CapabilityTarget } from '@kona/shared/capability-management'

export type CapabilityKind = 'skill' | 'mcp'
export interface Inventory {
  context: CapabilityContext
  report: CapabilityReport
  agentName: string
}
export interface Installation {
  key: string
  inventory: Inventory
  item: CapabilitySkill | CapabilityMcp
}
export interface Destination {
  key: string
  inventory: Inventory
  target: CapabilityTarget
}
export interface ResourceGroup {
  name: string
  installs: Installation[]
  drift: boolean
  stateDrift: boolean
}
export const capabilityVersion = ref(0)
export function configurationChanged() {
  capabilityVersion.value++
}
export function destinationOptions(slices: Inventory[], kind: CapabilityKind): Destination[] {
  return slices.flatMap((inventory) =>
    inventory.report.targets
      .filter((t) => t.kind === kind)
      .map((target) => ({
        inventory,
        target,
        key: inventory.context.id + ':' + target.id,
      })),
  )
}
export function inventoryGroups(slices: Inventory[], kind: CapabilityKind): ResourceGroup[] {
  // Nested projects and worktrees may share a discovery root. Keep one actionable
  // installation per platform and prefer the context that owns the writable target.
  const physical = new Map<string, Installation>()
  for (const inventory of slices) {
    const items = kind === 'skill' ? inventory.report.skills : inventory.report.mcp
    for (const item of items) {
      const id = inventory.context.agentId + ':' + item.id
      const previous = physical.get(id)
      const editable = item.targetId && !inventory.context.archived
      if (!previous || (editable && (!previous.item.targetId || previous.inventory.context.archived)))
        physical.set(id, { key: inventory.context.id + ':' + item.id, inventory, item })
    }
  }
  const groups = new Map<string, Installation[]>()
  for (const install of physical.values()) {
    const installs = groups.get(install.item.name) ?? []
    installs.push(install)
    groups.set(install.item.name, installs)
  }
  return [...groups]
    .map(([name, installs]) => {
      const bodies = new Set<string>(),
        complete = new Set<string>(),
        states = new Set<string>()
      for (const { item } of installs) {
        if ('sourceHash' in item) {
          if (item.definitionHash) complete.add(item.definitionHash)
        } else {
          if (item.contentHash) complete.add(item.contentHash)
          if (item.hash) bodies.add(item.hash)
        }
        states.add(String(item.enabled !== false) + ('prerequisites' in item ? item.prerequisites : ''))
      }
      const fullyHashed = installs.every(({ item }) => 'sourceHash' in item || !!item.contentHash)
      return {
        name,
        installs,
        drift:
          complete.size > 1 || (!fullyHashed && bodies.size > 1) || installs.some(({ item }) => item.drift),
        stateDrift: states.size > 1,
      }
    })
    .sort((a, b) => a.name.localeCompare(b.name))
}
export const scopeLabel = (scope: string) =>
  (
    ({
      user: t('用户'),
      project: t('项目'),
      plugin: t('插件'),
      system: t('系统'),
      admin: t('管理员'),
      local: t('本地项目'),
      shared: t('共享'),
      legacy: t('兼容目录'),
      native: t('原生'),
    }) as Record<string, string>
  )[scope] ?? scope

// The service owns a versioned report per context. Serialize UI scans and release only the
// current tab's lease so closing an old tab cannot cancel a newer tab's scan.
let queue: Promise<unknown> = Promise.resolve()
const latestOwner = new Map<string, symbol>()
export function scanInventory(
  context: CapabilityContext,
  agentName: string,
  owner: symbol,
  signal: AbortSignal,
  kind: CapabilityKind,
): Promise<Inventory> {
  const run = async () => {
    signal.throwIfAborted()
    latestOwner.set(context.id, owner)
    let cancelling: Promise<void> | undefined
    const abort = () => {
      if (latestOwner.get(context.id) === owner)
        cancelling = window.desktop!.cancelCapabilityInspection(context.id).catch(() => {})
    }
    signal.addEventListener('abort', abort, { once: true })
    try {
      const report = await window.desktop!.inspectAgentCapabilities(context.id, kind === 'skill')
      signal.throwIfAborted()
      return { context, report, agentName }
    } finally {
      signal.removeEventListener('abort', abort)
      await cancelling
    }
  }
  const job = queue.then(run, run)
  queue = job.catch(() => {})
  return job
}
export function releaseInventory(owner: symbol) {
  const release = async () => {
    for (const [id, held] of latestOwner)
      if (held === owner) {
        latestOwner.delete(id)
        await window.desktop?.cancelCapabilityInspection(id).catch(() => {})
      }
  }
  queue = queue.then(release, release)
}
