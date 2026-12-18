import { t } from '../../shared/i18n'
import { createInterface } from 'node:readline'
import { pathToFileURL } from 'node:url'
import { open, realpath, stat } from 'node:fs/promises'
import { constants } from 'node:fs'
import { join, relative, isAbsolute } from 'node:path'
import { z } from 'zod'

const entry = process.env.KONA_PI_HISTORY_SDK
if (!entry) throw new Error('Pi SDK path is required')
const sdk = await import(/* @vite-ignore */ pathToFileURL(entry).href)
if (typeof sdk.SessionManager?.list !== 'function' || typeof sdk.SessionManager?.inMemory !== 'function' || typeof sdk.parseSessionEntries !== 'function' || typeof sdk.getAgentDir !== 'function') throw new Error(t('Pi SDK 历史接口不兼容。'))
const cwd = await realpath(process.cwd())
const sessionDir = join(sdk.getAgentDir(), 'sessions', `--${cwd.replace(/^[/\\]/, '').replace(/[/\\:]/g, '-')}--`)
const schema = z.discriminatedUnion('method', [
  z.object({ id: z.string(), method: z.literal('list'), params: z.object({ offset: z.number().int().nonnegative().max(1000000), search: z.string().max(200).optional() }) }),
  z.object({ id: z.string(), method: z.enum(['info', 'messages']), params: z.object({ nativeId: z.string().min(1).max(4096) }) }),
])
const send = (id: string, result: unknown) => {
  const line = JSON.stringify({ id, result })
  if (Buffer.byteLength(line) > 12 * 1024 * 1024) throw new Error(t('Pi 历史超过当前展示上限，请在 Pi 中查看。'))
  process.stdout.write(line + '\n')
}
async function sessions(): Promise<any[]> {
  try { if (!(await stat(sessionDir)).isDirectory()) return [] }
  catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []; throw error }
  const list = await sdk.SessionManager.list(cwd, sessionDir, undefined, AbortSignal.timeout(25000))
  const result = []
  for (const session of list) {
    if (!session.cwd) continue
    let directory: string, path: string
    try { directory = await realpath(session.cwd); path = await realpath(session.path) } catch { continue }
    const local = relative(await realpath(sessionDir), path)
    if (directory !== cwd || local.startsWith('..') || isAbsolute(local)) continue
    result.push({ id: path, sessionId: session.id, cwd, title: (session.name || session.firstMessage || t('未命名会话')).slice(0, 200), createdAt: new Date(session.created).getTime(), updatedAt: new Date(session.modified).getTime() })
  }
  return result.sort((a, b) => b.updatedAt - a.updatedAt || a.id.localeCompare(b.id))
}
for await (const line of createInterface({ input: process.stdin })) {
  let id = ''
  try {
    if (line.length > 16000) throw new Error(t('请求过大。'))
    const raw = JSON.parse(line); id = typeof raw?.id === 'string' ? raw.id : ''
    const input = schema.parse(raw), list = await sessions()
    if (input.method === 'list') {
      const matches = input.params.search ? list.filter(session => session.title.toLowerCase().includes(input.params.search!.toLowerCase())) : list
      const start = input.params.offset
      send(id, { sessions: matches.slice(start, start + 30), more: start + 30 < matches.length }); continue
    }
    const target = await realpath(input.params.nativeId).catch(() => '')
    const info = list.find(session => session.id === target)
    if (!info) throw new Error(t('Pi 会话不存在或不属于所选项目。'))
    if (input.method === 'info') { send(id, { info }); continue }
    const file = await open(info.id, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0))
    let text: string
    try {
      const size = await file.stat()
      if (!size.isFile() || size.size > 32 * 1024 * 1024) throw new Error(t('Pi 原生记录超过 32 MB 或不是普通文件。'))
      text = await file.readFile('utf8')
    } finally { await file.close() }
    const entries = sdk.parseSessionEntries(text)
    if (entries.length > 20000) throw new Error(t('Pi 原生记录条目过多，请在 Pi 中查看。'))
    const header = entries[0]
    if (header?.type !== 'session' || header.id !== info.sessionId || !header.cwd || await realpath(header.cwd) !== cwd || (header.version ?? 1) > sdk.CURRENT_SESSION_VERSION) throw new Error(t('Pi 原生记录标识、目录或版本不兼容。'))
    // Migration and tree navigation happen on objects in memory. SessionManager.open
    // would migrate old files on disk and is deliberately not used here.
    const memory = sdk.SessionManager.inMemory(cwd, undefined, entries)
    const indices = new Map(entries.map((entry: any, index: number) => [entry, index]))
    const seen = new Set<string>()
    for (const row of entries.slice(1)) {
      if (typeof row.id !== 'string' || seen.has(row.id) || (row.parentId != null && !seen.has(row.parentId))) throw new Error(t('Pi 会话树引用不完整或存在循环，无法读取。'))
      seen.add(row.id)
    }
    const branch = memory.getBranch().map((row: any) => ({ ...row, sourceIndex: indices.get(row) }))
    send(id, { info, entries: branch })
  } catch (error) {
    process.stdout.write(JSON.stringify({ id, error: { message: error instanceof z.ZodError ? t('Pi 历史请求参数无效。') : error instanceof Error ? error.message : t('Pi 历史读取失败。') } }) + '\n')
  }
}
