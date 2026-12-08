import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { listFiles, readWorkspaceFile, searchFiles } from '../src/service/files.ts'
test('file browsing is lazy and bounded, preserves paths and contents, and distinguishes binary/raster files', async () => {
  const root = mkdtempSync(join(tmpdir(), 'kona-files-'))
  try {
    mkdirSync(join(root, 'src')); mkdirSync(join(root, '.git')); writeFileSync(join(root, '.env'), 'hidden')
    const path = 'src/name\n[1].ts', source = 'const value = "<&>"\r\n// no final newline'
    writeFileSync(join(root, path), source)
    let listing = await listFiles(root, '', false)
    assert.deepEqual(listing.entries.map(entry => entry.name), ['src']); assert.equal(listing.truncated, false)
    listing = await listFiles(root, '', true); assert.deepEqual(listing.entries.map(entry => entry.name), ['src', '.env'])
    const preview = await readWorkspaceFile(root, path); assert.equal(preview.kind, 'text'); if (preview.kind === 'text') assert.equal(preview.text, source)
    writeFileSync(join(root, path), 'changed'); assert.notEqual((await readWorkspaceFile(root, path)).revision, preview.revision)
    writeFileSync(join(root, 'binary'), Buffer.from([0, 255, 1])); assert.equal((await readWorkspaceFile(root, 'binary')).kind, 'unsupported')
    writeFileSync(join(root, 'utf16'), Buffer.from([255, 254, 65, 0])); assert.equal((await readWorkspaceFile(root, 'utf16')).kind, 'unsupported')
    writeFileSync(join(root, 'tiny.png'), Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jYuoAAAAASUVORK5CYII=', 'base64'))
    const image = await readWorkspaceFile(root, 'tiny.png'); assert.equal(image.kind, 'image'); if (image.kind === 'image') assert.equal(image.mime, 'image/png')
    writeFileSync(join(root, 'large.txt'), 'x'.repeat(1024 * 1024 + 1)); assert.equal((await readWorkspaceFile(root, 'large.txt')).kind, 'unsupported')
    writeFileSync(join(root, 'oversized'), Buffer.alloc(5 * 1024 * 1024 + 1)); await assert.rejects(() => readWorkspaceFile(root, 'oversized'), /5 MB/)
    mkdirSync(join(root, 'many')); for (let i = 0; i < 1001; i++) writeFileSync(join(root, 'many', `${i}.txt`), '')
    const many = await listFiles(root, 'many', false); assert.equal(many.truncated, true); assert.equal(many.entries.length, 1000)
  } finally { rmSync(root, { recursive: true, force: true }) }
})
test('file reads reject traversal, git internals, symlink files and symlink ancestors, including links within workspace', async () => {
  const home = mkdtempSync(join(tmpdir(), 'kona-files-boundary-')), root = join(home, 'repo'); mkdirSync(root)
  try {
    writeFileSync(join(home, 'secret'), 'outside'); writeFileSync(join(root, 'safe.txt'), 'inside'); mkdirSync(join(root, '.git')); writeFileSync(join(root, '.git/config'), 'private')
    symlinkSync(join(home, 'secret'), join(root, 'external')); symlinkSync('safe.txt', join(root, 'internal')); symlinkSync(home, join(root, 'parent'))
    for (const path of ['../secret', '/etc/passwd', '.git/config', './safe.txt', 'parent/secret', 'external', 'internal']) await assert.rejects(() => readWorkspaceFile(root, path), /路径无效|软链接/)
    await assert.rejects(() => listFiles(root, 'parent', false), /软链接/)
    const listing = await listFiles(root, '', false)
    assert.equal(listing.entries.find(entry => entry.name === 'external')?.kind, 'symlink')
    assert.equal((await readWorkspaceFile(root, 'safe.txt')).kind, 'text')
  } finally { rmSync(home, { recursive: true, force: true }) }
})

test('filename search traverses safe directories, skips links and generated folders, and reports capped results', async () => {
  const home = mkdtempSync(join(tmpdir(), 'kona-search-')), root = join(home, 'repo'); mkdirSync(root)
  try {
    mkdirSync(join(root, 'src')); mkdirSync(join(root, 'node_modules')); mkdirSync(join(root, '.git'))
    writeFileSync(join(root, 'src/Main.ts'), 'source'); writeFileSync(join(root, 'node_modules/Main.ts'), 'dependency')
    writeFileSync(join(root, '.git/Main.ts'), 'private'); writeFileSync(join(home, 'outside-main.ts'), 'outside')
    symlinkSync(home, join(root, 'linked')); symlinkSync(join(home, 'outside-main.ts'), join(root, 'linked-main.ts'))
    assert.deepEqual(await searchFiles(root, 'MAIN'), { paths: ['src/Main.ts'], truncated: false })
    assert.deepEqual((await searchFiles(root, 'src/main')).paths, ['src/Main.ts'])
    await assert.rejects(() => searchFiles(root, ' ')); await assert.rejects(() => searchFiles(root, 'a'.repeat(257)))
    for (let i = 0; i < 100; i++) writeFileSync(join(root, 'src', `match-${i}.txt`), '')
    const result = await searchFiles(root, 'match-'); assert.equal(result.paths.length, 80); assert.equal(result.truncated, true)
  } finally { rmSync(home, { recursive: true, force: true }) }
})
