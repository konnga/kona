import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { copyWorkspaceEntry, createWorkspaceEntry, listFiles, moveWorkspaceEntry, readWorkspaceFile, renameWorkspaceEntry, resolveWorkspaceDeletePath, resolveWorkspaceRevealPath, searchFiles } from '../src/service/files.ts'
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

test('workspace entry create, rename, reveal and delete path resolution enforce workspace boundaries', async () => {
  const home = mkdtempSync(join(tmpdir(), 'kona-files-mutate-')), root = join(home, 'repo'); mkdirSync(root)
  try {
    const dir = await createWorkspaceEntry(root, '', 'notes', 'directory')
    assert.deepEqual(dir, { name: 'notes', path: 'notes', kind: 'directory' })
    const file = await createWorkspaceEntry(root, 'notes', 'todo.md', 'file')
    assert.deepEqual(file, { name: 'todo.md', path: 'notes/todo.md', kind: 'file' })
    assert.equal(existsSync(join(root, 'notes/todo.md')), true)
    await assert.rejects(() => createWorkspaceEntry(root, 'notes', 'todo.md', 'file'), /已存在/)
    for (const bad of ['..', '.', '.git', 'a/b', '.kona-save-x', ' leading']) {
      await assert.rejects(() => createWorkspaceEntry(root, '', bad, 'file'), /有效名称|保留|不支持/)
    }

    const renamed = await renameWorkspaceEntry(root, 'notes/todo.md', 'done.md')
    assert.deepEqual(renamed, { name: 'done.md', path: 'notes/done.md', kind: 'file' })
    assert.equal(existsSync(join(root, 'notes/todo.md')), false)
    assert.equal(existsSync(join(root, 'notes/done.md')), true)
    await assert.rejects(() => renameWorkspaceEntry(root, 'notes/done.md', 'done.md'), /相同/)

    const renamedDir = await renameWorkspaceEntry(root, 'notes', 'docs')
    assert.deepEqual(renamedDir, { name: 'docs', path: 'docs', kind: 'directory' })
    assert.equal(existsSync(join(root, 'docs/done.md')), true)

    const canonicalRoot = realpathSync(root)
    assert.equal(await resolveWorkspaceRevealPath(root, ''), canonicalRoot)
    assert.equal(await resolveWorkspaceRevealPath(root, 'docs/done.md'), join(canonicalRoot, 'docs/done.md'))
    assert.equal(await resolveWorkspaceDeletePath(root, 'docs/done.md'), join(canonicalRoot, 'docs/done.md'))

    symlinkSync(home, join(root, 'ext-dir'))
    assert.equal(await resolveWorkspaceRevealPath(root, 'ext-dir'), join(canonicalRoot, 'ext-dir'))
    await assert.rejects(() => resolveWorkspaceDeletePath(root, 'ext-dir'), /软链接/)
    await assert.rejects(() => resolveWorkspaceDeletePath(root, ''), /路径无效/)
    await assert.rejects(() => createWorkspaceEntry(root, 'ext-dir', 'x.txt', 'file'), /软链接/)
  } finally { rmSync(home, { recursive: true, force: true }) }
})

test('workspace entry copy and move support VS Code duplicate naming, recursive directories, and safety boundaries', async () => {
  const home = mkdtempSync(join(tmpdir(), 'kona-files-copy-')), root = join(home, 'repo'); mkdirSync(root)
  try {
    mkdirSync(join(root, 'src/nested'), { recursive: true })
    mkdirSync(join(root, 'dest'))
    writeFileSync(join(root, 'src/app.ts'), 'export const x = 1\n')
    writeFileSync(join(root, 'src/.env'), 'SECRET=1\n')
    writeFileSync(join(root, 'src/nested/util.ts'), 'export const u = 2\n')

    // Same-folder duplicate naming: app.ts -> app copy.ts -> app copy 2.ts -> copying copy -> app copy 3.ts
    const copy1 = await copyWorkspaceEntry(root, 'src/app.ts', 'src')
    assert.deepEqual(copy1, { name: 'app copy.ts', path: 'src/app copy.ts', kind: 'file' })
    assert.equal(readFileSync(join(root, copy1.path), 'utf8'), 'export const x = 1\n')
    const copy2 = await copyWorkspaceEntry(root, 'src/app.ts', 'src')
    assert.deepEqual(copy2, { name: 'app copy 2.ts', path: 'src/app copy 2.ts', kind: 'file' })
    const copy3 = await copyWorkspaceEntry(root, 'src/app copy.ts', 'src')
    assert.deepEqual(copy3, { name: 'app copy 3.ts', path: 'src/app copy 3.ts', kind: 'file' })

    // Dotfile copy preserves leading dot
    const envCopy = await copyWorkspaceEntry(root, 'src/.env', 'src')
    assert.deepEqual(envCopy, { name: '.env copy', path: 'src/.env copy', kind: 'file' })

    // Cross-folder copy keeps original name, second paste appends copy
    const destCopy1 = await copyWorkspaceEntry(root, 'src/app.ts', 'dest')
    assert.deepEqual(destCopy1, { name: 'app.ts', path: 'dest/app.ts', kind: 'file' })
    const destCopy2 = await copyWorkspaceEntry(root, 'src/app.ts', 'dest')
    assert.deepEqual(destCopy2, { name: 'app copy.ts', path: 'dest/app copy.ts', kind: 'file' })

    // Recursive directory copy & descendant rejection
    const dirCopy = await copyWorkspaceEntry(root, 'src/nested', 'dest')
    assert.deepEqual(dirCopy, { name: 'nested', path: 'dest/nested', kind: 'directory' })
    assert.equal(readFileSync(join(root, 'dest/nested/util.ts'), 'utf8'), 'export const u = 2\n')
    await assert.rejects(() => copyWorkspaceEntry(root, 'src', 'src/nested'), /自身或子目录/)

    // Symlink inside copied directory is rejected
    mkdirSync(join(root, 'with-link'))
    symlinkSync(join(root, 'src/app.ts'), join(root, 'with-link/link.ts'))
    await assert.rejects(() => copyWorkspaceEntry(root, 'with-link', 'dest'), /软链接/)

    // Move file and folder, same-dir no-op, collision and descendant rejection
    const noopMove = await moveWorkspaceEntry(root, 'src/app.ts', 'src')
    assert.deepEqual(noopMove, { name: 'app.ts', path: 'src/app.ts', kind: 'file' })
    await assert.rejects(() => moveWorkspaceEntry(root, 'src/app.ts', 'dest'), /已存在/)
    const movedFile = await moveWorkspaceEntry(root, 'src/app copy 3.ts', 'dest')
    assert.deepEqual(movedFile, { name: 'app copy 3.ts', path: 'dest/app copy 3.ts', kind: 'file' })
    assert.equal(existsSync(join(root, 'src/app copy 3.ts')), false)
    assert.equal(existsSync(join(root, 'dest/app copy 3.ts')), true)
    await assert.rejects(() => moveWorkspaceEntry(root, 'src', 'src/nested'), /自身或子目录/)
  } finally { rmSync(home, { recursive: true, force: true }) }
})
