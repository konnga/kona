import { t } from '../../shared/i18n'
import { constants } from 'node:fs'
import { open, readdir, realpath } from 'node:fs/promises'
import { isAbsolute, join, relative } from 'node:path'
import type { ChatItem } from '../../shared/protocol'
import type { WorkbuddyAgent } from '../../shared/workbuddy-account'
import type { NativeThread, NativeHistoryPage, NativeThreadPage } from '../../shared/native-history'
import type { SessionTokens, SessionUsageUpdate } from '../../shared/session-metrics'
import { context, count, sumTokens, tokens } from '../session-usage'
import { historyPage, listOffset, type NativeHistoryReader } from './native-history'
import { record, type Frame } from './json-process'
import { readWorkbuddySnapshotModelMeta, workbuddyHome } from './workbuddy'

const nativeId = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
const LIST_HEAD_BYTES = 128 * 1024
const LIST_TAIL_BYTES = 64 * 1024
function parseLines(raw: string, dropFirst: boolean, dropLast: boolean): Frame[] {
  const lines = raw.split('\n')
  if (dropFirst && lines.length > 1) lines.shift()
  if (dropLast && lines.length > 1) lines.pop()
  const rows: Frame[] = []
  for (const line of lines) {
    if (!line.trim()) continue
    try { rows.push(record(JSON.parse(line))) } catch { /* Ignore partial boundary or in-flight line while listing. */ }
  }
  return rows
}
function inside(root: string, path: string): boolean { const value = relative(root, path); return value !== '..' && !value.startsWith('../') && !isAbsolute(value) }
function blocks(raw: unknown, type: string): string { return Array.isArray(raw) ? raw.filter(value => record(value).type === type).map(value => typeof record(value).text === 'string' ? record(value).text : '').join('') : typeof raw === 'string' ? raw : '' }
export function workbuddyItems(id: string, rows: Frame[], fallback: number): ChatItem[] {
  return rows.flatMap((row, index): ChatItem[] => {
    const time = typeof row.timestamp === 'number' ? row.timestamp : Date.parse(String(row.timestamp ?? ''))
    const item: ChatItem = { id: `native:${id}:${index}`, sessionId: id, runId: '', kind: 'notice', title: '', text: '', state: 'done', createdAt: Number.isFinite(time) ? time : fallback }
    if (row.type === 'message' && ['user', 'assistant'].includes(row.role)) {
      item.kind = row.role; item.text = blocks(row.content, row.role === 'user' ? 'input_text' : 'output_text')
      if (row.role === 'user' && record(row.providerData).isMeta === true) { item.kind = 'notice'; item.presentation = 'context'; item.title = t('原生上下文') }
      if (row.role === 'user' && item.presentation !== 'context') {
        const queries = [...item.text.matchAll(/<user_query>([\s\S]*?)<\/user_query>/g)]
        if (queries.length) item.text = queries.map(match => match[1]!.trim()).join('\n\n')
      }
      if (!item.text) item.text = t('[原生非文本消息，请在 WorkBuddy 中查看]')
    } else if (row.type === 'reasoning') { item.kind = 'thinking'; item.title = t('思考过程'); item.text = blocks(row.rawContent ?? row.content, 'reasoning_text') || blocks(row.content, 'text') }
    else if (row.type === 'function_call') { item.kind = 'tool'; item.title = String(row.name ?? t('工具调用')); item.text = typeof row.arguments === 'string' ? row.arguments : JSON.stringify(row.arguments ?? {}); item.state = 'pending'; item.tool = { phase: 'call', ...(typeof row.callId === 'string' && row.callId ? { id: row.callId } : typeof row.call_id === 'string' && row.call_id ? { id: row.call_id } : {}) } }
    else if (row.type === 'function_call_result') { item.kind = 'tool'; item.title = t('工具结果'); item.text = typeof row.output === 'string' ? row.output : typeof record(row.output).text === 'string' ? record(row.output).text : JSON.stringify(row.output ?? {}); if (record(record(row.providerData).toolResult).error || ['error', 'failed'].includes(row.status)) item.state = 'error'; item.tool = { phase: 'result', ...(typeof row.callId === 'string' && row.callId ? { id: row.callId } : typeof row.call_id === 'string' && row.call_id ? { id: row.call_id } : {}) } }
    else return []
    return [item]
  })
}

export interface WorkbuddySessionMetrics {
  usage: SessionUsageUpdate
  observedAt: number
}

function workbuddyRowTokens(providerData: Frame): { tokens: SessionTokens; inputTokens: number } | null {
  const u = record(providerData.usage)
  const raw = record(providerData.rawUsage)
  const input = count(u.inputTokens) ?? count(raw.prompt_tokens)
  const output = count(u.outputTokens) ?? count(raw.completion_tokens)
  if (input === null || output === null) return null
  let cacheRead: number | null = null
  if (Array.isArray(u.inputTokensDetails)) {
    const cached = u.inputTokensDetails.reduce((acc, entry) => acc + (count(record(entry).cached_tokens) ?? 0), 0)
    if (cached > 0) cacheRead = cached
  }
  if (cacheRead === null) {
    cacheRead = count(record(raw.prompt_tokens_details).cached_tokens)
      ?? count(raw.prompt_cache_hit_tokens)
      ?? count(raw.cache_read_input_tokens)
  }
  const cacheWrite = count(raw.cache_creation_input_tokens) ?? count(raw.prompt_cache_write_tokens)
  const parsed = tokens(input, output, cacheRead ?? undefined, cacheWrite ?? undefined, false)
  return parsed ? { tokens: parsed, inputTokens: input } : null
}

export function workbuddySessionUsage(
  rows: readonly Frame[],
  fallbackTime: number,
  options: { modelLimit?: number | null; snapshotMeta?: ReturnType<typeof readWorkbuddySnapshotModelMeta> } = {},
): WorkbuddySessionMetrics | null {
  const perMessage = new Map<string, SessionTokens>()
  let lastInputTokens: number | null = null
  let lastContextTokens: number | null = null
  let lastModelId = ''
  let latestTimestamp = 0

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!
    const ts = typeof row.timestamp === 'number' && Number.isFinite(row.timestamp)
      ? row.timestamp
      : Date.parse(String(row.timestamp ?? ''))
    if (Number.isFinite(ts) && ts > latestTimestamp) latestTimestamp = ts

    if (row.type === 'context-usage') {
      const ctx = count(row.contextTokens)
      if (ctx !== null) lastContextTokens = ctx
      continue
    }

    const pd = record(row.providerData)
    if (!pd.usage && !pd.rawUsage) continue
    const parsed = workbuddyRowTokens(pd)
    if (!parsed) continue
    const dedupKey = typeof pd.messageId === 'string' && pd.messageId
      ? `msg:${pd.messageId}`
      : typeof pd.conversationRequestId === 'string' && pd.conversationRequestId && typeof pd.stepSeq === 'number'
        ? `req:${pd.conversationRequestId}:${pd.stepSeq}`
        : `row:${i}`
    perMessage.set(dedupKey, parsed.tokens)
    lastInputTokens = parsed.inputTokens
    const reqModel = typeof pd.requestModelId === 'string' && pd.requestModelId.trim()
      ? pd.requestModelId.trim()
      : typeof pd.model === 'string' && pd.model.trim()
        ? pd.model.trim()
        : ''
    if (reqModel) lastModelId = reqModel
  }

  const total = sumTokens([...perMessage.values()])
  const used = lastContextTokens ?? lastInputTokens
  let limit = options.modelLimit ?? null
  if ((!limit || limit <= 0) && lastModelId && options.snapshotMeta) {
    const meta = options.snapshotMeta.get(lastModelId)
    limit = meta?.defaultContextLength ?? meta?.maxInputTokens ?? null
  }
  const ctx = used !== null ? context(used, limit, lastContextTokens !== null ? 'agent' : 'last-input') : null
  if (!total && !ctx) return null
  return {
    usage: {
      ...(total ? { tokens: total, scope: 'session' as const } : {}),
      ...(ctx ? { context: ctx } : {}),
    },
    observedAt: latestTimestamp || fallbackTime,
  }
}

/** Cold read only: no vendor process, login database, migration, or session mutation. */
export class WorkbuddyHistory implements NativeHistoryReader {
  private closed = false
  constructor(private id: WorkbuddyAgent, private cwd: string, private home = workbuddyHome(id)) {}
  private async files(id?: string): Promise<{ path: string; id: string }[]> {
    if (this.closed) throw new Error(t('历史读取已关闭。'))
    if (id && !nativeId.test(id)) throw new Error(t('WorkBuddy 原生会话标识无效。'))
    let root: string
    try { root = await realpath(join(this.home, 'projects')) } catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []; throw error }
    const dirs = await readdir(root, { withFileTypes: true }), files: { path: string; id: string }[] = []
    if (dirs.length > 2000) throw new Error(t('WorkBuddy 会话目录超过当前检索上限。'))
    for (const dir of dirs) {
      if (this.closed) throw new Error(t('历史读取已关闭。'))
      if (!dir.isDirectory() || dir.isSymbolicLink()) continue
      const folder = await realpath(join(root, dir.name)); if (!inside(root, folder)) continue
      for (const entry of await readdir(folder, { withFileTypes: true })) {
        const key = entry.name.slice(0, -6)
        if (entry.isFile() && !entry.isSymbolicLink() && entry.name.endsWith('.jsonl') && nativeId.test(key) && (!id || id === key)) files.push({ path: join(folder, entry.name), id: key })
        if (files.length > 5000) throw new Error(t('WorkBuddy 原生会话超过当前检索上限。'))
      }
    }
    return files
  }
  private async load(file: { path: string; id: string }): Promise<{ thread: NativeThread; rows: Frame[]; bytes: number } | null> {
    if (this.closed) throw new Error(t('历史读取已关闭。'))
    const handle = await open(file.path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0))
    let text: string, modified: number
    try { const meta = await handle.stat(); if (!meta.isFile() || meta.size > 32 * 1024 * 1024) throw new Error(t('WorkBuddy 原生记录超过 32 MB 或不是普通文件。')); modified = meta.mtimeMs; text = await handle.readFile('utf8') }
    finally { await handle.close() }
    const rows: Frame[] = []
    for (const line of text.split('\n').filter(Boolean)) { try { rows.push(record(JSON.parse(line))) } catch { throw new Error(t('WorkBuddy 原生记录仍在写入或格式不兼容，请稍后刷新。')) } }
    if (rows.length > 20000) throw new Error(t('WorkBuddy 原生记录条目过多。'))
    const recordedCwd = rows.find(row => typeof row.cwd === 'string')?.cwd
    if (!recordedCwd || await realpath(recordedCwd).catch(() => '') !== await realpath(this.cwd)) return null
    if (rows.some(row => typeof row.sessionId === 'string' && row.sessionId !== file.id)) throw new Error(t('WorkBuddy 原生会话标识不一致。'))
    const custom = rows.filter(row => row.type === 'custom-title').at(-1)?.customTitle
    const ai = rows.filter(row => ['ai-title', 'topic'].includes(row.type)).at(-1)
    const first = workbuddyItems(file.id, rows.slice(0, 100), modified).find(item => item.kind === 'user')
    const title = typeof custom === 'string' && custom || ai?.aiTitle || ai?.topic || first?.text || t('未命名会话')
    return { thread: { id: file.id, agentId: this.id, cwd: this.cwd, title: String(title).slice(0, 200), createdAt: first?.createdAt ?? modified, updatedAt: modified, active: false, linkedSessionId: null }, rows, bytes: Buffer.byteLength(text) }
  }
  private async inspect(file: { path: string; id: string }, targetCwd: string, cwdCache: Map<string, string>): Promise<{ thread: NativeThread | null; bytes: number }> {
    if (this.closed) throw new Error(t('历史读取已关闭。'))
    let handle
    try { handle = await open(file.path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0)) }
    catch { return { thread: null, bytes: 0 } }
    let bytes = 0
    try {
      const meta = await handle.stat()
      if (!meta.isFile() || meta.size === 0) return { thread: null, bytes: 0 }
      const headLen = Math.min(meta.size, LIST_HEAD_BYTES)
      const headBuf = Buffer.allocUnsafe(headLen)
      const headRead = await handle.read(headBuf, 0, headLen, 0)
      bytes += headRead.bytesRead
      const truncatedHead = meta.size > headRead.bytesRead
      const headRows = parseLines(headBuf.subarray(0, headRead.bytesRead).toString('utf8'), false, truncatedHead)
      const recordedCwd = headRows.find(row => typeof row.cwd === 'string')?.cwd
      if (!recordedCwd) return { thread: null, bytes }
      let resolved = cwdCache.get(recordedCwd)
      if (resolved === undefined) {
        resolved = await realpath(recordedCwd).catch(() => '')
        cwdCache.set(recordedCwd, resolved)
      }
      if (resolved !== targetCwd) return { thread: null, bytes }
      let tailRows: Frame[] = []
      if (truncatedHead) {
        const tailLen = Math.min(meta.size - headRead.bytesRead, LIST_TAIL_BYTES)
        if (tailLen > 0) {
          const tailBuf = Buffer.allocUnsafe(tailLen)
          const tailRead = await handle.read(tailBuf, 0, tailLen, meta.size - tailLen)
          bytes += tailRead.bytesRead
          tailRows = parseLines(tailBuf.subarray(0, tailRead.bytesRead).toString('utf8'), true, false)
        }
      }
      const allMeta = tailRows.length ? [...headRows, ...tailRows] : headRows
      if (allMeta.some(row => typeof row.sessionId === 'string' && row.sessionId !== file.id)) return { thread: null, bytes }
      const custom = allMeta.filter(row => row.type === 'custom-title').at(-1)?.customTitle
      const ai = allMeta.filter(row => ['ai-title', 'topic'].includes(row.type)).at(-1)
      const first = workbuddyItems(file.id, headRows.slice(0, 100), meta.mtimeMs).find(item => item.kind === 'user')
      const title = typeof custom === 'string' && custom || ai?.aiTitle || ai?.topic || first?.text || t('未命名会话')
      return {
        thread: { id: file.id, agentId: this.id, cwd: this.cwd, title: String(title).slice(0, 200), createdAt: first?.createdAt ?? meta.mtimeMs, updatedAt: meta.mtimeMs, active: false, linkedSessionId: null },
        bytes,
      }
    } finally { await handle.close() }
  }
  async list(cursor?: string, search?: string): Promise<NativeThreadPage> {
    const targetCwd = await realpath(this.cwd).catch(() => this.cwd)
    const cwdCache = new Map<string, string>()
    const threads: NativeThread[] = []; let readBytes = 0
    for (const file of await this.files()) {
      const { thread, bytes } = await this.inspect(file, targetCwd, cwdCache)
      readBytes += bytes
      if (readBytes > 64 * 1024 * 1024) throw new Error(t('WorkBuddy 历史读取量超过当前上限，请在原客户端整理。'))
      if (!thread) continue
      if (!search || thread.title.toLowerCase().includes(search.toLowerCase())) threads.push(thread)
    }
    threads.sort((a, b) => b.updatedAt - a.updatedAt || a.id.localeCompare(b.id))
    const offset = listOffset(cursor)
    return { threads: threads.slice(offset, offset + 30), nextCursor: offset + 30 < threads.length ? String(offset + 30) : null }
  }
  private async selected(id: string) {
    const found = []
    for (const file of await this.files(id)) { const value = await this.load(file); if (value) found.push(value) }
    if (found.length !== 1) throw new Error(t('WorkBuddy 原生会话不存在、重复或不属于此项目。'))
    return found[0]!
  }
  async thread(id: string): Promise<NativeThread> { return (await this.selected(id)).thread }
  async metrics(id: string, modelLimit?: number | null): Promise<WorkbuddySessionMetrics | null> {
    const value = await this.selected(id)
    const snapshotMeta = readWorkbuddySnapshotModelMeta(this.home)
    return workbuddySessionUsage(value.rows, value.thread.updatedAt, { ...(modelLimit ? { modelLimit } : {}), snapshotMeta })
  }
  async read(id: string, cursor?: string): Promise<NativeHistoryPage> { const value = await this.selected(id), items = workbuddyItems(id, value.rows, value.thread.updatedAt); if (Buffer.byteLength(JSON.stringify(items)) > 8 * 1024 * 1024) throw new Error(t('WorkBuddy 历史正文超过当前展示上限。')); return historyPage(value.thread, items, cursor) }
  async close(): Promise<void> { this.closed = true }
  error(value: unknown): Error { return value instanceof Error ? value : new Error(t('读取 WorkBuddy 历史失败。')) }
}
