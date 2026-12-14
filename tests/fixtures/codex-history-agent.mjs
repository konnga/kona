#!/usr/bin/env node
// Protocol fixture only. It does not call a model or read actual Codex history.
import { readFileSync, appendFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
if (process.argv.includes('--version')) { console.log('codex-history-fixture'); process.exit(0) }
const send = value => process.stdout.write(JSON.stringify(value) + '\n')
for await (const line of createInterface({ input: process.stdin })) {
  const request = JSON.parse(line), params = request.params ?? {}
  const fixture = JSON.parse(readFileSync(join(process.cwd(), '.native-history-fixture.json'), 'utf8'))
  if (request.id === undefined) continue
  appendFileSync(join(process.cwd(), '.native-history-calls.jsonl'), JSON.stringify({ method: request.method, params }) + '\n')
  const ok = result => send({ jsonrpc: '2.0', id: request.id, result })
  const thread = fixture.threads.find(thread => thread.id === params.threadId)
  switch (request.method) {
    case 'initialize': ok({}); break
    case 'model/list': {
      const models = fixture.models ?? [{ id: 'fixture-model', model: 'fixture-model', displayName: 'Fixture Model', hidden: false }], start = Number(params.cursor ?? 0), size = fixture.modelPageSize ?? 100
      ok({ data: models.slice(start, start + size), nextCursor: fixture.repeatModelCursor ? '0' : start + size < models.length ? String(start + size) : null }); break
    }
    case 'thread/start': {
      const created = { id: 'native-created', cwd: params.cwd, name: 'Native created fixture', preview: '', createdAt: 1796227200, updatedAt: 1796227201, status: { type: 'idle' } }
      if (params.ephemeral) { ok({ thread: created }); break }
      fixture.threads.push(created); fixture.items[created.id] = []
      writeFileSync(join(process.cwd(), '.native-history-fixture.json'), JSON.stringify(fixture)); ok({ thread: created }); break
    }
    case 'thread/list': ok({ data: params.searchTerm ? fixture.threads.filter(thread => thread.name.includes(params.searchTerm)) : fixture.threads, nextCursor: null }); break
    case 'thread/goal/get': ok({ goal: fixture.goals?.[params.threadId] ?? null }); break
    case 'thread/read': if (thread) ok({ thread }); else send({ jsonrpc: '2.0', id: request.id, error: { code: -32602, message: 'Not found' } }); break
    case 'thread/items/read': ok({ data: (fixture.items[params.threadId] ?? []).filter(entry => entry.turnId === params.turnId && params.itemIds.includes(entry.item.id)).map(entry => ({ ...entry, item: entry.fullItem ?? entry.item, outputDeferred: false })) }); break
    case 'thread/turns/list': ok({ data: fixture.turns?.[params.threadId] ?? [], nextCursor: null }); break
    case 'thread/items/list': {
      let entries = (fixture.items[params.threadId] ?? []).filter(entry => !params.turnId || entry.turnId === params.turnId)
      if (params.sortDirection !== 'asc') entries = entries.slice().reverse()
      const start = params.cursor?.type === 'item' ? entries.findIndex(entry => entry.item.id === params.cursor.itemId) + 1 : Number(params.cursor ?? 0), count = fixture.pageSize ?? params.limit ?? 50
      ok({ data: entries.slice(start, start + count), nextCursor: start + count < entries.length ? String(start + count) : null }); break
    }
    case 'thread/resume':
      if (fixture.writerBusy) send({ jsonrpc: '2.0', id: request.id, error: { code: -32600, message: `thread ${params.threadId} already has an active writer` } })
      else ok({ thread: { ...thread, id: fixture.resumedId ?? params.threadId } })
      break
    case 'turn/start': {
      fixture.items[params.threadId] ??= []
      fixture.items[params.threadId].push(
        { turnId: 'new-turn', startedAtMs: Date.now(), item: { id: 'new-user', type: 'userMessage', content: params.input } },
        { turnId: 'new-turn', startedAtMs: Date.now(), item: { id: 'new-answer', type: 'agentMessage', text: 'NATIVE_RESUMED' } },
      )
      writeFileSync(join(process.cwd(), '.native-history-fixture.json'), JSON.stringify(fixture))
      ok({ turn: { id: 'new-turn' } })
      send({ jsonrpc: '2.0', method: 'turn/started', params: { threadId: params.threadId, turn: { id: 'new-turn' } } })
      send({ jsonrpc: '2.0', method: 'item/completed', params: { threadId: params.threadId, turnId: 'new-turn', item: { id: 'new-answer', type: 'agentMessage', text: 'NATIVE_RESUMED' } } })
      send({ jsonrpc: '2.0', method: 'turn/completed', params: { threadId: params.threadId, turn: { id: 'new-turn', status: 'completed' } } }); break
    }
    default: send({ jsonrpc: '2.0', id: request.id, error: { code: -32601, message: 'Unexpected method in history fixture' } })
  }
}
