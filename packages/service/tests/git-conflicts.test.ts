import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmodSync, copyFileSync, existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { randomUUID } from 'node:crypto'
import { gitConflict, resolveGitConflict, saveGitConflict } from '@kona/service/git/conflicts'
import { gitState, gitStage, gitCommit } from '@kona/service/git/workspace'
import { conflictBlocks, conflictMarkers } from '@kona/shared/git-conflicts'
import { Store } from '@kona/service/store'
import { Manager } from '@kona/service/manager'

function fixture(name = 'file.txt', base: string | Buffer = 'start\nbase\nend\n', ours: string | Buffer = 'start\nours\nend\n', theirs: string | Buffer = 'start\ntheirs\nend\n') {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'kona-conflicts-'))), cwd = join(home, 'repo'); mkdirSync(cwd)
  const git = (args: string[], directory = cwd) => execFileSync('git', ['--literal-pathspecs', '-c', 'user.name=Kona Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd: directory, stdio: 'pipe', encoding: 'utf8', env: { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null', GIT_EDITOR: 'true' } })
  git(['init', '-qb', 'main']); git(['config', 'core.hooksPath', '/dev/null']); writeFileSync(join(cwd, name), base); writeFileSync(join(cwd, 'keep.txt'), 'original\n'); git(['add', '.']); git(['commit', '-qm', 'base']); const baseOid = git(['rev-parse', 'HEAD']).trim()
  git(['checkout', '-qb', 'feature']); writeFileSync(join(cwd, name), theirs); git(['add', '.']); git(['commit', '-qm', 'theirs']); const theirsOid = git(['rev-parse', 'HEAD']).trim()
  git(['checkout', '-q', 'main']); writeFileSync(join(cwd, name), ours); git(['add', '.']); git(['commit', '-qm', 'ours']); const oursOid = git(['rev-parse', 'HEAD']).trim()
  return { home, cwd, name, git, baseOid, oursOid, theirsOid, merge: () => assert.throws(() => git(['merge', 'feature'])), clean: () => rmSync(home, { recursive: true, force: true }) }
}
async function read(cwd: string, path = 'file.txt') { return gitConflict(cwd, path, (await gitState(cwd)).revision) }
async function save(cwd: string, text: string, path = 'file.txt') { const view = await read(cwd, path); await saveGitConflict(cwd, path, view.revision, view.version, text) }
async function resolve(cwd: string, path = 'file.txt') { const view = await read(cwd, path); await resolveGitConflict(cwd, path, view.revision, view.version) }

test('real merge reads index stages, saves without changing index, then resolves only the selected file and leaves merge in progress', async () => {
  const f = fixture('file "[1]\n.txt')
  try {
    f.merge(); writeFileSync(join(f.cwd, 'keep.txt'), 'already staged\n'); f.git(['add', '--', 'keep.txt']); writeFileSync(join(f.cwd, 'keep.txt'), 'unstaged\n')
    const index = readFileSync(join(f.cwd, '.git/index')), merge = readFileSync(join(f.cwd, '.git/MERGE_HEAD')), view = await read(f.cwd, f.name)
    assert.equal(view.operation, '合并'); assert.equal(view.blocked, null); assert.deepEqual(view.stages.map(s => s.text), ['start\nbase\nend\n', 'start\nours\nend\n', 'start\ntheirs\nend\n'])
    assert.equal(view.stages[1]?.label, '当前 HEAD'); await assert.rejects(() => resolveGitConflict(f.cwd, f.name, view.revision, view.version), /冲突标记/)
    await saveGitConflict(f.cwd, f.name, view.revision, view.version, '\ufeffcombined\r\nno-final-newline')
    assert(index.equals(readFileSync(join(f.cwd, '.git/index')))); assert.equal(f.git(['ls-files', '-u', '--', f.name]).split('\n').filter(Boolean).length, 3)
    await resolve(f.cwd, f.name); assert.equal(f.git(['ls-files', '-u']), ''); assert.equal(f.git(['show', `:0:${f.name}`]), '\ufeffcombined\r\nno-final-newline'); assert.equal(f.git(['show', ':keep.txt']), 'already staged\n'); assert.equal(readFileSync(join(f.cwd, 'keep.txt'), 'utf8'), 'unstaged\n'); assert.equal(f.git(['rev-parse', 'HEAD']).trim(), f.oursOid); assert(merge.equals(readFileSync(join(f.cwd, '.git/MERGE_HEAD'))))
    const state = await gitState(f.cwd); await assert.rejects(() => gitStage(f.cwd, 'keep.txt', state.revision), /原工具/); await assert.rejects(() => gitCommit(f.cwd, 'not yet', state.revision), /原工具/)
    f.git(['commit', '-qm', 'resolved in native tool']); assert.equal(f.git(['show', '-s', '--format=%P', 'HEAD']).trim(), `${f.oursOid} ${f.theirsOid}`)
  } finally { f.clean() }
})
test('stale worktree, same-byte file replacement, operation metadata, index and external locks reject without replacing content', async () => {
  const f = fixture()
  try {
    f.merge(); let view = await read(f.cwd); const file = join(f.cwd, f.name), original = readFileSync(file)
    writeFileSync(file, 'external\n'); await assert.rejects(() => saveGitConflict(f.cwd, f.name, view.revision, view.version, 'mine'), /已变化/); assert.equal(readFileSync(file, 'utf8'), 'external\n')
    view = await read(f.cwd); writeFileSync(join(f.cwd, 'replacement'), readFileSync(file)); renameSync(join(f.cwd, 'replacement'), file); await assert.rejects(() => saveGitConflict(f.cwd, f.name, view.revision, view.version, 'mine'), /已变化/)
    view = await read(f.cwd); writeFileSync(join(f.cwd, '.git/MERGE_HEAD'), f.baseOid + '\n'); await assert.rejects(() => resolveGitConflict(f.cwd, f.name, view.revision, view.version), /已变化/)
    view = await read(f.cwd); const lock = join(f.cwd, '.git/index.lock'); writeFileSync(lock, 'foreign'); await assert.rejects(() => resolveGitConflict(f.cwd, f.name, view.revision, view.version), /锁定/); assert.equal(readFileSync(lock, 'utf8'), 'foreign'); rmSync(lock)
    view = await read(f.cwd); writeFileSync(join(f.cwd, 'keep.txt'), 'new'); f.git(['add', 'keep.txt']); await assert.rejects(() => resolveGitConflict(f.cwd, f.name, view.revision, view.version), /已变化/)
    writeFileSync(file, original); view = await read(f.cwd); await assert.rejects(() => saveGitConflict(f.cwd, '../escape', view.revision, view.version, 'mine'), /路径无效/); assert(!existsSync(join(f.home, 'escape')))
    assert(!existsSync(lock)); assert.equal(readFileSync(file, 'utf8'), original.toString())
  } finally { f.clean() }
})
test('real rebase shows replay semantics and keeps its metadata/HEAD until native continue', async () => {
  const f = fixture()
  try {
    f.git(['checkout', '-q', 'feature']); assert.throws(() => f.git(['rebase', 'main']), /CONFLICT|could not apply/)
    const view = await read(f.cwd); assert.match(view.operation, /变基/); assert.equal(view.stages[1]?.label, '变基目标与已重放提交'); assert.equal(view.stages[2]?.label, '正在重放的提交'); assert.match(view.stages[1]!.text!, /ours/); assert.match(view.stages[2]!.text!, /theirs/)
    await save(f.cwd, 'rebased\n'); await resolve(f.cwd); assert.equal(f.git(['rev-parse', 'HEAD']).trim(), f.oursOid); assert(existsSync(join(f.cwd, '.git/rebase-merge'))); f.git(['rebase', '--continue']); assert.equal(readFileSync(join(f.cwd, f.name), 'utf8'), 'rebased\n')
  } finally { f.clean() }
})
test('real cherry-pick and revert label sources and resolve without finishing the operation', async () => {
  for (const command of ['cherry-pick', 'revert']) {
    const f = fixture()
    try {
      assert.throws(() => f.git([command, f.theirsOid]))
      const view = await read(f.cwd); assert.equal(view.operation, command === 'revert' ? '还原提交' : '拣选提交'); assert.equal(view.stages[2]?.label, command === 'revert' ? '被还原提交的父版本' : '正在拣选的提交')
      await save(f.cwd, 'resolved\n'); await resolve(f.cwd); assert(existsSync(join(f.cwd, '.git', command === 'revert' ? 'REVERT_HEAD' : 'CHERRY_PICK_HEAD'))); assert.equal(f.git(['rev-parse', 'HEAD']).trim(), f.oursOid)
    } finally { f.clean() }
  }
})
test('add/add has no ancestor; modify/delete can retain edited text or explicitly stage an external deletion', async () => {
  for (const kind of ['add', 'delete-text', 'delete-remove']) {
    const f = fixture()
    try {
      f.git(['checkout', '-q', 'feature'])
      if (kind === 'add') { writeFileSync(join(f.cwd, 'added.txt'), 'theirs\n'); f.git(['add', '.']); f.git(['commit', '-qm', 'added']); f.git(['checkout', '-q', 'main']); writeFileSync(join(f.cwd, 'added.txt'), 'ours\n'); f.git(['add', '.']); f.git(['commit', '-qm', 'added']) }
      else { f.git(['rm', '--', f.name]); f.git(['commit', '-qm', 'deleted']); f.git(['checkout', '-q', 'main']) }
      f.merge(); const path = kind === 'add' ? 'added.txt' : f.name; let view = await read(f.cwd, path)
      if (kind === 'add') assert.equal(view.stages[0]?.oid, null)
      else assert.equal(view.stages[2]?.oid, null)
      if (kind === 'delete-remove') { rmSync(join(f.cwd, path)); view = await read(f.cwd, path); assert.equal(view.missing, true); await resolve(f.cwd, path); assert.throws(() => f.git(['show', `:0:${path}`])); assert(!existsSync(join(f.cwd, path))) }
      else { await save(f.cwd, 'keep resolved\n', path); await resolve(f.cwd, path); assert.equal(f.git(['show', `:0:${path}`]), 'keep resolved\n') }
    } finally { f.clean() }
  }
})
test('binary, symlink, hardlink, incompatible modes and large versions are inspectable but never writable', async () => {
  for (const kind of ['binary', 'symlink', 'hardlink', 'mode', 'large']) {
    const f = kind === 'binary' ? fixture('file.txt', 'base\0', 'ours\0', 'theirs\0') : kind === 'large' ? fixture('file.txt', 'base\n', 'ours\n', 'T'.repeat(1024 * 1024 + 1)) : fixture()
    try {
      if (kind === 'mode') { chmodSync(join(f.cwd, f.name), 0o755); f.git(['add', '--', f.name]); f.git(['commit', '-qm', 'mode']) }
      f.merge()
      if (kind === 'symlink') { rmSync(join(f.cwd, f.name)); symlinkSync(join(f.cwd, 'keep.txt'), join(f.cwd, f.name)) }
      if (kind === 'hardlink') linkSync(join(f.cwd, f.name), join(f.home, 'hard'))
      const view = await read(f.cwd); assert(view.blocked); const index = readFileSync(join(f.cwd, '.git/index'))
      await assert.rejects(() => saveGitConflict(f.cwd, f.name, view.revision, view.version, 'new')); await assert.rejects(() => resolveGitConflict(f.cwd, f.name, view.revision, view.version)); assert(index.equals(readFileSync(join(f.cwd, '.git/index'))))
    } finally { f.clean() }
  }
})
test('linked worktree and split index resolve in the correct index; clean-filter failures keep original stages', async () => {
  const f = fixture()
  try {
    const other = join(f.home, 'other'); f.git(['worktree', 'add', '-b', 'linked', other, 'main']); assert.throws(() => f.git(['merge', 'feature'], other)); f.git(['update-index', '--split-index'], other)
    const main = readFileSync(join(f.cwd, '.git/index')); await save(other, 'linked\n'); await resolve(other); assert.equal(f.git(['show', ':file.txt'], other), 'linked\n'); assert(main.equals(readFileSync(join(f.cwd, '.git/index')))); assert.equal(f.git(['ls-files', '-u']), '')
    f.merge(); await save(f.cwd, 'result\n'); writeFileSync(join(f.cwd, '.gitattributes'), 'file.txt filter=fail\n'); f.git(['config', 'filter.fail.clean', 'false']); f.git(['config', 'filter.fail.required', 'true'])
    const index = readFileSync(join(f.cwd, '.git/index')); await assert.rejects(() => resolve(f.cwd), /filter|failed/); assert(index.equals(readFileSync(join(f.cwd, '.git/index')))); assert(f.git(['ls-files', '-u']).length > 0)
  } finally { f.clean() }
})
test('custom marker sizes, diff3/zdiff3 blocks, CRLF and incomplete markers remain explicit', async () => {
  const text = 'before\r\n<<<<<<<<< HEAD\r\nours\r\n||||||||| base\r\nbase\r\n=========\r\ntheirs\r\n>>>>>>>>> branch\r\nafter'
  const blocks = conflictBlocks(text, 9); assert.equal(blocks.length, 1); assert.equal(blocks[0]?.line, 2); assert.equal(blocks[0]?.ours, 'ours\r\n'); assert.equal(blocks[0]?.theirs, 'theirs\r\n'); assert.equal(text.slice(0, blocks[0]!.from) + blocks[0]!.ours + text.slice(blocks[0]!.to), 'before\r\nours\r\nafter'); assert.equal(conflictMarkers(text, 9), 4)
  assert.equal(conflictBlocks('<<<<<<< HEAD\nunfinished').length, 0); assert.equal(conflictMarkers('<<<<<<< HEAD\nunfinished'), 1); assert.equal(conflictMarkers('a < b\n===\nnormal'), 0)
  const f = fixture()
  try { writeFileSync(join(f.cwd, '.gitattributes'), 'file.txt conflict-marker-size=2\n'); f.git(['config', 'merge.conflictStyle', 'zdiff3']); f.merge(); const view = await read(f.cwd); assert.equal(view.markerSize, 2); assert.equal(conflictBlocks((view.working as { text: string }).text, 2).length, 1); await assert.rejects(() => resolve(f.cwd), /冲突标记/) } finally { f.clean() }
})
test('Manager coordinates Agent, terminal, writes and acceptance across sessions in the same worktree', async () => {
  const f = fixture(), store = new Store(join(f.home, 'data')), manager = new Manager(store, () => {})
  try {
    const command = join(f.home, 'claude'); copyFileSync(new URL('../../../tests/fixtures/claude-agent.mjs', import.meta.url), command); chmodSync(command, 0o755); await manager.configureAgent('claude', command)
    const project = await manager.addProject(f.cwd), task = await manager.createTask({ projectId: project.id, agentId: 'claude', title: 'conflict', goal: 'resolve', plan: '', historyMode: 'local' }), id = task.currentSessionId
    const run = store.startRun(id, 'done'); store.endRun(run, 'completed'); store.state(id, 'idle'); await manager.transitionTask(task.id, store.tasks.get(task.id).revision, 'review'); const baseline = store.session(id).baseCommit
    f.merge(); let view = await read(f.cwd)
    const terminal = await manager.openTerminal(id, randomUUID(), 80, 24); await manager.saveGitConflict(id, f.name, view.revision, view.version, 'with-terminal\n'); assert.equal(store.tasks.get(task.id).status, 'in_progress'); view = await read(f.cwd); await manager.closeTerminal(id, terminal.id)
    const saving = manager.saveGitConflict(id, f.name, view.revision, view.version, 'saved\n'); assert(manager.activeCount() > 0); assert.throws(() => manager.send(id, 'race'), /Git 操作/); await saving
    assert.equal(store.session(id).baseCommit, baseline)
    view = await read(f.cwd); await manager.resolveGitConflict(id, f.name, view.revision, view.version); assert.equal(f.git(['ls-files', '-u']), '')
    await assert.rejects(() => manager.transitionTask(task.id, store.tasks.get(task.id).revision, 'review'), /正在合并/)
    f.git(['commit', '-qm', 'finish merge in native tool'])
    await manager.transitionTask(task.id, store.tasks.get(task.id).revision, 'review'); await manager.transitionTask(task.id, store.tasks.get(task.id).revision, 'accept'); assert.throws(() => manager.saveGitConflict(id, f.name, view.revision, view.version, 'blocked'), /已接受/)
  } finally { await manager.close(); f.clean() }
})
