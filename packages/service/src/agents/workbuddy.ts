import { t } from '@kona/shared/i18n'
import { closeSync, existsSync, openSync, readdirSync, readFileSync, readSync, statSync } from 'node:fs'
import { lstat, mkdir, readlink, realpath, symlink } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { z } from 'zod'
import { CONTEXT_WINDOW_PATTERN, REASONING_EFFORT_PATTERN, type AgentModel, type AgentModelOption } from '@kona/shared/agent-models'
import type { WorkbuddyAgent } from '@kona/shared/workbuddy-account'
import type { WorkbuddyRuntimeCredential } from '@kona/shared/workbuddy-runtime'
import type { DriverEvent, Launch } from './driver'
import { AcpDriver } from './acp'
import { record } from './json-process'
import { nodeExecPath } from '../node-exec'
import type { DesktopDiscoveryEnv } from './desktop-cli'

const header = z.string().max(512).refine(value => !/[\r\n\0]/.test(value))
export const workbuddyCredentialSchema = z.object({ access: z.string().min(1).max(32768).refine(value => !/[\r\n\0]/.test(value)), expiresAt: z.number().finite().positive(), uid: header.min(1), domain: header, enterpriseId: header }).strict()
export function workbuddyHome(id: WorkbuddyAgent): string { return id === 'workbuddy' ? process.env.WORKBUDDY_CONFIG_DIR?.trim() || join(homedir(), '.workbuddy') : process.env.WORKBUDDY_AI_CONFIG_DIR?.trim() || join(homedir(), '.workbuddy-ai') }

export async function prepareWorkbuddyRuntime(home: string, id: WorkbuddyAgent, nativeHome = workbuddyHome(id)): Promise<string> {
  const config = join(home, 'workbuddy-runtime', id)
  await mkdir(config, { recursive: true, mode: 0o700 })
  for (const name of ['projects', 'blobs']) {
    const target = join(nativeHome, name), link = join(config, name)
    await mkdir(target, { recursive: true, mode: 0o700 })
    const canonical = await realpath(target)
    try {
      const entry = await lstat(link)
      if (!entry.isSymbolicLink() || await realpath(resolve(dirname(link), await readlink(link))) !== canonical) throw new Error(t('WorkBuddy 会话目录关联已变化，请检查 Kona 数据目录；原文件未修改。'))
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      // An existing broken link must not be silently replaced.
      await symlink(canonical, link, process.platform === 'win32' ? 'junction' : 'dir')
    }
  }
  return config
}
export function workbuddyEnvironment(id: WorkbuddyAgent, config: string, raw: WorkbuddyRuntimeCredential): NodeJS.ProcessEnv {
  const auth = workbuddyCredentialSchema.parse(raw)
  if (auth.expiresAt <= Date.now()) throw new Error(t('WorkBuddy 登录已过期，请重新登录。'))
  const env: NodeJS.ProcessEnv = {}
  for (const key of Object.keys(process.env)) if (key.startsWith('CODEBUDDY_')) env[key] = ''
  for (const key of ['ACC_PRODUCT_CONFIG_V2', 'ACC_PRODUCT_CONFIG_V3', 'ACC_PRODUCT_CONFIG_PATH', 'ACC_USER_ID', 'ACC_USER_NICKNAME']) env[key] = ''
  const headers = { 'X-Product': 'SaaS', 'X-IDE-Type': 'WorkBuddy', 'X-IDE-Name': 'WorkBuddy', 'X-IDE-Version': '5.9.3', 'X-Requested-With': 'XMLHttpRequest', 'X-Domain': auth.domain || (id === 'workbuddy' ? 'copilot.tencent.com' : 'www.workbuddy.ai'), 'X-User-Id': encodeURIComponent(auth.uid), ...(auth.enterpriseId ? { 'X-Enterprise-Id': auth.enterpriseId, 'X-Tenant-Id': auth.enterpriseId } : {}) }
  return { ...env, CODEBUDDY_CONFIG_DIR: config, CODEBUDDY_AUTH_TOKEN: auth.access, CODEBUDDY_API_KEY: '', CODEBUDDY_API_KEY_HELPER_DISABLED: '1', CODEBUDDY_BASE_URL: '', CODEBUDDY_INTERNET_ENVIRONMENT: id === 'workbuddy' ? 'internal' : '', CODEBUDDY_CUSTOM_HEADERS: Object.entries(headers).map(([key, value]) => `${key}: ${value}`).join('\n') }
}
export function workbuddyDesktopCliCandidates(id: WorkbuddyAgent, options: DesktopDiscoveryEnv = {}): string[] {
  const platform = options.platform ?? process.platform
  const home = options.home ?? homedir()
  const env = options.env ?? process.env
  const app = id === 'workbuddy-ai' ? 'WorkBuddy AI' : 'WorkBuddy'
  if (platform === 'darwin') {
    const suffix = 'Contents/Resources/app.asar.unpacked/cli/bin/codebuddy'
    return [`/Applications/${app}.app/${suffix}`, join(home, 'Applications', `${app}.app`, suffix)]
  }
  if (platform === 'win32' && env.LOCALAPPDATA) {
    const binDir = join(env.LOCALAPPDATA, 'Programs', app, 'resources', 'app.asar.unpacked', 'cli', 'bin')
    return [join(binDir, 'codebuddy'), join(binDir, 'codebuddy.cmd'), join(binDir, 'codebuddy.exe')]
  }
  return []
}
export function isWorkbuddyDesktopCli(command: string): boolean {
  try {
    const dist = resolve(dirname(command), '../dist')
    return existsSync(join(dist, 'codebuddy-lite-wb.mjs'))
      && !existsSync(join(dist, 'codebuddy.js'))
      && !existsSync(join(dist, 'codebuddy-headless.js'))
  } catch {
    return false
  }
}
function isNodeScript(command: string): boolean {
  if (/\.(cjs|mjs|js)$/i.test(command)) return true
  try {
    const fd = openSync(command, 'r')
    try {
      const buf = Buffer.alloc(160)
      const bytes = readSync(fd, buf, 0, buf.length, 0)
      const firstLine = buf.subarray(0, bytes).toString('utf8').split(/\r?\n/, 1)[0] ?? ''
      return /^#!\s*(?:\/usr\/bin\/env\s+(?:-[^\s]+\s+)*node\b|\S*\/node\b)/.test(firstLine)
    } finally {
      closeSync(fd)
    }
  } catch {
    return false
  }
}
/**
 * WorkBuddy / WorkBuddy AI desktop bundles ship `cli/bin/codebuddy` with a
 * `#!/usr/bin/env node` shebang and no standalone `node` binary. Launching it
 * through Kona's own runtime (`ELECTRON_RUN_AS_NODE=1` under Electron) avoids
 * `env: node: No such file or directory` in GUI-launched apps or machines
 * without Node on PATH.
 */
export function workbuddyLaunchSpec(
  command: string,
  args: string[],
  extraEnv: NodeJS.ProcessEnv = {},
): { command: string; args: string[]; env: NodeJS.ProcessEnv } {
  const env: NodeJS.ProcessEnv = { ...extraEnv }
  if (isWorkbuddyDesktopCli(command) || isNodeScript(command)) {
    if (process.versions.electron) env.ELECTRON_RUN_AS_NODE = '1'
    return { command: nodeExecPath(), args: [command, ...args], env }
  }
  return { command, args, env }
}
function formatContextLength(tokens: number): string {
  if (tokens >= 1_000_000 && tokens % 1_000_000 === 0) return `${tokens / 1_000_000}M`
  if (tokens >= 1_000 && tokens % 1_000 === 0) return `${tokens / 1_000}K`
  return String(tokens)
}

interface WorkbuddySnapshotModelMeta {
  credits?: string
  maxInputTokens?: number
  defaultContextLength?: number
  reasoning?: { levels: string[]; defaultLevel: string }
  contextWindow?: { options: AgentModelOption[]; defaultValue: string }
}

/**
 * Reads optional local WorkBuddy product snapshot metadata so per-model context
 * window choices and reasoning effort options are visible before switching.
 */
export function readWorkbuddySnapshotModelMeta(nativeHome: string): Map<string, WorkbuddySnapshotModelMeta> {
  const map = new Map<string, WorkbuddySnapshotModelMeta>()
  try {
    const dir = join(nativeHome, 'product-snapshots')
    if (!existsSync(dir)) return map
    const files = readdirSync(dir)
      .filter(name => name.endsWith('.json'))
      .map(name => {
        const full = join(dir, name)
        return { full, mtime: statSync(full).mtimeMs }
      })
      .sort((a, b) => b.mtime - a.mtime)
    const latest = files[0]
    if (!latest) return map
    const parsed = record(JSON.parse(readFileSync(latest.full, 'utf8')))
    const models = Array.isArray(parsed.models) ? parsed.models : Array.isArray(record(parsed.data).models) ? record(parsed.data).models as unknown[] : []
    for (const raw of models) {
      const m = record(raw)
      const id = typeof m.id === 'string' ? m.id.trim() : ''
      if (!id) continue
      const meta: WorkbuddySnapshotModelMeta = {}
      if (typeof m.credits === 'string' && m.credits.trim()) meta.credits = m.credits.trim().slice(0, 64)
      const reasoning = record(m.reasoning)
      const supportedEfforts = Array.isArray(reasoning.supportedEfforts)
        ? reasoning.supportedEfforts.filter((v): v is string => typeof v === 'string' && REASONING_EFFORT_PATTERN.test(v))
        : []
      const canDisable = m.onlyReasoning === true ? false : reasoning.canDisableThinking !== false
      if (supportedEfforts.length) {
        const levels = [...new Set([...(canDisable ? ['disabled'] : []), ...supportedEfforts])]
        const defaultEffort = typeof reasoning.defaultEffort === 'string' && levels.includes(reasoning.defaultEffort)
          ? reasoning.defaultEffort
          : supportedEfforts[0]!
        meta.reasoning = { levels, defaultLevel: defaultEffort }
      }
      const cw = record(m.contextWindow)
      const maxInput = typeof m.maxInputTokens === 'number' && Number.isSafeInteger(m.maxInputTokens) && m.maxInputTokens > 0 ? m.maxInputTokens : undefined
      if (maxInput !== undefined) meta.maxInputTokens = maxInput
      const lengths = Array.isArray(cw.supportedLengths)
        ? [...new Set(cw.supportedLengths.filter((v): v is number =>
            typeof v === 'number' && Number.isSafeInteger(v) && v > 0 && (maxInput === undefined || v <= maxInput),
          ))].sort((a, b) => a - b)
        : []
      if (lengths.length >= 2) {
        const options = lengths
          .map(len => ({ value: String(len), label: formatContextLength(len) }))
          .filter(opt => CONTEXT_WINDOW_PATTERN.test(opt.value))
        if (options.length >= 2) {
          const defNum = typeof cw.defaultLength === 'number' && lengths.includes(cw.defaultLength) ? cw.defaultLength : lengths[0]!
          meta.defaultContextLength = defNum
          meta.contextWindow = { options, defaultValue: String(defNum) }
        }
      } else if (typeof cw.defaultLength === 'number' && Number.isSafeInteger(cw.defaultLength) && cw.defaultLength > 0) {
        meta.defaultContextLength = cw.defaultLength
      }
      if (meta.credits || meta.reasoning || meta.contextWindow || meta.maxInputTokens || meta.defaultContextLength) {
        map.set(id, meta)
        if (Array.isArray(m.aliases)) {
          for (const alias of m.aliases) {
            if (typeof alias === 'string' && alias.trim() && !map.has(alias.trim())) map.set(alias.trim(), meta)
          }
        }
      }
    }
  } catch { /* Snapshot is optional enrichment only. */ }
  return map
}

export class WorkbuddyDriver extends AcpDriver {
  private readonly workbuddyVariant: WorkbuddyAgent
  constructor(launch: Launch, emit: (event: DriverEvent) => void) {
    const hasNativeAuth = Boolean(launch.env?.CODEBUDDY_AUTH_TOKEN && launch.env.CODEBUDDY_CONFIG_DIR)
    const hasCustomProvider = Boolean(
      launch.env?.CODEBUDDY_DISABLE_BUILTIN_MODELS === '1'
      && launch.env.CODEBUDDY_API_KEY
      && launch.env.CODEBUDDY_CONFIG_DIR
      && launch.env.WORKBUDDY_CONFIG_DIR,
    )
    if (!launch.env || (!hasNativeAuth && !hasCustomProvider)) throw new Error(t('请先登录对应版本的 WorkBuddy，或配置自定义模型供应商，不能沿用 CodeBuddy 默认登录。'))
    const desktopLite = isWorkbuddyDesktopCli(launch.command)
    const args = [
      ...(desktopLite ? ['--serve', '--port', '0', '--host', '127.0.0.1'] : []),
      '--acp', '--permission-mode', 'default', '--strict-mcp-config', '--setting-sources', '',
      ...(launch.probe ? ['--no-session-persistence'] : []),
    ]
    const env = desktopLite ? { ...launch.env, CODEBUDDY_FORCE_LITE_WB_BUNDLE: '1' } : launch.env
    const spec = workbuddyLaunchSpec(launch.command, args, env)
    const requireDefault = !launch.executionMode || launch.executionMode === 'default'
    super({ ...launch, command: spec.command, env: spec.env }, emit, { args: spec.args, requireDefault })
    this.workbuddyVariant = launch.env.CODEBUDDY_INTERNET_ENVIRONMENT === 'internal' ? 'workbuddy' : 'workbuddy-ai'
  }

  override async models(): Promise<AgentModel[]> {
    const list = await super.models()
    const snapshot = readWorkbuddySnapshotModelMeta(workbuddyHome(this.workbuddyVariant))
    if (!snapshot.size) return list
    return list.map(item => {
      const meta = snapshot.get(item.id)
      if (!meta) return item
      return {
        ...item,
        ...(meta.credits && !item.credits ? { credits: meta.credits } : {}),
        ...(meta.reasoning && !item.reasoning ? { reasoning: meta.reasoning } : {}),
        ...(meta.contextWindow && !item.contextWindow ? { contextWindow: meta.contextWindow } : {}),
      }
    })
  }
}
