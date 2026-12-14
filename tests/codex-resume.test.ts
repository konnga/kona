import assert from 'node:assert/strict'
import test from 'node:test'
import { CodexResumeBlocked, resumeCodexThread } from '../src/service/agents/codex-resume.ts'

const rejected = (detail: string, code = -32600) => new Error(JSON.stringify({ code, message: `thread ${detail}` }))
const busy = rejected('source already has an active writer')

test('one retry can recover a closing thread without replaying the prompt', async () => {
  let attempts = 0
  const result = await resumeCodexThread('source', async () => {
    if (!attempts++) throw rejected('source is closing; retry thread/resume after the thread is closed')
    return { thread: { id: 'source' } }
  }, () => false)
  assert.equal(attempts, 2)
  assert.equal(result.thread.id, 'source')
})

test('persistent writer conflicts are classified after just one retry', async () => {
  let attempts = 0
  await assert.rejects(resumeCodexThread('source', async () => { attempts++; throw busy }, () => false),
    error => error instanceof CodexResumeBlocked && error.reason === 'occupied')
  assert.equal(attempts, 2)
})

test('a stop while waiting prevents a second request', async () => {
  let attempts = 0, stopped = false
  const result = resumeCodexThread('source', async () => { attempts++; throw busy }, () => stopped)
  await new Promise(done => setImmediate(done))
  stopped = true
  await assert.rejects(result, /已停止/)
  assert.equal(attempts, 1)
})

test('no retry for a different thread, RPC code, stderr or an ambiguous failure', async () => {
  for (const failure of [rejected('other already has an active writer'), rejected('source already has an active writer', -32603),
    new Error('thread source already has an active writer'), new Error('timeout')]) {
    let attempts = 0
    await assert.rejects(resumeCodexThread('source', async () => { attempts++; throw failure }, () => false), error => error === failure)
    assert.equal(attempts, 1)
  }
})
