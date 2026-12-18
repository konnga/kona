import { t } from '../../shared/i18n'
// This entry is a short-lived Node worker, never a renderer dependency.
// Import only vendor-owned transcript readers, never query()/startup().
import { listSessions, getSessionInfo, getSessionMessages } from '@anthropic-ai/claude-agent-sdk'
import { createInterface } from 'node:readline'
import { realpath } from 'node:fs/promises'
import { z } from 'zod'

const command = z.discriminatedUnion('method', [
  z.object({ id: z.string(), method: z.literal('list'), params: z.object({ offset: z.number().int().nonnegative().max(1000000) }) }),
  z.object({ id: z.string(), method: z.enum(['info', 'messages']), params: z.object({ sessionId: z.uuid() }) }),
])
const cwd = await realpath(process.cwd())
const send = (frame: unknown) => process.stdout.write(JSON.stringify(frame) + '\n')
for await (const line of createInterface({ input: process.stdin })) {
  let id = ''
  try {
    if (line.length > 16000) throw new Error(t('请求过大'))
    const raw = JSON.parse(line); id = typeof raw?.id === 'string' ? raw.id : ''
    const input = command.parse(raw)
    if (input.method === 'list') {
      const sessions = await listSessions({ dir: cwd, limit: 30, offset: input.params.offset, includeWorktrees: false, includeProgrammatic: true })
      send({ id, result: { sessions, more: sessions.length === 30 } }); continue
    }
    const info = await getSessionInfo(input.params.sessionId, { dir: cwd })
    if (!info?.cwd || await realpath(info.cwd) !== cwd || info.sessionId !== input.params.sessionId) throw new Error(t('原生会话不存在或不属于所选目录。'))
    if (input.method === 'info') { send({ id, result: { info } }); continue }
    if (info.fileSize !== undefined && info.fileSize > 32 * 1024 * 1024) throw new Error(t('此 Claude 原生记录超过 32 MB，请先在 Claude Code 中查看。'))
    const messages = await getSessionMessages(input.params.sessionId, { dir: cwd, includeSystemMessages: true })
    if (messages.length > 20000) throw new Error(t('此原生会话超过当前读取上限，请在 Claude Code 中查看。'))
    const frame = JSON.stringify({ id, result: { info, messages } })
    if (Buffer.byteLength(frame) > 12 * 1024 * 1024) throw new Error(t('原生历史内容超过当前展示上限，请在 Claude Code 中查看。'))
    process.stdout.write(frame + '\n')
  } catch (error) { send({ id, error: { message: error instanceof z.ZodError ? t('历史请求参数无效。') : error instanceof Error ? error.message : t('读取原生历史失败。') } }) }
}
