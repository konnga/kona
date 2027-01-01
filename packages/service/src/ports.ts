import { t } from '@kona/shared/i18n'
import type {
  ListeningPortRecord,
  PortFilterScope,
  PortSnapshot,
  PrepareLaunchCommandInput,
  PreparedLaunchCommand,
  ProjectLaunchScript,
  WorktreeLaunchTarget,
} from '@kona/shared/ports'
import type { WorktreeRecord } from '@kona/shared/platform-governance'
import { projectWorkspace, workspaceProjectId, worktreeWorkspaceId } from '@kona/shared/workspace'
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { readFile, realpath, stat } from 'node:fs/promises'
import { createServer } from 'node:net'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { promisify } from 'node:util'
import type { PlatformGovernanceService } from './platform-governance'
import type { Store } from './store'
import { resolveTerminalShell } from './terminal-shell'
import type { Terminals } from './terminals'

const exec = promisify(execFile)

export interface RawListeningSocket {
  pid: number
  port: number
  host: string
  processName: string
}

export interface RawProcessNode {
  pid: number
  ppid: number
  pgid: number
  command: string
  cwd?: string | null | undefined
}

export interface PortSystemInspector {
  platform: NodeJS.Platform
  listSockets(): Promise<RawListeningSocket[]>
  listProcesses(): Promise<Map<number, RawProcessNode>>
  resolveCwds(pids: readonly number[], processes: ReadonlyMap<number, RawProcessNode>): Promise<Map<number, string>>
  signalProcess(targetPidOrGroup: number, signal: NodeJS.Signals): void
}

const MACOS_NOISE_PROCESSES = new Set([
  'controlcenter',
  'rapportd',
  'sharingd',
  'airplayxpchelper',
  'mdnsresponder',
  'systemuiserver',
  'wifiagent',
  'identityservicesd',
  'apsd',
  'cloudd',
])

const RECOMMENDED_SCRIPT_ORDER = [
  'dev',
  'start',
  'preview',
  'serve',
  'storybook',
  'web',
  'app',
  'desktop',
  'electron',
  'watch',
]

const PNPM_RESERVED_COMMANDS = new Set([
  'add', 'audit', 'bin', 'config', 'dedupe', 'deploy', 'dlx', 'doctor', 'env',
  'exec', 'fetch', 'import', 'info', 'init', 'install', ' licenses', 'link',
  'list', 'ls', 'outdated', 'pack', 'patch', ' patch-commit', 'prune', 'publish',
  'rebuild', 'remove', 'root', 'run', 'server', 'setup', 'store', ' token',
  'unlink', 'up', 'update', 'why',
])

function normalizeHost(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed || trimmed === '*' || trimmed === '0.0.0.0' || trimmed === '[::]' || trimmed === '::') return 'localhost'
  if (trimmed === '127.0.0.1' || trimmed === '[::1]' || trimmed === '::1') return 'localhost'
  return trimmed.replace(/^\[|\]$/g, '')
}

function parseAddressPort(raw: string): { host: string; port: number } | null {
  const cleaned = raw.trim().replace(/\s*\(LISTEN\)\s*$/i, '')
  const idx = cleaned.lastIndexOf(':')
  if (idx < 0) return null
  const host = cleaned.slice(0, idx)
  const port = Number(cleaned.slice(idx + 1))
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null
  return { host, port }
}

export function parseLsofListenOutput(output: string): RawListeningSocket[] {
  const sockets: RawListeningSocket[] = []
  let currentPid = 0
  let currentName = ''
  const seen = new Set<string>()
  for (const line of output.split(/\r?\n/)) {
    if (!line) continue
    const tag = line[0]
    const value = line.slice(1)
    if (tag === 'p') {
      currentPid = Number(value)
      currentName = ''
    } else if (tag === 'c') {
      currentName = value.trim()
    } else if (tag === 'n' && currentPid > 1) {
      const parsed = parseAddressPort(value)
      if (!parsed) continue
      const key = `${currentPid}:${parsed.port}`
      if (seen.has(key)) continue
      seen.add(key)
      sockets.push({
        pid: currentPid,
        port: parsed.port,
        host: parsed.host,
        processName: currentName || 'process',
      })
    }
  }
  return sockets
}

export function parseLsofCwdOutput(output: string): Map<number, string> {
  const result = new Map<number, string>()
  let currentPid = 0
  for (const line of output.split(/\r?\n/)) {
    if (!line) continue
    const tag = line[0]
    const value = line.slice(1)
    if (tag === 'p') currentPid = Number(value)
    else if (tag === 'n' && currentPid > 1 && value.trim()) {
      result.set(currentPid, value.trim())
    }
  }
  return result
}

export function parsePsOutput(output: string): Map<number, RawProcessNode> {
  const map = new Map<number, RawProcessNode>()
  for (const raw of output.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line) continue
    const match = /^(\d+)\s+(\d+)\s+(\d+)\s+(.*)$/.exec(line)
    if (!match) continue
    const pid = Number(match[1])
    const ppid = Number(match[2])
    const pgid = Number(match[3])
    const command = match[4]?.trim() ?? ''
    if (pid > 0) map.set(pid, { pid, ppid, pgid, command })
  }
  return map
}

export function parseSsListenOutput(output: string): RawListeningSocket[] {
  const sockets: RawListeningSocket[] = []
  const seen = new Set<string>()
  for (const line of output.split(/\r?\n/)) {
    if (!line.startsWith('LISTEN')) continue
    const cols = line.trim().split(/\s+/)
    const localAddr = cols[3] ?? ''
    const parsed = parseAddressPort(localAddr)
    if (!parsed) continue
    const procSection = cols.slice(5).join(' ')
    const regex = /\("([^"]+)",pid=(\d+)/g
    let match: RegExpExecArray | null
    while ((match = regex.exec(procSection)) !== null) {
      const processName = match[1] ?? 'process'
      const pid = Number(match[2])
      if (pid <= 1) continue
      const key = `${pid}:${parsed.port}`
      if (seen.has(key)) continue
      seen.add(key)
      sockets.push({ pid, port: parsed.port, host: parsed.host, processName })
    }
  }
  return sockets
}

export function parseNetstatWindowsOutput(output: string): RawListeningSocket[] {
  const sockets: RawListeningSocket[] = []
  const seen = new Set<string>()
  for (const raw of output.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line.startsWith('TCP')) continue
    const cols = line.split(/\s+/)
    if (cols.length < 5 || cols[3]?.toUpperCase() !== 'LISTENING') continue
    const parsed = parseAddressPort(cols[1] ?? '')
    const pid = Number(cols[4])
    if (!parsed || !Number.isInteger(pid) || pid <= 4) continue
    const key = `${pid}:${parsed.port}`
    if (seen.has(key)) continue
    seen.add(key)
    sockets.push({ pid, port: parsed.port, host: parsed.host, processName: 'process' })
  }
  return sockets
}

function createDefaultInspector(): PortSystemInspector {
  const platform = process.platform
  return {
    platform,
    async listSockets(): Promise<RawListeningSocket[]> {
      if (platform === 'win32') {
        try {
          const { stdout } = await exec('netstat', ['-ano', '-p', 'TCP'], { timeout: 3500, windowsHide: true, maxBuffer: 4 * 1024 * 1024 })
          return parseNetstatWindowsOutput(stdout)
        } catch {
          return []
        }
      }
      if (platform === 'linux') {
        try {
          const { stdout } = await exec('ss', ['-ltnp'], { timeout: 2500, maxBuffer: 4 * 1024 * 1024 })
          const parsed = parseSsListenOutput(stdout)
          if (parsed.length > 0) return parsed
        } catch {
          // Fall back to lsof below when ss is unavailable.
        }
      }
      try {
        const { stdout } = await exec('lsof', ['-nP', '-iTCP', '-sTCP:LISTEN', '-Fpcn'], { timeout: 3500, maxBuffer: 4 * 1024 * 1024 })
        return parseLsofListenOutput(stdout)
      } catch (cause) {
        const err = cause as { stdout?: string }
        if (typeof err?.stdout === 'string' && err.stdout.trim()) {
          return parseLsofListenOutput(err.stdout)
        }
        return []
      }
    },

    async listProcesses(): Promise<Map<number, RawProcessNode>> {
      if (platform === 'win32') {
        try {
          const script = 'Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,Name,CommandLine,ExecutablePath | ConvertTo-Json -Compress'
          const { stdout } = await exec('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
            timeout: 4000,
            windowsHide: true,
            maxBuffer: 8 * 1024 * 1024,
          })
          const raw = JSON.parse(stdout.trim() || '[]')
          const list = Array.isArray(raw) ? raw : [raw]
          const map = new Map<number, RawProcessNode>()
          for (const item of list) {
            const pid = Number(item?.ProcessId)
            if (!pid) continue
            const ppid = Number(item?.ParentProcessId) || 0
            const cmd = String(item?.CommandLine || item?.Name || '').trim()
            map.set(pid, { pid, ppid, pgid: 0, command: cmd })
          }
          return map
        } catch {
          return new Map()
        }
      }
      try {
        const { stdout } = await exec('/bin/ps', ['-axo', 'pid=,ppid=,pgid=,command='], { timeout: 2500, maxBuffer: 6 * 1024 * 1024 })
        return parsePsOutput(stdout)
      } catch {
        return new Map()
      }
    },

    async resolveCwds(pids: readonly number[], processes: ReadonlyMap<number, RawProcessNode>): Promise<Map<number, string>> {
      const unique = [...new Set(pids.filter(pid => pid > 1))]
      const out = new Map<number, string>()
      if (!unique.length) return out
      if (platform === 'linux') {
        await Promise.all(unique.map(async pid => {
          try {
            const resolved = await realpath(`/proc/${pid}/cwd`)
            if (resolved) out.set(pid, resolved)
          } catch {}
        }))
        return out
      }
      if (platform === 'win32') {
        for (const pid of unique) {
          const proc = processes.get(pid)
          if (proc?.cwd) out.set(pid, proc.cwd)
        }
        return out
      }
      try {
        const { stdout } = await exec('lsof', ['-a', '-d', 'cwd', '-p', unique.join(','), '-Fn'], {
          timeout: 2500,
          maxBuffer: 2 * 1024 * 1024,
        })
        return parseLsofCwdOutput(stdout)
      } catch (cause) {
        const err = cause as { stdout?: string }
        if (typeof err?.stdout === 'string' && err.stdout.trim()) {
          return parseLsofCwdOutput(err.stdout)
        }
        return out
      }
    },

    signalProcess(targetPidOrGroup: number, signal: NodeJS.Signals): void {
      if (platform === 'win32') {
        const pid = Math.abs(targetPidOrGroup)
        void exec('taskkill', ['/PID', String(pid), '/F'], { timeout: 2500, windowsHide: true }).catch(() => {})
        return
      }
      process.kill(targetPidOrGroup, signal)
    },
  }
}

async function canonicalPath(filePath: string): Promise<string> {
  try {
    return await realpath(filePath)
  } catch {
    return resolve(filePath)
  }
}

function isWithinDir(root: string, candidate: string): boolean {
  if (root === candidate) return true
  const rel = relative(root, candidate)
  return Boolean(rel) && !rel.startsWith('..' + sep) && rel !== '..' && !isAbsolute(rel)
}

const KONA_INTERNAL_SERVICE_RE = /(?:^|[\s/])(?:out\/[^/\s]+\/main\/service\.js|out\/main\/service\.js|packages\/service\/src\/index\.ts)(?:$|\s)/i

export function isKonaInternalServiceCommand(command: string): boolean {
  const normalized = command.replace(/\\/g, '/').trim()
  if (!normalized) return false
  return KONA_INTERNAL_SERVICE_RE.test(normalized)
}

const INTERNAL_TOOLING_BINARIES = new Set([
  'agy',
  'antigravity',
  'claude',
  'codex',
  'zcode',
  'opencode',
  'dsh',
  'workbuddy',
  'pi',
  'cursor',
  'code-tunnel',
  'language_server',
  'typescript-language-server',
  'rust-analyzer',
  'clangd',
  'pylsp',
  'gopls',
])
const INTERNAL_TOOLING_CMD_RES = [
  /(?:^|[\s/])language_server(?:_[a-z0-9_]+)?(?:\s|$)/i,
  /(?:^|[\s/])(?:agy|codex|claude|zcode|opencode)(?:\s|$)/i,
  /(?:^|[\s/])(?:kona-orchestration-mcp|mcp-server)(?:\.[a-z0-9]+)?(?:[\s/]|$)/i,
]

export function isInternalToolingProcess(processName: string, command: string): boolean {
  const nameNorm = basename(processName.replace(/\\/g, '/')).toLowerCase().replace(/\.exe$/, '')
  if (INTERNAL_TOOLING_BINARIES.has(nameNorm)) return true
  const normalizedCmd = command.replace(/\\/g, '/').trim()
  if (!normalizedCmd) return false
  const tokens = tokenizeCommand(normalizedCmd)
  if (tokens.length > 0) {
    const firstBase = basename(tokens[0]!).toLowerCase().replace(/\.exe$/, '')
    if (INTERNAL_TOOLING_BINARIES.has(firstBase)) return true
  }
  return INTERNAL_TOOLING_CMD_RES.some(re => re.test(normalizedCmd))
}

function ptyAncestor(pid: number, processes: ReadonlyMap<number, RawProcessNode>, ptyPids: ReadonlySet<number>) {
  for (let depth = 0; depth < 32 && pid > 1; depth++) {
    if (ptyPids.has(pid)) return pid
    pid = processes.get(pid)?.ppid ?? 0
  }
  return undefined
}

function isNonPtyOwnDescendant(
  startPid: number,
  processes: ReadonlyMap<number, RawProcessNode>,
  ownPids: ReadonlySet<number>,
  ptyPids: ReadonlySet<number>,
): boolean {
  let cursor = startPid
  const visited = new Set<number>()
  for (let depth = 0; depth < 32 && cursor > 1 && !visited.has(cursor); depth++) {
    visited.add(cursor)
    // Check PTY ownership before ownPids because terminal-host is spawned by the Kona daemon.
    if (ptyPids.has(cursor)) return false
    if (ownPids.has(cursor)) return true
    const proc = processes.get(cursor)
    if (!proc || proc.ppid <= 1 || proc.ppid === cursor) break
    cursor = proc.ppid
  }
  return false
}

const RUNTIME_INTERPRETERS = new Set(['node', 'tsx', 'ts-node', 'bun', 'deno', 'python', 'python3', 'ruby'])
const RUNTIME_VALUE_FLAGS = new Set([
  '--require', '-r', '--import', '--loader', '--experimental-loader', '--env-file',
  '--env-file-if-exists', '--conditions', '-C', '--title', '--input-type',
  '-e', '--eval', '-p', '--print', '--watch-path', '--inspect', '--inspect-brk',
])
const FRAMEWORK_CLI_TOOLS = ['astro', 'vite', 'next', 'nuxt', 'storybook', 'rsbuild', 'webpack']
const FRAMEWORK_SUBCOMMANDS = new Set(['dev', 'preview', 'start', 'serve', 'build'])

function tokenizeCommand(command: string): string[] {
  const tokens: string[] = []
  const re = /"([^"]*)"|'([^']*)'|(\S+)/g
  let match: RegExpExecArray | null
  while ((match = re.exec(command)) !== null) {
    tokens.push(match[1] ?? match[2] ?? match[3] ?? '')
  }
  return tokens
}

function formatScriptTarget(raw: string): string {
  const cleaned = raw.replace(/^file:\/\//i, '').replace(/\\/g, '/').replace(/^\.\//, '')
  const parts = cleaned.split('/').filter(Boolean)
  if (parts.length >= 2) return `${parts[parts.length - 2]}/${parts[parts.length - 1]}`
  return parts[0] ?? raw
}

export function summarizeCommand(command: string, fallbackName: string): string {
  const clean = command.trim()
  if (!clean) return fallbackName
  const tokens = tokenizeCommand(clean)
  if (!tokens.length) return fallbackName

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]!
    const lower = token.toLowerCase()
    for (const tool of FRAMEWORK_CLI_TOOLS) {
      if (new RegExp(`(?:^|[\\\\/\\s-])${tool}(?:$|[\\\\/\\s.-])`, 'i').test(lower) && !token.startsWith('-')) {
        // Avoid matching generic parent directory names like /.../vite-app/node
        if (basename(token.replace(/\\/g, '/')).replace(/\.(?:js|mjs|cjs|ts)$/i, '').toLowerCase() === tool
          || new RegExp(`[\\\\/]${tool}[\\\\/]`, 'i').test(token)) {
          const next = tokens[i + 1]?.toLowerCase()
          if (next && !next.startsWith('-') && FRAMEWORK_SUBCOMMANDS.has(next)) {
            return `${tool} ${next}`
          }
          return tool
        }
      }
    }
  }

  const binBase = basename(tokens[0]!.replace(/\\/g, '/')).toLowerCase().replace(/\.exe$/, '')
  if (RUNTIME_INTERPRETERS.has(binBase)) {
    for (let i = 1; i < tokens.length; i++) {
      const tok = tokens[i]!
      if (tok === '--') {
        const after = tokens[i + 1]
        if (after) return formatScriptTarget(after)
        break
      }
      if (tok.startsWith('-')) {
        if (!tok.includes('=') && RUNTIME_VALUE_FLAGS.has(tok)) i++
        continue
      }
      if (/node_modules[\\/]\.pnpm/i.test(tok)) continue
      return formatScriptTarget(tok)
    }
    return binBase
  }

  for (const token of ['electron', 'uvicorn', 'gunicorn', 'flask', 'django', 'cargo', 'go', 'bun', 'deno', 'python', 'ruby']) {
    if (new RegExp(`(?:^|[\\\\/\\s-])${token}(?:$|[\\\\/\\s.-])`, 'i').test(clean)) return token
  }
  return basename(tokens[0]!.replace(/\\/g, '/')) || fallbackName
}

function detectPackageManager(targetDir: string, mainProjectDir: string): 'pnpm' | 'yarn' | 'bun' | 'npm' {
  for (const dir of [targetDir, mainProjectDir]) {
    if (!dir) continue
    if (existsSync(join(dir, 'pnpm-lock.yaml'))) return 'pnpm'
    if (existsSync(join(dir, 'yarn.lock'))) return 'yarn'
    if (existsSync(join(dir, 'bun.lock')) || existsSync(join(dir, 'bun.lockb'))) return 'bun'
    if (existsSync(join(dir, 'package-lock.json'))) return 'npm'
  }
  return 'npm'
}

export function formatPackageScriptCommand(pm: 'pnpm' | 'yarn' | 'bun' | 'npm', scriptName: string): string {
  if (pm === 'pnpm') {
    return PNPM_RESERVED_COMMANDS.has(scriptName) || scriptName.includes(' ')
      ? `pnpm run ${scriptName}`
      : `pnpm ${scriptName}`
  }
  if (pm === 'yarn') return `yarn ${scriptName}`
  if (pm === 'bun') return `bun run ${scriptName}`
  if (scriptName === 'start' || scriptName === 'test') return `npm ${scriptName}`
  return `npm run ${scriptName}`
}

function scriptRecommendationRank(name: string): number {
  const lower = name.toLowerCase()
  const exact = RECOMMENDED_SCRIPT_ORDER.indexOf(lower)
  if (exact >= 0) return exact
  if (/^(?:dev|start|preview|serve)[:_-]/.test(lower)) return RECOMMENDED_SCRIPT_ORDER.length
  return -1
}

export async function discoverDirectoryScripts(targetDir: string, mainProjectDir: string): Promise<ProjectLaunchScript[]> {
  const pkgPath = join(targetDir, 'package.json')
  try {
    const info = await stat(pkgPath)
    if (!info.isFile() || info.size > 512 * 1024) return []
    const raw = JSON.parse(await readFile(pkgPath, 'utf8')) as { scripts?: unknown }
    if (!raw?.scripts || typeof raw.scripts !== 'object' || Array.isArray(raw.scripts)) return []
    const pm = detectPackageManager(targetDir, mainProjectDir)
    const scriptObj = raw.scripts as Record<string, unknown>
    const allNames = new Set(Object.keys(scriptObj))
    const isLifecycleHook = (name: string) =>
      name === 'prepare'
      || name === 'prepublishOnly'
      || (name.startsWith('pre') && name.length > 3 && allNames.has(name.slice(3)))
      || (name.startsWith('post') && name.length > 4 && allNames.has(name.slice(4)))
    const entries = Object.entries(scriptObj)
      .filter((entry): entry is [string, string] => typeof entry[0] === 'string' && typeof entry[1] === 'string' && Boolean(entry[0].trim()) && Boolean(entry[1].trim()))
      .filter(([name]) => !isLifecycleHook(name))

    return entries
      .map(([name]) => {
        const rank = scriptRecommendationRank(name)
        return {
          rank,
          script: {
            id: `pkg:${name}`,
            name,
            command: formatPackageScriptCommand(pm, name),
            source: 'package-json' as const,
            recommended: rank >= 0,
            autoPort: false,
          },
        }
      })
      .sort((a, b) => {
        if (a.rank >= 0 && b.rank >= 0) return a.rank - b.rank
        if (a.rank >= 0) return -1
        if (b.rank >= 0) return 1
        return a.script.name.localeCompare(b.script.name)
      })
      .slice(0, 16)
      .map(item => item.script)
  } catch {
    return []
  }
}

export function formatPortInjectedCommand(command: string, port: number, shellExecutable: string, platform: NodeJS.Platform = process.platform): string {
  const trimmed = command.trim()
  const base = basename(shellExecutable.replace(/\\/g, '/')).toLowerCase()
  if (base === 'cmd' || base === 'cmd.exe') {
    return `set PORT=${port}&& ${trimmed}`
  }
  if (base === 'pwsh' || base === 'pwsh.exe' || base === 'powershell' || base === 'powershell.exe' || (platform === 'win32' && !base.includes('bash') && !base.includes('zsh') && !base.includes('sh'))) {
    return `$env:PORT='${port}'; ${trimmed}`
  }
  return `env PORT=${port} ${trimmed}`
}

export function inferPreferredPort(command: string): number {
  const match = /(?:--port|-p|PORT=)\s*['"]?(\d{2,5})\b/i.exec(command)
  if (match) {
    const parsed = Number(match[1])
    if (parsed >= 1024 && parsed <= 65535) return parsed
  }
  if (/vite|astro|svelte/i.test(command)) return 5173
  if (/storybook/i.test(command)) return 6006
  return 3000
}

export async function findAvailableLocalPort(startPort = 3000, excluded: ReadonlySet<number> = new Set()): Promise<number> {
  const base = Math.min(65000, Math.max(1024, Math.trunc(startPort)))
  for (let offset = 0; offset < 60; offset++) {
    const candidate = base + offset
    if (excluded.has(candidate)) continue
    const free = await canListenOnPort(candidate)
    if (free) return candidate
  }
  return await allocateEphemeralPort()
}

function canListenOnPort(port: number): Promise<boolean> {
  return new Promise(resolvePromise => {
    const server = createServer()
    server.unref()
    server.once('error', () => resolvePromise(false))
    server.listen({ port, host: '127.0.0.1', exclusive: true }, () => {
      server.close(() => resolvePromise(true))
    })
  })
}

function allocateEphemeralPort(): Promise<number> {
  return new Promise((resolvePromise, reject) => {
    const server = createServer()
    server.unref()
    server.once('error', reject)
    server.listen({ port: 0, host: '127.0.0.1' }, () => {
      const addr = server.address()
      const port = typeof addr === 'object' && addr ? addr.port : 0
      server.close(err => (err || !port ? reject(err ?? new Error('Unable to allocate free port')) : resolvePromise(port)))
    })
  })
}

interface TopologyNode {
  canonicalPath: string
  record: WorktreeRecord
  workspaceId: string
}

// Only fall back to absolute path arguments when the process cwd is unknown.
function matchCommandDirectory(command: string, topology: readonly TopologyNode[]) {
  const paths = tokenizeCommand(command.replace(/(\s--?[\w-]+)=/g, '$1 '))
    .map(arg => arg.replace(/^file:\/\//i, ''))
    .filter(isAbsolute)
    .map(arg => resolve(arg))
  return topology.find(node => paths.some(path =>
    isWithinDir(node.canonicalPath, path) || isWithinDir(node.record.path, path),
  ))
}

function linkInternalPort(item: ListeningPortRecord, entry: ListeningPortRecord) {
  if (item.workspaceId !== entry.workspaceId || item.source !== entry.source) return
  item.internalFor = { pid: entry.pid, port: entry.port }
}

function associateNodeInspector(command: string, listeners: ListeningPortRecord[]) {
  if (listeners.length !== 2 || !command.includes('--inspect') || listeners.some(item => item.internalFor)) return
  const [bin, ...args] = tokenizeCommand(command)
  if (!bin || !/^node(?:\.exe)?$/i.test(basename(bin.replace(/\\/g, '/')))) return
  let debugPort: number | undefined
  for (const arg of args) {
    if (!arg.startsWith('-') || arg === '--') break
    const inspect = /^--inspect(?:-brk|-wait)?(?:=(.+))?$/.exec(arg)
    if (inspect) debugPort = inspect[1] ? Number(inspect[1].split(':').at(-1)) : 9229
    if (debugPort !== undefined && arg.startsWith('--inspect-port=')) {
      debugPort = Number(arg.slice('--inspect-port='.length).split(':').at(-1))
    }
  }
  const inspector = listeners.find(item => item.port === debugPort)
  const entry = listeners.find(item => item.port !== debugPort)
  if (inspector && entry) linkInternalPort(inspector, entry)
}

function associateWorkerPorts(
  child: RawProcessNode,
  listeners: ListeningPortRecord[],
  byPid: ReadonlyMap<number, ListeningPortRecord[]>,
  processes: ReadonlyMap<number, RawProcessNode>,
) {
  if (!/(?:^|[\\/\s"])workerd(?:\.exe)?"?\s+serve\b/i.test(child.command)) return
  const parent = byPid.get(child.ppid)
  if (!parent || !/^vite(?: |$)/.test(parent[0]!.processName)) return

  // Miniflare passes the exact Vite callback address to its workerd child.
  // Never group by proximity of port numbers, shared cwd or process group.
  const callback = /--external-addr(?:=|\s+)loopback=(?:127\.0\.0\.1|localhost|\[::1\]):(\d+)\b/.exec(child.command)
  const loopback = parent.find(item => item.port === Number(callback?.[1]) && item.host === 'localhost')
  if (!loopback) return
  const command = processes.get(child.ppid)?.command ?? ''
  const requested = /(?:^|\s)--port(?:=|\s+)["']?(\d+)\b/.exec(command)
  const candidates = parent.filter(item => item !== loopback)
  const preferred = candidates.find(item => item.port === Number(requested?.[1] ?? 5173))
  // Cloudflare's default inspector starts at 9229 and advances on conflicts.
  // Leave ambiguous listeners visible, including any extra app endpoints.
  const inspectors = candidates.filter(item => item !== preferred && item.host === 'localhost'
    && item.port >= 9229 && item.port <= 9239 && child.command.includes('--inspector-addr'))
  const inspector = inspectors.length === 1 ? inspectors[0] : undefined
  const remaining = candidates.filter(item => item !== inspector)
  const entry = preferred ?? (remaining.length === 1 ? remaining[0] : undefined)
  if (!entry) return
  for (const item of [loopback, inspector, ...listeners]) {
    if (item) linkInternalPort(item, entry)
  }
}

function associateInternalPorts(records: ListeningPortRecord[], processes: ReadonlyMap<number, RawProcessNode>) {
  const byPid = new Map<number, ListeningPortRecord[]>()
  for (const record of records) {
    const group = byPid.get(record.pid) ?? []
    group.push(record)
    byPid.set(record.pid, group)
  }

  for (const [pid, listeners] of byPid) {
    const proc = processes.get(pid)
    if (!proc) continue
    associateWorkerPorts(proc, listeners, byPid, processes)
  }
  for (const [pid, listeners] of byPid) {
    associateNodeInspector(processes.get(pid)?.command ?? '', listeners)
  }
}

export class PortService {
  private readonly inspector: PortSystemInspector
  private readonly ownPids: ReadonlySet<number>
  private topologyCache: { expiresAt: number; nodes: TopologyNode[] } | null = null
  private pendingTopology: Promise<TopologyNode[]> | null = null
  private snapshotCache: { expiresAt: number; all: PortSnapshot } | null = null
  private pendingScan: Promise<PortSnapshot> | null = null

  constructor(
    private readonly store: Store,
    private readonly governance: PlatformGovernanceService,
    private readonly terminals: Terminals,
    options?: { inspector?: PortSystemInspector; ownPids?: Iterable<number> },
  ) {
    this.inspector = options?.inspector ?? createDefaultInspector()
    const protectedPids = new Set<number>(options?.ownPids ?? [process.pid, ...(process.ppid > 1 ? [process.ppid] : [])])
    this.ownPids = protectedPids
  }

  invalidateCache(): void {
    this.snapshotCache = null
    this.topologyCache = null
  }

  private async getTopology(force = false): Promise<TopologyNode[]> {
    const now = Date.now()
    if (!force && this.topologyCache && this.topologyCache.expiresAt > now) {
      return this.topologyCache.nodes
    }
    if (!force && this.pendingTopology) return this.pendingTopology
    const job = (async () => {
      const worktrees = await this.governance.listWorktrees({ includeStatus: false })
      const nodes: TopologyNode[] = await Promise.all(
        worktrees
          .filter(item => !item.prunable)
          .map(async record => {
            const canonical = await canonicalPath(record.path)
            const workspaceId = record.workspaceId
              ?? (record.sessionId && !record.sessionArchived
                ? record.sessionId
                : record.isMain
                  ? `project:${record.projectId}`
                  : worktreeWorkspaceId(record.projectId, record.path))
            return { canonicalPath: canonical, record, workspaceId }
          }),
      )
      // Deepest path first so nested worktrees win over parent project roots.
      nodes.sort((a, b) => b.canonicalPath.length - a.canonicalPath.length)
      this.topologyCache = { expiresAt: Date.now() + 30_000, nodes }
      return nodes
    })().finally(() => {
      if (this.pendingTopology === job) this.pendingTopology = null
    })
    this.pendingTopology = job
    return job
  }

  async snapshot(scope: PortFilterScope = 'project', force = false): Promise<PortSnapshot> {
    const full = await this.fullSnapshot(force)
    if (scope === 'all') return full
    return {
      ports: full.ports.filter(item => item.source !== 'external'),
      projectPortCount: full.projectPortCount,
      busyTerminalIds: full.busyTerminalIds,
      sampledAt: full.sampledAt,
    }
  }

  private async fullSnapshot(force = false): Promise<PortSnapshot> {
    const now = Date.now()
    if (!force && this.snapshotCache && this.snapshotCache.expiresAt > now) {
      return this.snapshotCache.all
    }
    if (!force && this.pendingScan) return this.pendingScan
    const job = this.collectAll().finally(() => {
      if (this.pendingScan === job) this.pendingScan = null
    })
    this.pendingScan = job
    return job
  }

  private async collectAll(): Promise<PortSnapshot> {
    const [sockets, processes, topology] = await Promise.all([
      this.inspector.listSockets(),
      this.inspector.listProcesses(),
      this.getTopology(),
    ])
    const activePtys = this.terminals.activePtyEntries()
    const ptyByPid = new Map<number, (typeof activePtys)[number]>()
    for (const entry of activePtys) {
      if (entry.ptyPid && entry.ptyPid > 1) ptyByPid.set(entry.ptyPid, entry)
    }

    const ptyPids = new Set(ptyByPid.keys())
    const findPtyOwner = (pid: number) => ptyByPid.get(ptyAncestor(pid, processes, ptyPids) ?? 0)

    const busyIds = new Set<string>()
    if (ptyByPid.size > 0) {
      for (const proc of processes.values()) {
        if (ptyByPid.has(proc.pid)) continue
        const owner = findPtyOwner(proc.pid)
        if (owner) busyIds.add(owner.id)
      }
    }

    const filteredSockets = sockets.filter(sock => {
      if (isNonPtyOwnDescendant(sock.pid, processes, this.ownPids, ptyPids)) return false
      if (this.inspector.platform === 'darwin' && MACOS_NOISE_PROCESSES.has(sock.processName.toLowerCase())) return false
      return true
    })

    const cwdMap = await this.inspector.resolveCwds(filteredSockets.map(s => s.pid), processes)
    const sessionsById = new Map(this.store.sessions().map(s => [s.id, s]))
    const projectsById = new Map(this.store.projects().map(p => [p.id, p]))
    const topologyByWorkspaceId = new Map(topology.map(node => [node.workspaceId, node]))

    const records: ListeningPortRecord[] = []
    for (const sock of filteredSockets) {
      const proc = processes.get(sock.pid)
      const fullCommand = proc?.command || sock.processName
      if (isKonaInternalServiceCommand(fullCommand)) continue
      const rawCwd = cwdMap.get(sock.pid) ?? null
      const normCwd = rawCwd ? await canonicalPath(rawCwd) : null
      const ptyOwner = findPtyOwner(sock.pid)
      const host = normalizeHost(sock.host)
      const url = `http://${host === 'localhost' ? 'localhost' : host.includes(':') ? `[${host}]` : host}:${sock.port}`

      let source: ListeningPortRecord['source'] = 'external'
      let terminalId: string | null = null
      let workspaceId: string | null = null
      let matchedNode: TopologyNode | undefined

      if (ptyOwner) {
        source = 'kona-terminal'
        terminalId = ptyOwner.id
        workspaceId = ptyOwner.sessionId
        matchedNode = topologyByWorkspaceId.get(ptyOwner.sessionId)
        if (!matchedNode) {
          const ptyCwd = await canonicalPath(ptyOwner.cwd)
          matchedNode = topology.find(node => isWithinDir(node.canonicalPath, ptyCwd))
        }
      }

      const suppressProjectAttribution = !ptyOwner && isInternalToolingProcess(sock.processName, fullCommand)

      if (!matchedNode && !suppressProjectAttribution) {
        matchedNode = normCwd
          ? topology.find(node => isWithinDir(node.canonicalPath, normCwd))
          : matchCommandDirectory(fullCommand, topology)
        if (matchedNode && source === 'external') {
          source = 'project-cwd'
          workspaceId = matchedNode.workspaceId
        }
      }

      let projectId = matchedNode?.record.projectId ?? null
      let projectName = matchedNode?.record.projectName ?? null
      let worktreePath = matchedNode?.record.path ?? null
      let branch = matchedNode?.record.branch ?? null
      let sessionId = matchedNode?.record.sessionId ?? null
      let sessionTitle = matchedNode?.record.sessionTitle ?? null
      let isMainWorktree = matchedNode?.record.isMain ?? false

      if (!matchedNode && workspaceId) {
        const directProjectId = workspaceProjectId(workspaceId)
        if (directProjectId) {
          const project = projectsById.get(directProjectId)
          if (project) {
            projectId = project.id
            projectName = project.name
            worktreePath = project.path
            isMainWorktree = true
          }
        } else {
          const session = sessionsById.get(workspaceId)
          if (session) {
            const project = projectsById.get(session.projectId)
            projectId = session.projectId
            projectName = project?.name ?? null
            worktreePath = session.cwd
            sessionId = session.id
            sessionTitle = session.title
            isMainWorktree = !session.worktree
          }
        }
      }

      const subpath = matchedNode && normCwd && normCwd !== matchedNode.canonicalPath && isWithinDir(matchedNode.canonicalPath, normCwd)
        ? relative(matchedNode.canonicalPath, normCwd).replace(/\\/g, '/')
        : null

      records.push({
        port: sock.port,
        host,
        bindHost: sock.host,
        url,
        pid: sock.pid,
        processName: summarizeCommand(fullCommand, sock.processName),
        command: fullCommand.slice(0, 300),
        cwd: rawCwd,
        subpath,
        source,
        terminalId,
        workspaceId,
        projectId,
        projectName,
        worktreePath,
        branch,
        sessionId,
        sessionTitle,
        isMainWorktree,
      })
    }

    records.sort((a, b) => {
      const aProj = a.source !== 'external' ? 0 : 1
      const bProj = b.source !== 'external' ? 0 : 1
      if (aProj !== bProj) return aProj - bProj
      return a.port - b.port || a.pid - b.pid
    })

    associateInternalPorts(records, processes)
    const snapshot: PortSnapshot = {
      ports: records,
      projectPortCount: records.filter(item => item.source !== 'external' && !item.internalFor).length,
      busyTerminalIds: [...busyIds],
      sampledAt: Date.now(),
    }
    this.snapshotCache = { expiresAt: Date.now() + 2500, all: snapshot }
    return snapshot
  }

  async launchTargets(projectId?: string): Promise<WorktreeLaunchTarget[]> {
    const topology = await this.getTopology(true)
    const settings = this.governance.getSettings()
    const projectsById = new Map(this.store.projects().map(p => [p.id, p]))
    const filtered = topology.filter(node => !projectId || node.record.projectId === projectId)

    const targets = await Promise.all(
      filtered.map(async node => {
        const rec = node.record
        const mainDir = projectsById.get(rec.projectId)?.path ?? rec.path
        const discovered = await discoverDirectoryScripts(rec.path, mainDir)
        const custom = (settings.projectLaunchCommands?.[rec.projectId] ?? []).map<ProjectLaunchScript>(cmd => ({
          id: `custom:${cmd.id}`,
          name: cmd.name,
          command: cmd.command,
          source: 'custom',
          recommended: true,
          autoPort: cmd.autoPort,
        }))
        return {
          workspaceId: node.workspaceId,
          projectId: rec.projectId,
          projectName: rec.projectName,
          path: rec.path,
          branch: rec.branch,
          isMain: rec.isMain,
          sessionId: rec.sessionId && !rec.sessionArchived ? rec.sessionId : null,
          sessionTitle: rec.sessionTitle,
          scripts: [...custom, ...discovered],
        }
      }),
    )

    return targets.sort((a, b) => {
      if (a.projectId !== b.projectId) return a.projectName.localeCompare(b.projectName)
      if (a.isMain !== b.isMain) return a.isMain ? 1 : -1
      return (a.sessionTitle || a.branch).localeCompare(b.sessionTitle || b.branch)
    })
  }

  async stopListeningPort(port: number, pid: number): Promise<{ stopped: boolean }> {
    if (!Number.isInteger(port) || port < 1 || port > 65535 || !Number.isInteger(pid) || pid <= 1) {
      throw new Error(t('无效的端口或进程标识。'))
    }
    if (this.ownPids.has(pid)) {
      throw new Error(t('不能停止 Kona 自身后台服务端口。'))
    }

    const [sockets, processes] = await Promise.all([
      this.inspector.listSockets(),
      this.inspector.listProcesses(),
    ])
    const active = sockets.find(item => item.port === port && item.pid === pid)
    if (!active) {
      this.invalidateCache()
      return { stopped: true }
    }

    const activePtys = this.terminals.activePtyEntries()
    const ptyPids = new Set(activePtys.map(e => e.ptyPid).filter((v): v is number => typeof v === 'number' && v > 1))
    if (ptyPids.has(pid)) {
      throw new Error(t('目标进程是终端交互 Shell 本身，请直接停止服务子进程。'))
    }
    if (isNonPtyOwnDescendant(pid, processes, this.ownPids, ptyPids)) {
      throw new Error(t('不能停止 Kona 自身后台服务端口。'))
    }

    const proc = processes.get(pid)
    if (isKonaInternalServiceCommand(proc?.command ?? '')) {
      throw new Error(t('不能停止 Kona 自身后台服务端口。'))
    }
    // Only a distinct job owned by this PTY may be signalled as a group.
    const owner = ptyAncestor(pid, processes, ptyPids)
    const canSignalGroup = (tree: ReadonlyMap<number, RawProcessNode>) => {
      if (!owner || !proc || this.inspector.platform === 'win32' || proc.pgid <= 1
        || ptyPids.has(proc.pgid) || this.ownPids.has(proc.pgid)
        || tree.get(pid)?.pgid !== proc.pgid || tree.get(owner)?.pgid === proc.pgid
        || tree.get(proc.pgid)?.pgid !== proc.pgid) return false
      for (const member of tree.values()) {
        if (member.pgid === proc.pgid && ptyAncestor(member.pid, tree, ptyPids) !== owner) return false
      }
      return true
    }
    const signalTarget = canSignalGroup(processes) ? -proc!.pgid : pid

    try {
      this.inspector.signalProcess(signalTarget, 'SIGTERM')
    } catch (cause) {
      const err = cause as NodeJS.ErrnoException
      if (err?.code === 'EPERM') throw new Error(t('没有权限停止该端口对应的进程（PID {0}）。', { 0: pid }))
      if (err?.code !== 'ESRCH') throw cause
    }

    const startedAt = Date.now()
    let escalated = false
    while (Date.now() - startedAt < 2600) {
      await new Promise(r => setTimeout(r, 120))
      const current = await this.inspector.listSockets()
      const stillListening = current.some(item => item.port === port && item.pid === pid)
      if (!stillListening) {
        this.invalidateCache()
        return { stopped: true }
      }
      if (!escalated && Date.now() - startedAt >= 1400 && this.inspector.platform !== 'win32') {
        escalated = true
        const tree = await this.inspector.listProcesses()
        if (proc && tree.get(pid)?.command === proc.command && tree.get(pid)?.ppid === proc.ppid) {
          const target = signalTarget < 0 && canSignalGroup(tree) ? signalTarget : pid
          try { this.inspector.signalProcess(target, 'SIGKILL') } catch {}
        }
      }
    }

    this.invalidateCache()
    const remaining = (await this.inspector.listSockets()).some(item => item.port === port && item.pid === pid)
    if (remaining) {
      throw new Error(t('端口 {0}（PID {1}）未在预期时间内释放。', { 0: port, 1: pid }))
    }
    return { stopped: true }
  }

  async prepareLaunchCommand(input: PrepareLaunchCommandInput): Promise<PreparedLaunchCommand> {
    const rawCommand = input.command.replace(/[\r\n]+/g, ' ').trim()
    if (!rawCommand) throw new Error(t('启动命令不能为空。'))

    const target = (await this.getTopology(true)).find(node => node.workspaceId === input.workspaceId)
    if (!target) throw new Error(t('未找到对应的 Worktree。'))
    if (input.takeover) {
      const { port, pid } = input.takeover
      const snapshot = await this.fullSnapshot(true)
      const listener = snapshot.ports.find(item => item.pid === pid && item.port === port)
      if (!listener || listener.internalFor || listener.projectId !== target.record.projectId || !listener.worktreePath
        || listener.worktreePath === target.record.path || listener.workspaceId === input.workspaceId) {
        throw new Error(t('端口归属已变化，请刷新后重试。'))
      }
      await this.stopListeningPort(port, pid)
    }

    let allocatedPort: number | null = null
    let finalCommand = rawCommand

    if (input.autoPort) {
      const current = await this.fullSnapshot(true)
      const occupied = new Set(current.ports.map(p => p.port))
      const preferred = input.preferredPort ?? inferPreferredPort(rawCommand)
      allocatedPort = await findAvailableLocalPort(preferred, occupied)
      const resolvedShell = resolveTerminalShell(this.governance.getSettings().terminalShell)
      finalCommand = formatPortInjectedCommand(rawCommand, allocatedPort, resolvedShell.shell, this.inspector.platform)
    }

    // OSC 7 can be absent or stale. Only reuse shells with a confirmed OS cwd and no child jobs.
    const shells = this.terminals.activePtyEntries().filter(shell => shell.ptyPid && shell.sessionId === input.workspaceId)
    const reusableTerminalIds: string[] = []
    if (shells.length) {
      const tree = await this.inspector.listProcesses()
      const parents = new Set([...tree.values()].map(proc => proc.ppid))
      const idle = shells.filter(shell => tree.has(shell.ptyPid!) && !parents.has(shell.ptyPid!))
      const cwds = await this.inspector.resolveCwds(idle.map(shell => shell.ptyPid!), tree)
      for (const shell of idle) {
        const cwd = cwds.get(shell.ptyPid!)
        if (cwd && await canonicalPath(cwd) === target.canonicalPath) reusableTerminalIds.push(shell.id)
      }
    }
    this.invalidateCache()
    return { command: finalCommand, allocatedPort, reusableTerminalIds }
  }

  async resolveWorktreePathByWorkspaceId(workspaceId: string, projectId: string): Promise<string | null> {
    const topology = await this.getTopology(true)
    const hit = topology.find(node => node.record.projectId === projectId && (
      node.workspaceId === workspaceId || worktreeWorkspaceId(projectId, node.record.path) === workspaceId
    ))
    return hit ? hit.record.path : null
  }
}
