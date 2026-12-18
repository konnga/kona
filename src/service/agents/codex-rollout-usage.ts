import { t } from '../../shared/i18n'
import { constants } from 'node:fs'
import { lstat, open, realpath } from 'node:fs/promises'
import { homedir } from 'node:os'
import { isAbsolute, join, relative, sep } from 'node:path'
import type { SessionUsageUpdate } from '../../shared/session-metrics'
import { codexUsage } from '../session-usage'
import { record } from './json-process'

export interface CodexRolloutUsage { usage: SessionUsageUpdate; observedAt: number }
const HEADER_LIMIT = 1024 * 1024, TAIL_LIMIT = 8 * 1024 * 1024, CHUNK = 256 * 1024

/** Numeric telemetry only. Quota-only token_count events do not erase the previous totals. */
export function parseCodexTokenCount(line: string): Omit<CodexRolloutUsage, 'observedAt'> & { observedAt: number | null } | null {
  if (!line.includes('token_count')) return null
  const event = record(JSON.parse(line)), payload = record(event.payload)
  if (event.type !== 'event_msg' || payload.type !== 'token_count' || !payload.info) return null
  const info = record(payload.info), total = record(info.total_token_usage), last = record(info.last_token_usage)
  if (!info.total_token_usage) return null
  const usage = codexUsage({ total: { inputTokens: total.input_tokens, outputTokens: total.output_tokens, totalTokens: total.total_tokens, cachedInputTokens: total.cached_input_tokens, cacheWriteInputTokens: total.cache_write_input_tokens }, last: { totalTokens: last.total_tokens }, modelContextWindow: info.model_context_window })
  if (!usage.tokens) throw new Error(t('Codex 原生 token 统计格式不兼容。'))
  const time = typeof event.timestamp === 'string' ? Date.parse(event.timestamp) : NaN
  return { usage, observedAt: Number.isFinite(time) && time > 0 ? time : null }
}

/** The path comes from the selected account's thread/read or thread/resume, never from the renderer or newest-file guessing. */
export async function readCodexRolloutUsage(path: unknown, nativeId: string, cwd: string, env?: NodeJS.ProcessEnv): Promise<CodexRolloutUsage | null> {
  if (typeof path !== 'string' || !isAbsolute(path) || !path.endsWith('.jsonl')) throw new Error(t('Codex 未提供可读取的会话统计路径。'))
  const home = env?.CODEX_HOME?.trim() || process.env.CODEX_HOME?.trim() || join(homedir(), '.codex')
  const [root, canonical, directory, meta] = await Promise.all([realpath(home), realpath(path), realpath(cwd), lstat(path)])
  const rel = relative(root, canonical), parts = rel.split(sep)
  if (!['sessions', 'archived_sessions'].includes(parts[0] ?? '') || parts.includes('..') || isAbsolute(rel) || !meta.isFile() || meta.isSymbolicLink()) throw new Error(t('Codex 会话统计路径不属于当前账号。'))
  const file = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0))
  try {
    const before = await file.stat()
    if (!before.isFile() || before.ino !== meta.ino || before.dev !== meta.dev) throw new Error(t('Codex 会话文件已替换，请重试。'))
    const readAt = async (offset: number, length: number) => {
      const buffer = Buffer.alloc(length); let read = 0
      while (read < length) { const result = await file.read(buffer, read, length - read, offset + read); if (!result.bytesRead) break; read += result.bytesRead }
      return buffer.subarray(0, read)
    }
    const headerBytes = await readAt(0, Math.min(before.size, HEADER_LIMIT)), end = headerBytes.indexOf(10)
    if (end < 0) throw new Error(t('Codex 会话元数据缺失或过大。'))
    const header = record(JSON.parse(headerBytes.subarray(0, end).toString('utf8'))), info = record(header.payload)
    if (header.type !== 'session_meta' || info.id !== nativeId || typeof info.cwd !== 'string' || !isAbsolute(info.cwd) || await realpath(info.cwd) !== directory) throw new Error(t('Codex 会话统计与当前会话或目录不匹配。'))
    let offset = before.size, scanned = 0, suffix = Buffer.alloc(0), first = true, found: ReturnType<typeof parseCodexTokenCount> = null
    while (offset > 0 && scanned < TAIL_LIMIT && !found) {
      const length = Math.min(CHUNK, offset, TAIL_LIMIT - scanned); offset -= length; scanned += length
      let bytes = Buffer.concat([await readAt(offset, length), suffix])
      if (first) { const complete = bytes.lastIndexOf(10); if (complete < 0) continue; bytes = bytes.subarray(0, complete + 1); first = false }
      const start = offset ? bytes.indexOf(10) : -1
      if (offset && start < 0) { suffix = bytes; continue }
      const content = bytes.subarray(start + 1).toString('utf8'), lines = content.split('\n')
      suffix = offset ? bytes.subarray(0, start + 1) : Buffer.alloc(0)
      for (let i = lines.length - 1; i >= 0; i--) { const line = lines[i]!; if (!line.trim()) continue; const value = parseCodexTokenCount(line); if (value) { found = value; break } }
    }
    const after = await file.stat(), current = await lstat(path)
    if (after.size !== before.size || after.mtimeMs !== before.mtimeMs || after.ctimeMs !== before.ctimeMs || after.ino !== before.ino || current.ino !== before.ino || current.dev !== before.dev || current.isSymbolicLink() || await realpath(path) !== canonical) throw new Error(t('Codex 会话文件在读取期间发生变化，请重试。'))
    if (!found && offset > 0) throw new Error(t('最近 8 MB 原生记录中未找到 token 统计。'))
    return found ? { usage: found.usage, observedAt: found.observedAt ?? before.mtimeMs } : null
  } finally { await file.close() }
}
