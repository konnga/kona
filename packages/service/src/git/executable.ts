import { execFile } from 'node:child_process'
import { accessSync, constants, statSync } from 'node:fs'
import { delimiter, isAbsolute, join } from 'node:path'
import { promisify } from 'node:util'
import type { GitEnvironment } from '@kona/shared/desktop'
import { t } from '@kona/shared/i18n'
import type { Store } from '../store'

const exec = promisify(execFile)
const key = 'git.command'
const windows = process.platform === 'win32'

function detectGitCandidates(): string[] {
  const extra = windows ? [] : [...(process.platform === 'darwin' ? ['/opt/homebrew/bin'] : []), '/usr/local/bin', '/usr/bin']
  const preferred = process.platform === 'darwin' ? ['/opt/homebrew/bin', '/usr/local/bin'] : []
  const dirs = (process.env.PATH ?? '').split(delimiter).map(dir => windows ? dir.replace(/^"(.*)"$/, '$1') : dir)
  const candidates: string[] = []
  for (const dir of new Set([...preferred, ...dirs, ...extra])) {
    if (!isAbsolute(dir)) continue
    const file = join(dir, windows ? 'git.exe' : 'git')
    try {
      if (!statSync(file).isFile()) continue
      accessSync(file, constants.X_OK)
      candidates.push(file)
    } catch { /* Continue searching PATH. */ }
  }
  return candidates
}

// One service process owns one Kona data directory. Only Git subprocesses use this choice.
let command = 'git'
let configureQueue: Promise<unknown> = Promise.resolve()
export function gitExecutable(): string { return command }
export function initializeGit(store: Pick<Store, 'setting'>) {
  command = store.setting(key) || detectGitCandidates()[0] || 'git'
}

async function versionOf(path: string): Promise<string | null> {
  if (!isAbsolute(path) || path.includes('\0') || (windows && !/\.exe$/i.test(path))) return null
  try {
    const { stdout } = await exec(path, ['--version'], { timeout: 3000, maxBuffer: 65536, windowsHide: true })
    return /^git version (\d+(?:\.\d+)+)\b/i.exec(stdout.trim())?.[1] ?? null
  } catch { return null }
}

async function resolveGitEnvironment(store: Pick<Store, 'setting' | 'setSetting'>, requested?: string | null, beforeChange?: () => void): Promise<GitEnvironment> {
  const saved = store.setting(key) || null
  // Windows Explorer's Copy as path includes a pair of double quotes.
  const input = requested?.trim()
  const custom = requested === undefined ? saved : (windows ? input?.replace(/^"(.*)"$/, '$1') : input) ?? null
  let path: string | null = custom
  let version: string | null = null
  if (custom !== null) {
    version = await versionOf(custom)
  } else {
    for (const candidate of detectGitCandidates()) {
      const detected = await versionOf(candidate)
      if (detected) {
        path = candidate
        version = detected
        break
      }
    }
    if (!version) path = null
  }
  if (requested != null && !version) throw new Error(t('无法验证 Git，请检查可执行文件路径。'))
  if (requested !== undefined) {
    beforeChange?.()
    store.setSetting(key, custom ?? '')
  } else if ((store.setting(key) || null) !== saved) {
    return resolveGitEnvironment(store)
  }
  command = custom || (version && path ? path : 'git')
  return { path, version, installed: !!version, custom: custom !== null, canInstallClt: !version && !custom && process.platform === 'darwin' }
}

export function gitEnvironment(store: Pick<Store, 'setting' | 'setSetting'>, requested?: string | null, beforeChange?: () => void): Promise<GitEnvironment> {
  if (requested === undefined) return resolveGitEnvironment(store)
  const task = configureQueue.then(() => resolveGitEnvironment(store, requested, beforeChange))
  configureQueue = task.catch(() => {})
  return task
}
