declare const __KONA_RUNTIME_BUILD__: string | undefined

export const RUNTIME_BUILD = typeof __KONA_RUNTIME_BUILD__ === 'string' ? __KONA_RUNTIME_BUILD__ : 'source-development'
// Expected upgrade deferral crosses IPC as data, rather than an Electron handler exception.
export const RUNTIME_UPDATE_PREFIX = '[KONA_RUNTIME_UPDATE] '
export class RuntimeUpdateRequiredError extends Error {
  constructor(message: string) { super(message); this.name = 'RuntimeUpdateRequiredError' }
}
export function runtimeUpdateRequired(error: unknown): boolean {
  return error instanceof Error && (error.name === 'RuntimeUpdateRequiredError' || error.message.startsWith(RUNTIME_UPDATE_PREFIX))
}
export function runtimeErrorMessage(error: unknown, fallback = ''): string {
  const raw = error instanceof Error ? error.message : typeof error === 'string' ? error : ''
  const cleaned = raw.startsWith(RUNTIME_UPDATE_PREFIX) ? raw.slice(RUNTIME_UPDATE_PREFIX.length).trim() : raw.trim()
  return cleaned || fallback
}
export interface RuntimeCallDeferred { konaRuntimeDeferred: true; message: string }
export interface ServiceHealth {
  version: 1
  pid: number
  buildId?: string
  activeRuns?: number
  activeOperations?: number
  activeTerminals?: number
  activeBlockers?: string[]
  closing?: boolean
  shutdownIfIdle?: boolean
}
export interface RuntimeStatus {
  state: 'disconnected' | 'connected' | 'update-pending' | 'updating' | 'legacy'
  detail: string
  canRestart: boolean
  canForceRestart?: boolean
  activeRuns?: number
  activeTerminals?: number
}

export function macElectronHelperPath(execPath: string): string | null {
  const match = /^(.*\/Contents)\/MacOS\/([^/]+)$/.exec(execPath)
  if (!match) return null
  const [, contentsDir, appName] = match
  if (!contentsDir || !appName || appName.endsWith(' Helper') || contentsDir.includes('/Frameworks/')) return null
  return `${contentsDir}/Frameworks/${appName} Helper.app/Contents/MacOS/${appName} Helper`
}

export function readServiceHealth(value: unknown, expectedPid: number): ServiceHealth | null {
  if (!value || typeof value !== 'object') return null
  const health = value as Record<string, unknown>
  if (health.version !== 1 || health.pid !== expectedPid) return null
  if (health.buildId !== undefined && (typeof health.buildId !== 'string' || health.buildId.length > 100)) return null
  if (health.activeRuns !== undefined && (!Number.isSafeInteger(health.activeRuns) || Number(health.activeRuns) < 0)) return null
  if (health.activeOperations !== undefined && (!Number.isSafeInteger(health.activeOperations) || Number(health.activeOperations) < 0)) return null
  if (health.activeTerminals !== undefined && (!Number.isSafeInteger(health.activeTerminals) || Number(health.activeTerminals) < 0)) return null
  if (health.activeBlockers !== undefined && (!Array.isArray(health.activeBlockers) || health.activeBlockers.length > 32 || !health.activeBlockers.every(item => typeof item === 'string' && item.length > 0 && item.length <= 64))) return null
  if (health.closing !== undefined && typeof health.closing !== 'boolean') return null
  if (health.shutdownIfIdle !== undefined && typeof health.shutdownIfIdle !== 'boolean') return null
  return health as unknown as ServiceHealth
}
