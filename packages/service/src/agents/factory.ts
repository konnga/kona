import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { t } from '@kona/shared/i18n'
import type { AgentId } from '@kona/shared/protocol'
import { type DriverEvent, type Launch } from './driver'
import { ClaudeDriver } from './claude'
import { CodexDriver } from './codex'
import { PiDriver } from './pi'
import { AcpDriver } from './acp'
import { ZcodeDriver } from './zcode'
import { WorkbuddyDriver } from './workbuddy'
import { acpArgs, catalog } from './catalog'
import { DSH_STREAM_PLUGIN } from './dsh-stream-plugin'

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
        if (id === 'dsh') {
          const { KONA_DSH_PATCH: patchPath, ...restEnv } = launch.env ?? {}
          const nextArgs = [...args, ...(patchPath ? ['--patch', patchPath] : [])]
          let runtimeDir: string | undefined
          // DSH ACP only injects `acpAppStartup` by default, so when session persistence
          // is empty (probes or a fresh DSH_HOME) `session/new` can run before
          // `credentials-local` finishes loading `.credentials.yaml`, hiding all
          // account and custom-provider models. Injecting `credentials` makes startup
          // deterministic. For probes, also redirect session storage to an ephemeral root
          // so model/connection checks never pollute `~/.dsh/sessions`.
          runtimeDir = mkdtempSync(join(tmpdir(), launch.probe ? 'kona-dsh-probe-' : 'kona-dsh-boot-'))
          const runtimePatch = join(runtimeDir, 'runtime-patch.yaml')
          const streamPlugin = join(runtimeDir, 'stream-metrics.mjs')
          if (!launch.probe) writeFileSync(streamPlugin, DSH_STREAM_PLUGIN, { mode: 0o600 })
          const patchEntries: unknown[] = [
            ...(launch.probe ? [
              { id: 'session-persistence-jsonl', config: { root: join(runtimeDir, 'sessions') } },
              { id: 'session-projection-cache', disabled: true },
            ] : []),
            { id: 'acp', inject: ['acpAppStartup', 'credentials'] },
            ...(!launch.probe ? [{ insert: [{ id: 'kona-stream-metrics', name: streamPlugin }] }] : []),
          ]
          writeFileSync(runtimePatch, JSON.stringify(patchEntries), { mode: 0o600 })
          nextArgs.push('--patch', runtimePatch)
          try {
            const driver = new AcpDriver(patchPath ? { ...launch, env: restEnv } : launch, emit, { args: nextArgs, streamMetrics: !launch.probe })
            const dir = runtimeDir
            void driver.process.closed.finally(() => rm(dir, { recursive: true, force: true }).catch(() => {}))
            return driver
          } catch (error) {
            rmSync(runtimeDir, { recursive: true, force: true })
            throw error
          }
        }
        return new AcpDriver(launch, emit, { args })
      }
      throw new Error(t('此 Agent 的运行接口尚未接入'))
    }
  }
}
