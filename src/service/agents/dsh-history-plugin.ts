// Loaded as a temporary overlay by the user's selected DSH runtime. The native
// sessionQuery service owns decoding, validation and in-memory format migration.
// This plugin never creates, resumes, prompts or writes a Session.
export const DSH_HISTORY_PLUGIN = String.raw`
import { createInterface } from 'node:readline'
import { realpath } from 'node:fs/promises'
import { isAbsolute } from 'node:path'
export const name = 'kona-native-history'
export const inject = ['sessionQuery', 'sessionPersistence']
export function apply(ctx) {
  const lifetime = new AbortController()
  const input = createInterface({ input: process.stdin })
  let chain = Promise.resolve(), pending = 0
  const cwd = realpath(process.cwd())
  const ownError = message => Object.assign(new Error(message), { konaHistory: true })
  async function scoped(header, id) {
    if (!header || typeof header.id !== 'string' || (id !== undefined && header.id !== id) || header.origin === 'subagent' || typeof header.cwd !== 'string' || !isAbsolute(header.cwd)) return false
    try { return await realpath(header.cwd) === await cwd } catch { return false }
  }
  async function info(header, title) {
    if (!await scoped(header)) throw ownError('原生会话不存在或不属于所选目录。')
    return { id: header.id, cwd: header.cwd, title: typeof title?.title === 'string' ? title.title.slice(0, 200) : '未命名会话', createdAt: header.createdAt, updatedAt: title?.updatedAt ?? header.createdAt }
  }
  async function metadata(id) {
    const metadata = await ctx.sessionPersistence.stat(id, { signal: lifetime.signal })
    if (!metadata || !await scoped(metadata.header, id)) throw ownError('原生会话不存在或不属于所选目录。')
    if (metadata.sizeBytes > 32 * 1024 * 1024) throw ownError('此 DeepSeek Harness 原生记录超过 32 MB，请在原客户端查看。')
    return metadata
  }
  async function inspect(id) {
    await metadata(id)
    const snapshot = await ctx.sessionQuery.readSession(id)
    if (!await scoped(snapshot.session, id)) throw ownError('原生会话目录在读取期间发生变化。')
    if (snapshot.events.length > 20000) throw ownError('原生历史超过 20000 个事件，请在 DeepSeek Harness 中查看。')
    const title = snapshot.events.findLast(event => event.type === 'session/title')
    const summary = await info(snapshot.session, title ? { ...title.data, updatedAt: title.time } : undefined)
    summary.updatedAt = snapshot.events.at(-1)?.time ?? summary.updatedAt
    return { snapshot, summary }
  }
  function content(blocks) {
    if (!Array.isArray(blocks)) throw ownError('原生消息内容格式不兼容。')
    return blocks.map(block => {
      if (block.type === 'text' || block.type === 'reasoning') return { type: block.type, text: block.text }
      if (block.type === 'tool-call') return { type: block.type, id: block.id, name: block.name, arguments: block.arguments }
      return { type: String(block.type ?? 'unknown') }
    })
  }
  function visible(events) {
    return events.flatMap(event => {
      const base = { seq: event.seq, time: event.time, type: event.type }, data = event.data
      if (event.type === 'user/message' || event.type === 'assistant/message' || event.type === 'tool/result') {
        const message = event.type === 'user/message' ? data : data.message
        return [{ ...base, content: content(message.content), source: message.source?.kind, callId: message.toolCallId, isError: message.isError === true, interrupted: data.interrupted === true }]
      }
      if (event.type === 'turn/end' && data.reason?.kind !== 'completed') return [{ ...base, reason: data.reason?.kind, text: data.reason?.error?.message ?? data.reason?.failure?.message ?? '' }]
      return []
    })
  }
  async function handle(frame) {
    await ctx.get('loader')?.await()
    lifetime.signal.throwIfAborted()
    const params = frame.params ?? {}
    if (frame.method === 'list') {
      const offset = params.offset ?? 0, search = params.search ?? ''
      if (!Number.isSafeInteger(offset) || offset < 0 || offset > 1000000 || typeof search !== 'string' || search.length > 500) throw ownError('历史分页或搜索参数无效。')
      const records = await ctx.sessionQuery.listSessions(lifetime.signal)
      if (records.length > 10000) throw ownError('原生会话数量超过读取上限，请在 DeepSeek Harness 中查看。')
      const selected = []
      for (const record of records) if (record.persisted && await scoped(record.header)) selected.push(record)
      const candidates = search ? selected : selected.slice(offset, offset + 30)
      if (search && candidates.length > 1000) throw ownError('此项目会话较多，请在 DeepSeek Harness 中搜索。')
      for (const record of candidates) await metadata(record.header.id)
      const titles = await ctx.sessionQuery.readTitleSnapshots(candidates.map(record => record.header.id), lifetime.signal)
      const summaries = []
      for (let i = 0; i < candidates.length; i++) {
        const title = titles.find(value => value.sessionId === candidates[i].header.id)
        // A corrupt title must not be presented as an empty but readable chat.
        if (!title || title.status !== 'fulfilled') throw ownError('部分原生会话无法读取，请在 DeepSeek Harness 中检查记录。')
        if (!await scoped(title.value.session, candidates[i].header.id)) throw ownError('原生会话目录在读取期间发生变化。')
        summaries.push(await info(title.value.session, title.value.title))
      }
      const found = search ? summaries.filter(value => value.title.toLocaleLowerCase().includes(search.toLocaleLowerCase())) : summaries
      return { sessions: search ? found.slice(offset, offset + 30) : found, more: search ? offset + 30 < found.length : offset + 30 < selected.length }
    }
    if (frame.method !== 'info' && frame.method !== 'messages') throw ownError('此历史进程只支持只读查询。')
    if (typeof params.nativeId !== 'string' || !params.nativeId.length || params.nativeId.length > 1024) throw ownError('原生会话标识无效。')
    const { snapshot, summary } = await inspect(params.nativeId)
    return frame.method === 'info' ? { info: summary } : { info: summary, events: visible(snapshot.events) }
  }
  function send(frame) {
    const text = JSON.stringify(frame)
    if (Buffer.byteLength(text) > 12 * 1024 * 1024) throw ownError('原生历史超过显示上限，请在 DeepSeek Harness 中查看。')
    process.stdout.write(text + '\n')
  }
  input.on('line', line => {
    if (line.length > 16000 || pending >= 8) { lifetime.abort(); input.close(); return }
    pending++
    chain = chain.then(async () => {
      let id = ''
      try {
        lifetime.signal.throwIfAborted()
        const frame = JSON.parse(line); id = typeof frame.id === 'string' ? frame.id : ''
        if (!id || frame.jsonrpc !== '2.0') throw ownError('历史请求格式无效。')
        const result = await handle(frame)
        lifetime.signal.throwIfAborted(); send({ jsonrpc: '2.0', id, result })
      } catch (error) {
        if (!lifetime.signal.aborted) send({ jsonrpc: '2.0', id, error: { code: -32000, message: error?.konaHistory ? error.message : 'DeepSeek Harness 原生历史无法读取或格式不兼容。' } })
      } finally { pending-- }
    })
  })
  ctx.on('dispose', () => { lifetime.abort(); input.close() })
}
`
