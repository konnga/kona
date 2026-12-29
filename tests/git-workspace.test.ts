import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, openSync, closeSync, readFileSync, realpathSync, rmSync, symlinkSync, truncateSync, writeFileSync, writeSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { gitState, gitPreview, gitStage, gitStageAll, gitRestoreUnstaged, gitCommit, gitApplyHunk, gitApplyLines } from '@kona/service/git/workspace'
import { Store } from '@kona/service/store'
import { Manager } from '@kona/service/manager'
import { gitChangeSummary, gitFileStatus, gitGroupStats } from '@kona/web/git-changes'
function setup(initial = true) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'kona-git-workspace-'))), root = join(home, 'repo'); mkdirSync(root)
  const git = (args: string[], cwd = root) => execFileSync('git', ['--literal-pathspecs', ...args], { cwd, encoding: 'utf8', stdio: 'pipe', env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null' } })
  git(['init', '-q']); git(['config', 'user.name', 'Kona Git Test']); git(['config', 'user.email', 'test@example.invalid']); git(['config', 'commit.gpgsign', 'false']); git(['config', 'core.hooksPath', join(home, 'hooks')]); mkdirSync(join(home, 'hooks'))
  if (initial) { writeFileSync(join(root, 'a.txt'), 'base\n'); writeFileSync(join(root, 'b.txt'), 'base\n'); git(['add', '.']); git(['commit', '-qm', 'baseline']) }
  return { home, root, git, clean: () => rmSync(home, { recursive: true, force: true }) }
}
async function until(check: () => boolean) { for (let i = 0; i < 200; i++) { if (check()) return; await new Promise(resolve => setTimeout(resolve, 20)) }; assert.fail('Git test timed out') }

test('batch staging uses the reviewed revision and preserves literal paths and the worktree', async () => {
  const f = setup()
  try {
    const unusual = 'new\tfile\nname.txt'
    writeFileSync(join(f.root, 'a.txt'), 'modified\n')
    rmSync(join(f.root, 'b.txt'))
    const previous = await gitState(f.root)
    writeFileSync(join(f.root, unusual), 'new\n')
    await assert.rejects(gitStageAll(f.root, 'unstaged', previous.revision), /变化/)
    assert.equal(f.git(['diff', '--cached', '--name-only']), '')
    await gitStageAll(f.root, 'unstaged', (await gitState(f.root)).revision)
    assert.deepEqual((await gitState(f.root)).files.map(file => file.index).sort(), ['A', 'D', 'M'])
    await gitStageAll(f.root, 'staged', (await gitState(f.root)).revision)
    assert.equal(f.git(['diff', '--cached', '--name-only']), '')
    assert.equal(readFileSync(join(f.root, unusual), 'utf8'), 'new\n')
    assert.equal(readFileSync(join(f.root, 'a.txt'), 'utf8'), 'modified\n')
    assert.equal(existsSync(join(f.root, 'b.txt')), false)
  } finally { f.clean() }
})

test('batch staging and unstaging also work on an unborn branch', async () => {
  const f = setup(false)
  try {
    writeFileSync(join(f.root, 'first.txt'), 'content\n')
    await gitStageAll(f.root, 'unstaged', (await gitState(f.root)).revision)
    assert.equal((await gitState(f.root)).files[0]?.index, 'A')
    await gitStageAll(f.root, 'staged', (await gitState(f.root)).revision)
    assert.equal((await gitState(f.root)).files[0]?.untracked, true)
  } finally { f.clean() }
})

test('restore unstaged changes retains the partial index and a stash of tracked and untracked content', async () => {
  const f = setup()
  try {
    writeFileSync(join(f.root, 'a.txt'), 'staged\n'); f.git(['add', 'a.txt'])
    writeFileSync(join(f.root, 'a.txt'), 'working\n')
    writeFileSync(join(f.root, 'untracked.txt'), 'new\n')
    const revision = (await gitState(f.root)).revision
    writeFileSync(join(f.root, 'untracked.txt'), 'newer\n')
    await assert.rejects(gitRestoreUnstaged(f.root, revision), /变化/)
    assert.equal(readFileSync(join(f.root, 'untracked.txt'), 'utf8'), 'newer\n')
    const index = f.git(['ls-files', '--stage'])
    const oid = await gitRestoreUnstaged(f.root, (await gitState(f.root)).revision)
    assert.equal(f.git(['ls-files', '--stage']), index)
    assert.equal(readFileSync(join(f.root, 'a.txt'), 'utf8'), 'staged\n')
    assert.equal(existsSync(join(f.root, 'untracked.txt')), false)
    assert.equal(f.git(['show', `${oid}:a.txt`]), 'working\n')
    assert.equal(f.git(['show', `${oid}^3:untracked.txt`]), 'newer\n')
  } finally { f.clean() }
})

test('Git change counts and line statistics preserve partial staging, literal paths, binary and untracked files', async () => {
  const f = setup()
  try {
    const special = ':(glob)*\t名字\nfile.txt'
    writeFileSync(join(f.root, special), 'before\n')
    writeFileSync(join(f.root, 'binary.dat'), Buffer.from([1, 0, 2]))
    f.git(['add', '.']); f.git(['commit', '-qm', 'statistics baseline'])
    f.git(['config', 'diff.external', 'false'])
    f.git(['config', 'diff.relative', 'true'])
    writeFileSync(join(f.root, 'a.txt'), 'stage one\nstage two\n'); f.git(['add', 'a.txt'])
    writeFileSync(join(f.root, 'a.txt'), 'stage one\nworking two\nworking three\n')
    rmSync(join(f.root, 'b.txt'))
    writeFileSync(join(f.root, special), 'after\nsecond\n')
    writeFileSync(join(f.root, 'binary.dat'), Buffer.from([1, 0, 3]))
    writeFileSync(join(f.root, 'added.txt'), 'added\n'); f.git(['add', 'added.txt'])
    writeFileSync(join(f.root, 'new.txt'), 'first\r\nlast')
    writeFileSync(join(f.root, 'empty.txt'), '')
    writeFileSync(join(f.root, 'new-binary.dat'), Buffer.from([0, 4]))
    const indexBefore = readFileSync(join(f.root, '.git/index'))
    const state = await gitState(f.root), files = new Map(state.files.map(file => [file.path, file]))
    assert(indexBefore.equals(readFileSync(join(f.root, '.git/index'))), 'statistics must not refresh the real index')
    assert.equal(state.files.length, 8)
    assert.deepEqual(files.get('a.txt')?.stats, { staged: { additions: 2, deletions: 1, binary: false }, unstaged: { additions: 2, deletions: 1, binary: false } })
    assert.deepEqual(files.get(special)?.stats?.unstaged, { additions: 2, deletions: 1, binary: false })
    assert.deepEqual(files.get('b.txt')?.stats?.unstaged, { additions: 0, deletions: 1, binary: false })
    assert.deepEqual(files.get('new.txt')?.stats?.unstaged, { additions: 2, deletions: 0, binary: false })
    assert.deepEqual(files.get('empty.txt')?.stats?.unstaged, { additions: 0, deletions: 0, binary: false })
    for (const name of ['binary.dat', 'new-binary.dat']) assert.deepEqual(files.get(name)?.stats?.unstaged, { additions: 0, deletions: 0, binary: true })
    assert.deepEqual(gitChangeSummary(state.files).map(({ code, count }) => [code, count]), [['M', 3], ['A', 1], ['D', 1], ['?', 3]])
    assert.deepEqual(gitGroupStats(state.files, 'staged'), { additions: 3, deletions: 1 })
    assert.deepEqual(gitGroupStats(state.files, 'unstaged'), { additions: 6, deletions: 3 })
    assert.equal(gitFileStatus(files.get('added.txt')!, 'staged'), 'A')
    assert.equal(gitFileStatus({ ...files.get('a.txt')!, conflict: true }), 'U')
    // Display statistics never alter revision handles used by the write/previews API.
    assert.equal((await gitPreview(f.root, 'a.txt', 'staged', state.revision)).revision, state.revision)
    await gitStage(f.root, 'new.txt', state.revision)
    const staged = (await gitState(f.root)).files.find(file => file.path === 'new.txt')!
    assert.equal(gitFileStatus(staged), 'A')
    assert.deepEqual(staged.stats?.staged, { additions: 2, deletions: 0, binary: false })
  } finally { f.clean() }
})

test('Git statistics work before the first commit and on a clean repository', async () => {
  const f = setup(false)
  try {
    assert.deepEqual((await gitState(f.root)).files, [])
    writeFileSync(join(f.root, 'first.txt'), 'one\ntwo\n'); f.git(['add', 'first.txt'])
    const state = await gitState(f.root)
    assert.equal(state.head, null)
    assert.deepEqual(state.files[0]?.stats?.staged, { additions: 2, deletions: 0, binary: false })
    assert.deepEqual(gitChangeSummary(state.files).map(({ code, count }) => [code, count]), [['A', 1]])
  } finally { f.clean() }
})

test('Git previews distinguish partial index/worktree, commit stages only, unstage preserves files and original task baseline', async () => {
  const f = setup()
  try {
    const base = f.git(['rev-parse', 'HEAD']).trim()
    writeFileSync(join(f.root, 'a.txt'), 'staged\n'); f.git(['add', 'a.txt']); writeFileSync(join(f.root, 'a.txt'), 'working\n'); writeFileSync(join(f.root, 'b.txt'), 'untouched\n')
    let state = await gitState(f.root)
    assert.equal(state.files.find(file => file.path === 'a.txt')?.index, 'M'); assert.equal(state.files.find(file => file.path === 'a.txt')?.worktree, 'M')
    assert.match((await gitPreview(f.root, 'a.txt', 'staged', state.revision)).patch, /\+staged/)
    assert.match((await gitPreview(f.root, 'a.txt', 'unstaged', state.revision)).patch, /\+working/)
    const result = await gitCommit(f.root, 'only staged', state.revision)
    assert(result.verified); assert.equal(f.git(['show', 'HEAD:a.txt']), 'staged\n'); assert.equal(f.git(['show', 'HEAD:b.txt']), 'base\n'); assert.equal(readFileSync(join(f.root, 'a.txt'), 'utf8'), 'working\n')
    assert.equal(f.git(['show', '-s', '--format=%P', 'HEAD']).trim(), base)
    state = await gitState(f.root); await gitStage(f.root, 'a.txt', state.revision)
    state = await gitState(f.root); await gitStage(f.root, 'a.txt', state.revision, true)
    assert.equal(f.git(['diff', '--cached']), ''); assert.equal(readFileSync(join(f.root, 'a.txt'), 'utf8'), 'working\n')
    assert.equal(existsSync(join(f.root, '.git/index.lock')), false)
  } finally { f.clean() }
})

test('Git initial commit, literal names, deleted directories and symlinks stay exact', async () => {
  const f = setup(false)
  try {
    const name = ':(glob)*\nfile.txt'; writeFileSync(join(f.root, name), 'new\n')
    let state = await gitState(f.root); assert.equal(state.head, null)
    assert.match((await gitPreview(f.root, name, 'unstaged', state.revision)).patch, /\+new/)
    await gitStage(f.root, name, state.revision); state = await gitState(f.root); await gitStage(f.root, name, state.revision, true)
    assert.equal(f.git(['ls-files']), '')
    state = await gitState(f.root); await gitStage(f.root, name, state.revision); state = await gitState(f.root); await gitCommit(f.root, 'first', state.revision)
    assert.equal(f.git(['show', `HEAD:${name}`]), 'new\n')
    mkdirSync(join(f.root, 'dir')); writeFileSync(join(f.root, 'dir/gone.txt'), 'gone'); f.git(['add', '.']); f.git(['commit', '-qm', 'nested'])
    rmSync(join(f.root, 'dir'), { recursive: true }); state = await gitState(f.root); assert.equal(state.files[0]?.path, 'dir/gone.txt')
    await gitStage(f.root, 'dir/gone.txt', state.revision); state = await gitState(f.root); await gitStage(f.root, 'dir/gone.txt', state.revision, true); assert(!existsSync(join(f.root, 'dir')))
    const secret = join(f.home, 'outside.txt'); writeFileSync(secret, 'PRIVATE_CONTENT'); symlinkSync(secret, join(f.root, 'link.txt'))
    state = await gitState(f.root); const patch = (await gitPreview(f.root, 'link.txt', 'unstaged', state.revision)).patch; assert(!patch.includes('PRIVATE_CONTENT')); assert(patch.includes(secret))
    await gitStage(f.root, 'link.txt', state.revision); assert(f.git(['ls-files', '--stage', 'link.txt']).startsWith('120000'))
  } finally { f.clean() }
})

test('Git rejects stale file/index/HEAD snapshots, foreign locks and conflict/sequencer states without writes', async () => {
  const f = setup()
  try {
    writeFileSync(join(f.root, 'a.txt'), 'one\n'); let state = await gitState(f.root)
    writeFileSync(join(f.root, 'a.txt'), 'two\n'); await assert.rejects(() => gitStage(f.root, 'a.txt', state.revision), /已变化/); assert.equal(f.git(['diff', '--cached']), '')
    state = await gitState(f.root); f.git(['add', 'b.txt']); f.git(['update-index', '--assume-unchanged', 'b.txt']); await assert.rejects(() => gitStage(f.root, 'a.txt', state.revision), /已变化/)
    state = await gitState(f.root); f.git(['commit', '--allow-empty', '-qm', 'external']); await assert.rejects(() => gitStage(f.root, 'a.txt', state.revision), /已变化/)
    state = await gitState(f.root); const lock = join(f.root, '.git/index.lock'); writeFileSync(lock, 'foreign-lock')
    assert.match((await gitState(f.root)).blocked!, /锁定/); await assert.rejects(() => gitStage(f.root, 'a.txt', state.revision), /锁定/); assert.equal(readFileSync(lock, 'utf8'), 'foreign-lock'); rmSync(lock)
    writeFileSync(join(f.root, '.git/MERGE_HEAD'), f.git(['rev-parse', 'HEAD'])); state = await gitState(f.root); assert.equal(state.operation, '合并'); await assert.rejects(() => gitStage(f.root, 'a.txt', state.revision), /冲突|序列/)
  } finally { f.clean() }
})

test('Git honors failing hooks, preserves real index on failure, and reports hook-altered commits without claiming reviewed success', async () => {
  const f = setup()
  try {
    writeFileSync(join(f.root, 'a.txt'), 'first\n'); f.git(['add', 'a.txt'])
    const hook = join(f.home, 'hooks/pre-commit'); writeFileSync(hook, '#!/bin/sh\necho hook-rejected >&2\nexit 1\n'); chmodSync(hook, 0o755)
    const before = readFileSync(join(f.root, '.git/index')), oldHead = f.git(['rev-parse', 'HEAD'])
    let state = await gitState(f.root); await assert.rejects(() => gitCommit(f.root, 'blocked', state.revision), /hook-rejected/)
    assert(before.equals(readFileSync(join(f.root, '.git/index')))); assert.equal(f.git(['rev-parse', 'HEAD']), oldHead); assert(!existsSync(join(f.root, '.git/index.lock')))
    writeFileSync(hook, '#!/bin/sh\nprintf "hook edit\\n" > b.txt\ngit add -- b.txt\n')
    state = await gitState(f.root); await assert.rejects(() => gitCommit(f.root, 'hook changed index', state.revision), /HEAD 已改变/)
    assert.notEqual(f.git(['rev-parse', 'HEAD']), oldHead); assert(before.equals(readFileSync(join(f.root, '.git/index'))))
  } finally { f.clean() }
})

test('Git operations use the selected worktree, including split indexes, without touching the original checkout', async () => {
  const f = setup(), worktree = join(f.home, 'worktree')
  try {
    f.git(['worktree', 'add', '-qb', 'isolated', worktree]); f.git(['update-index', '--split-index'], worktree)
    const original = f.git(['rev-parse', 'HEAD'])
    writeFileSync(join(worktree, 'a.txt'), 'isolated\n'); let state = await gitState(worktree)
    const preview = await gitPreview(worktree, 'a.txt', 'unstaged', state.revision)
    await gitApplyHunk(worktree, 'a.txt', 'unstaged', state.revision, preview.hunks[0]!.id)
    state = await gitState(worktree); await gitCommit(worktree, 'worktree commit', state.revision)
    assert.equal(f.git(['show', 'HEAD:a.txt'], worktree), 'isolated\n'); assert.equal(readFileSync(join(f.root, 'a.txt'), 'utf8'), 'base\n'); assert.equal(f.git(['rev-parse', 'HEAD']), original)
  } finally { f.clean() }
})

test('actual merge conflicts and staged renames are represented without crossing paths', async () => {
  const f = setup()
  try {
    const original = f.git(['branch', '--show-current']).trim()
    f.git(['checkout', '-qb', 'other']); writeFileSync(join(f.root, 'a.txt'), 'other\n'); f.git(['commit', '-am', 'other edit', '-q'])
    f.git(['checkout', '-q', original]); writeFileSync(join(f.root, 'a.txt'), 'ours\n'); f.git(['commit', '-am', 'our edit', '-q'])
    assert.throws(() => f.git(['merge', 'other']))
    const state = await gitState(f.root); assert.equal(state.operation, '合并'); assert(state.files.some(file => file.path === 'a.txt' && file.conflict))
    await assert.rejects(() => gitCommit(f.root, 'must not commit unresolved', state.revision), /冲突|序列/)
    f.git(['merge', '--abort']); f.git(['mv', 'a.txt', 'renamed.txt'])
    const moved = await gitState(f.root)
    assert.equal(moved.files.find(file => file.path === 'a.txt')?.index, 'D'); assert.equal(moved.files.find(file => file.path === 'renamed.txt')?.index, 'A')
    await gitCommit(f.root, 'rename', moved.revision); assert.equal(f.git(['show', 'HEAD:renamed.txt']), 'ours\n')
  } finally { f.clean() }
})

test('an external index writer during a commit hook is blocked by the original lock', async () => {
  const f = setup()
  try {
    writeFileSync(join(f.root, 'a.txt'), 'commit\n'); f.git(['add', 'a.txt'])
    const hook = join(f.home, 'hooks/pre-commit'); writeFileSync(hook, '#!/bin/sh\n: > "'+join(f.home,'hook-ready')+'"\nwhile [ ! -f "'+join(f.home,'hook-release')+'" ]; do sleep 0.02; done\n'); chmodSync(hook, 0o755)
    const state = await gitState(f.root), pending = gitCommit(f.root, 'concurrent lock test', state.revision)
    await until(() => existsSync(join(f.home, 'hook-ready')))
    try {
      writeFileSync(join(f.root, 'b.txt'), 'external unstaged\n')
      assert.throws(() => f.git(['add', 'b.txt']), /index.lock/)
    } finally { writeFileSync(join(f.home, 'hook-release'), '') }
    const result = await pending; assert(result.verified)
    assert.equal(f.git(['show', 'HEAD:b.txt']), 'base\n'); assert.equal(readFileSync(join(f.root, 'b.txt'), 'utf8'), 'external unstaged\n')
  } finally { f.clean() }
})

test('Manager blocks Git writes for running tasks in the same repository and reserves admission during writes', async () => {
  const f = setup(), store = new Store(join(f.home, 'kona')), manager = new Manager(store, () => {}), fixture = join(f.home, 'agent')
  copyFileSync('tests/fixtures/claude-agent.mjs', fixture); chmodSync(fixture, 0o755)
  try {
    await manager.configureAgent('claude', fixture)
    const p = await manager.addProject(f.root), session = await manager.createSession({ projectId: p.id, agentId: 'claude' })
    writeFileSync(join(f.root, 'a.txt'), 'edit\n'); const state = await manager.gitState(session.id)
    manager.send(session.id, 'wait for approval'); await until(() => store.session(session.id).state === 'awaiting')
    await assert.rejects(() => manager.gitStage(session.id, 'a.txt', state.revision), /Agent 任务运行/)
    await assert.rejects(() => manager.gitApplyHunk(session.id, 'a.txt', 'unstaged', state.revision, '0'.repeat(64)), /Agent 任务运行/)
    await assert.rejects(() => manager.gitApplyLines(session.id, 'a.txt', 'unstaged', state.revision, ['0'.repeat(64)]), /Agent 任务运行/)
    await manager.stop(session.id); await until(() => store.session(session.id).state === 'idle')
    const current = await manager.gitState(session.id), preview = await manager.gitPreview(session.id, 'a.txt', 'unstaged', current.revision)
    const action = manager.gitApplyHunk(session.id, 'a.txt', 'unstaged', current.revision, preview.hunks[0]!.id)
    assert.throws(() => manager.send(session.id, 'cannot race Git'), /Git 操作/)
    await action; assert.equal(f.git(['show', ':a.txt']), 'edit\n')
    const staged = await manager.gitState(session.id), lines = await manager.gitPreview(session.id, 'a.txt', 'staged', staged.revision)
    const unstage = manager.gitApplyLines(session.id, 'a.txt', 'staged', staged.revision, lines.lines.map(line => line.id))
    assert.throws(() => manager.send(session.id, 'cannot race lines'), /Git 操作/)
    await unstage; assert.equal(f.git(['show', ':a.txt']), 'base\n'); assert.equal(readFileSync(join(f.root, 'a.txt'), 'utf8'), 'edit\n')
  } finally { await manager.close(); f.clean() }
})

test('hunks stage independently with existing partial staging, reverse shifted hunks, and commit only chosen contents', async () => {
  const f = setup()
  try {
    const base = Array.from({ length: 60 }, (_, i) => `line ${i + 1}\n`).join('')
    writeFileSync(join(f.root, 'a.txt'), base); f.git(['add', 'a.txt']); f.git(['commit', '-qm', 'long baseline'])
    const staged = base.replace('line 52\n', 'already staged\n')
    writeFileSync(join(f.root, 'a.txt'), staged); f.git(['add', 'a.txt'])
    const working = staged.replace('line 3\n', 'line 3\ninserted one\ninserted two\n').replace('line 27\nline 28\n', '')
    writeFileSync(join(f.root, 'a.txt'), working); writeFileSync(join(f.root, 'b.txt'), 'keep unstaged\n')
    let state = await gitState(f.root), preview = await gitPreview(f.root, 'a.txt', 'unstaged', state.revision)
    assert.equal(preview.hunks.length, 2); assert.equal(preview.hunkUnavailable, null)
    await gitApplyHunk(f.root, 'a.txt', 'unstaged', state.revision, preview.hunks[1]!.id)
    assert.equal(f.git(['show', ':a.txt']), staged.replace('line 27\nline 28\n', ''))
    state = await gitState(f.root); preview = await gitPreview(f.root, 'a.txt', 'unstaged', state.revision)
    assert.equal(preview.hunks.length, 1)
    await gitApplyHunk(f.root, 'a.txt', 'unstaged', state.revision, preview.hunks[0]!.id)
    assert.equal(f.git(['show', ':a.txt']), working)
    state = await gitState(f.root); preview = await gitPreview(f.root, 'a.txt', 'staged', state.revision)
    assert.equal(preview.hunks.length, 3)
    await gitApplyHunk(f.root, 'a.txt', 'staged', state.revision, preview.hunks[1]!.id)
    const expected = staged.replace('line 3\n', 'line 3\ninserted one\ninserted two\n')
    assert.equal(f.git(['show', ':a.txt']), expected); assert.equal(readFileSync(join(f.root, 'a.txt'), 'utf8'), working)
    state = await gitState(f.root); await gitCommit(f.root, 'chosen hunks', state.revision)
    assert.equal(f.git(['show', 'HEAD:a.txt']), expected); assert.equal(f.git(['show', 'HEAD:b.txt']), 'base\n')
    assert.equal(readFileSync(join(f.root, 'b.txt'), 'utf8'), 'keep unstaged\n'); assert.equal(f.git(['diff', '--cached']), '')
  } finally { f.clean() }
})

test('hunks preserve literal paths, CRLF, no final newline and whitespace despite custom Git diff/apply settings', async () => {
  const f = setup()
  try {
    const name = ':(glob)*\t"\\名字\nfile.txt', base = Array.from({ length: 30 }, (_, i) => `line ${i + 1}`).join('\r\n')
    f.git(['config', 'core.autocrlf', 'false'])
    writeFileSync(join(f.root, name), base); f.git(['add', '--', name]); f.git(['commit', '-qm', 'special path'])
    for (const [key, value] of [['diff.noprefix', 'true'], ['diff.mnemonicPrefix', 'true'], ['diff.context', '100'], ['diff.interHunkContext', '100'], ['diff.relative', 'true'], ['diff.suppressBlankEmpty', 'true'], ['diff.algorithm', 'histogram'], ['color.ui', 'always'], ['apply.whitespace', 'fix'], ['apply.ignoreWhitespace', 'change']]) f.git(['config', key!, value!])
    const working = base.replace('line 2\r\n', 'changed two  \r\n').replace('line 30', 'changed final  ')
    writeFileSync(join(f.root, name), working)
    let state = await gitState(f.root), preview = await gitPreview(f.root, name, 'unstaged', state.revision)
    assert.equal(preview.hunks.length, 2); assert.match(preview.patch, /No newline at end of file/)
    await gitApplyHunk(f.root, name, 'unstaged', state.revision, preview.hunks[1]!.id)
    assert.equal(f.git(['show', `:${name}`]), base.replace('line 30', 'changed final  '))
    assert.equal(readFileSync(join(f.root, name), 'utf8'), working)
    state = await gitState(f.root); preview = await gitPreview(f.root, name, 'staged', state.revision)
    await gitApplyHunk(f.root, name, 'staged', state.revision, preview.hunks[0]!.id)
    assert.equal(f.git(['show', `:${name}`]), base); assert.equal(readFileSync(join(f.root, name), 'utf8'), working)
  } finally { f.clean() }
})

test('hunks use normalized Git content with CRLF attributes and do not run external diff/textconv', async () => {
  const f = setup()
  try {
    writeFileSync(join(f.root, '.gitattributes'), 'a.txt text eol=crlf diff=private\n')
    f.git(['config', 'diff.private.textconv', 'false']); f.git(['config', 'diff.external', 'false'])
    const base = Array.from({ length: 30 }, (_, i) => `line ${i + 1}\n`).join('')
    writeFileSync(join(f.root, 'a.txt'), base.replaceAll('\n', '\r\n')); f.git(['add', '.']); f.git(['commit', '-qm', 'normalized'])
    const working = base.replace('line 2\n', 'changed first\n').replace('line 29\n', 'changed last\n').replaceAll('\n', '\r\n')
    writeFileSync(join(f.root, 'a.txt'), working)
    const state = await gitState(f.root), preview = await gitPreview(f.root, 'a.txt', 'unstaged', state.revision)
    assert.equal(preview.hunks.length, 2)
    await gitApplyHunk(f.root, 'a.txt', 'unstaged', state.revision, preview.hunks[0]!.id)
    assert.equal(f.git(['show', ':a.txt']), base.replace('line 2\n', 'changed first\n'))
    assert.equal(readFileSync(join(f.root, 'a.txt'), 'utf8'), working)
  } finally { f.clean() }
})

test('hunk handles cannot cross revisions, files or sides and failures retain index bytes', async () => {
  const f = setup()
  try {
    writeFileSync(join(f.root, 'a.txt'), 'staged\n'); f.git(['add', 'a.txt']); writeFileSync(join(f.root, 'a.txt'), 'working\n'); writeFileSync(join(f.root, 'b.txt'), 'working\n')
    let state = await gitState(f.root), preview = await gitPreview(f.root, 'a.txt', 'unstaged', state.revision)
    const id = preview.hunks[0]!.id, index = readFileSync(join(f.root, '.git/index'))
    await assert.rejects(() => gitApplyHunk(f.root, 'b.txt', 'unstaged', state.revision, id), /差异块已失效/)
    await assert.rejects(() => gitApplyHunk(f.root, 'a.txt', 'staged', state.revision, id), /差异块已失效/)
    await assert.rejects(() => gitApplyHunk(f.root, 'a.txt', 'unstaged', state.revision, '0'.repeat(64)), /差异块已失效/)
    writeFileSync(join(f.root, 'b.txt'), 'changed outside\n')
    await assert.rejects(() => gitApplyHunk(f.root, 'a.txt', 'unstaged', state.revision, id), /已变化/)
    state = await gitState(f.root)
    await assert.rejects(() => gitApplyHunk(f.root, 'a.txt', 'unstaged', state.revision, id), /差异块已失效/)
    assert(index.equals(readFileSync(join(f.root, '.git/index'))))
    preview = await gitPreview(f.root, 'a.txt', 'unstaged', state.revision)
    f.git(['commit', '--allow-empty', '-qm', 'external HEAD'])
    await assert.rejects(() => gitApplyHunk(f.root, 'a.txt', 'unstaged', state.revision, preview.hunks[0]!.id), /已变化/)
    // The only successful mutation was the deliberate external commit; hunk failures did not publish an index.
    assert.equal(f.git(['show', ':a.txt']), 'staged\n'); assert.equal(readFileSync(join(f.root, 'a.txt'), 'utf8'), 'working\n')
    assert.equal(existsSync(join(f.root, '.git/index.lock')), false)
  } finally { f.clean() }
})

test('unsupported file kinds, changed modes, additions and deletions expose no hunk actions', async () => {
  const f = setup()
  try {
    writeFileSync(join(f.root, 'binary.dat'), Buffer.from([1, 0, 2])); writeFileSync(join(f.root, 'invalid.txt'), Buffer.from([0xff, 10])); symlinkSync('a.txt', join(f.root, 'link'))
    f.git(['add', '.']); f.git(['commit', '-qm', 'file types'])
    writeFileSync(join(f.root, 'binary.dat'), Buffer.from([1, 0, 3])); writeFileSync(join(f.root, 'invalid.txt'), Buffer.from([0xfe, 10])); rmSync(join(f.root, 'link')); symlinkSync('b.txt', join(f.root, 'link'))
    writeFileSync(join(f.root, 'a.txt'), 'changed and executable\n'); chmodSync(join(f.root, 'a.txt'), 0o755); f.git(['config', 'core.filemode', 'true'])
    rmSync(join(f.root, 'b.txt')); writeFileSync(join(f.root, 'new.txt'), 'new file\n')
    const before = readFileSync(join(f.root, '.git/index'))
    let state = await gitState(f.root)
    for (const name of ['binary.dat', 'invalid.txt', 'link', 'a.txt', 'b.txt', 'new.txt']) {
      const preview = await gitPreview(f.root, name, 'unstaged', state.revision)
      assert.equal(preview.hunks.length, 0, name); assert(preview.hunkUnavailable)
      assert.equal(preview.lines.length, 0, name)
      await assert.rejects(() => gitApplyLines(f.root, name, 'unstaged', state.revision, ['0'.repeat(64)]), /所选行已失效/)
      await assert.rejects(() => gitApplyHunk(f.root, name, 'unstaged', state.revision, '0'.repeat(64)), /差异块已失效/)
    }
    assert(before.equals(readFileSync(join(f.root, '.git/index'))))
    f.git(['add', '.']); state = await gitState(f.root)
    for (const name of ['binary.dat', 'invalid.txt', 'link', 'a.txt', 'b.txt', 'new.txt']) assert.equal((await gitPreview(f.root, name, 'staged', state.revision)).hunks.length, 0, name)
  } finally { f.clean() }
})

test('hunk actions are withheld when character or rendered row limits hide part of a diff', async () => {
  const f = setup()
  try {
    for (const [name, size] of [['rows.txt', 2600], ['characters.txt', 110000]] as const) {
      const base = name === 'rows.txt' ? 'old\n'.repeat(size) : 'a'.repeat(size) + '\n'
      writeFileSync(join(f.root, name), base); f.git(['add', name]); f.git(['commit', '-qm', name])
      writeFileSync(join(f.root, name), base.replaceAll(name === 'rows.txt' ? 'old' : 'a', name === 'rows.txt' ? 'new' : 'b'))
    }
    const state = await gitState(f.root)
    for (const name of ['rows.txt', 'characters.txt']) {
      const preview = await gitPreview(f.root, name, 'unstaged', state.revision)
      assert.equal(preview.hunks.length, 0); assert.match(preview.hunkUnavailable!, /差异过长/)
      assert.equal(preview.lines.length, 0)
      assert.equal(preview.truncated, name === 'characters.txt')
    }
    assert.equal(f.git(['diff', '--cached']), '')
  } finally { f.clean() }
})

test('gitPreview returns originalText for editable unstaged text files and omits it for staged or non-text targets', async () => {
  const f = setup()
  try {
    writeFileSync(join(f.root, 'binary.dat'), Buffer.from([1, 0, 2]))
    f.git(['add', 'binary.dat']); f.git(['commit', '-qm', 'add binary'])
    writeFileSync(join(f.root, 'a.txt'), 'staged version\n'); f.git(['add', 'a.txt'])
    writeFileSync(join(f.root, 'a.txt'), 'working version\n')
    rmSync(join(f.root, 'b.txt'))
    writeFileSync(join(f.root, 'binary.dat'), Buffer.from([1, 0, 3]))
    writeFileSync(join(f.root, 'fresh.txt'), 'brand new\n')
    const state = await gitState(f.root)
    const modified = await gitPreview(f.root, 'a.txt', 'unstaged', state.revision)
    assert.equal(modified.originalText, 'staged version\n')
    const staged = await gitPreview(f.root, 'a.txt', 'staged', state.revision)
    assert.equal(staged.originalText, undefined)
    const untracked = await gitPreview(f.root, 'fresh.txt', 'unstaged', state.revision)
    assert.equal(untracked.originalText, '')
    const deleted = await gitPreview(f.root, 'b.txt', 'unstaged', state.revision)
    assert.equal(deleted.originalText, null)
    const binary = await gitPreview(f.root, 'binary.dat', 'unstaged', state.revision)
    assert.equal(binary.originalText, null)
  } finally { f.clean() }
})

test('gitState and normal file operations succeed when modified/untracked files exceed 128 MB and single files exceed 32 MB', async () => {
  const f = setup()
  try {
    writeFileSync(join(f.root, 'a.txt'), 'updated\nline 2\n')
    writeFileSync(join(f.root, 'small-new.txt'), 'hello\nworld')
    // Sparse files totaling > 128 MB without allocating real disk blocks or memory.
    for (let i = 0; i < 4; i++) {
      const target = join(f.root, `big-${i}.bin`)
      const fd = openSync(target, 'w')
      try { closeSync(fd) } finally { /* closed */ }
      truncateSync(target, 36 * 1024 * 1024)
    }
    const state = await gitState(f.root)
    assert.equal(state.isGit, true)
    assert.equal(state.files.length, 6)
    assert.deepEqual(state.files.find(file => file.path === 'small-new.txt')?.stats?.unstaged, { additions: 2, deletions: 0, binary: false })
    assert.deepEqual(state.files.find(file => file.path === 'a.txt')?.stats?.unstaged, { additions: 2, deletions: 1, binary: false })

    // Previewing a > 32 MB untracked file degrades gracefully instead of throwing.
    const bigPreview = await gitPreview(f.root, 'big-0.bin', 'unstaged', state.revision)
    assert.equal(bigPreview.truncated, true)
    assert.deepEqual(bigPreview.hunks, [])
    assert.equal(bigPreview.originalText, null)
    assert.match(bigPreview.patch, /32 MB/)

    // Normal modified files can still be previewed, staged, and committed.
    const normalPreview = await gitPreview(f.root, 'a.txt', 'unstaged', state.revision)
    assert.equal(normalPreview.hunks.length, 1)
    assert.equal(normalPreview.originalText, 'base\n')
    await gitStage(f.root, 'a.txt', state.revision)
    const afterStage = await gitState(f.root)
    assert.notEqual(afterStage.revision, state.revision)
    await gitCommit(f.root, 'commit small file alongside large untracked', afterStage.revision)
    assert.equal(f.git(['show', 'HEAD:a.txt']), 'updated\nline 2\n')

    // Editing head/tail bytes of a > 32 MB file still invalidates revision and rejects stale writes.
    const beforeEdit = await gitState(f.root)
    const fd = openSync(join(f.root, 'big-0.bin'), 'r+')
    try { writeSync(fd, Buffer.from('Z'), 0, 1, 0) } finally { closeSync(fd) }
    await assert.rejects(() => gitStage(f.root, 'small-new.txt', beforeEdit.revision), /已变化/)
    const afterEdit = await gitState(f.root)
    assert.notEqual(afterEdit.revision, beforeEdit.revision)
  } finally { f.clean() }
})
