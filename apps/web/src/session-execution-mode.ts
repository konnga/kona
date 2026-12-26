import { reactive } from 'vue'
import type { ExecutionMode } from '@kona/shared/protocol'

const STORAGE_KEY = 'kona.sessionExecutionModes'
const VALID_MODES: ReadonlySet<string> = new Set<ExecutionMode>(['default', 'plan', 'auto', 'full-access'])
const MAX_ENTRIES = 200

function isExecutionMode(value: unknown): value is ExecutionMode {
  return typeof value === 'string' && VALID_MODES.has(value)
}

function loadStoredModes(): Record<string, ExecutionMode> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const out: Record<string, ExecutionMode> = {}
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (key && isExecutionMode(value)) out[key] = value
    }
    return out
  } catch {
    return {}
  }
}

const storedModes = reactive<Record<string, ExecutionMode>>(loadStoredModes())

function persistModes(): void {
  try {
    const entries = Object.entries(storedModes).slice(-MAX_ENTRIES)
    if (entries.length) localStorage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(entries)))
    else localStorage.removeItem(STORAGE_KEY)
  } catch {}
}

export function getSessionExecutionMode(sessionId: string, persisted?: ExecutionMode): ExecutionMode {
  const key = sessionId || 'new'
  const local = storedModes[key]
  if (local && isExecutionMode(local)) return local
  return persisted && isExecutionMode(persisted) ? persisted : 'default'
}

export function setSessionExecutionMode(sessionId: string, mode: ExecutionMode): void {
  const key = sessionId || 'new'
  if (key === 'new' && mode === 'default') delete storedModes[key]
  else storedModes[key] = mode
  persistModes()
}

export function clearSessionExecutionMode(sessionId: string): void {
  if (!(sessionId in storedModes)) return
  delete storedModes[sessionId]
  persistModes()
}
