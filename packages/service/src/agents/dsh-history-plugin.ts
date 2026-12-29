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
    if (!header || typeof header.id !== 'string' || (id !== undefined && header.id !== id) || header.origin === 'subagent' || header.origin === 'side' || typeof header.cwd !== 'string' || !isAbsolute(header.cwd)) return false
    try { return await realpath(header.cwd) === await cwd } catch { return false }
  }
  function hasConversation(events) {
    return Array.isArray(events) && events.some(event => event.type === 'turn/start' || event.type === 'user/message' || event.type === 'assistant/message')
  }
  function fallbackTitle(events) {
    if (!Array.isArray(events)) return ''
    for (const event of events) {
      if (event.type !== 'user/message') continue
      const kind = event.data?.source?.kind
      if (kind !== 'user' && kind !== 'user-rpc') continue
      if (!Array.isArray(event.data?.content)) continue
      const text = event.data.content
        .filter(block => block && block.type === 'text' && typeof block.text === 'string')
        .map(block => block.text)
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim()
      if (text) return text.slice(0, 200)
    }
    return ''
  }
  async function info(header, title, fallback) {
    if (!await scoped(header)) throw ownError('原生会话不存在或不属于所选目录。')
    const primary = typeof title?.title === 'string' ? title.title.trim() : ''
    const secondary = typeof fallback === 'string' ? fallback.trim() : ''
    return { id: header.id, cwd: header.cwd, title: (primary || secondary || '未命名会话').slice(0, 200), createdAt: header.createdAt, updatedAt: title?.updatedAt ?? header.createdAt }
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
    const summary = await info(snapshot.session, title ? { ...title.data, updatedAt: title.time } : undefined, fallbackTitle(snapshot.events))
    summary.updatedAt = snapshot.events.at(-1)?.time ?? summary.updatedAt
    return { snapshot, summary }
  }
  async function summarizeRecord(record, title) {
    // A corrupt title must not be presented as an empty but readable chat.
    if (!title || title.status !== 'fulfilled') throw ownError('部分原生会话无法读取，请在 DeepSeek Harness 中检查记录。')
    if (!await scoped(title.value.session, record.header.id)) throw ownError('原生会话目录在读取期间发生变化。')
    const hasTitle = typeof title.value.title?.title === 'string' && title.value.title.title.trim().length > 0
    if (hasTitle) return await info(title.value.session, title.value.title)
    // Align with DSH desktop's blank filter: skip persisted sessions that never started a turn or recorded messages.
    const snapshot = await ctx.sessionQuery.readSession(record.header.id)
    if (!await scoped(snapshot.session, record.header.id)) throw ownError('原生会话目录在读取期间发生变化。')
    if (!hasConversation(snapshot.events)) return null
    const summary = await info(snapshot.session, title.value.title, fallbackTitle(snapshot.events))
    summary.updatedAt = snapshot.events.at(-1)?.time ?? summary.updatedAt
    return summary
  }
  function content(blocks) {
    if (!Array.isArray(blocks)) throw ownError('原生消息内容格式不兼容。')
    return blocks.map(block => {
      if (block.type === 'text' || block.type === 'reasoning') return { type: block.type, text: block.text }
      if (block.type === 'tool-call') return { type: block.type, id: block.id, name: block.name, arguments: block.arguments }
      return { type: String(block.type ?? 'unknown') }
    })
  }
  function usageFacts(value) {
    if (!value || typeof value !== 'object') return null
    const number = n => Number.isSafeInteger(n) && n >= 0 ? n : null
    const input = number(value.inputTokens), output = number(value.outputTokens)
    if (input === null || output === null) return null
    const read = value.cacheReadTokens === undefined ? 0 : number(value.cacheReadTokens)
    const write = value.cacheWriteTokens === undefined ? 0 : number(value.cacheWriteTokens)
    if (read === null || write === null) return null
    const total = input + output + read + write
    if (!Number.isSafeInteger(total) || value.totalTokens !== undefined && value.totalTokens !== total) return null
    return { input: input + read + write, output, total, cacheRead: read, cacheWrite: write }
  }
  // Native streams store both individual deltas and compact runs with relative times.
  function firstToken(stream) {
    if (!Array.isArray(stream)) return
    for (const part of stream) {
      if (part?.type === 'chunk') {
        const chunk = part.chunk
        if (!Number.isSafeInteger(part.time)) continue
        if (['text-delta', 'reasoning-delta'].includes(chunk?.type) && chunk.text) return part.time
        if (chunk?.type === 'tool-call-delta' && (chunk.name || chunk.argumentsDelta)) return part.time
      } else if (['text-chunks', 'reasoning-chunks', 'tool-call-chunks'].includes(part?.type)) {
        const pieces = part.type === 'tool-call-chunks' ? part.args : part.texts
        let time = part.time0
        if (!Number.isSafeInteger(time)) continue
        if (part.type === 'tool-call-chunks' && part.name) return time
        if (!Array.isArray(pieces)) continue
        for (let i = 0; i < pieces.length; i++) {
          if (i) {
            const delta = part.dt?.[i - 1]
            if (!Number.isSafeInteger(delta) || delta < 0) break
            time += delta
          }
          if (pieces[i]) return time
        }
      }
    }
  }
  function turnMetrics(events) {
    const decode = { output: 0, durationMs: 0 }
    let step
    let current, turns = 0, last = null
    const summaries = new Map()
    for (const event of events) {
      if (event.type === 'turn/start') {
        turns++
        step = undefined
        current = { decode: { output: 0, durationMs: 0 }, id: 'native:turn:' + event.seq, startedAt: event.time, count: 0, valid: true, tokens: { input: 0, output: 0, total: 0, cacheRead: 0, cacheWrite: 0 } }
      } else if (event.type === 'step/start') {
        step = { turn: event.data.turn, index: event.data.step, start: event.time }
      } else if (event.type === 'step/end') {
        step = undefined
      } else if (event.type === 'assistant/attempt' || event.type === 'assistant/message') {
        const matches = step && step.turn === event.data.turn && step.index === event.data.step
        if (matches) step.first ??= firstToken(event.data.stream)
        if (event.type === 'assistant/attempt') continue
        const usage = usageFacts(event.data.usage)
        if (matches && usage?.output && Number.isSafeInteger(step.first) && step.first >= step.start && event.time > step.first) {
          for (const sample of current ? [decode, current.decode] : [decode]) {
            sample.output += usage.output
            sample.durationMs += event.time - step.first
          }
        }
        step = undefined
        if (!current) continue
        current.count++
        if (!usage) current.valid = false
        else for (const key of Object.keys(current.tokens)) { current.tokens[key] += usage[key]; if (!Number.isSafeInteger(current.tokens[key])) current.valid = false }
      } else if (event.type === 'turn/end' && current) {
        last = { decode: current.decode, id: current.id, endedAt: event.time, durationMs: Math.max(0, event.time - current.startedAt), ...(current.valid && current.count ? { tokens: current.tokens } : {}) }
        summaries.set(event.seq, last); current = undefined
      }
    }
    return { summaries, decode, turns, last: current ? null : last }
  }
  function visible(events) {
    const { summaries } = turnMetrics(events)
    let turnId, startedAt
    const changes = new Set(events.filter(event => event.type === 'workspace/changes').map(event => event.data.turn))
    return events.flatMap(event => {
      if (event.type === 'turn/start') { turnId = 'native:turn:' + event.seq; startedAt = event.time; return [] }
      const base = { seq: event.seq, time: event.time, type: event.type, ...(turnId ? { turnId } : {}) }, data = event.data
      if (event.type === 'user/message' || event.type === 'assistant/message' || event.type === 'tool/result') {
        const message = event.type === 'user/message' ? data : data.message
        return [{ ...base, content: content(message.content), source: message.source?.kind, callId: message.toolCallId, isError: message.isError === true, errorCode: data.error?.code, interrupted: data.interrupted === true }]
      }
      if (event.type === 'turn/end') {
        const reason = data.reason?.kind, summary = summaries.get(event.seq)
        const durationMs = Number.isFinite(startedAt) && event.time >= startedAt ? event.time - startedAt : undefined
        turnId = undefined; startedAt = undefined
        return [{ ...base, reason, decode: summary?.decode, durationMs, endedAt: event.time, ...(changes.has(data.turn) ? { fileChangesUnavailable: true } : {}), ...(summary?.tokens ? { tokens: summary.tokens } : {}), text: data.reason?.error?.message ?? data.reason?.failure?.message ?? '' }]
      }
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
      if (search) {
        if (selected.length > 1000) throw ownError('此项目会话较多，请在 DeepSeek Harness 中搜索。')
        for (const record of selected) await metadata(record.header.id)
        const titles = await ctx.sessionQuery.readTitleSnapshots(selected.map(record => record.header.id), lifetime.signal)
        const summaries = []
        for (const record of selected) {
          const title = titles.find(value => value.sessionId === record.header.id)
          const summary = await summarizeRecord(record, title)
          if (summary) summaries.push(summary)
        }
        const found = summaries.filter(value => value.title.toLocaleLowerCase().includes(search.toLocaleLowerCase()))
        const more = offset + 30 < found.length
        return { sessions: found.slice(offset, offset + 30), more, ...(more ? { nextOffset: offset + 30 } : {}) }
      }
      const summaries = []
      let cursor = offset
      while (cursor < selected.length && summaries.length < 30) {
        const batch = selected.slice(cursor, cursor + 30)
        for (const record of batch) await metadata(record.header.id)
        const titles = await ctx.sessionQuery.readTitleSnapshots(batch.map(record => record.header.id), lifetime.signal)
        for (let i = 0; i < batch.length; i++) {
          cursor++
          const record = batch[i]
          const title = titles.find(value => value.sessionId === record.header.id)
          const summary = await summarizeRecord(record, title)
          if (summary) {
            summaries.push(summary)
            if (summaries.length >= 30) break
          }
        }
      }
      const more = cursor < selected.length
      return { sessions: summaries, more, ...(more ? { nextOffset: cursor } : {}) }
    }
    if (!['info', 'messages', 'metrics', 'turn-metrics'].includes(frame.method)) throw ownError('此历史进程只支持只读查询。')
    if (typeof params.nativeId !== 'string' || !params.nativeId.length || params.nativeId.length > 1024) throw ownError('原生会话标识无效。')
    const { snapshot, summary } = await inspect(params.nativeId)
    if (frame.method === 'turn-metrics') { const { turns, last } = turnMetrics(snapshot.events); return { info: summary, turns, last } }
    if (frame.method === 'metrics') {
      const usage = snapshot.events.filter(event => event.type === 'assistant/message' && event.data.usage).map(event => {
        const value = event.data.usage
        return Object.fromEntries(['inputTokens', 'outputTokens', 'cacheReadTokens', 'cacheWriteTokens', 'totalTokens'].filter(key => typeof value[key] === 'number').map(key => [key, value[key]]))
      })
      return { info: summary, usage, decode: turnMetrics(snapshot.events).decode }
    }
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
