import { createHash, randomUUID } from 'node:crypto'
import { lstat, mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import YAML from 'yaml'

const MAX_CONFIG_BYTES = 2 * 1024 * 1024
const PROFILE_ORDER = ['tui', 'web', 'desktop', 'acp'] as const

type PlainRecord = Record<string, unknown>

interface PiAiLayer {
  source: string
  priority: number
  mtimeMs: number
  disabled?: boolean
  config?: PlainRecord
  providers: Record<string, PlainRecord>
}

function isPlainRecord(value: unknown): value is PlainRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function expandHome(path: string): string {
  if (path === '~') return homedir()
  if (path.startsWith('~/') || path.startsWith('~\\')) return join(homedir(), path.slice(2))
  return path
}

export function resolveDshHome(env?: NodeJS.ProcessEnv): string {
  const fromEnv = env?.DSH_HOME?.trim() || process.env.DSH_HOME?.trim()
  return resolve(fromEnv ? expandHome(fromEnv) : join(homedir(), '.dsh'))
}

function extractProviders(raw: unknown): Record<string, PlainRecord> {
  if (!isPlainRecord(raw)) return {}
  const providers: Record<string, PlainRecord> = {}
  for (const [key, value] of Object.entries(raw)) {
    if (key && isPlainRecord(value)) providers[key] = value
  }
  return providers
}

async function readPatchLayer(filePath: string, source: string, priority: number): Promise<PiAiLayer | null> {
  try {
    const info = await stat(filePath)
    if (!info.isFile() || info.size === 0 || info.size > MAX_CONFIG_BYTES) return null
    const raw = await readFile(filePath, 'utf8')
    const parsed = YAML.parse(raw, { logLevel: 'silent' })
    if (!Array.isArray(parsed)) return null
    let disabled: boolean | undefined
    let config: PlainRecord | undefined
    for (const entry of parsed) {
      if (!isPlainRecord(entry) || entry.id !== 'llm-pi-ai') continue
      if (typeof entry.disabled === 'boolean') disabled = entry.disabled
      if (isPlainRecord(entry.config)) config = entry.config
    }
    if (disabled === undefined && config === undefined) return null
    return {
      source,
      priority,
      mtimeMs: info.mtimeMs,
      ...(disabled !== undefined ? { disabled } : {}),
      ...(config !== undefined ? { config } : {}),
      providers: extractProviders(config?.providers),
    }
  } catch {
    return null
  }
}

async function readLegacySettingsLayer(filePath: string): Promise<PiAiLayer | null> {
  try {
    const info = await stat(filePath)
    if (!info.isFile() || info.size === 0 || info.size > MAX_CONFIG_BYTES) return null
    const raw = await readFile(filePath, 'utf8')
    const parsed = YAML.parse(raw, { logLevel: 'silent' })
    if (!isPlainRecord(parsed) || !isPlainRecord(parsed['llm-pi-ai'])) return null
    const config = parsed['llm-pi-ai']
    const providers = extractProviders(config.providers)
    if (Object.keys(providers).length === 0) return null
    return {
      source: 'settings',
      priority: -1,
      mtimeMs: info.mtimeMs,
      config,
      providers,
    }
  } catch {
    return null
  }
}

function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`
  if (isPlainRecord(value)) {
    const entries = Object.keys(value)
      .sort()
      .filter(key => value[key] !== undefined)
      .map(key => `${JSON.stringify(key)}:${stableJson(value[key])}`)
    return `{${entries.join(',')}}`
  }
  return JSON.stringify(value)
}

export async function resolveMergedDshNativeProviders(dshHome: string): Promise<PlainRecord | null> {
  const [profileLayers, legacySettings, homeLayer] = await Promise.all([
    Promise.all(
      PROFILE_ORDER.map((name, index) =>
        readPatchLayer(join(dshHome, 'profiles', name, 'cordis.patch.yml'), name, index),
      ),
    ),
    readLegacySettingsLayer(join(dshHome, 'settings.yaml')),
    readPatchLayer(join(dshHome, 'cordis.patch.yml'), 'home', 100),
  ])

  const acpLayer = profileLayers[PROFILE_ORDER.indexOf('acp')] ?? null
  const disabled = homeLayer?.disabled ?? acpLayer?.disabled ?? false
  if (disabled) return null

  // What `dsh acp` already loads natively without an extra `--patch` overlay.
  const nativeProviders: Record<string, PlainRecord> = {
    ...(acpLayer?.providers ?? {}),
    ...(homeLayer?.providers ?? {}),
  }

  // Merge sibling profiles (especially `desktop`, where DSH Desktop writes user-configured providers)
  // with `acp` ordered by mtime so newer edits win on duplicate keys, then apply the home patch last.
  const sortable: PiAiLayer[] = [
    ...(legacySettings ? [legacySettings] : []),
    ...profileLayers.filter((layer): layer is PiAiLayer => layer !== null && !layer.disabled && Object.keys(layer.providers).length > 0),
  ]
  sortable.sort((a, b) => a.mtimeMs - b.mtimeMs || a.priority - b.priority)

  const mergedProviders: Record<string, PlainRecord> = {}
  for (const layer of sortable) {
    Object.assign(mergedProviders, layer.providers)
  }
  if (homeLayer && !homeLayer.disabled) {
    Object.assign(mergedProviders, homeLayer.providers)
  }

  if (Object.keys(mergedProviders).length === 0) return null
  if (stableJson(mergedProviders) === stableJson(nativeProviders)) return null

  const baseConfig: PlainRecord = {
    ...(acpLayer?.config ?? {}),
    ...(homeLayer?.config ?? {}),
  }
  return { ...baseConfig, providers: mergedProviders }
}

/**
 * DeepSeek Harness Desktop writes user-configured model providers into
 * `$DSH_HOME/profiles/desktop/cordis.patch.yml`, whereas `dsh acp` only boots
 * the `acp` profile. Build a read-only `--patch` overlay inside Kona's runtime
 * folder so `dsh acp` exposes every provider configured across DSH profiles
 * without mutating `~/.dsh`.
 */
export async function prepareDshNativeProviderPatch(konaHome: string, env?: NodeJS.ProcessEnv): Promise<string | null> {
  const dshHome = resolveDshHome(env)
  const mergedConfig = await resolveMergedDshNativeProviders(dshHome)
  if (!mergedConfig) return null

  const dir = join(konaHome, 'dsh-runtime')
  await mkdir(dir, { recursive: true, mode: 0o700 })
  const key = createHash('sha256').update(dshHome).digest('hex').slice(0, 16)
  const patchPath = join(dir, `native-providers-${key}.yaml`)
  try {
    const existing = await lstat(patchPath)
    if (existing.isSymbolicLink()) return null
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }

  const content = JSON.stringify([{ id: 'llm-pi-ai', config: mergedConfig }], null, 2)
  const tmpPath = join(dir, `.native-providers-${key}.${process.pid}.${randomUUID()}.tmp`)
  try {
    await writeFile(tmpPath, content, { mode: 0o600 })
    await rename(tmpPath, patchPath)
  } catch (error) {
    await rm(tmpPath, { force: true }).catch(() => {})
    throw error
  }
  return patchPath
}
