import { t } from '../../shared/i18n'
import type { AgentId } from '../../shared/protocol'
import { type DriverEvent, type Launch } from './driver'
import { ClaudeDriver } from './claude'
import { CodexDriver } from './codex'
import { PiDriver } from './pi'
import { AcpDriver } from './acp'
import { ZcodeDriver } from './zcode'
import { WorkbuddyDriver } from './workbuddy'
import { acpArgs, catalog } from './catalog'

export function createDriver(id: AgentId, launch: Launch, emit: (event: DriverEvent) => void) {
  switch (id) {
    case 'claude': return new ClaudeDriver(launch, emit)
    case 'codex': return new CodexDriver(launch, emit)
    case 'pi': return new PiDriver(launch, emit)
    case 'zcode': return new ZcodeDriver(launch, emit)
    case 'workbuddy': case 'workbuddy-ai': return new WorkbuddyDriver(launch, emit)
    default: {
      const entry = catalog.find(agent => agent.id === id)
      if (entry?.supported && entry.transport === 'acp') {
        const args = acpArgs(id)
        if (id === 'dsh' && launch.env?.KONA_DSH_PATCH) {
          const { KONA_DSH_PATCH: patchPath, ...env } = launch.env
          return new AcpDriver({ ...launch, env }, emit, { args: [...args, '--patch', patchPath] })
        }
        return new AcpDriver(launch, emit, { args })
      }
      throw new Error(t('此 Agent 的运行接口尚未接入'))
    }
  }
}
