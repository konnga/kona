import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { codexHistoryItem } from '../src/service/agents/codex-presentation.ts'
import { readCodexCurrentWork } from '../src/service/agents/codex-current-work.ts'
import { codexQuestionReplies, codexQuestionReplyText } from '../src/service/agents/codex-async-questions.ts'
import { conversationQuestions, questionMessageText } from '../src/renderer/src/conversation-questions.ts'
import { conversationUserText } from '../src/renderer/src/conversation-user-text.ts'
import { pendingWork } from '../src/shared/tasks.ts'
import type { Session } from '../src/shared/protocol.ts'
import { conversationProgress, mergeCurrentOutput } from '../src/shared/conversation-progress.ts'
const question = { type: 'agentMessage', id: 'ask', delivery: 'async', text: 'Which scope?\n- All\n- Core', questions: [{ title: 'Which scope?', options: ['All', 'Core'] }] }
const parse = (item: Record<string, unknown>) => codexHistoryItem('t', 'turn', item, 1)
const receipt = { questionId: JSON.stringify(['request_user_input_async', 'ask', 0]), question: 'Which scope?', answer: 'All' }

test('current questions survive a fresh entry beyond 50 transcript items; an exact receipt resolves the observed question', async () => {
  const entries = [question, ...Array.from({ length: 152 }, (_, i) => ({ type: 'reasoning', id: `r${i}`, summary: [`step ${i}`] }))].map(item => ({ turnId: 'turn', item }))
  const calls: Record<string, any>[] = [], key = randomUUID()
  const request = async (_method: string, p: Record<string, any>) => {
    calls.push(p)
    const start = p.cursor?.type === 'item' ? entries.findIndex(e => e.item.id === p.cursor.itemId) + 1 : Number(p.cursor ?? 0)
    return { data: entries.slice(start, start + 100), nextCursor: start + 100 < entries.length ? String(start + 100) : null }
  }
  const first = await readCodexCurrentWork(key, 't', 'turn', entries.slice(-50).map(e => parse(e.item)), request)
  assert.equal(first.coverage, 'complete'); assert.equal(first.questions.length, 1)
  assert.equal(first.questions[0]?.questionSet?.resolution, 'unconfirmed'); assert.equal(first.questions[0]?.requestId, undefined)
  assert.equal(first.latestActivity?.text, 'step 151')
  const emptyThought = await readCodexCurrentWork(key, 't', 'turn', [parse({ type: 'reasoning', id: 'last', summary: ['Useful public summary'] }), parse({ type: 'reasoning', id: 'empty', summary: [] })], request)
  assert.equal(emptyThought.latestActivity?.text, 'Useful public summary')
  const reply = { type: 'userMessage', id: 'reply', content: [{ type: 'text', text: codexQuestionReplyText([receipt]) }] }
  entries.push({ turnId: 'turn', item: reply } as typeof entries[number])
  const next = await readCodexCurrentWork(key, 't', 'turn', [parse(reply)], request)
  assert.deepEqual(calls.at(-1)?.cursor, { type: 'item', itemId: 'r151' })
  assert.equal(next.questions[0]?.questionSet?.resolution, 'answered')
  assert.equal(next.questions[0]?.questionSet?.questions[0]?.answer, 'All')
  const afterReply = await readCodexCurrentWork(key, 't', 'turn', [parse({ type: 'reasoning', id: 'r151', summary: ['Old step'] }), parse(reply)], request)
  assert.equal(afterReply.latestActivity, undefined, 'old activity must not reappear behind new user input')
})

test('current work rejects foreign turn items and degrades unsupported readers without losing visible history', async () => {
  const work = await readCodexCurrentWork(randomUUID(), 't', 'turn', [], async () => ({ data: [{ turnId: 'foreign', item: question }], nextCursor: null }))
  assert.equal(work.coverage, 'unavailable'); assert.deepEqual(work.questions, [])
  const unsupported = await readCodexCurrentWork(randomUUID(), 't', 'turn', [], async () => { throw new Error('unsupported') })
  assert.equal(unsupported.coverage, 'unavailable')
})

test('question envelopes are bounded and exact, while malformed and quoted source remains untouched', () => {
  const text = codexQuestionReplyText([receipt])
  assert.deepEqual(codexQuestionReplies(text), [receipt])
  for (const invalid of ['quoted\n' + text, '```\n' + text + '\n```', text.replace('request_user_input_async', 'unknown_tool'), text.replace('Which scope?', ''), text.replace('0]', '-1]')]) assert.equal(codexQuestionReplies(invalid), undefined)
  const item = parse({ type: 'userMessage', id: 'answer', content: [{ type: 'text', text }] })
  assert.equal(item.text, text); assert.equal(conversationUserText(item), 'Which scope?\nAll')
  assert.equal(questionMessageText(parse(question)), '')
  assert.equal(questionMessageText(parse({ ...question, text: 'Additional explanation' })), 'Additional explanation')
})

test('question reconciliation uses identity and turn, never proximity, and retains partial answers', () => {
  const ask = parse(question), reply = parse({ type: 'userMessage', id: 'reply', content: [{ type: 'text', text: codexQuestionReplyText([receipt]) }] })
  assert.equal(conversationQuestions([ask, reply])[0]?.questionSet?.resolution, 'answered')
  assert.equal(conversationQuestions([ask, { ...reply, turnId: 'another' }])[0]?.questionSet?.resolution, 'unconfirmed')
  assert.equal(conversationQuestions([ask, { ...reply, questionReplies: [{ ...receipt, questionId: 'other' }] }])[0]?.questionSet?.resolution, 'unconfirmed')
  assert.equal(ask.questionSet?.resolution, 'unconfirmed')
})

test('a running conversation with an async question remains discoverable in pending work', () => {
  const session = { id: 's', state: 'running', archived: false, projectId: 'p', title: 'Working' } as Session
  const request = { itemId: 'q', requestId: 'request', kind: 'question' as const, title: 'Choose scope' }
  assert.equal(pendingWork([], [session], new Map([['s', [request]]])).length, 1)
  assert.equal(pendingWork([], [{ ...session, state: 'idle' }], new Map([['s', [request]]])).length, 0)
})

test('completed commands do not replace a meaningful reasoning summary; a real running tool does', () => {
  const thought = parse({ type: 'reasoning', id: 'reason', summary: ['**Refining context accessibility labels**'] })
  const command = parse({ type: 'commandExecution', id: 'tool', command: '/bin/zsh -lc "rg labels src; sed -n 1,120p src/view.vue"', status: 'completed' })
  assert.equal(conversationProgress([thought, command], 'turn')?.text, 'Refining context accessibility labels')
  assert.equal(conversationProgress([thought, { ...command, state: 'running' }], 'turn')?.kind, 'tool')
  assert.equal(conversationProgress([{ ...thought, turnId: 'previous' }, command], 'turn')?.kind, 'tool')
  assert.equal(conversationProgress([thought, command, parse({ type: 'userMessage', id: 'next-user', content: [{ type: 'text', text: 'Changed scope' }] })], 'turn'), undefined)
  assert.match(command.tool!.summary!, /^rg labels src/)
})

test('current-work scans preserve reasoning outside the visible page and advance with newer reasoning', async () => {
  const key = randomUUID(), thought = { type: 'reasoning', id: 'r', summary: ['**Refining context accessibility labels**'] }
  const tools = Array.from({ length: 160 }, (_, i) => ({ type: 'commandExecution', id: `c${i}`, command: `node check-${i}.mjs`, status: 'completed' }))
  const entries: { turnId: string; item: Record<string, unknown>; startedAtMs: number }[] = [thought, ...tools].map((item, index) => ({ turnId: 'turn', item, startedAtMs: index + 1 }))
  const request = async (_method: string, params: Record<string, any>) => {
    const start = params.cursor?.type === 'item' ? entries.findIndex(e => e.item.id === params.cursor.itemId) + 1 : Number(params.cursor ?? 0)
    return { data: entries.slice(start, start + 100), nextCursor: start + 100 < entries.length ? String(start + 100) : null }
  }
  const result = await readCodexCurrentWork(key, 't', 'turn', tools.slice(-50).map(parse), request)
  assert.equal(result.latestActivity?.text, 'Refining context accessibility labels')
  entries.push({ turnId: 'turn', startedAtMs: 200, item: { type: 'reasoning', id: 'next', summary: ['**Checking updated labels**'] } })
  const next = await readCodexCurrentWork(key, 't', 'turn', tools.slice(-50).map(parse), request)
  assert.equal(next.latestActivity?.text, 'Checking updated labels')
})

test('an unfinished thinking/tool record inherits only the active matching turn state', async () => {
  const raw = { type: 'reasoning', id: 'live-thought', summary: ['**Thinking now**'], startedAtMs: 10 }
  const request = async () => ({ data: [{ turnId: 'turn', startedAtMs: 10, completedAtMs: null, item: raw }], nextCursor: null })
  const live = await readCodexCurrentWork(randomUUID(), 't', 'turn', [], request, true)
  assert.deepEqual(live.latestActivity, { itemId: 'native:turn:live-thought', kind: 'thinking', text: 'Thinking now', active: true })
  const settled = await readCodexCurrentWork(randomUUID(), 't', 'turn', [], request, false)
  assert.equal(settled.latestActivity?.active, false)
})

test('newer current reply updates an existing timeline item instead of being suppressed or duplicated', () => {
  const old = parse({ type: 'agentMessage', id: 'a', text: '我会把刷新', completedAtMs: 10 })
  const fresh = parse({ type: 'agentMessage', id: 'a', text: '我会把刷新移到关闭按钮左侧', completedAtMs: 20 })
  const work = { turnId: 'turn', observedAt: 30, coverage: 'complete' as const, questions: [], latestOutput: fresh }
  const items = mergeCurrentOutput([old], work)
  assert.equal(items.length, 1); assert.equal(items[0]?.text, fresh.text)
  assert.equal(old.text, '我会把刷新')
  assert.equal(mergeCurrentOutput([fresh], { ...work, latestOutput: old })[0]?.text, fresh.text)
})

test('a new unfinished reply advances beyond the previous completed reply', async () => {
  const key = randomUUID()
  const completed = { turnId: 'turn', item: { type: 'agentMessage', id: 'old', text: 'Previous progress', completedAtMs: 100 } }
  const partial = { turnId: 'turn', item: { type: 'agentMessage', id: 'new', text: 'New reply in progress' } }
  let data = [completed] as { turnId: string; item: Record<string, unknown> }[]
  await readCodexCurrentWork(key, 't', 'turn', [], async () => ({ data, nextCursor: null }))
  data = [partial]
  const next = await readCodexCurrentWork(key, 't', 'turn', [parse(completed.item)], async () => ({ data, nextCursor: null }))
  assert.equal(next.latestOutput?.nativeItemId, 'new')
  assert.equal(next.latestOutput?.text, 'New reply in progress')
})

test('exclusive checkpoints revisit unfinished items until their text and completion are saved', async () => {
  const key = randomUUID()
  let text = 'first', completedAtMs: number | null = null
  const calls: Record<string, any>[] = []
  const request = async (_: string, p: Record<string, any>) => {
    calls.push(p)
    const data = [
      { turnId: 'turn', item: { type: 'userMessage', id: 'u', content: [] }, completedAtMs: 1 },
      { turnId: 'turn', item: { type: 'agentMessage', id: 'live', text }, completedAtMs },
    ]
    return { data: p.cursor ? data.slice(data.findIndex(e => e.item.id === p.cursor.itemId) + 1) : data, nextCursor: null }
  }
  await readCodexCurrentWork(key, 't', 'turn', [], request, true)
  text = 'first plus delta'
  const update = await readCodexCurrentWork(key, 't', 'turn', [], request, true)
  assert.equal(calls.at(-1)?.cursor.itemId, 'u')
  assert.equal(update.latestOutput?.text, text)
  completedAtMs = 100
  await readCodexCurrentWork(key, 't', 'turn', [], request, true)
  await readCodexCurrentWork(key, 't', 'turn', [], request, true)
  assert.equal(calls.at(-1)?.cursor.itemId, 'live')
})

test('current commentary keeps its native page anchor after tools fill the visible page', async () => {
  const data = [
    { type: 'agentMessage', id: 'before', text: 'First public update', phase: 'commentary' },
    ...Array.from({ length: 56 }, (_, i) => ({ type: 'commandExecution', id: 'tool-' + i, status: 'completed' })),
    { type: 'agentMessage', id: 'after', text: 'Second public update', phase: 'commentary' },
  ].map(item => ({ turnId: 'turn', item, completedAtMs: 1 }))
  const result = await readCodexCurrentWork(randomUUID(), 't', 'turn', data.slice(-50).map(e => parse(e.item)), async () => ({ data, nextCursor: null }), true)
  assert.equal(result.outputContextStartId, parse(data[0]!.item).id)
  assert.equal(result.latestOutput?.text, 'Second public update')
  assert.equal(conversationProgress([parse({ type: 'reasoning', id: 's', summary: ['**Reading settings****Checking sync**'] })], 'turn')?.text, 'Checking sync')
})
