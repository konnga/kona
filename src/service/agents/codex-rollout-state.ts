import { t } from '../../shared/i18n'
import { constants } from 'node:fs'
import { lstat, open, realpath } from 'node:fs/promises'
import { homedir } from 'node:os'
import { isAbsolute, join, relative, sep } from 'node:path'
import type { NativeTurnActivity } from '../../shared/native-history'
import { record } from './json-process'

const HEADER_LIMIT = 1024 * 1024, TAIL_LIMIT = 4 * 1024 * 1024

/** Parse lifecycle metadata only; never infer execution from a user message or decrypt reasoning. */
export function codexRolloutActivity(lines: string[], expectedTurnId: string | undefined, observedAt: number): NativeTurnActivity | null {
  if (!expectedTurnId) {
    // List views do not load turns. Choose the last explicit start, never a late item from an older turn.
    let latestStart: string | undefined, latestEnd: string | undefined
    for (const line of lines) {
      if (!line.includes('event_msg')) continue
      try {
        const event = record(JSON.parse(line)), value = record(event.payload)
        if (event.type !== 'event_msg' || typeof value.turn_id !== 'string' || !value.turn_id || !Number.isFinite(Date.parse(event.timestamp))) continue
        if (value.type === 'task_started') latestStart = value.turn_id
        else if (['task_complete', 'turn_aborted'].includes(value.type)) latestEnd = value.turn_id
      } catch { /* Ignore partial or unknown records. */ }
    }
    expectedTurnId = latestStart ?? latestEnd
    if (!expectedTurnId) return null
  }
  let activity: NativeTurnActivity | null = null
  let startedAt: number | undefined
  for (const line of lines) {
    if (!line.includes('event_msg')) continue
    let event: Record<string, any>
    try { event = record(JSON.parse(line)) } catch { continue }
    if (event.type !== 'event_msg') continue
    const value = record(event.payload)
    if (value.turn_id !== expectedTurnId) continue
    const timestamp = typeof event.timestamp === 'string' ? Date.parse(event.timestamp) : NaN
    if (!Number.isFinite(timestamp)) continue
    if (value.type === 'task_started') {
      // The explicit record timestamp is milliseconds, unlike app-server turn.startedAt (seconds).
      startedAt = timestamp
      activity = { turnId: expectedTurnId, state: 'running', startedAt: timestamp, updatedAt: timestamp, observedAt }
    } else if (['task_complete', 'turn_aborted'].includes(value.type)) {
      const start: number | undefined = typeof value.started_at === 'number' ? value.started_at * 1000 : startedAt
      activity = { turnId: expectedTurnId, state: value.type === 'task_complete' ? 'completed' : 'cancelled',
        startedAt: start ?? timestamp, endedAt: timestamp, updatedAt: timestamp, observedAt }
    } else if (activity) activity.updatedAt = Math.max(activity.updatedAt, timestamp)
  }
  if (activity?.state === 'running' && observedAt - activity.updatedAt > 120000) activity.state = 'unconfirmed'
  return activity
}

/** The path is returned by the bound account's thread/read, never supplied by the renderer. */
export async function readCodexRolloutActivity(path: unknown, nativeId: string, cwd: string, turnId: string | undefined, env?: NodeJS.ProcessEnv, freshOnly = false): Promise<NativeTurnActivity | null> {
  if (typeof path !== 'string' || !isAbsolute(path) || !path.endsWith('.jsonl')) return null
  const home = env?.CODEX_HOME?.trim() || process.env.CODEX_HOME?.trim() || join(homedir(), '.codex')
  const [root, canonical, directory, meta] = await Promise.all([realpath(home), realpath(path), realpath(cwd), lstat(path)])
  const rel = relative(root, canonical), parts = rel.split(sep)
  if (!['sessions', 'archived_sessions'].includes(parts[0] ?? '') || parts.includes('..') || isAbsolute(rel) || !meta.isFile() || meta.isSymbolicLink()) throw new Error(t('Codex 状态来源不属于当前账号。'))
  const file = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0))
  try {
    const before = await file.stat()
    if (!before.isFile() || before.ino !== meta.ino || before.dev !== meta.dev) throw new Error(t('Codex 状态文件已替换。'))
    if (freshOnly && Date.now() - before.mtimeMs > 120000) return null
    const readAt = async (offset: number, length: number) => {
      const bytes = Buffer.alloc(length)
      let count = 0
      while (count < length) {
        const value = await file.read(bytes, count, length - count, offset + count)
        if (!value.bytesRead) break
        count += value.bytesRead
      }
      return bytes.subarray(0, count)
    }
    const header = await readAt(0, Math.min(before.size, HEADER_LIMIT)), end = header.indexOf(10)
    if (end < 0) return null
    const metadata = record(JSON.parse(header.subarray(0, end).toString('utf8'))), info = record(metadata.payload)
    if (metadata.type !== 'session_meta' || info.id !== nativeId || typeof info.cwd !== 'string' || await realpath(info.cwd) !== directory) throw new Error(t('Codex 状态与会话身份不一致。'))
    const offset = Math.max(0, before.size - TAIL_LIMIT), bytes = await readAt(offset, before.size - offset)
    const first = offset ? bytes.indexOf(10) + 1 : 0, last = bytes.lastIndexOf(10)
    if (last < first) return null
    const after = await file.stat(), current = await lstat(path)
    // Appending new records is expected; replacement, truncation or an in-place rewrite is not.
    if (after.size < before.size || after.ino !== before.ino || after.dev !== before.dev || current.ino !== before.ino || current.dev !== before.dev
      || current.isSymbolicLink() || after.size === before.size && (after.mtimeMs !== before.mtimeMs || after.ctimeMs !== before.ctimeMs)
      || await realpath(path) !== canonical) throw new Error(t('Codex 状态在读取期间变化，请重试。'))
    return codexRolloutActivity(bytes.subarray(first, last).toString('utf8').split('\n'), turnId, Date.now())
  } finally { await file.close() }
}
