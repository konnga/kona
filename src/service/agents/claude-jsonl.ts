import { t } from '../../shared/i18n'
import { constants } from 'node:fs'
import { lstat, open, readdir, realpath } from 'node:fs/promises'
import { homedir } from 'node:os'
import { isAbsolute, join, relative, sep } from 'node:path'
import type { ChatItem } from '../../shared/protocol'
import type { NativeImagePreview } from '../../shared/image-actions'
import type { ConversationAgent } from '../../shared/conversation-details'
import type { NativeCurrentWork, NativeSubagentTranscript, NativeThread, NativeTurnActivity } from '../../shared/native-history'
import type { SessionTokens, SessionUsageUpdate } from '../../shared/session-metrics'
import { conversationProgress } from '../../shared/conversation-progress'
import { claudeTokens, context, sumTokens } from '../session-usage'
import { claudeBlockImagePath, readClaudeBlockImage } from './claude-images'
import { record, textOf } from './json-process'
import {
  buildClaudeSubagentAgent,
  claudeToolPresentation,
  claudeTranscriptItems,
  parseTaskNotification,
  type ClaudeRawRecord,
  type ClaudeSubagentSummary,
} from './claude-presentation'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const JSONL_UUID_FILE_RE = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.jsonl$/i
const SUBAGENT_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/
const MAX_MAIN_BYTES = 32 * 1024 * 1024
const MAX_SUBAGENT_BYTES = 16 * 1024 * 1024
const MAX_META_BYTES = 64 * 1024
const META_CHUNK_BYTES = 64 * 1024
const META_HEAD_EXPAND_BYTES = 1024 * 1024
const MAX_SUBAGENTS = 100
const MAX_LIST_FILES = 500
const ACTIVE_WINDOW_MS = 120_000

export interface ClaudeSessionInfo {
  sessionId: string
  summary: string
  cwd: string
  lastModified: number
  createdAt?: number
  archived?: boolean
  fileSize: number
}

export interface ClaudeSessionLocation {
  projectsRoot: string
  filePath: string
  subagentsDir: string
  canonicalCwd: string
}

export interface ClaudeSessionRead {
  location: ClaudeSessionLocation
  watchPaths: string[]
  model: string | null
  mainRecords: ClaudeRawRecord[]
  subagents: ClaudeSubagentSummary[]
  threadSubagents: ConversationAgent[]
  items: ChatItem[]
  activity: NativeTurnActivity | null
  currentWork: NativeCurrentWork | null
}

export interface ClaudeSessionMetrics {
  usage: SessionUsageUpdate
  observedAt: number
}

function claudeConfigDir(env?: NodeJS.ProcessEnv): string {
  return env?.CLAUDE_CONFIG_DIR?.trim() || process.env.CLAUDE_CONFIG_DIR?.trim() || join(homedir(), '.claude')
}

function encodeProjectDir(path: string): string {
  return path.replace(/[^a-zA-Z0-9]/g, '-')
}

function insideRoot(root: string, candidate: string): boolean {
  const rel = relative(root, candidate)
  return !!rel && !rel.startsWith('..') && !rel.split(sep).includes('..') && !isAbsolute(rel)
}

async function readBoundedFile(path: string, root: string, maxBytes: number, tailOnOverflow = false): Promise<{ content: string; mtimeMs: number; size: number; truncated: boolean }> {
  const [canonical, meta] = await Promise.all([realpath(path), lstat(path)])
  if (!insideRoot(root, canonical) || !meta.isFile() || meta.isSymbolicLink()) {
    throw new Error(t('Claude 会话文件路径无效或不属于当前配置目录。'))
  }
  const file = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0))
  try {
    const info = await file.stat()
    if (!info.isFile() || info.ino !== meta.ino || info.dev !== meta.dev) {
      throw new Error(t('Claude 会话文件在读取期间被替换，请重试。'))
    }
    const truncated = info.size > maxBytes
    if (truncated && !tailOnOverflow) {
      throw new Error(t('此 Claude 原生记录超过 {0} MB，请先在 Claude Code 中查看。', { 0: Math.round(maxBytes / (1024 * 1024)) }))
    }
    const readLen = truncated ? maxBytes : info.size
    const startPos = truncated ? info.size - readLen : 0
    const buffer = Buffer.alloc(readLen)
    let offset = 0
    while (offset < readLen) {
      const read = await file.read(buffer, offset, readLen - offset, startPos + offset)
      if (!read.bytesRead) break
      offset += read.bytesRead
    }
    let slice = buffer.subarray(0, offset)
    if (truncated) {
      const nl = slice.indexOf(0x0a)
      slice = nl >= 0 ? slice.subarray(nl + 1) : Buffer.alloc(0)
    }
    return { content: slice.toString('utf8'), mtimeMs: info.mtimeMs, size: info.size, truncated }
  } finally {
    await file.close()
  }
}

export async function locateClaudeSessionFile(sessionId: string, cwd: string, env?: NodeJS.ProcessEnv): Promise<ClaudeSessionLocation | null> {
  if (!UUID_RE.test(sessionId)) return null
  const configDir = claudeConfigDir(env)
  let projectsRoot: string, canonicalCwd: string
  try {
    ;[projectsRoot, canonicalCwd] = await Promise.all([realpath(join(configDir, 'projects')), realpath(cwd)])
  } catch {
    return null
  }
  const candidates = [...new Set([encodeProjectDir(canonicalCwd), encodeProjectDir(cwd)])]
  for (const dirName of candidates) {
    const dirPath = join(projectsRoot, dirName)
    const filePath = join(dirPath, `${sessionId}.jsonl`)
    try {
      const [canonicalFile, meta] = await Promise.all([realpath(filePath), lstat(filePath)])
      if (!insideRoot(projectsRoot, canonicalFile) || !meta.isFile() || meta.isSymbolicLink()) continue
      return { projectsRoot, filePath, subagentsDir: join(dirPath, sessionId, 'subagents'), canonicalCwd }
    } catch {
      continue
    }
  }
  return null
}

function cleanSessionTitle(value: string): string {
  const stripped = value
    .replace(/<(?:local-command-caveat|system-reminder|task-notification|command-name|command-message|command-args|local-command-stdout)>[\s\S]*?<\/(?:local-command-caveat|system-reminder|task-notification|command-name|command-message|command-args|local-command-stdout)>/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return stripped.slice(0, 200)
}

function extractUserPromptText(entry: Record<string, unknown>): string {
  if (entry.type !== 'user' || entry.isMeta === true || entry.isCompactSummary === true || entry.isSidechain === true) return ''
  const message = record(entry.message)
  const content = message.content
  if (typeof content === 'string') return cleanSessionTitle(content)
  if (!Array.isArray(content)) return ''
  const parts: string[] = []
  let hasNonToolResult = false
  for (const raw of content) {
    const block = record(raw)
    if (block.type === 'tool_result') continue
    hasNonToolResult = true
    if (block.type === 'text' && typeof block.text === 'string') parts.push(block.text)
  }
  if (!hasNonToolResult) return ''
  return cleanSessionTitle(parts.join(' '))
}

function parseJsonObjects(raw: string): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = []
  for (const line of raw.split('\n')) {
    const trimmed = line.trim()
    if (!trimmed) continue
    try {
      const parsed = JSON.parse(trimmed)
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) out.push(parsed as Record<string, unknown>)
    } catch {
      // Ignore partial or malformed lines.
    }
  }
  return out
}

async function readHeadAndTail(
  filePath: string,
  root: string,
  headBytes = META_CHUNK_BYTES,
): Promise<{ head: string; tail: string; mtimeMs: number; birthtimeMs: number; size: number; truncatedHead: boolean } | null> {
  let canonical: string, meta
  try {
    ;[canonical, meta] = await Promise.all([realpath(filePath), lstat(filePath)])
  } catch {
    return null
  }
  if (!insideRoot(root, canonical) || !meta.isFile() || meta.isSymbolicLink() || meta.size === 0) return null
  const file = await open(filePath, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0))
  try {
    const info = await file.stat()
    if (!info.isFile() || info.ino !== meta.ino || info.dev !== meta.dev || info.size === 0) return null
    const readRange = async (start: number, length: number): Promise<Buffer> => {
      const buf = Buffer.alloc(length)
      let offset = 0
      while (offset < length) {
        const res = await file.read(buf, offset, length - offset, start + offset)
        if (!res.bytesRead) break
        offset += res.bytesRead
      }
      return buf.subarray(0, offset)
    }
    if (info.size <= headBytes + META_CHUNK_BYTES) {
      const full = (await readRange(0, info.size)).toString('utf8')
      return { head: full, tail: '', mtimeMs: info.mtimeMs, birthtimeMs: info.birthtimeMs, size: info.size, truncatedHead: false }
    }
    const headBuf = await readRange(0, headBytes)
    const lastNl = headBuf.lastIndexOf(0x0a)
    const head = (lastNl >= 0 ? headBuf.subarray(0, lastNl) : headBuf).toString('utf8')
    const tailStart = Math.max(0, info.size - META_CHUNK_BYTES)
    const tailBuf = await readRange(tailStart, info.size - tailStart)
    const firstNl = tailBuf.indexOf(0x0a)
    const tail = (firstNl >= 0 ? tailBuf.subarray(firstNl + 1) : tailBuf).toString('utf8')
    return { head, tail, mtimeMs: info.mtimeMs, birthtimeMs: info.birthtimeMs, size: info.size, truncatedHead: true }
  } finally {
    await file.close()
  }
}

async function inspectClaudeSessionFile(
  filePath: string,
  sessionId: string,
  projectsRoot: string,
  canonicalCwd: string,
  realpathCache: Map<string, string | null>,
): Promise<ClaudeSessionInfo | null> {
  const parseChunks = (chunks: { head: string; tail: string; mtimeMs: number; birthtimeMs: number; size: number }) => {
    const headEntries = parseJsonObjects(chunks.head)
    const tailEntries = chunks.tail ? parseJsonObjects(chunks.tail) : []
    const allEntries = tailEntries.length ? [...headEntries, ...tailEntries] : headEntries
    let recordCwd = ''
    let createdAt: number | undefined
    let customTitle = ''
    let aiTitle = ''
    let explicitSummary = ''
    let firstPrompt = ''
    let lastPrompt = ''
    let archived = false
    let hasNonSidechain = false
    let mismatchedSession = false

    for (const entry of allEntries) {
      if (typeof entry.sessionId === 'string' && entry.sessionId && entry.sessionId !== sessionId) {
        mismatchedSession = true
        break
      }
      if (entry.isSidechain !== true) hasNonSidechain = true
      if (typeof entry.cwd === 'string' && entry.cwd && !recordCwd) recordCwd = entry.cwd
      if (entry.type === 'relocated' && typeof entry.relocatedCwd === 'string' && entry.relocatedCwd) {
        recordCwd = entry.relocatedCwd
      }
      if (createdAt === undefined && typeof entry.timestamp === 'string') {
        const ms = Date.parse(entry.timestamp)
        if (Number.isFinite(ms) && ms > 0) createdAt = ms
      }
      if (entry.type === 'cost-state' && typeof entry.startTime === 'number' && Number.isFinite(entry.startTime) && entry.startTime > 0) {
        if (createdAt === undefined || entry.startTime < createdAt) createdAt = entry.startTime
      }
      if (typeof entry.archived === 'boolean') archived = entry.archived
      if (entry.type === 'custom-title' && typeof entry.customTitle === 'string' && entry.customTitle.trim()) {
        customTitle = entry.customTitle
      } else if (entry.type === 'ai-title' && typeof entry.aiTitle === 'string' && entry.aiTitle.trim()) {
        aiTitle = entry.aiTitle
      } else if (entry.type === 'summary' && typeof entry.summary === 'string' && entry.summary.trim()) {
        explicitSummary = entry.summary
      } else if (entry.type === 'last-prompt' && typeof entry.lastPrompt === 'string' && entry.lastPrompt.trim()) {
        lastPrompt = entry.lastPrompt
      } else if (!firstPrompt) {
        const prompt = extractUserPromptText(entry)
        if (prompt) firstPrompt = prompt
      }
    }
    return { allEntries, recordCwd, createdAt, customTitle, aiTitle, explicitSummary, firstPrompt, lastPrompt, archived, hasNonSidechain, mismatchedSession }
  }

  let chunks = await readHeadAndTail(filePath, projectsRoot)
  if (!chunks) return null
  let meta = parseChunks(chunks)
  if (meta.mismatchedSession) return null
  if (chunks.truncatedHead && (!meta.recordCwd || (!meta.customTitle && !meta.aiTitle && !meta.explicitSummary && !meta.firstPrompt))) {
    const expanded = await readHeadAndTail(filePath, projectsRoot, META_HEAD_EXPAND_BYTES)
    if (expanded) {
      chunks = expanded
      meta = parseChunks(chunks)
      if (meta.mismatchedSession) return null
    }
  }
  if (!meta.allEntries.length || !meta.hasNonSidechain || !meta.recordCwd) return null

  let resolvedRecordCwd = realpathCache.get(meta.recordCwd)
  if (resolvedRecordCwd === undefined) {
    try { resolvedRecordCwd = await realpath(meta.recordCwd) } catch { resolvedRecordCwd = null }
    realpathCache.set(meta.recordCwd, resolvedRecordCwd)
  }
  if (resolvedRecordCwd !== canonicalCwd) return null

  const summary = cleanSessionTitle(meta.customTitle || meta.aiTitle || meta.explicitSummary || meta.firstPrompt || meta.lastPrompt || '')
  return {
    sessionId,
    summary,
    cwd: meta.recordCwd,
    lastModified: chunks.mtimeMs,
    createdAt: meta.createdAt ?? (chunks.birthtimeMs || chunks.mtimeMs),
    ...(meta.archived ? { archived: true } : {}),
    fileSize: chunks.size,
  }
}

export async function readClaudeSessionInfo(sessionId: string, cwd: string, env?: NodeJS.ProcessEnv): Promise<ClaudeSessionInfo | null> {
  const location = await locateClaudeSessionFile(sessionId, cwd, env)
  if (!location) return null
  return inspectClaudeSessionFile(location.filePath, sessionId, location.projectsRoot, location.canonicalCwd, new Map())
}

export async function listClaudeSessions(
  cwd: string,
  env?: NodeJS.ProcessEnv,
  options: { offset?: number; limit?: number; search?: string } = {},
): Promise<{ sessions: ClaudeSessionInfo[]; more: boolean }> {
  const offset = options.offset ?? 0
  const limit = options.limit ?? 30
  const needle = options.search?.trim().toLowerCase() ?? ''
  const configDir = claudeConfigDir(env)
  let projectsRoot: string, canonicalCwd: string
  try {
    ;[projectsRoot, canonicalCwd] = await Promise.all([realpath(join(configDir, 'projects')), realpath(cwd)])
  } catch {
    return { sessions: [], more: false }
  }

  const candidateDirNames = [...new Set([encodeProjectDir(canonicalCwd), encodeProjectDir(cwd)])]
  const seenFiles = new Set<string>()
  const fileCandidates: { sessionId: string; filePath: string; mtimeMs: number }[] = []

  for (const dirName of candidateDirNames) {
    const dirPath = join(projectsRoot, dirName)
    let dirMeta
    try {
      dirMeta = await lstat(dirPath)
      if (!dirMeta.isDirectory() || dirMeta.isSymbolicLink()) continue
      if (!insideRoot(projectsRoot, await realpath(dirPath))) continue
    } catch {
      continue
    }
    let names: string[]
    try { names = await readdir(dirPath) } catch { continue }
    const matching = names
      .map(name => ({ name, match: JSONL_UUID_FILE_RE.exec(name) }))
      .filter((item): item is { name: string; match: RegExpExecArray } => !!item.match?.[1])

    const stats = await Promise.all(matching.map(async ({ name, match }) => {
      const sessionId = match[1]!
      const filePath = join(dirPath, name)
      try {
        const meta = await lstat(filePath)
        if (!meta.isFile() || meta.isSymbolicLink() || meta.size === 0) return null
        return { sessionId, filePath, mtimeMs: meta.mtimeMs }
      } catch {
        return null
      }
    }))
    for (const item of stats) {
      if (!item || seenFiles.has(item.sessionId)) continue
      seenFiles.add(item.sessionId)
      fileCandidates.push(item)
    }
  }

  fileCandidates.sort((a, b) => b.mtimeMs - a.mtimeMs || b.sessionId.localeCompare(a.sessionId))
  const bounded = fileCandidates.slice(0, MAX_LIST_FILES)
  const targetCount = offset + limit + 1
  const realpathCache = new Map<string, string | null>()
  const matched: ClaudeSessionInfo[] = []
  const batchSize = 16

  for (let i = 0; i < bounded.length && matched.length < targetCount; i += batchSize) {
    const batch = bounded.slice(i, i + batchSize)
    const infos = await Promise.all(batch.map(item =>
      inspectClaudeSessionFile(item.filePath, item.sessionId, projectsRoot, canonicalCwd, realpathCache).catch(() => null),
    ))
    for (const info of infos) {
      if (!info || info.archived) continue
      const title = (info.summary || t('未命名会话')).slice(0, 200)
      if (needle && !title.toLowerCase().includes(needle)) continue
      matched.push(info)
    }
  }

  return { sessions: matched.slice(offset, offset + limit), more: matched.length > offset + limit }
}

export function parseClaudeJsonl(raw: string): ClaudeRawRecord[] {
  const out: ClaudeRawRecord[] = []
  for (const line of raw.split('\n')) {
    const trimmed = line.trim()
    if (!trimmed) continue
    try {
      const parsed = JSON.parse(trimmed)
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed) && typeof parsed.type === 'string') {
        out.push(parsed as ClaudeRawRecord)
      }
    } catch {
      // Ignore a trailing half-written line when Claude Code is actively flushing.
    }
  }
  return out
}

function recordTimestamp(entry: ClaudeRawRecord): number | null {
  if (typeof entry.timestamp === 'string') {
    const ms = Date.parse(entry.timestamp)
    if (Number.isFinite(ms) && ms > 0) return ms
  }
  return null
}

function inferContextLimit(model: string | undefined, requestedModel: unknown): number | null {
  if ([requestedModel, model].some(id => typeof id === 'string' && /\[1m\]/i.test(id))) return 1_000_000
  if (model && /^claude-(?:3|sonnet|opus|haiku|fable)/i.test(model)) return 200_000
  return null
}

export function computeClaudeMetrics(records: readonly ClaudeRawRecord[], fallbackObservedAt: number): ClaudeSessionMetrics | null {
  const byMessage = new Map<string, SessionTokens>()
  let lastInput: number | null = null
  let lastModel: string | undefined
  let lastRequestedModel: unknown
  let lastObservedAt: number | null = null

  for (let index = 0; index < records.length; index++) {
    const entry = records[index]!
    if (entry.type !== 'assistant' || entry.isSidechain) continue
    const msg = entry.message
    if (!msg?.usage) continue
    const parsed = claudeTokens(msg.usage)
    if (!parsed) continue
    const key = typeof msg.id === 'string' && msg.id ? msg.id : (typeof entry.uuid === 'string' && entry.uuid ? entry.uuid : `idx-${index}`)
    byMessage.set(key, parsed)
    lastInput = parsed.input
    lastModel = msg.model
    lastRequestedModel = entry.requestedModel
    const ts = recordTimestamp(entry)
    if (ts !== null) lastObservedAt = ts
  }

  const totalTokens = sumTokens([...byMessage.values()])
  const ctx = lastInput !== null ? context(lastInput, inferContextLimit(lastModel, lastRequestedModel), 'last-input') : null
  if (!totalTokens && !ctx) return null

  return {
    usage: {
      ...(totalTokens ? { tokens: totalTokens, scope: 'session' as const } : {}),
      ...(ctx ? { context: ctx } : {}),
    },
    observedAt: lastObservedAt ?? fallbackObservedAt,
  }
}

export async function readClaudeSessionMetrics(sessionId: string, cwd: string, env?: NodeJS.ProcessEnv): Promise<ClaudeSessionMetrics | null> {
  const location = await locateClaudeSessionFile(sessionId, cwd, env)
  if (!location) return null
  const file = await readBoundedFile(location.filePath, location.projectsRoot, MAX_MAIN_BYTES, true)
  const records = parseClaudeJsonl(file.content)
  return computeClaudeMetrics(records, file.mtimeMs)
}

function summarizeSubagentRecords(
  agentId: string,
  meta: Record<string, unknown>,
  records: readonly ClaudeRawRecord[],
  mtimeMs: number,
  observedAt: number,
  hasTranscript: boolean,
): ClaudeSubagentSummary {
  let startedAt: number | undefined
  let lastTs: number | undefined
  let toolUses = 0
  let lastActivity: string | undefined
  let lastAssistantText: string | undefined
  let model = typeof meta.model === 'string' && meta.model ? meta.model : undefined
  let lastStopReason: string | null | undefined
  const openToolIds = new Set<string>()
  let lastTokens: number | undefined

  for (let index = 0; index < records.length; index++) {
    const entry = records[index]!
    const ts = recordTimestamp(entry)
    if (ts !== null) {
      if (startedAt === undefined) startedAt = ts
      lastTs = ts
    }
    if (entry.type === 'assistant') {
      const msg = entry.message
      if (typeof msg?.model === 'string' && msg.model && !model) model = msg.model
      if (msg?.stop_reason !== undefined) lastStopReason = msg.stop_reason
      if (msg?.usage) {
        const parsed = claudeTokens(msg.usage)
        if (parsed) lastTokens = parsed.total
      }
      const blocks = Array.isArray(msg?.content) ? msg.content : []
      for (const raw of blocks) {
        const block = record(raw)
        if (block.type === 'tool_use') {
          toolUses++
          const id = typeof block.id === 'string' ? block.id : ''
          if (id) openToolIds.add(id)
          const presented = claudeToolPresentation(String(block.name ?? ''), block.input, { phase: 'call' })
          if (presented.tool.summary || presented.title) lastActivity = presented.tool.summary || presented.title
        } else if (block.type === 'thinking' && typeof block.thinking === 'string' && block.thinking.trim()) {
          const line = block.thinking.trim().split('\n').at(-1)?.trim()
          if (line) lastActivity = line.slice(0, 140)
        } else if (block.type === 'text' && typeof block.text === 'string' && block.text.trim()) {
          lastAssistantText = block.text.trim()
        }
      }
    } else if (entry.type === 'user' && Array.isArray(entry.message?.content)) {
      for (const raw of entry.message.content) {
        const block = record(raw)
        if (block.type === 'tool_result' && typeof block.tool_use_id === 'string') {
          openToolIds.delete(block.tool_use_id)
        }
      }
    }
  }

  const totalTokens = lastTokens
  const updatedAt = Math.max(lastTs ?? 0, mtimeMs) || undefined
  const finished = meta.finished === true
  const recentlyUpdated = updatedAt !== undefined && observedAt - updatedAt < ACTIVE_WINDOW_MS

  let status: ClaudeSubagentSummary['status']
  if (finished) {
    status = 'completed'
  } else if (recentlyUpdated && (openToolIds.size > 0 || lastStopReason !== 'end_turn')) {
    status = 'running'
  } else if (lastStopReason === 'end_turn' && openToolIds.size === 0 && records.length > 0) {
    status = 'completed'
  } else if (recentlyUpdated) {
    status = 'running'
  } else {
    status = 'unconfirmed'
  }

  const completedAt = status === 'completed' ? (lastTs ?? mtimeMs) : undefined
  const durationMs = startedAt !== undefined && (completedAt ?? updatedAt) !== undefined
    ? Math.max(0, (completedAt ?? updatedAt)! - startedAt)
    : undefined

  return {
    agentId,
    ...(typeof meta.agentType === 'string' && meta.agentType ? { agentType: meta.agentType } : {}),
    ...(typeof meta.description === 'string' && meta.description ? { description: meta.description } : {}),
    ...(typeof meta.toolUseId === 'string' && meta.toolUseId ? { toolUseId: meta.toolUseId } : {}),
    ...(typeof meta.spawnDepth === 'number' ? { spawnDepth: meta.spawnDepth } : {}),
    ...(meta.requestShape === 'background' ? { background: true } : {}),
    ...(model ? { model } : {}),
    ...(finished ? { finished: true } : {}),
    status,
    toolUses,
    ...(totalTokens !== undefined ? { tokens: totalTokens } : {}),
    ...(durationMs !== undefined ? { durationMs } : {}),
    ...(startedAt !== undefined ? { startedAt } : {}),
    ...(completedAt !== undefined ? { completedAt } : {}),
    ...(updatedAt !== undefined ? { updatedAt } : {}),
    ...(lastActivity ? { lastActivity } : {}),
    ...(lastAssistantText ? { lastAssistantText } : {}),
    hasTranscript,
  }
}

async function readClaudeSubagentSummaries(subagentsDir: string, projectsRoot: string, observedAt: number): Promise<{ summaries: ClaudeSubagentSummary[]; dirExists: boolean }> {
  let dirMeta
  try {
    dirMeta = await lstat(subagentsDir)
    if (!dirMeta.isDirectory() || dirMeta.isSymbolicLink()) return { summaries: [], dirExists: false }
    if (!insideRoot(projectsRoot, await realpath(subagentsDir))) return { summaries: [], dirExists: false }
  } catch {
    return { summaries: [], dirExists: false }
  }

  let entries: string[]
  try {
    entries = await readdir(subagentsDir)
  } catch {
    return { summaries: [], dirExists: false }
  }

  const ids = new Set<string>()
  for (const name of entries) {
    const match = name.match(/^agent-([a-zA-Z0-9_-]{1,128})\.(?:meta\.json|jsonl)$/)
    if (match?.[1]) ids.add(match[1])
  }

  const summaries: ClaudeSubagentSummary[] = []
  for (const agentId of [...ids].slice(0, MAX_SUBAGENTS)) {
    let meta: Record<string, unknown> = {}
    let metaMtime = 0
    try {
      const rawMeta = await readBoundedFile(join(subagentsDir, `agent-${agentId}.meta.json`), projectsRoot, MAX_META_BYTES)
      meta = record(JSON.parse(rawMeta.content))
      metaMtime = rawMeta.mtimeMs
    } catch {
      // Meta file is optional.
    }

    let subRecords: ClaudeRawRecord[] = []
    let jsonlMtime = 0
    let hasTranscript = false
    try {
      const rawJsonl = await readBoundedFile(join(subagentsDir, `agent-${agentId}.jsonl`), projectsRoot, MAX_SUBAGENT_BYTES, true)
      subRecords = parseClaudeJsonl(rawJsonl.content)
      jsonlMtime = rawJsonl.mtimeMs
      hasTranscript = subRecords.length > 0
    } catch {
      // Transcript may not be flushed yet or exceeds cap.
    }

    summaries.push(summarizeSubagentRecords(agentId, meta, subRecords, Math.max(metaMtime, jsonlMtime), observedAt, hasTranscript))
  }
  return { summaries, dirExists: true }
}

export function claudeRolloutActivity(
  allRecords: readonly ClaudeRawRecord[],
  mainRecords: readonly ClaudeRawRecord[],
  subagents: readonly ClaudeSubagentSummary[],
  fileMtimeMs: number,
  observedAt: number,
): NativeTurnActivity | null {
  if (!mainRecords.length) return null

  const notifAgentIds = new Set<string>()
  const notifToolUseIds = new Set<string>()
  for (const entry of mainRecords) {
    if (entry.type === 'user' && typeof entry.message?.content === 'string' && entry.message.content.includes('<task-notification>')) {
      const parsed = parseTaskNotification(entry.message.content)
      if (parsed?.taskId) notifAgentIds.add(parsed.taskId)
      if (parsed?.toolUseId) notifToolUseIds.add(parsed.toolUseId)
    }
  }

  const runningSubagents = subagents.filter(sub =>
    sub.status === 'running'
    && !sub.finished
    && !notifAgentIds.has(sub.agentId)
    && (!sub.toolUseId || !notifToolUseIds.has(sub.toolUseId)),
  )

  // Locate the latest user/task-notification turn boundary.
  let turnStartIndex = -1
  let turnId = ''
  let turnStartedAt = 0
  for (let i = mainRecords.length - 1; i >= 0; i--) {
    const entry = mainRecords[i]!
    if (entry.type === 'user' && !entry.isMeta && !entry.isCompactSummary) {
      const content = entry.message?.content
      const isPureToolResult = Array.isArray(content) && content.every(block => record(block).type === 'tool_result')
      if (!isPureToolResult) {
        turnStartIndex = i
        turnId = `turn-${entry.uuid || `idx-${i}`}`
        turnStartedAt = recordTimestamp(entry) ?? fileMtimeMs
        break
      }
    }
  }
  if (turnStartIndex < 0) return null

  let completedExecutionMs = 0
  let completedTurns = 0
  for (const entry of mainRecords) {
    if (entry.type === 'system' && entry.subtype === 'turn_duration' && typeof entry.durationMs === 'number' && entry.durationMs >= 0) {
      completedExecutionMs += entry.durationMs
      completedTurns++
    }
  }

  const slice = mainRecords.slice(turnStartIndex)
  const lastTurnDuration = [...slice].reverse().find(entry => entry.type === 'system' && entry.subtype === 'turn_duration')
  const lastMain = slice.at(-1)!
  const lastMainTs = recordTimestamp(lastMain) ?? fileMtimeMs
  const latestSubTs = runningSubagents.reduce((max, sub) => Math.max(max, sub.updatedAt ?? 0), 0)
  const latestUpdatedAt = Math.max(lastMainTs, latestSubTs)

  // Check for active work after the latest turn_duration (or without any turn_duration).
  const afterDuration = lastTurnDuration ? slice.slice(slice.lastIndexOf(lastTurnDuration) + 1) : slice
  const openTools = new Set<string>()
  let sawAssistantWork = false
  let lastStopReason: string | null | undefined
  for (const entry of afterDuration) {
    if (entry.type === 'assistant') {
      sawAssistantWork = true
      lastStopReason = entry.message?.stop_reason
      const blocks = Array.isArray(entry.message?.content) ? entry.message.content : []
      for (const raw of blocks) {
        const block = record(raw)
        if (block.type === 'tool_use' && typeof block.id === 'string' && block.id) openTools.add(block.id)
      }
    } else if (entry.type === 'user' && Array.isArray(entry.message?.content)) {
      for (const raw of entry.message.content) {
        const block = record(raw)
        if (block.type === 'tool_result' && typeof block.tool_use_id === 'string') openTools.delete(block.tool_use_id)
      }
    }
  }

  // Check if an api-request or attachment was recorded after the turn started (signals live CLI turn mid-generation).
  let latestApiRequestTs = 0
  let latestAuxTs = 0
  for (const entry of allRecords) {
    if (entry.type !== 'api-request' && entry.type !== 'api-request-route' && entry.type !== 'attachment') continue
    const ts = recordTimestamp(entry)
    if (ts === null || ts < turnStartedAt) continue
    if (ts > latestAuxTs) latestAuxTs = ts
    if ((entry.type === 'api-request' || entry.type === 'api-request-route') && ts > latestApiRequestTs) {
      latestApiRequestTs = ts
    }
  }
  const hasRecentApiRequest = latestApiRequestTs >= turnStartedAt

  const mainInFlight = !lastTurnDuration && (
    openTools.size > 0
    || (sawAssistantWork && lastStopReason !== 'end_turn')
    || (!sawAssistantWork && hasRecentApiRequest)
    || latestApiRequestTs > lastMainTs
  )

  if (mainInFlight || runningSubagents.length > 0) {
    const effectiveUpdatedAt = Math.max(latestUpdatedAt, latestAuxTs)
    const fresh = observedAt - Math.max(effectiveUpdatedAt, fileMtimeMs) < ACTIVE_WINDOW_MS
    const lastTurnMs = typeof lastTurnDuration?.durationMs === 'number' && lastTurnDuration.durationMs >= 0 ? lastTurnDuration.durationMs : 0
    const priorExecutionMs = Math.max(0, completedExecutionMs - lastTurnMs)
    return {
      turnId,
      state: fresh ? 'running' : 'unconfirmed',
      startedAt: turnStartedAt,
      updatedAt: Math.max(effectiveUpdatedAt, turnStartedAt),
      observedAt,
      ...(priorExecutionMs > 0 ? { sessionExecutionMs: priorExecutionMs } : {}),
      ...(completedTurns > 0 ? { completedTurns } : {}),
    }
  }

  if (lastTurnDuration) {
    const endedAt = recordTimestamp(lastTurnDuration) ?? lastMainTs
    const durationMs = typeof lastTurnDuration.durationMs === 'number' && lastTurnDuration.durationMs >= 0 ? lastTurnDuration.durationMs : undefined
    const startedAt = durationMs !== undefined ? Math.max(0, endedAt - durationMs) : turnStartedAt
    return {
      turnId,
      state: 'completed',
      startedAt,
      endedAt,
      updatedAt: endedAt,
      observedAt,
      ...(completedExecutionMs > 0 ? { sessionExecutionMs: completedExecutionMs } : {}),
      ...(completedTurns > 0 ? { completedTurns } : {}),
    }
  }

  if (completedExecutionMs > 0) {
    return {
      turnId,
      state: 'completed',
      startedAt: turnStartedAt,
      endedAt: lastMainTs,
      updatedAt: lastMainTs,
      observedAt,
      sessionExecutionMs: completedExecutionMs,
      completedTurns,
    }
  }

  return null
}

export function claudeCurrentWork(
  items: readonly ChatItem[],
  activity: NativeTurnActivity | null,
  subagents: readonly ClaudeSubagentSummary[],
  observedAt: number,
  mainRecords: readonly ClaudeRawRecord[] = [],
): NativeCurrentWork | null {
  const notifAgentIds = new Set<string>()
  const notifToolUseIds = new Set<string>()
  for (const entry of mainRecords) {
    if (entry.type === 'user' && typeof entry.message?.content === 'string' && entry.message.content.includes('<task-notification>')) {
      const parsed = parseTaskNotification(entry.message.content)
      if (parsed?.taskId) notifAgentIds.add(parsed.taskId)
      if (parsed?.toolUseId) notifToolUseIds.add(parsed.toolUseId)
    }
  }
  const activeSubagents: ConversationAgent[] = subagents
    .filter(sub =>
      sub.status === 'running'
      && !sub.finished
      && !notifAgentIds.has(sub.agentId)
      && (!sub.toolUseId || !notifToolUseIds.has(sub.toolUseId)),
    )
    .map(sub => buildClaudeSubagentAgent({ summary: sub }))

  if (!activity || !['running', 'unconfirmed'].includes(activity.state)) {
    if (!activeSubagents.length) return null
  }

  const turnId = activity?.turnId ?? items.at(-1)?.turnId ?? ''
  const latestActivity = turnId ? conversationProgress(items, turnId) : undefined
  const turnItems = turnId ? items.filter(item => item.turnId === turnId) : []
  const latestOutput = [...turnItems].reverse().find(item => item.kind === 'assistant' && item.text.trim())

  // Sum deduplicated output tokens across assistant calls in the active turn.
  let outputTokens: number | undefined
  if (mainRecords.length && activity && ['running', 'unconfirmed'].includes(activity.state)) {
    const outByMsg = new Map<string, number>()
    for (let i = mainRecords.length - 1; i >= 0; i--) {
      const entry = mainRecords[i]!
      if (entry.type === 'system' && entry.subtype === 'turn_duration') break
      if (entry.type === 'assistant' && entry.message?.usage) {
        const parsed = claudeTokens(entry.message.usage)
        if (parsed) {
          const key = typeof entry.message.id === 'string' && entry.message.id ? entry.message.id : (entry.uuid || `idx-${i}`)
          if (!outByMsg.has(key)) outByMsg.set(key, parsed.output)
        }
      }
      if (entry.type === 'user' && !entry.isMeta && !entry.isCompactSummary) {
        const content = entry.message?.content
        const isPureToolResult = Array.isArray(content) && content.every(block => record(block).type === 'tool_result')
        if (!isPureToolResult) break
      }
    }
    const sum = [...outByMsg.values()].reduce((acc, value) => acc + value, 0)
    if (sum > 0) outputTokens = sum
  }

  if (!latestActivity && !latestOutput && !activeSubagents.length && !activity) return null
  return {
    turnId,
    observedAt,
    coverage: 'complete',
    questions: [],
    ...(latestOutput ? { latestOutput } : {}),
    ...(latestActivity ? { latestActivity } : {}),
    ...(outputTokens !== undefined ? { outputTokens } : {}),
    ...(activeSubagents.length ? { subagents: activeSubagents } : {}),
  }
}

function buildThreadSubagents(
  mainRecords: readonly ClaudeRawRecord[],
  subagents: readonly ClaudeSubagentSummary[],
): ConversationAgent[] {
  if (!subagents.length) return []
  const notifByTaskId = new Map<string, ReturnType<typeof parseTaskNotification>>()
  const notifByToolUseId = new Map<string, ReturnType<typeof parseTaskNotification>>()
  const inputByToolUseId = new Map<string, unknown>()
  const resultByToolUseId = new Map<string, { isError: boolean; toolUseResult: unknown }>()

  for (const entry of mainRecords) {
    const content = entry.message?.content
    if (entry.type === 'assistant' && Array.isArray(content)) {
      for (const raw of content) {
        const block = record(raw)
        if (block.type === 'tool_use' && (block.name === 'Agent' || block.name === 'Task') && typeof block.id === 'string' && block.id) {
          inputByToolUseId.set(block.id, block.input)
        }
      }
    } else if (entry.type === 'user' && Array.isArray(content)) {
      for (const raw of content) {
        const block = record(raw)
        if (block.type === 'tool_result' && typeof block.tool_use_id === 'string' && block.tool_use_id) {
          resultByToolUseId.set(block.tool_use_id, { isError: block.is_error === true, toolUseResult: entry.toolUseResult })
        }
      }
    } else if (entry.type === 'user' && typeof content === 'string' && content.includes('<task-notification>')) {
      const parsed = parseTaskNotification(content)
      if (parsed?.taskId) notifByTaskId.set(parsed.taskId, parsed)
      if (parsed?.toolUseId) notifByToolUseId.set(parsed.toolUseId, parsed)
    }
  }

  return subagents
    .map(summary => {
      const notif = notifByTaskId.get(summary.agentId) ?? (summary.toolUseId ? notifByToolUseId.get(summary.toolUseId) : undefined) ?? undefined
      const rawInput = summary.toolUseId ? inputByToolUseId.get(summary.toolUseId) : undefined
      const paired = summary.toolUseId ? resultByToolUseId.get(summary.toolUseId) : undefined
      const built = buildClaudeSubagentAgent({
        ...(summary.toolUseId ? { toolUseId: summary.toolUseId } : {}),
        ...(rawInput !== undefined ? { rawInput } : {}),
        ...(paired ? { isError: paired.isError, toolUseResult: paired.toolUseResult } : {}),
        ...(notif ? { notification: notif } : {}),
        summary,
      })
      // Keep thread-level switcher metadata compact; full prompt/transcript load on switch.
      const { prompt: _prompt, message: _message, ...compact } = built
      return compact
    })
    .sort((a, b) => {
      const aRunning = a.status === 'running' ? 1 : 0
      const bRunning = b.status === 'running' ? 1 : 0
      if (aRunning !== bRunning) return bRunning - aRunning
      return (b.startedAt ?? b.completedAt ?? 0) - (a.startedAt ?? a.completedAt ?? 0)
    })
}

export async function readClaudeSessionTranscript(
  thread: Pick<NativeThread, 'id' | 'cwd' | 'updatedAt'>,
  cwd: string,
  env?: NodeJS.ProcessEnv,
  options: { deferLargeOutput?: boolean } = { deferLargeOutput: true },
): Promise<ClaudeSessionRead | null> {
  const location = await locateClaudeSessionFile(thread.id, cwd, env)
  if (!location) return null
  const file = await readBoundedFile(location.filePath, location.projectsRoot, MAX_MAIN_BYTES, true)
  const allRecords = parseClaudeJsonl(file.content)

  const seenUuids = new Set<string>()
  const mainRecords: ClaudeRawRecord[] = []
  let latestModel: string | null = null

  for (const entry of allRecords) {
    if (typeof entry.sessionId === 'string' && entry.sessionId && entry.sessionId !== thread.id) {
      throw new Error(t('Claude 历史包含不匹配的会话标识。'))
    }
    if (entry.type === 'assistant' && !entry.isSidechain && typeof entry.message?.model === 'string' && entry.message.model) {
      latestModel = entry.message.model
    }
    if (entry.isSidechain) continue
    if (!['user', 'assistant', 'system'].includes(entry.type)) continue
    if (typeof entry.uuid === 'string' && entry.uuid) {
      if (seenUuids.has(entry.uuid)) continue
      seenUuids.add(entry.uuid)
    }
    mainRecords.push(entry)
  }

  const observedAt = Date.now()
  const { summaries: subagents, dirExists } = await readClaudeSubagentSummaries(location.subagentsDir, location.projectsRoot, observedAt)
  const threadSubagents = buildThreadSubagents(mainRecords, subagents)
  const items = claudeTranscriptItems(thread, mainRecords, subagents, { deferLargeOutput: options.deferLargeOutput !== false })
  const activity = claudeRolloutActivity(allRecords, mainRecords, subagents, file.mtimeMs, observedAt)
  const currentWork = claudeCurrentWork(items, activity, subagents, observedAt, mainRecords)
  const watchPaths = dirExists ? [location.filePath, location.subagentsDir] : [location.filePath]

  return { location, watchPaths, model: latestModel, mainRecords, subagents, threadSubagents, items, activity, currentWork }
}

export async function readClaudeNativeItem(
  thread: Pick<NativeThread, 'id' | 'cwd' | 'updatedAt'>,
  turnId: string,
  itemId: string,
  cwd: string,
  env?: NodeJS.ProcessEnv,
): Promise<ChatItem> {
  const data = await readClaudeSessionTranscript(thread, cwd, env, { deferLargeOutput: false })
  if (!data) throw new Error(t('原生条目已不存在，请刷新会话。'))
  const match = data.items.find(item => item.nativeItemId === itemId && (!turnId || item.turnId === turnId))
    ?? data.items.find(item => item.nativeItemId === itemId)
  if (!match) throw new Error(t('原生条目已不存在，请刷新会话。'))
  return match
}

async function resolveClaudeImageBlocks(
  sessionId: string,
  itemId: string,
  cwd: string,
  env?: NodeJS.ProcessEnv,
): Promise<unknown[]> {
  const location = await locateClaudeSessionFile(sessionId, cwd, env)
  if (!location) throw new Error(t('原生图片记录已不存在，请刷新会话。'))
  const file = await readBoundedFile(location.filePath, location.projectsRoot, MAX_MAIN_BYTES, true)
  const allRecords = parseClaudeJsonl(file.content)

  const seenUuids = new Set<string>()
  const mainRecords: ClaudeRawRecord[] = []
  for (const entry of allRecords) {
    if (typeof entry.sessionId === 'string' && entry.sessionId && entry.sessionId !== sessionId) {
      throw new Error(t('Claude 历史包含不匹配的会话标识。'))
    }
    if (entry.isSidechain) continue
    if (!['user', 'assistant', 'system'].includes(entry.type)) continue
    if (typeof entry.uuid === 'string' && entry.uuid) {
      if (seenUuids.has(entry.uuid)) continue
      seenUuids.add(entry.uuid)
    }
    mainRecords.push(entry)
  }

  const userUuid = itemId.endsWith(':0') ? itemId.slice(0, -2) : ''
  for (let i = 0; i < mainRecords.length; i++) {
    const entry = mainRecords[i]!
    if (entry.type !== 'user') continue
    const rawContent = entry.message?.content
    if (!Array.isArray(rawContent)) continue
    const uuid = typeof entry.uuid === 'string' && entry.uuid ? entry.uuid : `idx-${i}`
    if (userUuid && uuid === userUuid) {
      return rawContent.filter(raw => record(raw).type !== 'tool_result')
    }
    for (const raw of rawContent) {
      const block = record(raw)
      if (block.type === 'tool_result' && block.tool_use_id === itemId && Array.isArray(block.content)) {
        return block.content
      }
    }
  }
  throw new Error(t('原生图片记录已不存在，请刷新会话。'))
}

export async function readClaudeNativeImage(
  sessionId: string,
  _turnId: string,
  itemId: string,
  index: number,
  cwd: string,
  env?: NodeJS.ProcessEnv,
): Promise<NativeImagePreview> {
  const blocks = await resolveClaudeImageBlocks(sessionId, itemId, cwd, env)
  return readClaudeBlockImage(blocks, index)
}

export async function readClaudeNativeImagePath(
  sessionId: string,
  _turnId: string,
  itemId: string,
  index: number,
  revision: string,
  cwd: string,
  env?: NodeJS.ProcessEnv,
): Promise<string> {
  const blocks = await resolveClaudeImageBlocks(sessionId, itemId, cwd, env)
  return claudeBlockImagePath(blocks, index, revision)
}

export async function readClaudeSubagentTranscript(
  sessionId: string,
  subagentId: string,
  cwd: string,
  env?: NodeJS.ProcessEnv,
): Promise<NativeSubagentTranscript> {
  if (!SUBAGENT_ID_RE.test(subagentId)) throw new Error(t('子代理标识无效。'))
  const location = await locateClaudeSessionFile(sessionId, cwd, env)
  if (!location) throw new Error(t('未找到对应的 Claude 原生会话文件。'))

  const observedAt = Date.now()
  let meta: Record<string, unknown> = {}
  let metaMtime = 0
  try {
    const rawMeta = await readBoundedFile(join(location.subagentsDir, `agent-${subagentId}.meta.json`), location.projectsRoot, MAX_META_BYTES)
    meta = record(JSON.parse(rawMeta.content))
    metaMtime = rawMeta.mtimeMs
  } catch {
    // Optional metadata file.
  }

  const jsonlPath = join(location.subagentsDir, `agent-${subagentId}.jsonl`)
  const rawJsonl = await readBoundedFile(jsonlPath, location.projectsRoot, MAX_SUBAGENT_BYTES, true)
  const allRecords = parseClaudeJsonl(rawJsonl.content)
  const seenUuids = new Set<string>()
  const records: ClaudeRawRecord[] = []
  for (const entry of allRecords) {
    if (!['user', 'assistant', 'system'].includes(entry.type)) continue
    if (typeof entry.uuid === 'string' && entry.uuid) {
      if (seenUuids.has(entry.uuid)) continue
      seenUuids.add(entry.uuid)
    }
    records.push(entry)
  }

  const summary = summarizeSubagentRecords(subagentId, meta, records, Math.max(metaMtime, rawJsonl.mtimeMs), observedAt, records.length > 0)
  const agent = buildClaudeSubagentAgent({ summary })
  const items = claudeTranscriptItems({ id: `${sessionId}:subagent:${subagentId}`, updatedAt: summary.updatedAt ?? observedAt }, records, [], { deferLargeOutput: false })
  return { agent, items }
}
