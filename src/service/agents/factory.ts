import type { AgentId } from '../../shared/protocol'
import { type DriverEvent, type Launch } from './driver'
import { ClaudeDriver } from './claude'
import { CodexDriver } from './codex'
import { PiDriver } from './pi'
import { AcpDriver } from './acp'
import { ZcodeDriver } from './zcode'
import { WorkbuddyDriver } from './workbuddy'

export function createDriver(id: AgentId, launch: Launch, emit: (event: DriverEvent) => void) {
  switch (id) {
    case 'claude': return new ClaudeDriver(launch, emit)
    case 'codex': return new CodexDriver(launch, emit)
    case 'pi': return new PiDriver(launch, emit)
    case 'zcode': return new ZcodeDriver(launch, emit)
    case 'workbuddy': case 'workbuddy-ai': return new WorkbuddyDriver(launch, emit)
    case 'dsh': case 'antigravity': return new AcpDriver(launch, emit)
    default: throw new Error('此 Agent 的运行接口尚未接入')
  }
}
