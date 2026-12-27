import test from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { Manager } from '@kona/service/manager'
import { Store } from '@kona/service/store'
import { createHash } from 'node:crypto'
import { linkedImagePath, readLinkedImage } from '@kona/service/files'
import { linkedImageTarget, linksToImage } from '@kona/service/linked-images'
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII='
const fixture = (name: string) => new URL(`../../../tests/fixtures/${name}`, import.meta.url)

test('a linked image must be an explicit Markdown link to exactly that path; prose mentions do not count', () => {
  assert(linksToImage('[主图](/a/b.png)', '/a/b.png'))
  assert(linksToImage('![主图](</a b/文案.png>)', '/a b/文案.png'))
  assert(linksToImage('[文案](/a/%E6%96%87%E6%A1%88.png)', '/a/文案.png'))
  assert(linksToImage('[主图](file:///a/b.png)', '/a/b.png'))
  assert(linksToImage('[主图]: </a/b.png>\n\nsee [主图]', '/a/b.png'))
  assert(linksToImage('<img src="/a/b.png" alt="x">', '/a/b.png'))
  assert(linksToImage('<IMG SRC="/a/b.png" alt="x">', '/a/b.png'))
  assert(!linksToImage('<IMG SRC="/A/B.PNG" alt="x">', '/a/b.png'))
  assert.equal(linkedImageTarget('/repo', '/a/dir/../b.png'), '/a/b.png')
  assert(linksToImage('[图](../promo/b.png)', '../promo/b.png'))
  assert(!linksToImage('see /a/b.png for details', '/a/b.png'))
  assert(!linksToImage('[x](/a/b.png.extra)', '/a/b.png'))
  assert(!linksToImage('[x](/a/b.png/other)', '/a/b.png'))
  assert(!linksToImage('[x](https://example.invalid/a/b.png)', '/a/b.png'))
  assert(!linksToImage('[x](/a/b.png)', '/a/c.png'))
  assert(!linksToImage(undefined as unknown as string, '/a/b.png'))
  assert(!linksToImage('[x](/a/b.png)', '\ud800'))
})

test('reading a linked image accepts bounded raster files only and refuses symlinks, relative paths and oversized files', async t => {
  const home = mkdtempSync(join(tmpdir(), 'kona-linked-image-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const image = join(home, '01-hero.png'); writeFileSync(image, Buffer.from(png, 'base64'))
  const preview = await readLinkedImage(image)
  assert.equal(preview.kind, 'image'); assert.equal(preview.path, '01-hero.png')
  writeFileSync(join(home, 'text.png'), 'private text')
  symlinkSync(image, join(home, 'link.png'))
  writeFileSync(join(home, 'big.png'), Buffer.alloc(5 * 1024 * 1024 + 1))
  writeFileSync(join(home, 'vector.svg'), '<svg xmlns="http://www.w3.org/2000/svg"></svg>')
  const svgRev = createHash('sha256').update('<svg xmlns="http://www.w3.org/2000/svg"></svg>').digest('hex')
  for (const path of [join(home, 'text.png'), join(home, 'link.png'), join(home, 'big.png'), join(home, 'missing.png'), join(home, 'vector.svg')]) await assert.rejects(readLinkedImage(path))
  await assert.rejects(linkedImagePath(join(home, 'vector.svg'), svgRev), /图片文件已变化/)
  await assert.rejects(readLinkedImage('relative.png'), /路径无效/)
})

test('linked image RPC re-reads the conversation record and only reads images an assistant or user message links', async t => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'kona-linked-image-rpc-'))), cwd = join(home, 'project'), href = join(home, 'promo', '01-hero.png')
  mkdirSync(cwd); mkdirSync(dirname(href)); writeFileSync(href, Buffer.from(png, 'base64'))
  const store = new Store(join(home, 'data')), manager = new Manager(store, () => {})
  t.after(async () => { await manager.close(); rmSync(home, { recursive: true, force: true }) })
  const project = store.addProject(cwd), session = store.createSession(project.id, 'zcode', '', { cwd, baseCommit: null, worktree: false })
  const run = store.startRun(session.id, '写文案', [])
  store.put({ id: 'linked', sessionId: session.id, runId: run, kind: 'assistant', title: '', text: `配图：[主图](<${href}>)`, state: 'done', createdAt: 1 })
  store.put({ id: 'mentioned', sessionId: session.id, runId: run, kind: 'tool', title: 'ls', text: `[主图](<${href}>)`, state: 'done', createdAt: 2, tool: { phase: 'complete' } })
  store.endRun(run, 'completed'); store.state(session.id, 'idle')
  const preview = await manager.readLinkedImage(session.id, 'linked', href)
  assert.equal(preview.kind, 'image'); assert.equal(preview.path, '01-hero.png')
  assert.equal(await manager.imagePath({ kind: 'linked', sessionId: session.id, itemId: 'linked', href, revision: preview.revision }), href)
  await assert.rejects(manager.readLinkedImage(session.id, 'linked', join(home, 'promo', '02-split.png')), /没有这条图片链接/)
  await assert.rejects(manager.readLinkedImage(session.id, 'mentioned', href), /没有这条图片链接/)
  await assert.rejects(manager.readLinkedImage(session.id, 'missing-item', href), /没有这条图片链接/)
  await assert.rejects(manager.readLinkedImage(session.id, 'linked', 'https://example.invalid/a.png'), /没有这条图片链接/)
  writeFileSync(href, Buffer.concat([Buffer.from(png, 'base64'), Buffer.from([0])]))
  await assert.rejects(manager.imagePath({ kind: 'linked', sessionId: session.id, itemId: 'linked', href, revision: preview.revision }), /图片文件已变化/)
})

test('native history re-reads the linked message for ZCode and Codex; other readers keep the reference unreadable', async t => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'kona-linked-image-native-'))), cwd = join(home, 'project'), other = join(home, 'other'), image = join(home, 'shot.png')
  mkdirSync(cwd); mkdirSync(other); writeFileSync(image, Buffer.from(png, 'base64'))
  const summary = (id: string, path: string) => ({ sessionId: id, title: id, createdAt: 1, updatedAt: 2, status: 'idle', sessionKind: 'interactive', workspace: { workspacePath: path } })
  writeFileSync(join(cwd, '.zcode-history-fixture.json'), JSON.stringify({ sessions: [summary('zsource', cwd), summary('zoutside', other)], messages: {
    zsource: [{ info: { messageId: 'zm', sessionId: 'zsource', role: 'assistant', time: { created: 1 } }, parts: [{ type: 'text', partId: 'zp', sessionId: 'zsource', text: `[shot](<${image}>)` }] }],
  } }))
  writeFileSync(join(cwd, '.native-history-fixture.json'), JSON.stringify({ threads: [{ id: 'cthread', cwd, name: 'Codex', preview: '', createdAt: 1, updatedAt: 2, status: { type: 'notLoaded' } }],
    items: { cthread: [{ turnId: 'cturn', item: { id: 'cm', type: 'agentMessage', text: `[shot](<${image}>)` } }] } }))
  const zcode = join(home, 'zcode'), codex = join(home, 'codex')
  copyFileSync(fixture('zcode-history-agent.mjs'), zcode); copyFileSync(fixture('codex-history-agent.mjs'), codex); chmodSync(zcode, 0o755); chmodSync(codex, 0o755)
  const store = new Store(join(home, 'data')), manager = new Manager(store, () => {})
  t.after(async () => { await manager.close(); rmSync(home, { recursive: true, force: true }) })
  await manager.configureAgent('zcode', zcode); await manager.configureAgent('codex', codex)
  const project = await manager.addProject(cwd)
  const zsession = await manager.linkNativeSession({ projectId: project.id, agentId: 'zcode', nativeId: 'zsource' })
  const csession = await manager.linkNativeSession({ projectId: project.id, agentId: 'codex', nativeId: 'cthread' })
  const claude = store.linkNative(project.id, 'claude', 'claude-native', 'Claude')
  assert.equal((await manager.readLinkedImage(zsession.id, 'native:zm:zp', image)).kind, 'image')
  await assert.rejects(manager.readLinkedImage(zsession.id, 'native:zm:zp', join(home, 'other.png')), /没有这条图片链接/)
  await assert.rejects(manager.readLinkedImage(zsession.id, 'native:zm:other', image), /没有这条图片链接/)
  assert.equal((await manager.readLinkedImage(csession.id, 'native:cturn:cm', image)).kind, 'image')
  await assert.rejects(manager.readLinkedImage(csession.id, 'native:cturn:missing', image))
  await assert.rejects(manager.readLinkedImage(claude.id, 'native:cm:cm', image), /没有这条图片链接/)
})

test('reading multiple linked images from the same native item coalesces the item text lookup', async t => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'kona-linked-image-coalesce-'))), cwd = join(home, 'project')
  const imgA = join(home, 'a.png'), imgB = join(home, 'b.png'), imgC = join(home, 'c.png')
  mkdirSync(cwd)
  for (const file of [imgA, imgB, imgC]) writeFileSync(file, Buffer.from(png, 'base64'))
  const summary = { sessionId: 'zmulti', title: 'multi', createdAt: 1, updatedAt: 2, status: 'idle', sessionKind: 'interactive', workspace: { workspacePath: cwd } }
  writeFileSync(join(cwd, '.zcode-history-fixture.json'), JSON.stringify({ sessions: [summary], messages: {
    zmulti: [{ info: { messageId: 'zm', sessionId: 'zmulti', role: 'assistant', time: { created: 1 } }, parts: [{ type: 'text', partId: 'zp', sessionId: 'zmulti', text: `[a](<${imgA}>) → [b](<${imgB}>) → [c](<${imgC}>)` }] }],
  } }))
  const zcode = join(home, 'zcode')
  copyFileSync(fixture('zcode-history-agent.mjs'), zcode); chmodSync(zcode, 0o755)
  const store = new Store(join(home, 'data')), manager = new Manager(store, () => {})
  t.after(async () => { await manager.close(); rmSync(home, { recursive: true, force: true }) })
  await manager.configureAgent('zcode', zcode)
  const project = await manager.addProject(cwd)
  const session = await manager.linkNativeSession({ projectId: project.id, agentId: 'zcode', nativeId: 'zmulti' })
  const callsPath = join(cwd, '.zcode-history-calls.jsonl')
  const results = await Promise.all([imgA, imgB, imgC].map(href => manager.readLinkedImage(session.id, 'native:zm:zp', href)))
  assert.deepEqual(results.map(item => item.kind), ['image', 'image', 'image'])
  const calls = readFileSync(callsPath, 'utf8').trim().split('\n').map(line => JSON.parse(line))
  const messageReads = calls.filter(call => call.method === 'session/messages')
  assert.equal(messageReads.length, 1, 'all 3 parallel linked-image reads share a single native history lookup')
})
