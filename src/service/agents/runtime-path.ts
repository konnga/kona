import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, join } from 'node:path'

function parseSemver(name: string): [number, number, number] | null {
  const match = /^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?/.exec(name.trim())
  if (!match) return null
  return [Number(match[1]), Number(match[2] ?? 0), Number(match[3] ?? 0)]
}

function compareSemverDesc(a: string, b: string): number {
  const va = parseSemver(a), vb = parseSemver(b)
  if (!va && !vb) return b.localeCompare(a)
  if (!va) return 1
  if (!vb) return -1
  return vb[0] - va[0] || vb[1] - va[1] || vb[2] - va[2]
}

function nvmNodeBins(home: string): string[] {
  const nvmDir = process.env.NVM_DIR?.trim() || join(home, '.nvm')
  const versionsDir = join(nvmDir, 'versions', 'node')
  if (!existsSync(versionsDir)) return []
  let entries: string[]
  try {
    entries = readdirSync(versionsDir).filter(name => existsSync(join(versionsDir, name, 'bin')))
  } catch {
    return []
  }
  if (!entries.length) return []
  entries.sort(compareSemverDesc)

  // Prefer the configured `default` alias if it resolves to an installed version.
  const ordered: string[] = []
  try {
    let target = readFileSync(join(nvmDir, 'alias', 'default'), 'utf8').trim()
    for (let depth = 0; depth < 4 && target && !entries.includes(target); depth++) {
      const aliasFile = join(nvmDir, 'alias', target)
      if (existsSync(aliasFile)) {
        target = readFileSync(aliasFile, 'utf8').trim()
        continue
      }
      const prefix = target.startsWith('v') ? target : `v${target}`
      const matched = entries.find(v => v === target || v === prefix || v.startsWith(`${prefix}.`))
      if (matched) { target = matched; break }
      break
    }
    if (entries.includes(target)) ordered.push(join(versionsDir, target, 'bin'))
  } catch { /* Fall back to newest installed version. */ }

  const latest = join(versionsDir, entries[0]!, 'bin')
  if (!ordered.includes(latest)) ordered.push(latest)
  return ordered
}

/**
 * Returns a PATH string suitable for spawning CLI agents from GUI-launched
 * Electron processes on macOS/Linux, where inherited PATH is often minimal
 * (`/usr/bin:/bin:/usr/sbin:/sbin`) and omits Homebrew, nvm, volta, etc.
 * Existing PATH entries always keep precedence; only existing missing dirs are appended.
 */
export function runtimePath(basePath = process.env.PATH, home = homedir()): string {
  const current = (basePath ?? '').split(delimiter).filter(Boolean)
  if (process.platform === 'win32') return current.join(delimiter)
  const extras = [
    join(home, '.local/bin'),
    '/opt/homebrew/bin',
    '/opt/homebrew/sbin',
    '/usr/local/bin',
    '/usr/local/sbin',
    join(home, '.volta/bin'),
    join(home, '.fnm/aliases/default/bin'),
    join(home, '.asdf/shims'),
    join(home, '.local/share/mise/shims'),
    ...nvmNodeBins(home),
  ]
  const seen = new Set(current)
  const result = [...current]
  for (const dir of extras) {
    if (!seen.has(dir) && existsSync(dir)) {
      seen.add(dir)
      result.push(dir)
    }
  }
  return result.join(delimiter)
}
