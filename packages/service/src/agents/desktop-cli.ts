import { t } from '@kona/shared/i18n'
import { readdirSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { AgentId } from '@kona/shared/protocol'
import { workbuddyDesktopCliCandidates } from './workbuddy'
import { isZcodeDesktopCli, zcodeDesktopCliCandidates } from './zcode'

export interface DesktopDiscoveryEnv {
  platform?: NodeJS.Platform
  home?: string
  env?: NodeJS.ProcessEnv
}

const MAX_SCAN_ENTRIES = 100

function parseSemver(name: string): [number, number, number] | null {
  const match = /^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?/.exec(name.trim())
  if (!match) return null
  return [Number(match[1]), Number(match[2] ?? 0), Number(match[3] ?? 0)]
}

function compareSemverDesc(a: [number, number, number], b: [number, number, number]): number {
  return b[0] - a[0] || b[1] - a[1] || b[2] - a[2]
}

function macAppPaths(appName: string, relPaths: string[], home: string): string[] {
  const roots = [`/Applications/${appName}`, join(home, 'Applications', appName)]
  const out: string[] = []
  for (const rel of relPaths) {
    for (const root of roots) out.push(join(root, rel))
  }
  return out
}

function scanVersionedDir(baseDir: string, relativeBin: string): string[] {
  let entries: string[]
  try {
    entries = readdirSync(baseDir).filter(name => !name.startsWith('.')).slice(0, MAX_SCAN_ENTRIES)
  } catch {
    return []
  }
  const matches: Array<{ path: string; semver: [number, number, number] | null; mtimeMs: number }> = []
  for (const entry of entries) {
    const candidate = join(baseDir, entry, relativeBin)
    try {
      const info = statSync(candidate)
      if (!info.isFile()) continue
      matches.push({ path: candidate, semver: parseSemver(entry), mtimeMs: info.mtimeMs })
    } catch {
      /* Ignore unreadable or non-matching entries. */
    }
  }
  matches.sort((a, b) => {
    if (a.semver && b.semver) return compareSemverDesc(a.semver, b.semver) || b.mtimeMs - a.mtimeMs
    if (a.semver) return -1
    if (b.semver) return 1
    return b.mtimeMs - a.mtimeMs
  })
  return matches.map(item => item.path)
}

function normalizePath(command: string): string {
  return command.replace(/\\/g, '/').toLowerCase()
}

export function desktopCliCandidates(id: AgentId, options: DesktopDiscoveryEnv = {}): string[] {
  const platform = options.platform ?? process.platform
  const home = options.home ?? homedir()
  const env = options.env ?? process.env
  const localAppData = env.LOCALAPPDATA?.trim() || ''
  const appData = env.APPDATA?.trim() || ''

  switch (id) {
    case 'codex': {
      if (platform === 'darwin') {
        return [
          ...macAppPaths('Codex.app', [
            'Contents/Resources/codex',
            'Contents/Resources/codex-cli/bin/codex',
            'Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex',
          ], home),
          ...macAppPaths('ChatGPT.app', [
            'Contents/Resources/codex-cli/bin/codex',
            'Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex',
          ], home),
        ]
      }
      if (platform === 'win32' && localAppData) {
        return [
          join(localAppData, 'Programs', 'OpenAI', 'Codex', 'bin', 'codex.exe'),
          join(localAppData, 'Programs', 'OpenAI', 'Codex', 'resources', 'codex-cli', 'bin', 'codex.exe'),
          join(localAppData, 'Programs', 'OpenAI', 'Codex', 'resources', 'codex.exe'),
          ...scanVersionedDir(join(localAppData, 'OpenAI', 'Codex', 'bin'), 'codex.exe'),
        ]
      }
      return []
    }
    case 'claude': {
      if (platform === 'darwin') {
        return scanVersionedDir(join(home, 'Library', 'Application Support', 'Claude', 'claude-code'), 'claude')
      }
      if (platform === 'win32') {
        return [
          ...(appData ? scanVersionedDir(join(appData, 'Claude', 'claude-code'), 'claude.exe') : []),
          ...(localAppData ? scanVersionedDir(join(localAppData, 'Claude', 'claude-code'), 'claude.exe') : []),
        ]
      }
      return []
    }
    case 'dsh': {
      if (platform === 'darwin') {
        return macAppPaths('DeepSeek Harness.app', ['Contents/Resources/runtime/cli/bin/dsh'], home)
      }
      if (platform === 'win32' && localAppData) {
        return [
          join(localAppData, 'Programs', 'DeepSeek Harness', 'resources', 'runtime', 'cli', 'bin', 'dsh.exe'),
          join(localAppData, 'Programs', 'DeepSeek Harness', 'resources', 'runtime', 'cli', 'bin', 'dsh.cmd'),
        ]
      }
      return []
    }
    case 'zcode':
      return zcodeDesktopCliCandidates(options)
    case 'workbuddy':
    case 'workbuddy-ai':
      return workbuddyDesktopCliCandidates(id, options)
    case 'opencode': {
      if (platform === 'darwin') {
        return macAppPaths('OpenCode.app', [
          'Contents/MacOS/opencode-cli',
          'Contents/Resources/opencode-cli',
        ], home)
      }
      if (platform === 'win32') {
        return [
          ...(appData ? scanVersionedDir(join(appData, 'ai.opencode.desktop', 'cli'), 'opencode-cli.exe') : []),
          ...(localAppData ? [
            join(localAppData, 'Programs', 'OpenCode', 'opencode-cli.exe'),
            join(localAppData, 'OpenCode', 'opencode-cli.exe'),
          ] : []),
        ]
      }
      return []
    }
    case 'goose': {
      if (platform === 'darwin') {
        return macAppPaths('Goose.app', ['Contents/Resources/bin/goose'], home)
      }
      if (platform === 'win32' && localAppData) {
        return [join(localAppData, 'Programs', 'Goose', 'resources', 'bin', 'goose.exe')]
      }
      return []
    }
    default:
      return []
  }
}

export function isCodexDesktopCli(command: string): boolean {
  const path = normalizePath(command)
  return path.includes('/codex.app/contents/resources/')
    || path.includes('/chatgpt.app/contents/resources/codex-cli/')
    || path.includes('/openai/codex/')
}

export function isClaudeDesktopCli(command: string): boolean {
  const path = normalizePath(command)
  return path.includes('/application support/claude/claude-code/')
    || path.includes('/claude/claude-code/')
}

export function isDshDesktopCli(command: string): boolean {
  const path = normalizePath(command)
  return path.includes('/deepseek harness.app/contents/resources/runtime/cli/')
    || path.includes('/deepseek harness/resources/runtime/cli/')
}

export function isOpencodeDesktopCli(command: string): boolean {
  const path = normalizePath(command)
  return path.includes('/opencode.app/contents/')
    || path.includes('/ai.opencode.desktop/cli/')
    || path.includes('/opencode/opencode-cli.exe')
}

export function isGooseDesktopCli(command: string): boolean {
  const path = normalizePath(command)
  return path.includes('/goose.app/contents/resources/bin/')
    || path.includes('/goose/resources/bin/')
}

export function desktopCliDetail(id: AgentId, command: string): string | null {
  switch (id) {
    case 'codex':
      return isCodexDesktopCli(command) ? t('Codex 桌面端内置 CLI；使用本机 Codex 登录与配置') : null
    case 'claude':
      return isClaudeDesktopCli(command) ? t('Claude 桌面端内置 CLI；使用本机 Claude 登录与配置') : null
    case 'dsh':
      return isDshDesktopCli(command) ? t('DeepSeek Harness 桌面端内置 CLI；使用本机登录与配置') : null
    case 'zcode':
      return isZcodeDesktopCli(command) ? t('ZCode 桌面端内置 CLI；使用本机 ZCode 登录与配置') : null
    case 'opencode':
      return isOpencodeDesktopCli(command) ? t('OpenCode 桌面端内置 CLI；使用本机 OpenCode 登录与配置') : null
    case 'goose':
      return isGooseDesktopCli(command) ? t('Goose 桌面端内置 CLI；使用本机 Goose 登录与配置') : null
    default:
      return null
  }
}
