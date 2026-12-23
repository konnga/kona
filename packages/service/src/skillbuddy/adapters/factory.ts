import type { PlatformDef } from '../platforms'
import type { AgentAdapter, AgentId } from '../types'
import { ClaudeCodeAdapter } from './claude-code-adapter'
import { CodexAdapter } from './codex-adapter'
import { DeepSeekHarnessAdapter } from './deepseek-harness-adapter'
import { OmpAdapter } from './omp-adapter'
import { PiAdapter } from './pi-adapter'
import { PlatformAdapter } from './platform-adapter'

export type AdapterFactory = (def: PlatformDef, homeDir?: string) => AgentAdapter

const builtinFactories: Partial<Record<AgentId, AdapterFactory>> = {
  'claude-code': (def, homeDir) => new ClaudeCodeAdapter(def, homeDir),
  codex: (def, homeDir) => new CodexAdapter(def, homeDir),
  'deepseek-harness': (def, homeDir) => new DeepSeekHarnessAdapter(def, homeDir),
  omp: (def, homeDir) => new OmpAdapter(def, homeDir),
  pi: (def, homeDir) => new PiAdapter(def, homeDir),
}

/** Build the dedicated adapter for known platforms, or the generic directory adapter. */
export function createPlatformAdapter(def: PlatformDef, homeDir?: string): AgentAdapter {
  return (builtinFactories[def.id] ?? ((platform, home) => new PlatformAdapter(platform, home)))(
    def,
    homeDir,
  )
}
