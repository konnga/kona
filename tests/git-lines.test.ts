import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { gitState, gitPreview, gitApplyLines, gitCommit } from '../src/service/git/workspace.ts'
import type { GitPreview, GitSide } from '../src/shared/git.ts'
function fixture(content = 'start\nold-a\nold-b\nend\n', name = 'file.txt') {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'kona-git-lines-'))), cwd = join(home, 'repo'); mkdirSync(cwd)
  const git = (args: string[], directory = cwd) => execFileSync('git', ['--literal-pathspecs', ...args], { cwd: directory, encoding: 'utf8', stdio: 'pipe', env: { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null' } })
  git(['init', '-qb', 'main']); git(['config', 'user.name', 'Kona Lines Test']); git(['config', 'user.email', 'test@example.invalid']); git(['config', 'commit.gpgsign', 'false']); git(['config', 'core.hooksPath', '/dev/null'])
  writeFileSync(join(cwd, name), content); writeFileSync(join(cwd, 'other.txt'), 'other\n'); git(['add', '.']); git(['commit', '-qm', 'base'])
  return { home, cwd, name, git, write: (value: string) => writeFileSync(join(cwd, name), value), index: () => git(['show', `:${name}`]), clean: () => rmSync(home, { recursive: true, force: true }) }
}
async function preview(cwd: string, name: string, side: GitSide = 'unstaged') { const state = await gitState(cwd); return gitPreview(cwd, name, side, state.revision) }
function ids(value: GitPreview, texts: string[]) { const rows = value.patch.split('\n'); return texts.map(text => { const line = value.lines.find(line => rows[line.patchLine] === text); assert(line, `missing ${text}`); return line.id }) }

test('individual +/- selections within one hunk preserve partial index, working bytes and commit only chosen changes', async () => {
  const f = fixture()
  try {
    writeFileSync(join(f.cwd, 'other.txt'), 'already staged\n'); f.git(['add', 'other.txt'])
    const work = 'start\nnew-a\nnew-b\nend\n'; f.write(work)
    let p = await preview(f.cwd, f.name); assert.equal(p.hunks.length, 1); assert.equal(p.lines.length, 4)
    await gitApplyLines(f.cwd, f.name, 'unstaged', p.revision, ids(p, ['-old-a', '+new-a']))
    assert.equal(f.index(), 'start\nold-b\nnew-a\nend\n'); assert.equal(f.git(['show', ':other.txt']), 'already staged\n')
    // Additions and deletions are independent; choosing only + keeps the old line.
    p = await preview(f.cwd, f.name); await gitApplyLines(f.cwd, f.name, 'unstaged', p.revision, ids(p, ['+new-b']))
    assert.equal(f.index(), 'start\nold-b\nnew-a\nnew-b\nend\n')
    p = await preview(f.cwd, f.name); await gitApplyLines(f.cwd, f.name, 'unstaged', p.revision, ids(p, ['-old-b']))
    assert.equal(f.index(), work)
    p = await preview(f.cwd, f.name, 'staged'); await gitApplyLines(f.cwd, f.name, 'staged', p.revision, ids(p, ['-old-b', '+new-b']))
    assert.equal(f.index(), 'start\nold-b\nnew-a\nend\n')
    const staged = f.index(), state = await gitState(f.cwd); await gitCommit(f.cwd, 'selected lines only', state.revision)
    assert.equal(f.git(['show', `HEAD:${f.name}`]), staged); assert.equal(readFileSync(join(f.cwd, f.name), 'utf8'), work)
    assert.equal(f.git(['show', 'HEAD:other.txt']), 'already staged\n'); assert(!existsSync(join(f.cwd, '.git/index.lock')))
  } finally { f.clean() }
})

test('all subsets of a two-line replacement have exact forward and reverse semantics without context matching', async () => {
  const f = fixture(), work = 'start\nnew-a\nnew-b\nend\n', changes = ['-old-a', '-old-b', '+new-a', '+new-b']
  try {
    f.write(work)
    for (const side of ['unstaged', 'staged'] as const) for (let mask = 1; mask < 16; mask++) {
      f.git(['read-tree', 'HEAD']); if (side === 'staged') f.git(['add', f.name])
      const p = await preview(f.cwd, f.name, side), chosen = changes.filter((_, i) => mask & (1 << i))
      await gitApplyLines(f.cwd, f.name, side, p.revision, ids(p, chosen))
      const expected = ['start', ...['old-a', 'old-b'].filter((_, i) => side === 'staged' ? mask & (1 << i) : !(mask & (1 << i))), ...['new-a', 'new-b'].filter((_, i) => side === 'staged' ? !(mask & (1 << (i + 2))) : mask & (1 << (i + 2))), 'end'].join('\n') + '\n'
      assert.equal(f.index(), expected, `${side} ${mask}`); assert.equal(readFileSync(join(f.cwd, f.name), 'utf8'), work)
    }
  } finally { f.clean() }
})

test('selections across shifted hunks and empty tracked files preserve exact positions and existing staged content', async () => {
  const original = Array.from({ length: 35 }, (_, i) => `line-${i + 1}`).join('\n') + '\n', f = fixture(original)
  try {
    const staged = original.replace('line-18\n', 'already-staged\n'); f.write(staged); f.git(['add', f.name])
    const work = 'first\n' + staged.replace('line-3\n', '').replace('line-31\n', 'new-31\n') + 'last\n'; f.write(work)
    let p = await preview(f.cwd, f.name); assert(p.hunks.length >= 2)
    await gitApplyLines(f.cwd, f.name, 'unstaged', p.revision, ids(p, ['+first', '-line-3', '+last']))
    assert.equal(f.index(), 'first\n' + staged.replace('line-3\n', '') + 'last\n')
    p = await preview(f.cwd, f.name, 'staged'); await gitApplyLines(f.cwd, f.name, 'staged', p.revision, ids(p, ['+first', '+last']))
    assert.equal(f.index(), staged.replace('line-3\n', ''))
    f.write(''); f.git(['add', f.name]); f.git(['commit', '-qm', 'empty tracked file']); f.write('one\ntwo\n')
    p = await preview(f.cwd, f.name); await gitApplyLines(f.cwd, f.name, 'unstaged', p.revision, ids(p, ['+two']))
    assert.equal(f.index(), 'two\n'); p = await preview(f.cwd, f.name, 'staged'); await gitApplyLines(f.cwd, f.name, 'staged', p.revision, ids(p, ['+two']))
    assert.equal(f.index(), ''); assert.equal(readFileSync(join(f.cwd, f.name), 'utf8'), 'one\ntwo\n')
  } finally { f.clean() }
})

test('literal paths, UTF-8 BOM, executable mode, CRLF and missing final newline survive line selection', async () => {
  const name = ':(glob)*"\n特殊.txt', original = '\ufeffhead\r\nold\r\nkeep\r\nlast', f = fixture(original, name)
  try {
    chmodSync(join(f.cwd, name), 0o755); f.git(['add', name]); f.git(['commit', '-qm', 'mode'])
    const work = '\ufeffhead\r\nnew\r\nkeep\r\nchanged'; f.write(work)
    let p = await preview(f.cwd, name); await gitApplyLines(f.cwd, name, 'unstaged', p.revision, ids(p, ['-old\r', '+new\r']))
    assert.equal(f.index(), '\ufeffhead\r\nnew\r\nkeep\r\nlast'); assert(f.git(['ls-files', '--stage', name]).startsWith('100755'))
    p = await preview(f.cwd, name); const before = readFileSync(join(f.cwd, '.git/index'))
    await assert.rejects(() => gitApplyLines(f.cwd, name, 'unstaged', p.revision, ids(p, ['+changed'])), /无末尾换行/)
    assert(before.equals(readFileSync(join(f.cwd, '.git/index'))))
    await gitApplyLines(f.cwd, name, 'unstaged', p.revision, ids(p, ['-last', '+changed'])); assert.equal(f.index(), work)
    p = await preview(f.cwd, name, 'staged'); await gitApplyLines(f.cwd, name, 'staged', p.revision, p.lines.map(line => line.id)); assert.equal(f.index(), original)
    assert.equal(readFileSync(join(f.cwd, name), 'utf8'), work)
  } finally { f.clean() }
})

test('line selections use normalized blob bytes once with Git attributes and never run external diff/textconv', async () => {
  const f = fixture('one\ntwo\nthree\n')
  try {
    writeFileSync(join(f.cwd, '.gitattributes'), 'file.txt text eol=crlf filter=prefix diff=private\n')
    f.git(['config', 'filter.prefix.clean', "sed 's/^/FILTER:/'"]); f.git(['config', 'diff.private.command', 'false']); f.git(['config', 'diff.private.textconv', 'false'])
    f.git(['add', '--renormalize', '--', f.name]); f.git(['add', '.']); f.git(['commit', '-qm', 'normalized'])
    f.write('one\r\nchanged\r\nthree\r\n')
    let p = await preview(f.cwd, f.name); await gitApplyLines(f.cwd, f.name, 'unstaged', p.revision, p.lines.map(line => line.id))
    assert.equal(f.index(), 'FILTER:one\nFILTER:changed\nFILTER:three\n')
    p = await preview(f.cwd, f.name, 'staged'); await gitApplyLines(f.cwd, f.name, 'staged', p.revision, p.lines.map(line => line.id))
    assert.equal(f.index(), 'FILTER:one\nFILTER:two\nFILTER:three\n'); assert.equal(readFileSync(join(f.cwd, f.name), 'utf8'), 'one\r\nchanged\r\nthree\r\n')
  } finally { f.clean() }
})

test('invalid, foreign, stale and locked line selections never publish index changes', async () => {
  const f = fixture()
  try {
    f.write('start\nnew-a\nnew-b\nend\n'); writeFileSync(join(f.cwd, 'other.txt'), 'new other\n')
    const p = await preview(f.cwd, f.name), selected = [p.lines[0]!.id], index = readFileSync(join(f.cwd, '.git/index'))
    for (const ids of [[], [...selected, ...selected], ['0'.repeat(64)], Array.from({ length: 2001 }, (_, i) => String(i))]) await assert.rejects(() => gitApplyLines(f.cwd, f.name, 'unstaged', p.revision, ids))
    await assert.rejects(() => gitApplyLines(f.cwd, 'other.txt', 'unstaged', p.revision, selected), /已失效/)
    await assert.rejects(() => gitApplyLines(f.cwd, f.name, 'staged', p.revision, selected))
    assert(index.equals(readFileSync(join(f.cwd, '.git/index'))))
    const lock = join(f.cwd, '.git/index.lock'); writeFileSync(lock, 'foreign'); await assert.rejects(() => gitApplyLines(f.cwd, f.name, 'unstaged', p.revision, selected), /锁定/); assert.equal(readFileSync(lock, 'utf8'), 'foreign'); rmSync(lock)
    f.write('external\n'); await assert.rejects(() => gitApplyLines(f.cwd, f.name, 'unstaged', p.revision, selected), /已变化/); assert(index.equals(readFileSync(join(f.cwd, '.git/index'))))
    const next = await preview(f.cwd, f.name); f.git(['update-index', '--assume-unchanged', 'other.txt']); const external = readFileSync(join(f.cwd, '.git/index'))
    await assert.rejects(() => gitApplyLines(f.cwd, f.name, 'unstaged', next.revision, next.lines.map(line => line.id)), /已变化/); assert(external.equals(readFileSync(join(f.cwd, '.git/index'))))
  } finally { f.clean() }
})

test('line writes remain confined to a linked worktree and support split index', async () => {
  const f = fixture()
  try {
    const other = join(f.home, 'worktree'); f.git(['worktree', 'add', '-b', 'isolated', other]); f.git(['update-index', '--split-index'], other)
    writeFileSync(join(other, f.name), 'start\nnew-a\nold-b\nend\n')
    const p = await preview(other, f.name); await gitApplyLines(other, f.name, 'unstaged', p.revision, p.lines.map(line => line.id))
    assert.equal(f.git(['show', `:${f.name}`], other), 'start\nnew-a\nold-b\nend\n'); assert.equal(f.index(), 'start\nold-a\nold-b\nend\n')
  } finally { f.clean() }
})
