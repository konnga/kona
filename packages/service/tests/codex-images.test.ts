import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, mkdirSync, copyFileSync, chmodSync, realpathSync, rmSync, symlinkSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { codexHistoryItem, CodexHistory } from '@kona/service/agents/codex-history'
import { codexImages, readCodexImage } from '@kona/service/agents/codex-images'
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII='

test('Codex user and imageView items retain image references without exposing source paths as content', () => {
  const item = codexHistoryItem('thread', 'turn', { id: 'user', type: 'userMessage', content: [
    { type: 'text', text: 'Look at this' }, { type: 'localImage', path: '/tmp/cat.png' }, { type: 'image', url: `data:image/png;base64,${png}` },
  ] }, 1)
  assert.equal(item.text, 'Look at this')
  assert.deepEqual(item.images, [{ index: 0, name: 'cat.png' }, { index: 1, name: '图片 2' }])
  const viewed = codexHistoryItem('thread', 'turn', { id: 'image', type: 'imageView', path: '/tmp/cat.png' }, 2)
  assert.equal(viewed.presentation, 'image'); assert.equal(viewed.text, ''); assert.equal(viewed.images?.length, 1)
})

test('image content only accepts bounded raster bytes and refuses remote URLs, text and symlinks', async t => {
  const home = mkdtempSync(join(tmpdir(), 'kona-native-image-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const image = join(home, 'image.png'); writeFileSync(image, Buffer.from(png, 'base64'))
  const value = await readCodexImage({ type: 'imageView', path: image }, 0)
  assert.equal(value.kind, 'image')
  writeFileSync(join(home, 'text.png'), 'private text')
  symlinkSync(image, join(home, 'link.png'))
  for (const path of [join(home, 'text.png'), join(home, 'link.png')]) await assert.rejects(readCodexImage({ type: 'imageView', path }, 0))
  await assert.rejects(readCodexImage({ type: 'userMessage', content: [{ type: 'image', url: 'https://example.invalid/image.png' }] }, 0), /远程/)
  assert.equal((await readCodexImage({ type: 'userMessage', content: [{ type: 'image', url: `data:image/png;base64,${png}` }] }, 0)).fileBacked, false)
  await assert.rejects(readCodexImage({ type: 'userMessage', content: [{ type: 'image', url: 'data:image/svg+xml;base64,PHN2Zz4=' }] }, 0))
  assert.deepEqual(codexImages({ type: 'agentMessage', text: image }), [])
})

test('native image RPC verifies project, thread, turn, item and index before reading a native source', async t => {
  const home = mkdtempSync(join(tmpdir(), 'kona-native-image-rpc-')), cwd = join(home, 'project'), command = join(home, 'codex')
  mkdirSync(cwd); copyFileSync(new URL('../../../tests/fixtures/codex-history-agent.mjs', import.meta.url), command); chmodSync(command, 0o755)
  const image = join(home, 'clipboard.png'); writeFileSync(image, Buffer.from(png, 'base64'))
  writeFileSync(join(cwd, '.native-history-fixture.json'), JSON.stringify({ threads: [
    { id: 'native', cwd, name: 'Image', preview: '', createdAt: 1, updatedAt: 2, status: { type: 'notLoaded' } },
    { id: 'foreign', cwd: home, name: 'Other', preview: '', createdAt: 1, updatedAt: 2, status: { type: 'notLoaded' } },
  ], items: { native: [{ turnId: 'turn', item: { type: 'imageView', id: 'item', path: image } }] } }))
  const reader = new CodexHistory(command, cwd)
  t.after(async () => { await reader.close(); rmSync(home, { recursive: true, force: true }) })
  const preview = await reader.image('native', 'turn', 'item', 0)
  assert.equal(preview.kind, 'image')
  assert.equal(preview.fileBacked, true)
  assert.equal(await reader.imagePath('native', 'turn', 'item', 0, preview.revision), realpathSync(image))
  await assert.rejects(reader.imagePath('foreign', 'turn', 'item', 0, preview.revision), /不属于/)
  const request = reader.process.request.bind(reader.process)
  t.mock.method(reader.process, 'request', (method, ...args) => method === 'thread/turns/list' ? Promise.reject(new Error('Agent 请求超时：thread/turns/list')) : request(method, ...args))
  const history = await reader.read('native')
  assert.equal(history.items[0]?.presentation, 'image', 'unavailable turn metadata must not hide the readable transcript')
  await assert.rejects(reader.image('foreign', 'turn', 'item', 0), /不属于/)
  await assert.rejects(reader.image('native', 'wrong-turn', 'item', 0), /不存在/)
  await assert.rejects(reader.image('native', 'turn', 'wrong-item', 0), /不存在/)
  await assert.rejects(reader.image('native', 'turn', 'item', 1), /未提供/)
  writeFileSync(image, Buffer.concat([Buffer.from(png, 'base64'), Buffer.from([0])]))
  await assert.rejects(reader.imagePath('native', 'turn', 'item', 0, preview.revision), /图片文件已变化/)
})
