import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { Store } from '../src/service/store.ts'
import { importAttachment, resolveAttachmentMedia } from '../src/service/attachments.ts'
import { CodexDriver } from '../src/service/agents/codex.ts'
import { ClaudeDriver } from '../src/service/agents/claude.ts'
import { acpModeForExecution } from '../src/service/agents/acp.ts'
import { PI_POLICY_SOURCE } from '../src/service/agents/pi-policy.ts'
import type { AgentConnection, Frame } from '../src/service/agents/json-process.ts'

// Minimal valid 1x1 PNG
const PNG_BYTES = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2dIAAAAASUVORK5CYII=',
  'base64',
)

class FakeConnection extends EventEmitter implements AgentConnection {
  alive = true
  stderr = ''
  closed = Promise.resolve()
  requests: Array<{ method: string; params: Frame }> = []
  sent: Frame[] = []
  constructor(private responder: (method: string, params: Frame) => Frame) { super() }
  send(frame: Frame): void { this.sent.push(frame) }
  async request(method: string, params: Frame): Promise<Frame> {
    this.requests.push({ method, params })
    return this.responder(method, params)
  }
  kill(): void { this.alive = false }
}

test('resolveAttachmentMedia separates raster images for native multimodal blocks while keeping non-image file context', async () => {
  const home = mkdtempSync(join(tmpdir(), 'kona-media-'))
  const store = new Store(home)
  try {
    const img = await importAttachment(store, { name: 'shot.png', data: PNG_BYTES.toString('base64') })
    const doc = await importAttachment(store, { name: 'notes.txt', data: Buffer.from('hello').toString('base64') })
    const media = await resolveAttachmentMedia(store, [img, doc])

    assert.equal(media.images.length, 1)
    assert.equal(media.images[0]?.name, 'shot.png')
    assert.equal(media.images[0]?.mime, 'image/png')
    assert.equal(media.images[0]?.data, PNG_BYTES.toString('base64'))
    assert.ok(media.images[0]?.path.endsWith('shot.png'))
    assert.ok(media.fileContext.includes('notes.txt'))
    assert.ok(!media.fileContext.includes('shot.png'))
    assert.ok(media.allContext.includes('notes.txt'))
    assert.ok(media.allContext.includes('shot.png'))
  } finally {
    store.close()
    rmSync(home, { recursive: true, force: true })
  }
})

test('CodexDriver sends localImage items in turn/start and uses read-only sandbox in plan mode', async () => {
  const conn = new FakeConnection((method, _params) => {
    if (method === 'initialize') return {}
    if (method === 'thread/start') return { thread: { id: 'thr-1' } }
    if (method === 'thread/read') return { thread: { id: 'thr-1', cwd: '/tmp', status: { type: 'idle' } } }
    if (method === 'turn/start') {
      queueMicrotask(() => conn.emit('frame', { method: 'turn/completed', params: { threadId: 'thr-1', turn: { id: 'turn-1', status: 'completed' } } }))
      return { turn: { id: 'turn-1' } }
    }
    return {}
  })
  const driver = new CodexDriver({ command: 'codex', cwd: '/tmp', nativeId: null, model: '', executionMode: 'plan' }, () => {}, conn)
  await driver.ready()

  const threadStart = conn.requests.find(r => r.method === 'thread/start')
  assert.equal(threadStart?.params.sandbox, 'read-only')

  await driver.prompt('看下这张图', undefined, [{
    id: 'img-1', name: 'shot.png', path: '/tmp/shot.png', mime: 'image/png', data: PNG_BYTES.toString('base64'),
  }])
  const turnStart = conn.requests.find(r => r.method === 'turn/start')
  assert.deepEqual(turnStart?.params.input, [
    { type: 'text', text: '看下这张图', text_elements: [] },
    { type: 'localImage', path: '/tmp/shot.png' },
  ])
  driver.dispose()
})

test('ClaudeDriver passes --permission-mode plan and sends Anthropic base64 image content blocks', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kona-claude-stub-'))
  const stub = join(dir, 'claude-stub.mjs')
  const capturedPath = join(dir, 'captured.json')
  writeFileSync(stub, `#!/usr/bin/env node
import { writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
const captured = { argv: process.argv.slice(2), messages: [] };
const rl = createInterface({ input: process.stdin });
rl.on('line', line => {
  if (!line.trim()) return;
  const msg = JSON.parse(line);
  captured.messages.push(msg);
  writeFileSync(${JSON.stringify(capturedPath)}, JSON.stringify(captured));
  if (msg.type === 'control_request' && msg.request?.subtype === 'initialize') {
    process.stdout.write(JSON.stringify({ type: 'control_response', response: { subtype: 'success', request_id: msg.request_id, response: { models: [] } } }) + '\\n');
  } else if (msg.type === 'user') {
    process.stdout.write(JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: 'ok' }) + '\\n');
  }
});
`)
  chmodSync(stub, 0o755)

  const driver = new ClaudeDriver({ command: stub, cwd: dir, nativeId: null, model: '', executionMode: 'plan' }, () => {})
  try {
    await driver.ready()
    await driver.prompt('分析截图', [{
      id: 'img-1', name: 'shot.png', path: '/tmp/shot.png', mime: 'image/png', data: PNG_BYTES.toString('base64'),
    }])
    const { readFileSync } = await import('node:fs')
    const captured = JSON.parse(readFileSync(capturedPath, 'utf8'))
    const modeIdx = captured.argv.indexOf('--permission-mode')
    assert.ok(modeIdx >= 0)
    assert.equal(captured.argv[modeIdx + 1], 'plan')
    const userMsg = captured.messages.find((m: { type?: string }) => m.type === 'user')
    assert.deepEqual(userMsg.message.content, [
      { type: 'image', source: { type: 'base64', media_type: 'image/png', data: PNG_BYTES.toString('base64') } },
      { type: 'text', text: '分析截图' },
    ])
  } finally {
    driver.dispose()
    await driver.process.closed
    rmSync(dir, { recursive: true, force: true })
  }
})

test('PI_POLICY_SOURCE handles plan block and full-access pass-through', () => {
  assert.ok(PI_POLICY_SOURCE.includes("process.env.KONA_EXECUTION_MODE === 'plan'"))
  assert.ok(PI_POLICY_SOURCE.includes("process.env.KONA_EXECUTION_MODE === 'full-access'"))
})

test('CodexDriver uses danger-full-access sandbox and approvalPolicy never in full-access mode', async () => {
  const conn = new FakeConnection(method => {
    if (method === 'initialize') return {}
    if (method === 'thread/start') return { thread: { id: 'thr-full' } }
    return {}
  })
  const driver = new CodexDriver({ command: 'codex', cwd: '/tmp', nativeId: null, model: '', executionMode: 'full-access' }, () => {}, conn)
  await driver.ready()
  const threadStart = conn.requests.find(r => r.method === 'thread/start')
  assert.equal(threadStart?.params.sandbox, 'danger-full-access')
  assert.equal(threadStart?.params.approvalPolicy, 'never')
  driver.dispose()
})

test('ClaudeDriver passes bypassPermissions and --allow-dangerously-skip-permissions in full-access mode', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kona-claude-full-'))
  const stub = join(dir, 'claude-stub.mjs')
  const capturedPath = join(dir, 'captured.json')
  writeFileSync(stub, `#!/usr/bin/env node
import { writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
writeFileSync(${JSON.stringify(capturedPath)}, JSON.stringify({ argv: process.argv.slice(2) }));
const rl = createInterface({ input: process.stdin });
rl.on('line', line => {
  if (!line.trim()) return;
  const msg = JSON.parse(line);
  if (msg.type === 'control_request' && msg.request?.subtype === 'initialize') {
    process.stdout.write(JSON.stringify({ type: 'control_response', response: { subtype: 'success', request_id: msg.request_id, response: { models: [] } } }) + '\\n');
  }
});
`)
  chmodSync(stub, 0o755)
  const driver = new ClaudeDriver({ command: stub, cwd: dir, nativeId: null, model: '', executionMode: 'full-access' }, () => {})
  try {
    await driver.ready()
    const { readFileSync } = await import('node:fs')
    const captured = JSON.parse(readFileSync(capturedPath, 'utf8'))
    const idx = captured.argv.indexOf('--permission-mode')
    assert.ok(idx >= 0)
    assert.equal(captured.argv[idx + 1], 'bypassPermissions')
    assert.ok(captured.argv.includes('--allow-dangerously-skip-permissions'))
  } finally {
    driver.dispose()
    await driver.process.closed
    rmSync(dir, { recursive: true, force: true })
  }
})

test('acpModeForExecution negotiates advertised ACP modes and falls back safely to default', () => {
  const rich = [{ id: 'default' }, { id: 'plan' }, { id: 'bypassPermissions' }]
  assert.equal(acpModeForExecution(rich, 'default'), 'default')
  assert.equal(acpModeForExecution(rich, 'auto'), 'default')
  assert.equal(acpModeForExecution(rich, 'plan'), 'plan')
  assert.equal(acpModeForExecution(rich, 'full-access'), 'bypassPermissions')

  const yolo = [{ id: 'default' }, { id: 'yolo' }]
  assert.equal(acpModeForExecution(yolo, 'full-access'), 'yolo')
  assert.equal(acpModeForExecution(yolo, 'plan'), 'default')

  const minimal = [{ id: 'default' }]
  assert.equal(acpModeForExecution(minimal, 'full-access'), 'default')
  assert.equal(acpModeForExecution(undefined, 'full-access'), null)
})
