import test from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, copyFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ClaudeContent, claudeRetryDetail } from '@kona/service/agents/claude-content'
import { ClaudeDriver } from '@kona/service/agents/claude'
import type { DriverItem } from '@kona/service/agents/driver'
import type { SessionContext } from '@kona/shared/session-metrics'

test('Claude streamed blocks and single-block envelopes reconcile without losing earlier text or repeating it', () => {
  const items = new Map<string, DriverItem>(), content = new ClaudeContent(item => items.set(item.key, item))
  const event = (value: unknown, parent: string | null = null) => content.stream({ parent_tool_use_id: parent, event: value })
  event({ type: 'message_start', message: { id: 'm' } })
  for (let index = 0; index < 3; index++) {
    const type = index === 0 ? 'thinking' : 'text', text = index === 0 ? 'fixture reasoning' : 'same repeated text'
    event({ type: 'content_block_start', index, content_block: { type, text: '', thinking: '' } })
    event({ type: 'content_block_delta', index, delta: { [type === 'thinking' ? 'thinking' : 'text']: text } })
    event({ type: 'content_block_stop', index })
    const frame = { type: 'assistant', uuid: `u${index}`, message: { id: 'm', content: [{ type, [type === 'thinking' ? 'thinking' : 'text']: text }], stop_reason: null } }
    content.assistant(frame); content.assistant(frame)
  }
  assert.equal(items.size, 3)
  assert.deepEqual([...items.values()].map(item => item.kind), ['thinking', 'assistant', 'assistant'])
  assert.equal([...items.values()].filter(item => item.text === 'same repeated text').length, 2)
  assert([...items.values()].every(item => item.state === 'done'))
  content.assistant({ uuid: 'whole', message: { id: 'm', stop_reason: 'end_turn', content: [{ type: 'thinking', thinking: 'fixture reasoning' }, { type: 'text', text: 'same repeated text' }, { type: 'text', text: 'same repeated text' }] } })
  assert.equal(items.size, 3); assert(content.sawText)
  event({ type: 'message_start', message: { id: 'm' } }, 'subagent-tool')
  event({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: 'child' } }, 'subagent-tool')
  event({ type: 'content_block_stop', index: 0 }, 'subagent-tool')
  assert.equal(items.size, 4); assert.equal(items.get('main:m:0')?.text, 'fixture reasoning')
})

test('Claude non-streaming block envelopes with shared message id keep separate repeated content', () => {
  const items = new Map<string, DriverItem>(), content = new ClaudeContent(item => items.set(item.key, item))
  for (const uuid of ['first', 'second']) content.assistant({ uuid, message: { id: 'same-message', content: [{ type: 'text', text: 'identical' }], stop_reason: null } })
  assert.equal(items.size, 2)
  const detail = claudeRetryDetail({ attempt: 2, error_status: null, retry_delay_ms: 1200, error: 'must-not-echo-provider-secret' })
  assert.match(detail, /未收到 HTTP 响应/); assert.match(detail, /2 秒/); assert(!detail.includes('secret'))
})

async function until(predicate: () => boolean): Promise<void> {
  for (let i = 0; i < 150; i++) { if (predicate()) return; await new Promise(resolve => setTimeout(resolve, 10)) }
  assert.fail('Claude fixture timed out')
}

test('Claude duplicate permissions are shown once, withdrawn/completed requests expire, and changed arguments stop execution', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'kona-claude-protocol-')), command = join(cwd, 'fixture')
  copyFileSync(new URL('../../../tests/fixtures/claude-protocol-agent.mjs', import.meta.url), command); chmodSync(command, 0o755)
  const items: DriverItem[] = []
  let driver = new ClaudeDriver({ command, cwd, nativeId: null, model: '' }, event => { if (event.type === 'item') items.push(event.item) })
  try {
    await driver.ready()
    const waiting = driver.prompt('withdraw').catch(() => {})
    await until(() => items.some(item => item.state === 'expired'))
    assert.equal(items.filter(item => item.state === 'pending').length, 1)
    const request = items.find(item => item.state === 'pending')!
    assert.throws(() => driver.answer({ sessionId: '', requestId: request.requestId!, allowed: true }), /过期/)
    assert.equal(existsSync(join(cwd, 'decisions.jsonl')), false)
    await until(() => items.some(item => item.title === '正在重试模型请求' && item.text.includes('未收到 HTTP 响应')))
    driver.dispose(); await driver.process.closed; await waiting
    items.length = 0
    driver = new ClaudeDriver({ command, cwd, nativeId: null, model: '' }, event => { if (event.type === 'item') items.push(event.item) })
    await driver.ready(); await driver.prompt('done')
    const completed = items.find(item => item.state === 'pending')!
    assert.throws(() => driver.answer({ sessionId: '', requestId: completed.requestId!, allowed: true }), /过期/)
    await assert.rejects(() => driver.prompt('changed'), /参数已改变/)
    assert(items.some(item => item.state === 'expired'))
  } finally { driver.dispose(); await driver.process.closed; rmSync(cwd, { recursive: true, force: true }) }
})

test('Claude keeps parent native identity across subagent output and refuses an unexpected replacement', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'kona-claude-identity-')), command = join(cwd, 'fixture'), ids: string[] = []
  copyFileSync(new URL('../../../tests/fixtures/claude-protocol-agent.mjs', import.meta.url), command); chmodSync(command, 0o755)
  const driver = new ClaudeDriver({ command, cwd, nativeId: 'original', model: '' }, event => { if (event.type === 'native') ids.push(event.id) })
  try {
    await driver.ready(); await driver.prompt('identity')
    assert(ids.length > 0); assert(ids.every(id => id === 'original'))
    await assert.rejects(() => driver.prompt('wrong-identity'), /不同的原生会话/)
    assert(ids.every(id => id === 'original'))
  } finally { driver.dispose(); await driver.process.closed; rmSync(cwd, { recursive: true, force: true }) }
})

test('Claude infers 1m window mid-turn, resets on model change, and falls back to single modelUsage entry', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'kona-claude-context-')), command = join(cwd, 'fixture')
  copyFileSync(new URL('../../../tests/fixtures/claude-protocol-agent.mjs', import.meta.url), command); chmodSync(command, 0o755)
  const reads: SessionContext[] = []
  const driver = new ClaudeDriver({ command, cwd, nativeId: null, model: '' }, event => {
    if (event.type === 'usage' && event.usage.context) reads.push(event.usage.context)
  })
  try {
    await driver.ready()
    await driver.prompt('context-long')
    await driver.prompt('context-long')
    await driver.prompt('context-short')
    await driver.prompt('context-single-alias')
    assert.deepEqual(reads.map(read => read.limit), [1_000_000, 1_000_000, 1_000_000, 1_000_000, null, 640_000, null, 512_000])
    assert.deepEqual(reads.map(read => read.used), [946, 946, 946, 946, 946, 946, 100, 100])
  } finally { driver.dispose(); await driver.process.closed; rmSync(cwd, { recursive: true, force: true }) }
})
