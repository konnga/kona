import { t } from '../../shared/i18n'
import { fileURLToPath } from 'node:url'
import { realpath } from 'node:fs/promises'
import { z } from 'zod'
import { JsonProcess } from './json-process'
import { historyPage, listOffset, type NativeHistoryReader } from './native-history'
import type { ChatItem } from '../../shared/protocol'
import type { NativeHistoryPage, NativeSubagentTranscript, NativeThread, NativeThreadPage } from '../../shared/native-history'
import { claudeHistoryItems } from './claude-presentation'
import {
  readClaudeNativeImage,
  readClaudeNativeImagePath,
  readClaudeNativeItem,
  readClaudeSessionMetrics,
  readClaudeSessionTranscript,
  readClaudeSubagentTranscript,
  type ClaudeSessionMetrics,
} from './claude-jsonl'

export { claudeHistoryItems } from './claude-presentation'

const infoSchema = z.object({ sessionId: z.uuid(), summary: z.string(), cwd: z.string().optional(), lastModified: z.number().finite(), createdAt: z.number().finite().optional(), archived: z.boolean().optional() })
function toThread(info: z.infer<typeof infoSchema>): NativeThread {
  if (!info.cwd) throw new Error(t('Claude 未记录会话目录，无法安全关联。'))
  return { id: info.sessionId, agentId: 'claude', title: (info.summary || t('未命名会话')).slice(0, 200), cwd: info.cwd, createdAt: info.createdAt ?? info.lastModified, updatedAt: info.lastModified, active: false, linkedSessionId: null }
}

export class ClaudeHistory implements NativeHistoryReader {
  readonly process: JsonProcess
  private fault: Error | undefined
  constructor(private cwd: string, private env?: NodeJS.ProcessEnv) {
    const source = import.meta.url.endsWith('.ts')
    const worker = fileURLToPath(new URL(source ? './claude-history-worker.ts' : './claude-history-worker.js', import.meta.url))
    this.process = new JsonProcess(process.execPath, ['--max-old-space-size=256', ...(source ? ['--import', import.meta.resolve('tsx')] : []), worker], cwd, { ...env, ...(process.versions.electron ? { ELECTRON_RUN_AS_NODE: '1' } : {}) })
    this.process.on('fault', error => { this.fault = error; this.process.kill() })
  }
  async list(cursor?: string, search?: string): Promise<NativeThreadPage> {
    const offset = listOffset(cursor)
    const raw = await this.process.request('list', { offset })
    const result = z.object({ sessions: z.array(infoSchema).max(30), more: z.boolean() }).parse(raw)
    const threads: NativeThread[] = []
    for (const info of result.sessions) {
      if (!info.cwd || info.archived || !await this.matches(info.cwd)) continue
      const thread = toThread(info)
      if (!search || thread.title.toLowerCase().includes(search.trim().toLowerCase())) threads.push(thread)
    }
    return { threads, nextCursor: result.more ? String(offset + 30) : null }
  }
  private async matches(path: string): Promise<boolean> { try { return await realpath(path) === await realpath(this.cwd) } catch { return false } }
  async thread(id: string): Promise<NativeThread> {
    const info = infoSchema.parse((await this.process.request('info', { sessionId: id })).info)
    if (info.sessionId !== id || !info.cwd || !await this.matches(info.cwd)) throw new Error(t('原生会话不属于所选目录。'))
    return toThread(info)
  }
  async read(id: string, cursor?: string, onRollout?: (paths: string[]) => void): Promise<NativeHistoryPage> {
    const thread = await this.thread(id)
    const direct = await readClaudeSessionTranscript(thread, this.cwd, this.env, { deferLargeOutput: true })
    if (direct) {
      if (!cursor && onRollout && direct.watchPaths.length) onRollout(direct.watchPaths)
      const enriched: NativeThread = {
        ...thread,
        active: direct.activity?.state === 'running',
        ...(direct.model ? { model: direct.model } : {}),
        ...(direct.activity ? { activity: direct.activity } : {}),
        ...(direct.threadSubagents.length ? { subagents: direct.threadSubagents } : {}),
      }
      const page = historyPage(enriched, direct.items, cursor)
      return {
        ...page,
        ...(!cursor ? { activity: direct.activity, currentWork: direct.currentWork } : {}),
      }
    }

    // Fallback to SDK worker if JSONL file cannot be resolved directly.
    const raw = await this.process.request('messages', { sessionId: id })
    const info = infoSchema.parse(raw.info)
    if (info.sessionId !== id || !info.cwd || !await this.matches(info.cwd)) throw new Error(t('原生会话不属于所选目录。'))
    const messages = z.array(z.object({ type: z.enum(['user', 'assistant', 'system']), uuid: z.string(), session_id: z.string(), message: z.unknown().optional(), timestamp: z.string().optional() })).max(20000).parse(raw.messages)
    if (messages.some(message => message.session_id !== id)) throw new Error(t('Claude 历史包含不匹配的会话标识。'))
    return historyPage(toThread(info), messages.flatMap(message => claudeHistoryItems(thread, message)), cursor)
  }
  async item(id: string, turnId: string, itemId: string): Promise<ChatItem> {
    const thread = await this.thread(id)
    return readClaudeNativeItem(thread, turnId, itemId, this.cwd, this.env)
  }
  async image(id: string, turnId: string, itemId: string, index: number) {
    await this.thread(id)
    return readClaudeNativeImage(id, turnId, itemId, index, this.cwd, this.env)
  }
  async imagePath(id: string, turnId: string, itemId: string, index: number, revision: string) {
    await this.thread(id)
    return readClaudeNativeImagePath(id, turnId, itemId, index, revision, this.cwd, this.env)
  }
  async subagent(id: string, subagentId: string): Promise<NativeSubagentTranscript> {
    await this.thread(id)
    return readClaudeSubagentTranscript(id, subagentId, this.cwd, this.env)
  }
  async metrics(id: string): Promise<ClaudeSessionMetrics | null> {
    await this.thread(id)
    return readClaudeSessionMetrics(id, this.cwd, this.env)
  }
  async close(): Promise<void> { this.process.kill(); await this.process.closed }
  error(error: unknown): Error {
    if (this.fault) return this.fault
    if (error instanceof z.ZodError) return new Error(t('Claude 原生历史格式不兼容。'))
    return error instanceof Error ? error : new Error(t('读取 Claude 历史失败。'))
  }
}
