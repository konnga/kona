declare const __KONA_RUNTIME_BUILD__: string | undefined

export const RUNTIME_BUILD = typeof __KONA_RUNTIME_BUILD__ === 'string' ? __KONA_RUNTIME_BUILD__ : 'source-development'
export interface ServiceHealth {
  version: 1
  pid: number
  buildId?: string
  activeRuns?: number
  activeOperations?: number
  shutdownIfIdle?: boolean
}
export interface RuntimeStatus {
  state: 'disconnected' | 'connected' | 'update-pending' | 'updating' | 'legacy'
  detail: string
  canRestart: boolean
}

export function readServiceHealth(value: unknown, expectedPid: number): ServiceHealth | null {
  if (!value || typeof value !== 'object') return null
  const health = value as Record<string, unknown>
  if (health.version !== 1 || health.pid !== expectedPid) return null
  if (health.buildId !== undefined && (typeof health.buildId !== 'string' || health.buildId.length > 100)) return null
  if (health.activeRuns !== undefined && (!Number.isSafeInteger(health.activeRuns) || Number(health.activeRuns) < 0)) return null
  if (health.activeOperations !== undefined && (!Number.isSafeInteger(health.activeOperations) || Number(health.activeOperations) < 0)) return null
  if (health.shutdownIfIdle !== undefined && typeof health.shutdownIfIdle !== 'boolean') return null
  return health as unknown as ServiceHealth
}
