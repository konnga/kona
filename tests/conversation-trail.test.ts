import assert from 'node:assert/strict'
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import type { ChatItem } from '../src/shared/protocol.ts'
import type { NativeThread } from '../src/shared/native-history.ts'
import { conversationTrail } from '../src/shared/conversation-trail.ts'
import { historyPage } from '../src/service/agents/native-history.ts'
import { CodexHistory } from '../src/service/agents/codex-history.ts'

function message(id: string, kind: ChatItem['kind'], text: string, extra: Partial<ChatItem> = {}): ChatItem {
  return { id, sessionId: 'chat', runId: 'run', kind, state: 'done', title: '', text, createdAt: 1, ...extra }
}

test('trail stops use actual user messages, scoped IDs and public replies', () => {
  const question = message('local', 'user', '同一个问题', { turnId: 'one', nativeItemId: 'prompt', timing: { startedAt: 2 } })
  const items = [
    message('context', 'user', 'environment', { presentation: 'context' }),
    question,
    message('comment', 'assistant', '进行中'),
    message('answer', 'assistant', '最终回答', { messagePhase: 'final_answer', createdAt: 3 }),
    message('other', 'assistant', '另一轮的答案', { turnId: 'two', messagePhase: 'final_answer' }),
    message('tail', 'assistant', '过程更新', { messagePhase: 'commentary' }),
    message('image', 'user', '', { images: [{ index: 0, name: '界面.png' }] }),
    message('tool', 'tool', 'tool output'),
    message('reply', 'assistant', '图片回复'),
    message('directive', 'assistant', '::browser-complete{title="Done"}', { nativeItemId: 'directive' }),
    message('second', 'user', '同一个问题', { createdAt: 0 }),
  ]
  assert.deepEqual(conversationTrail(items), [
    { id: 'native:one:prompt', prompt: '同一个问题', reply: '最终回答', createdAt: 2 },
    { id: 'image', prompt: '界面.png', reply: '图片回复', createdAt: 1 },
    { id: 'second', prompt: '同一个问题', reply: '' },
  ])
})

test('a cold-read page has previews for earlier prompts without mounting or returning their full records', () => {
  const thread: NativeThread = { id: 'chat', agentId: 'dsh', cwd: '/project', title: 'chat', createdAt: 1, updatedAt: 2, active: false, linkedSessionId: null }
  const items = Array.from({ length: 40 }, (_, i) => [
    message(`user-${i}`, 'user', `问题 ${i}`),
    message(`reply-${i}`, 'assistant', `回复 ${i}`),
  ]).flat()
  const first = historyPage(thread, items)
  const stop = first.thread.promptTrail?.[0]
  assert(stop)
  assert.equal(first.thread.promptTrail?.length, 40)
  assert.deepEqual(stop, { id: 'user-0', prompt: '问题 0', reply: '回复 0', createdAt: 1 })
  assert.equal(first.items.length, 50)
  assert(!first.items.some(item => item.id === stop.id))
  const older = historyPage(thread, items, first.nextCursor!)
  assert(older.items.some(item => item.id === stop.id))
  assert.equal(older.thread.promptTrail, undefined)
})

test('Codex trail timestamps use item and turn metadata, including prompts outside the loaded page', async t => {
  const home = mkdtempSync(join(tmpdir(), 'kona-trail-'))
  const cwd = join(home, 'project'), command = join(home, 'codex')
  mkdirSync(cwd)
  copyFileSync(new URL('./fixtures/codex-history-agent.mjs', import.meta.url), command)
  chmodSync(command, 0o755)
  const turns = [undefined, 1796885100, 1796885280, 1796885340].map((startedAt, index) => ({
    id: `turn-${index}`, startedAt, items: [{ type: 'userMessage', id: `message-${index}`, content: [{ type: 'text', text: `Prompt ${index}` }] }],
  }))
  const items = turns.map((turn, index) => ({ turnId: turn.id, item: turn.items[0], ...(index === 3 ? { startedAtMs: 1796885341000 } : {}) }))
  writeFileSync(join(cwd, '.native-history-fixture.json'), JSON.stringify({
    threads: [{ id: 'chat', cwd, preview: '', createdAt: 1796885100, updatedAt: 1796885400, status: { type: 'idle' } }],
    items: { chat: items }, turns: { chat: turns.slice().reverse() }, pageSize: 2,
  }))
  const reader = new CodexHistory(command, cwd)
  t.after(async () => { await reader.close(); rmSync(home, { recursive: true, force: true }) })
  const page = await reader.read('chat')
  assert.deepEqual(conversationTrail(page.items).map(stop => stop.createdAt), [1796885280000, 1796885341000])
  assert.deepEqual(page.thread.promptTrail?.map(stop => stop.createdAt), [undefined, 1796885100000, 1796885280000, 1796885340000])
})
