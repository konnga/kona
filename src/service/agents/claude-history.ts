import { t } from '../../shared/i18n'
import { z } from 'zod'
import { historyPage, listOffset, type NativeHistoryReader } from './native-history'
import type { ChatItem } from '../../shared/protocol'
import type { NativeHistoryPage, NativeSubagentTranscript, NativeThread, NativeThreadPage } from '../../shared/native-history'
import {
  listClaudeSessions,
  readClaudeNativeImage,
  readClaudeNativeImagePath,
  readClaudeNativeItem,
  readClaudeSessionInfo,
  readClaudeSessionMetrics,
  readClaudeSessionTranscript,
  readClaudeSubagentTranscript,
  type ClaudeSessionInfo,
  type ClaudeSessionMetrics,
} from './claude-jsonl'

export { claudeHistoryItems } from './claude-presentation'

const MAX_READ_ITEMS = 20000

function toThread(info: ClaudeSessionInfo): NativeThread {
  if (!info.cwd) throw new Error(t('Claude 未记录会话目录，无法安全关联。'))
  return {
    id: info.sessionId,
    agentId: 'claude',
    title: (info.summary || t('未命名会话')).slice(0, 200),
    cwd: info.cwd,
    createdAt: info.createdAt ?? info.lastModified,
    updatedAt: info.lastModified,
    active: false,
    linkedSessionId: null,
  }
}

export class ClaudeHistory implements NativeHistoryReader {
  constructor(private cwd: string, private env?: NodeJS.ProcessEnv) {}
  async list(cursor?: string, search?: string): Promise<NativeThreadPage> {
    const offset = listOffset(cursor)
    const result = await listClaudeSessions(this.cwd, this.env, { offset, limit: 30, ...(search !== undefined ? { search } : {}) })
    return {
      threads: result.sessions.map(toThread),
      nextCursor: result.more ? String(offset + 30) : null,
    }
  }
  async thread(id: string): Promise<NativeThread> {
    const info = await readClaudeSessionInfo(id, this.cwd, this.env)
    if (!info) throw new Error(t('原生会话不存在或不属于所选目录。'))
    return toThread(info)
  }
  async read(id: string, cursor?: string, onRollout?: (paths: string[]) => void): Promise<NativeHistoryPage> {
    const thread = await this.thread(id)
    const direct = await readClaudeSessionTranscript(thread, this.cwd, this.env, { deferLargeOutput: true })
    if (!direct) throw new Error(t('原生会话不存在或不属于所选目录。'))
    if (direct.items.length > MAX_READ_ITEMS) {
      throw new Error(t('此原生会话超过当前读取上限，请在 Claude Code 中查看。'))
    }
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
  async close(): Promise<void> {}
  error(error: unknown): Error {
    if (error instanceof z.ZodError) return new Error(t('Claude 原生历史格式不兼容。'))
    return error instanceof Error ? error : new Error(t('读取 Claude 历史失败。'))
  }
}
