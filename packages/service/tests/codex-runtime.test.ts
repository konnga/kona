import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, copyFileSync, chmodSync, readFileSync, existsSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { CodexDriver } from '@kona/service/agents/codex'
import type { DriverItem } from '@kona/service/agents/driver'
import { codexExtraPermissions } from '@kona/service/agents/codex-permissions'
import { codexQuestions, codexQuestionAnswers } from '@kona/service/agents/codex-questions'

async function setup() {
  const cwd = mkdtempSync(join(tmpdir(), 'kona-codex-runtime-')), command = join(cwd, 'agent'), items: DriverItem[] = []
  copyFileSync(new URL('../../../tests/fixtures/codex-runtime-agent.mjs', import.meta.url), command); chmodSync(command, 0o755)
  copyFileSync(new URL('../../../tests/fixtures/mcp-form-schema.mjs', import.meta.url), join(cwd, 'mcp-form-schema.mjs'))
  const driver = new CodexDriver({ command, cwd, nativeId: null, model: '' }, event => { if (event.type === 'item') items.push(event.item) })
  const fixture = { driver, items, wrote: () => existsSync(join(cwd, 'approved.txt')), calls: () => readFileSync(join(cwd, '.codex-runtime-calls.jsonl'), 'utf8').trim().split('\n').map(line => JSON.parse(line)), close: async () => { driver.dispose(); await driver.process.closed; rmSync(cwd, { recursive: true, force: true }) } }
  try { await driver.ready(); return fixture } catch (error) { await fixture.close(); throw error }
}
async function until(predicate: () => boolean) { for (let i = 0; i < 100; i++) { if (predicate()) return; await new Promise(resolve => setTimeout(resolve, 10)) }; assert.fail('Codex fixture timed out') }

test('Codex async questions coexist with output and deliver one answer to the exact running turn', async () => {
  const f = await setup()
  try {
    const run = f.driver.prompt('async-answer')
    await until(() => f.items.some(item => item.text.includes('Continuing')))
    const pending = f.items.filter(item => item.questionSet?.resolution === 'pending'); assert.equal(pending.length, 1)
    const q = pending[0]!, input = { sessionId: 's', requestId: q.requestId!, allowed: true, answers: { [q.questionSet!.questions[0]!.id]: 'All' } }
    assert.equal(q.nonBlocking, true)
    const response = f.driver.answer(input)
    assert.throws(() => f.driver.answer(input), /正在提交/)
    await response; await run
    const calls = f.calls().filter(call => call.method === 'turn/steer')
    assert.equal(calls.length, 1); assert.equal(calls[0].params.expectedTurnId, 'turn-1')
    assert.equal(f.items.find(item => item.questionSet?.resolution === 'answered')?.questionSet?.questions[0]?.answer, 'All')
    assert(f.items.some(item => item.questionReplies?.[0]?.answer === 'All'))
    assert.equal(new Set(f.items.filter(item => item.questionReplies).map(item => item.key)).size, 1)
    assert.equal(f.items.filter(item => item.questionReplies).at(-1)?.nativeItemId, 'echo-answer')
    assert.throws(() => f.driver.answer(input), /过期/)
  } finally { await f.close() }
})

test('Codex async skip sends no RPC; explicit rejection keeps the question retryable and stop expires it', async () => {
  for (const scenario of ['async-skip', 'async-reject']) {
    const f = await setup()
    try {
      const run = f.driver.prompt(scenario); await until(() => f.items.some(item => item.questionSet))
      const q = f.items.find(item => item.questionSet)!, input = { sessionId: 's', requestId: q.requestId!, allowed: scenario !== 'async-skip', answers: { [q.questionSet!.questions[0]!.id]: 'All' } }
      if (input.allowed) { await assert.rejects(async () => f.driver.answer(input)); assert.equal(f.items.at(-1)?.questionSet?.resolution, 'pending') }
      else { await f.driver.answer(input); assert.equal(f.calls().filter(call => call.method === 'turn/steer').length, 0) }
      await f.driver.stop(); await run
      assert.throws(() => f.driver.answer(input), /过期/)
    } finally { await f.close() }
  }
})

test('Codex remembers a stop requested before turn/start returns and interrupts the exact accepted turn once', async () => {
  const f = await setup()
  try {
    const run = f.driver.prompt('early-stop')
    await f.driver.stop(); await f.driver.stop(); await run
    const interrupts = f.calls().filter(call => call.method === 'turn/interrupt')
    assert.equal(interrupts.length, 1); assert.deepEqual(interrupts[0].params, { threadId: 'test-thread', turnId: 'turn-1' })
    assert(!f.items.some(item => item.state === 'pending'))
  } finally { await f.close() }
})

test('Codex scopes buffered and delayed events to the accepted turn, and a second prompt cannot reset active state', async () => {
  const f = await setup()
  try {
    const run = f.driver.prompt('buffered')
    await assert.rejects(() => f.driver.prompt('second'), /另一条/)
    await run
    assert.deepEqual(f.items.filter(item => item.kind === 'assistant').map(item => item.text), ['buffered-output'])
    await f.driver.prompt('old-first'); f.items.length = 0
    await f.driver.prompt('old-second')
    assert.deepEqual(f.items.filter(item => item.kind === 'assistant').map(item => item.text), ['second'])
    assert.equal(f.calls().filter(call => call.method === 'turn/start').length, 3)
  } finally { await f.close() }
})

test('Codex approvals are single-use, deduplicated, session-bound and never broaden to session-wide permission', async () => {
  for (const allowed of [false, true]) {
    const f = await setup()
    try {
      const run = f.driver.prompt('approve')
      await until(() => f.items.some(item => item.state === 'pending'))
      const pending = f.items.filter(item => item.state === 'pending'); assert.equal(pending.length, 1)
      assert.match(pending[0]!.text, /工作目录/)
      f.driver.answer({ sessionId: 's', requestId: pending[0]!.requestId!, allowed }); await run
      assert.equal(f.wrote(), allowed)
      assert.throws(() => f.driver.answer({ sessionId: 's', requestId: pending[0]!.requestId!, allowed: true }), /过期/)
      for (const id of ['before-prompt', 'foreign-approval', 'old-approval']) assert(f.calls().some(call => call.id === id && call.result?.decision === 'cancel'))
    } finally { await f.close() }
  }
  const f = await setup()
  try {
    const run = f.driver.prompt('restricted'); await until(() => f.items.some(item => item.state === 'pending'))
    const requestId = f.items.find(item => item.state === 'pending')!.requestId!
    assert.throws(() => f.driver.answer({ sessionId: 's', requestId, allowed: true }), /仅允许此次/)
    f.driver.answer({ sessionId: 's', requestId, allowed: false }); await run; assert(!f.wrote())
  } finally { await f.close() }
})

test('Codex resolved approvals cannot revive, stop cancels pending requests, and changed duplicate arguments end the run', async () => {
  let f = await setup()
  try {
    const run = f.driver.prompt('withdraw'); await until(() => f.items.some(item => item.state === 'expired'))
    assert.equal(f.items.filter(item => item.state === 'pending').length, 1)
    const requestId = f.items.find(item => item.state === 'expired')!.requestId!
    assert.throws(() => f.driver.answer({ sessionId: 's', requestId, allowed: true }), /过期/)
    await f.driver.stop(); await run
  } finally { await f.close() }
  f = await setup()
  try {
    const run = f.driver.prompt('stop-permission'); await until(() => f.items.some(item => item.state === 'pending'))
    await f.driver.stop(); await run
    assert(f.items.some(item => item.state === 'expired')); assert(!f.wrote())
    assert(f.calls().some(call => call.id === 'approval' && call.result?.decision === 'cancel'))
  } finally { await f.close() }
  f = await setup()
  try { await assert.rejects(() => f.driver.prompt('changed'), /参数已改变/); assert(f.items.some(item => item.state === 'expired')); assert(!f.wrote()) } finally { await f.close() }
})

test('Codex reports interruption, unknown terminal status and missing turn identity as failures, while retries can complete', async () => {
  const f = await setup()
  try {
    for (const scenario of ['interrupted', 'failed', 'unknown']) await assert.rejects(() => f.driver.prompt(scenario))
    await f.driver.prompt('retry'); assert(f.items.some(item => item.text === 'retried'))
    await assert.rejects(() => f.driver.prompt('bad-identity'), /轮次标识/)
  } finally { await f.close() }
})

test('Codex user questions preserve IDs', async () => {
  const f = await setup()
  try {
    const run = f.driver.prompt('question'); await until(() => f.items.some(item => item.kind === 'question'))
    const q = f.items.find(item => item.kind === 'question')!
    f.driver.answer({ sessionId: 's', requestId: q.requestId!, allowed: true, answers: { answer: 'B' } }); await run
    assert.deepEqual(f.calls().find(call => call.id === 'approval' && call.result)?.result.answers, { answer: { answers: ['B'] } })
  } finally { await f.close() }
})

test('Codex private questions preserve exact answers only on the wire, without caching or replaying them', async () => {
  for (const allowed of [true, false]) {
    const f = await setup(), secret = '  KONA_SYNTHETIC_SECRET_零  '
    try {
      const run = f.driver.prompt('secret-replay')
      await until(() => f.items.some(item => item.kind === 'question'))
      const pending = f.items.filter(item => item.state === 'pending'); assert.equal(pending.length, 1)
      const item = pending[0]!, input = { sessionId: 's', requestId: item.requestId!, allowed }
      assert.equal(item.questions?.[0]?.secret, true)
      assert.throws(() => f.driver.answer({ ...input, allowed: true, answers: { context: 'missing' } }), /填写私密/)
      assert.throws(() => f.driver.answer({ ...input, allowed: true, answers: { password: secret, unrequested: secret } }), /未请求/)
      f.driver.answer({ ...input, answers: { password: secret, context: 'normal' } }); await run
      const replies = f.calls().filter(call => call.id === 'secret' && call.result)
      assert.equal(replies.length, 1)
      assert.deepEqual(replies[0].result.answers, { password: { answers: allowed ? [secret] : [] }, context: { answers: allowed ? ['normal'] : [] } })
      assert(!JSON.stringify(f.items).includes(secret))
      const retained = (f.driver as unknown as { requests: Map<string, unknown> }).requests
      assert(!JSON.stringify([...retained.values()]).includes(secret))
      assert.throws(() => f.driver.answer({ ...input, answers: { password: secret } }), /过期/)
    } finally { await f.close() }
  }
})

test('Codex private questions expire on withdrawal, stop and changed duplicate parameters', async () => {
  for (const scenario of ['secret-stop', 'secret-withdraw', 'secret-changed']) {
    const f = await setup()
    try {
      const run = f.driver.prompt(scenario)
      if (scenario === 'secret-changed') { await assert.rejects(run, /参数已改变/); continue }
      await until(() => f.items.some(item => item.state === (scenario === 'secret-withdraw' ? 'expired' : 'pending')))
      const requestId = f.items.find(item => item.state === 'pending')!.requestId!
      await f.driver.stop(); await run
      assert(f.items.some(item => item.state === 'expired'))
      assert.throws(() => f.driver.answer({ sessionId: 's', requestId, allowed: true, answers: { password: 'unused' } }), /过期/)
      if (scenario === 'secret-stop') assert.deepEqual(f.calls().find(call => call.id === 'secret' && call.result).result.answers, {})
    } finally { await f.close() }
  }
})

test('Codex question parser validates privacy flags, identifiers and bounded answer fields', () => {
  const q = { id: 'password', question: 'Secret', isSecret: true, options: [{ label: 'never display as plain choice' }] }
  const questions = codexQuestions([q]); assert.deepEqual(questions[0]?.options, [])
  for (const malformed of [[{ ...q, isSecret: 'true' }], [{ ...q, id: '__proto__' }], [q, q], [null], [{ ...q, options: [null] }]]) assert.throws(() => codexQuestions(malformed))
  assert.throws(() => codexQuestionAnswers(questions, true, { password: 'x'.repeat(20001) }), /长度/)
  assert.deepEqual(codexQuestionAnswers(questions, false, { password: 'ignored' }), { password: { answers: [] } })
})

test('Codex extra permissions display the exact parsed scope and reject unknown fields instead of silently dropping them', () => {
  const request = { network: { enabled: true }, fileSystem: { read: ['/source\nline'], write: null, globScanMaxDepth: 2, entries: [{ path: { type: 'glob_pattern', pattern: '/output/**' }, access: 'write' }, { path: { type: 'special', value: { kind: 'project_roots', subpath: null } }, access: 'read' }] } }
  const result = codexExtraPermissions(request)
  assert.deepEqual(result.permissions, request)
  assert(result.description.includes('网络访问：不限目标地址'))
  assert(result.description.includes('读取："/source\\nline"'))
  assert(result.description.some(value => value.includes('/output/**')))
  const duplicate = { fileSystem: { read: ['/same'], entries: [{ path: { type: 'path', path: '/same' }, access: 'read' }] } }
  const normalized = codexExtraPermissions(duplicate)
  assert.deepEqual(normalized.permissions, duplicate); assert.deepEqual(normalized.description, ['读取："/same"'])
  for (const malformed of [{ ...request, future: true }, { network: { enabled: true, domains: ['example.com'] } }, { fileSystem: { entries: [{ path: { type: 'special', value: { kind: 'unknown', path: 'root', subpath: null } }, access: 'write' }] } }, { fileSystem: { future: '/' } }, {}]) assert.throws(() => codexExtraPermissions(malformed), /未授权/)
})

test('Codex extra permission approval grants exactly the requested profile for one turn, with empty grants on denial, stop or mismatch', async () => {
  for (const allowed of [false, true]) {
    const f = await setup()
    try {
      const run = f.driver.prompt('extra'); await until(() => f.items.some(item => item.state === 'pending'))
      const item = f.items.find(item => item.state === 'pending')!
      assert.equal(item.approval?.duration, 'turn'); assert.equal(item.approval?.permissions.length, 3)
      f.driver.answer({ sessionId: 's', requestId: item.requestId!, allowed }); await run
      const answer = f.calls().find(call => call.id === 'approval' && call.result).result
      assert.equal(answer.scope, 'turn'); assert.equal(answer.strictAutoReview, undefined)
      assert.deepEqual(answer.permissions, allowed ? { network: { enabled: true }, fileSystem: { read: ['/tmp/kona-read'], write: null, entries: [{ path: { type: 'path', path: '/tmp/kona-write' }, access: 'write' }] } } : {})
      assert.deepEqual(f.calls().find(call => call.id === 'foreign-extra' && call.result).result, { permissions: {}, scope: 'turn' })
    } finally { await f.close() }
  }
  let f = await setup()
  try {
    await f.driver.prompt('extra-unknown')
    assert(!f.items.some(item => item.state === 'pending'))
    assert(f.items.some(item => item.title === '额外权限未授予'))
    assert.deepEqual(f.calls().find(call => call.id === 'approval' && call.result).result, { permissions: {}, scope: 'turn' })
  } finally { await f.close() }
  f = await setup()
  try {
    const run = f.driver.prompt('extra-stop'); await until(() => f.items.some(item => item.state === 'pending'))
    await f.driver.stop(); await run
    assert.deepEqual(f.calls().find(call => call.id === 'approval' && call.result).result, { permissions: {}, scope: 'turn' })
    assert(f.items.some(item => item.state === 'expired'))
  } finally { await f.close() }
})

test('Codex MCP form answers remain typed, reject invalid submissions and send explicit decline or cancel', async () => {
  for (const allowed of [false, true]) {
    const f = await setup()
    try {
      const run = f.driver.prompt('mcp-form'); await until(() => f.items.some(item => item.form && item.state === 'pending'))
      const pending = f.items.filter(item => item.form && item.state === 'pending'); assert.equal(pending.length, 1)
      const requestId = pending[0]!.requestId!
      assert.throws(() => f.driver.answer({ sessionId: 's', requestId, allowed: true, formValues: { name: 'valid', count: 0 } }), /不符合/)
      assert(!f.calls().some(call => call.id === 'mcp-form' && call.result))
      f.driver.answer({ sessionId: 's', requestId, allowed, formValues: { name: 'Kona', count: '3', confirm: false, region: 'cn-south', formats: ['md'] } })
      await run
      const response = f.calls().find(call => call.id === 'mcp-form' && call.result).result
      assert.deepEqual(response, allowed ? { action: 'accept', content: { name: 'Kona', count: 3, confirm: false, region: 'cn-south', formats: ['md'] }, _meta: null } : { action: 'decline', content: null, _meta: null })
      assert.deepEqual(f.calls().find(call => call.id === 'foreign-mcp' && call.result).result, { action: 'cancel', content: null, _meta: null })
      assert.throws(() => f.driver.answer({ sessionId: 's', requestId, allowed: true, formValues: {} }), /过期/)
    } finally { await f.close() }
  }
  for (const scenario of ['mcp-url', 'mcp-unscoped', 'mcp-unsupported']) {
    const f = await setup()
    try { await f.driver.prompt(scenario); assert(!f.items.some(item => item.state === 'pending')); assert.equal(f.calls().find(call => call.id === 'mcp-form' && call.result).result.action, 'cancel') }
    finally { await f.close() }
  }
})

test('Codex MCP forms expire on resolution or stop, and changed repeated schemas cannot reuse an answer', async () => {
  for (const scenario of ['mcp-withdraw', 'mcp-stop']) {
    const f = await setup()
    try {
      const run = f.driver.prompt(scenario); await until(() => f.items.some(item => item.form && item.state === 'pending'))
      if (scenario === 'mcp-withdraw') await until(() => f.items.some(item => item.state === 'expired'))
      await f.driver.stop(); await run
      assert.equal(f.items.filter(item => item.state === 'pending').length, 1)
      assert(f.items.some(item => item.state === 'expired'))
      if (scenario === 'mcp-stop') assert.deepEqual(f.calls().find(call => call.id === 'mcp-form' && call.result).result, { action: 'cancel', content: null, _meta: null })
    } finally { await f.close() }
  }
  const f = await setup()
  try { await assert.rejects(() => f.driver.prompt('mcp-changed'), /参数已改变/); assert(f.items.some(item => item.state === 'expired')) } finally { await f.close() }
})

test('Codex tool input survives streamed output and partial completions; tool errors and empty output retain native identity', async () => {
  const f = await setup()
  try {
    await f.driver.prompt('tool-details')
    const command = f.items.filter(item => item.key === 'cmd')
    assert.equal(command[0]?.tool?.input, 'node check.mjs'); assert.equal(command[0]?.tool?.output, undefined)
    assert.deepEqual(command.at(-1)?.tool, { id: 'cmd', phase: 'complete', input: 'node check.mjs', output: 'first\nsecond\n', exitCode: 7, status: 'error', category: 'command', summary: 'node check.mjs' })
    assert.equal(command.at(-1)?.state, 'error'); assert.equal(command.at(-1)?.turnId, 'turn-1'); assert.equal(command.at(-1)?.nativeItemId, 'cmd')
    const mcp = f.items.filter(item => item.key === 'mcp').at(-1)!
    assert.equal(mcp.tool?.input, '{\n  "path": "src/entry.ts"\n}'); assert.equal(mcp.tool?.output, 'MCP_OUTPUT'); assert.equal(mcp.state, 'done')
    assert.equal(f.items.find(item => item.key === 'empty')?.tool?.output, '')
    const run = f.driver.prompt('tool-hold'); await until(() => f.items.some(item => item.key === 'cmd' && item.turnId === 'turn-2'))
    await f.driver.stop(); await run
    const newCall = f.items.filter(item => item.key === 'cmd' && item.turnId === 'turn-2')[0]!
    assert.equal(newCall.tool?.output, undefined, 'new run cannot inherit old output')
  } finally { await f.close() }
})

test('Codex runtime carries native reasoning, plan progress, web sources and final-answer phase', async () => {
  const f = await setup()
  try {
    await f.driver.prompt('presentation')
    assert(f.items.some(item => item.kind === 'thinking' && item.text === 'Checking original behavior' && item.state === 'running'))
    const plan = f.items.filter(item => item.key === 'turn-plan').at(-1)!
    assert.equal(plan.state, 'done'); assert.equal(plan.details?.steps?.[1]?.text, 'Implement')
    const web = f.items.find(item => item.key === 'web')!
    assert.equal(web.tool?.category, 'web'); assert.equal(web.tool?.links?.[0]?.url, 'https://vuejs.org/')
    const answer = f.items.filter(item => item.key === 'answer')
    assert(answer.some(item => item.state === 'running' && item.messagePhase === 'final_answer'))
    assert.equal(answer.at(-1)?.text, 'Final answer')
  } finally { await f.close() }
})
