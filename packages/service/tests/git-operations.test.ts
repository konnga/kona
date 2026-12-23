import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmodSync, copyFileSync, existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { randomUUID } from 'node:crypto'
import { applyOperation, prepareOperation } from '@kona/service/git/operations'
import { gitState } from '@kona/service/git/workspace'
import { Store } from '@kona/service/store'
import { Manager } from '@kona/service/manager'

function fixture() {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'kona-operation-'))), cwd = join(home, 'repo'); mkdirSync(cwd)
  const git = (args: string[], directory = cwd) => execFileSync('git', ['--literal-pathspecs', '-c', 'user.name=Kona Operation Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd: directory, stdio: 'pipe', encoding: 'utf8', env: { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null', GIT_EDITOR: 'true', GIT_SEQUENCE_EDITOR: 'true' } })
  git(['init', '-qb', 'main']); for (const [key, value] of [['user.name', 'Kona Operation Test'], ['user.email', 'test@example.invalid'], ['commit.gpgsign', 'false'], ['core.hooksPath', '/dev/null'], ['core.editor', 'false']]) git(['config', key!, value!])
  writeFileSync(join(cwd, 'file.txt'), 'base\n'); writeFileSync(join(cwd, 'second.txt'), 'base\n'); writeFileSync(join(cwd, 'keep.txt'), 'original\n'); git(['add', '.']); git(['commit', '-qm', 'base']); const base = git(['rev-parse', 'HEAD']).trim()
  git(['checkout', '-qb', 'feature']); writeFileSync(join(cwd, 'file.txt'), 'theirs\n'); git(['add', '.']); git(['commit', '-qm', 'theirs']); let feature = git(['rev-parse', 'HEAD']).trim()
  git(['checkout', '-q', 'main']); writeFileSync(join(cwd, 'file.txt'), 'ours\n'); git(['add', '.']); git(['commit', '-qm', 'ours']); const main = git(['rev-parse', 'HEAD']).trim()
  const twoCommits = () => {
    git(['checkout', '-q', 'feature']); writeFileSync(join(cwd, 'second.txt'), 'feature second\n'); git(['add', '.']); git(['commit', '-qm', 'feature second']); feature = git(['rev-parse', 'HEAD']).trim()
    git(['checkout', '-q', 'main']); writeFileSync(join(cwd, 'second.txt'), 'main second\n'); git(['add', '.']); git(['commit', '-qm', 'main second']); git(['checkout', '-q', 'feature']); assert.throws(() => git(['rebase', 'main']))
    return { original: feature, onto: git(['rev-parse', 'main']).trim() }
  }
  return { home, cwd, git, base, main, feature, twoCommits, merge: () => assert.throws(() => git(['merge', 'feature'])), clean: () => rmSync(home, { recursive: true, force: true }) }
}
async function plan(cwd: string, action: 'continue' | 'abort') { return prepareOperation(cwd, action, (await gitState(cwd)).revision) }
function solve(f: ReturnType<typeof fixture>, path = 'file.txt', text = 'resolved\n', cwd = f.cwd) { writeFileSync(join(cwd, path), text); f.git(['add', '--', path], cwd) }
function backup(path: string) { return JSON.parse(readFileSync(join(path, 'manifest.json'), 'utf8')) as { files: { path: string; content: string | null }[]; metadata: { path: string; content: string }[]; blobs: string[] } }
async function until(read: () => boolean, timeout = 10000) { const end = Date.now() + timeout; while (!read()) { if (Date.now() > end) throw new Error('fixture timed out'); await new Promise(resolve => setTimeout(resolve, 20)) } }

test('merge continue commits the reviewed real index including existing staged files, honors native parents and retains recovery bytes', async () => {
  const f = fixture()
  try {
    f.merge(); solve(f); writeFileSync(join(f.cwd, 'keep.txt'), 'staged extra\n'); f.git(['add', 'keep.txt']); writeFileSync(join(f.cwd, 'untracked.txt'), 'keep\n')
    const index = readFileSync(join(f.cwd, '.git/index')), before = f.git(['ls-files', '--stage']), check = await plan(f.cwd, 'continue')
    assert.equal(check.kind, 'merge'); assert.equal(check.blocked, null); assert(check.files.some(file => file.path === 'keep.txt')); assert.equal(f.git(['rev-parse', 'HEAD']).trim(), f.main); assert(index.equals(readFileSync(join(f.cwd, '.git/index'))))
    const result = await applyOperation(f.cwd, check, join(f.home, 'recovery')); assert.equal(result.status, 'completed'); assert.equal(result.operation, null)
    assert.equal(f.git(['show', '-s', '--format=%P', 'HEAD']).trim(), `${f.main} ${f.feature}`); assert.equal(f.git(['show', 'HEAD:keep.txt']), 'staged extra\n'); assert.equal(f.git(['show', 'HEAD:file.txt']), 'resolved\n'); assert.equal(f.git(['ls-files', '--stage']), before); assert.equal(readFileSync(join(f.cwd, 'untracked.txt'), 'utf8'), 'keep\n')
    assert(index.equals(readFileSync(join(result.recoveryPath, 'index')))); const saved = backup(result.recoveryPath), file = saved.files.find(file => file.path === 'file.txt')!; assert.equal(readFileSync(join(result.recoveryPath, file.content!), 'utf8'), 'resolved\n'); assert.equal(readFileSync(join(result.recoveryPath, saved.files.find(file => file.path === 'untracked.txt')!.content!), 'utf8'), 'keep\n'); assert(saved.metadata.some(file => file.path === 'MERGE_HEAD')); assert(saved.blobs.length > 0); assert(existsSync(join(result.recoveryPath, 'result.json')))
  } finally { f.clean() }
})
test('merge abort uses native recovery target and saves edited conflict, staged blob and operation metadata before restoring', async () => {
  const f = fixture()
  try {
    f.merge(); const stages = f.git(['ls-files', '--stage']); writeFileSync(join(f.cwd, 'file.txt'), 'manual result\n'); writeFileSync(join(f.cwd, 'keep.txt'), 'extra stage\n'); f.git(['add', 'keep.txt']); writeFileSync(join(f.cwd, 'untracked.txt'), 'safe\n')
    const check = await plan(f.cwd, 'abort'); assert.equal(check.blocked, null); assert.equal(check.targetOid, f.main); assert(check.conflicts.includes('file.txt'))
    const index = readFileSync(join(f.cwd, '.git/index')), result = await applyOperation(f.cwd, check, join(f.home, 'recovery')); assert.equal(result.status, 'completed'); assert.equal(f.git(['rev-parse', 'HEAD']).trim(), f.main); assert.equal(f.git(['ls-files', '-u']), ''); assert.equal(readFileSync(join(f.cwd, 'file.txt'), 'utf8'), 'ours\n'); assert.equal(readFileSync(join(f.cwd, 'untracked.txt'), 'utf8'), 'safe\n')
    const saved = backup(result.recoveryPath); assert(index.equals(readFileSync(join(result.recoveryPath, 'index')))); assert.equal(readFileSync(join(result.recoveryPath, saved.files.find(file => file.path === 'file.txt')!.content!), 'utf8'), 'manual result\n'); assert(saved.blobs.some(oid => stages.includes(oid)))
  } finally { f.clean() }
})
test('real multi-commit rebase continues into a new conflict then completes from a newly checked snapshot', async () => {
  const f = fixture()
  try {
    const start = f.twoCommits(); solve(f)
    let check = await plan(f.cwd, 'continue'); assert.equal(check.kind, 'rebase'); assert.equal(check.targetOid, start.original); assert(check.files.some(file => file.path === 'second.txt'))
    const first = await applyOperation(f.cwd, check, join(f.home, 'recovery')); assert.equal(first.status, 'conflicts'); assert(first.conflicts.includes('second.txt')); assert.notEqual(first.head, start.onto); assert(existsSync(join(f.cwd, '.git/rebase-merge')))
    check = await plan(f.cwd, 'continue'); assert.match(check.blocked!, /未标记解决/); await assert.rejects(() => applyOperation(f.cwd, check, join(f.home, 'recovery')), /未标记解决/)
    solve(f, 'second.txt', 'combined second\n'); const last = await applyOperation(f.cwd, await plan(f.cwd, 'continue'), join(f.home, 'recovery')); assert.equal(last.status, 'completed'); assert.equal(f.git(['symbolic-ref', 'HEAD']).trim(), 'refs/heads/feature'); assert(!existsSync(join(f.cwd, '.git/rebase-merge'))); assert.equal(f.git(['show', 'HEAD:second.txt']), 'combined second\n')
  } finally { f.clean() }
})
test('rebase abort after partial progress returns to the original branch tip and preserves the pre-abort conflict in recovery', async () => {
  const f = fixture()
  try {
    const start = f.twoCommits(); solve(f); await applyOperation(f.cwd, await plan(f.cwd, 'continue'), join(f.home, 'recovery')); writeFileSync(join(f.cwd, 'second.txt'), 'unfinished manual\n')
    const result = await applyOperation(f.cwd, await plan(f.cwd, 'abort'), join(f.home, 'recovery')); assert.equal(result.status, 'completed'); assert.equal(result.head, start.original); assert.equal(f.git(['symbolic-ref', 'HEAD']).trim(), 'refs/heads/feature'); assert.equal(f.git(['show', 'HEAD:second.txt']), 'feature second\n')
    const saved = backup(result.recoveryPath); assert.equal(readFileSync(join(result.recoveryPath, saved.files.find(file => file.path === 'second.txt')!.content!), 'utf8'), 'unfinished manual\n')
  } finally { f.clean() }
})
test('actual cherry-pick and revert continue or abort keep native semantics and do not invoke the configured editor', async () => {
  for (const kind of ['cherry-pick', 'revert'] as const) for (const action of ['continue', 'abort'] as const) {
    const f = fixture()
    try {
      assert.throws(() => f.git([kind, f.feature])); if (action === 'continue') solve(f)
      const check = await plan(f.cwd, action); assert.equal(check.kind, kind); assert.equal(check.blocked, null)
      const result = await applyOperation(f.cwd, check, join(f.home, 'recovery')); assert.equal(result.status, 'completed'); assert.equal(result.operation, null)
      assert.equal(f.git(['symbolic-ref', 'HEAD']).trim(), 'refs/heads/main'); if (action === 'abort') assert.equal(result.head, f.main); else { assert.notEqual(result.head, f.main); assert.equal(f.git(['show', 'HEAD:file.txt']), 'resolved\n') }
    } finally { f.clean() }
  }
})
test('file identity, index, config, refs and operation metadata changes invalidate plans; expiry and foreign locks never execute', async () => {
  const f = fixture()
  try {
    f.merge(); solve(f); let check = await plan(f.cwd, 'continue'); const head = f.git(['rev-parse', 'HEAD']), file = join(f.cwd, 'file.txt')
    writeFileSync(join(f.cwd, 'replace'), readFileSync(file)); renameSync(join(f.cwd, 'replace'), file); await assert.rejects(() => applyOperation(f.cwd, check, join(f.home, 'recovery')), /已变化/)
    check = await plan(f.cwd, 'continue'); writeFileSync(join(f.cwd, '.git/MERGE_MSG'), 'changed message\n'); await assert.rejects(() => applyOperation(f.cwd, check, join(f.home, 'recovery')), /已变化/)
    check = await plan(f.cwd, 'continue'); f.git(['config', 'core.editor', 'changed']); await assert.rejects(() => applyOperation(f.cwd, check, join(f.home, 'recovery')), /已变化/)
    check = await plan(f.cwd, 'continue'); f.git(['branch', 'new-reference']); await assert.rejects(() => applyOperation(f.cwd, check, join(f.home, 'recovery')), /已变化/)
    check = await plan(f.cwd, 'continue'); f.git(['update-index', '--chmod=+x', 'file.txt']); await assert.rejects(() => applyOperation(f.cwd, check, join(f.home, 'recovery')), /已变化/); chmodSync(file, 0o755)
    check = await plan(f.cwd, 'continue'); const lock = join(f.cwd, '.git/index.lock'); writeFileSync(lock, 'foreign'); await assert.rejects(() => applyOperation(f.cwd, check, join(f.home, 'recovery')), /锁定/); assert.equal(readFileSync(lock, 'utf8'), 'foreign'); rmSync(lock)
    await assert.rejects(() => applyOperation(f.cwd, { ...check, expiresAt: Date.now() - 1 }, join(f.home, 'recovery')), /过期/); assert.equal(f.git(['rev-parse', 'HEAD']), head); assert(existsSync(join(f.cwd, '.git/MERGE_HEAD'))); assert(!existsSync(join(f.cwd, '.git/kona-operation.lock')))
  } finally { f.clean() }
})
test('native hook rejection and post-commit side effects report actual state without rollback or retry', async () => {
  const f = fixture()
  try {
    f.merge(); solve(f); const hooks = join(f.home, 'hooks'); mkdirSync(hooks); const hook = join(hooks, 'pre-commit'); writeFileSync(hook, '#!/bin/sh\nexit 1\n'); chmodSync(hook, 0o755); f.git(['config', 'core.hooksPath', hooks])
    const result = await applyOperation(f.cwd, await plan(f.cwd, 'continue'), join(f.home, 'recovery')); assert.equal(result.status, 'failed'); assert.equal(result.head, f.main); assert(existsSync(join(f.cwd, '.git/MERGE_HEAD'))); assert.equal(f.git(['show', ':file.txt']), 'resolved\n'); assert(existsSync(join(result.recoveryPath, 'index')))
    rmSync(hook); const post = join(hooks, 'post-commit'); writeFileSync(post, '#!/bin/sh\nprintf hook-side-effect > keep.txt\n'); chmodSync(post, 0o755)
    const finished = await applyOperation(f.cwd, await plan(f.cwd, 'continue'), join(f.home, 'recovery')); assert.equal(finished.status, 'completed'); assert.match(finished.message, /仍有改动/); assert.equal(readFileSync(join(f.cwd, 'keep.txt'), 'utf8'), 'hook-side-effect')
  } finally { f.clean() }
})
test('multi-commit cherry-pick and revert continue into the next conflict and abort back to the sequencer start', async () => {
  for (const kind of ['cherry-pick', 'revert'] as const) {
    const f = fixture()
    try {
      const start = f.twoCommits(); f.git(['rebase', '--abort']); f.git(['checkout', '-q', 'main'])
      assert.throws(() => f.git(kind === 'cherry-pick' ? [kind, f.feature, start.original] : [kind, start.original, f.feature]))
      solve(f, kind === 'cherry-pick' ? 'file.txt' : 'second.txt')
      const check = await plan(f.cwd, 'continue'); assert.equal(check.targetOid, start.onto); assert.equal(check.kind, kind)
      const progress = await applyOperation(f.cwd, check, join(f.home, 'recovery')); assert.equal(progress.status, 'conflicts'); assert(progress.conflicts.includes(kind === 'cherry-pick' ? 'second.txt' : 'file.txt'))
      const abort = await applyOperation(f.cwd, await plan(f.cwd, 'abort'), join(f.home, 'recovery')); assert.equal(abort.status, 'completed'); assert.equal(abort.head, start.onto); assert(!existsSync(join(f.cwd, '.git/sequencer')))
    } finally { f.clean() }
  }
})
test('a hook-altered commit is reported as uncertain and failed recovery creation never starts Git', async () => {
  const f = fixture()
  try {
    f.merge(); solve(f); const current = await plan(f.cwd, 'continue'), index = readFileSync(join(f.cwd, '.git/index')), notDirectory = join(f.home, 'not-directory'); writeFileSync(notDirectory, 'keep')
    await assert.rejects(() => applyOperation(f.cwd, current, notDirectory)); assert.equal(f.git(['rev-parse', 'HEAD']).trim(), f.main); assert(index.equals(readFileSync(join(f.cwd, '.git/index')))); assert(!existsSync(join(f.cwd, '.git/kona-operation.lock')))
    const hooks = join(f.home, 'hooks'); mkdirSync(hooks); const hook = join(hooks, 'pre-commit'); writeFileSync(hook, '#!/bin/sh\nprintf hook-altered > file.txt\ngit add -- file.txt\n'); chmodSync(hook, 0o755); f.git(['config', 'core.hooksPath', hooks])
    const result = await applyOperation(f.cwd, await plan(f.cwd, 'continue'), join(f.home, 'recovery')); assert.equal(result.status, 'uncertain'); assert.notEqual(result.head, f.main); assert.equal(f.git(['show', 'HEAD:file.txt']), 'hook-altered'); const saved = backup(result.recoveryPath); assert.equal(readFileSync(join(result.recoveryPath, saved.files.find(file => file.path === 'file.txt')!.content!), 'utf8'), 'resolved\n')
  } finally { f.clean() }
})
test('autostash, interactive todo, ignored collisions and unsafe file shapes block before native mutations', async () => {
  for (const kind of ['autostash', 'todo', 'ignored', 'hardlink', 'symlink'] as const) {
    const f = fixture()
    try {
      if (kind === 'autostash') { f.git(['checkout', '-q', 'feature']); writeFileSync(join(f.cwd, 'keep.txt'), 'dirty before rebase\n'); assert.throws(() => f.git(['rebase', '--autostash', 'main'])) }
      else if (kind === 'todo' || kind === 'ignored') {
        if (kind === 'ignored') { f.git(['checkout', '-q', 'feature']); writeFileSync(join(f.cwd, 'new.txt'), 'new tracked\n'); f.git(['add', '.']); f.git(['commit', '-qm', 'new file']); f.git(['checkout', '-q', 'main']); writeFileSync(join(f.cwd, '.gitignore'), 'new.txt\n'); f.git(['add', '.gitignore']); f.git(['commit', '-qm', 'ignore']); writeFileSync(join(f.cwd, 'new.txt'), 'ignored safe\n') }
        f.git(['checkout', '-q', 'feature']); assert.throws(() => f.git(['rebase', 'main'])); solve(f)
        if (kind === 'ignored') writeFileSync(join(f.cwd, 'new.txt'), 'ignored safe\n')
        if (kind === 'todo') writeFileSync(join(f.cwd, '.git/rebase-merge/git-rebase-todo'), 'exec touch never-executed\n')
      } else { f.merge(); if (kind === 'hardlink') linkSync(join(f.cwd, 'file.txt'), join(f.home, 'hardlink')); else { rmSync(join(f.cwd, 'file.txt')); symlinkSync(join(f.cwd, 'keep.txt'), join(f.cwd, 'file.txt')) } }
      const head = f.git(['rev-parse', 'HEAD']), index = readFileSync(join(f.cwd, '.git/index'))
      if (kind === 'hardlink' || kind === 'symlink') await assert.rejects(() => plan(f.cwd, 'abort'), /链接|类型/)
      else { const check = await plan(f.cwd, 'abort'); assert(check.blocked, kind); await assert.rejects(() => applyOperation(f.cwd, check, join(f.home, 'recovery'))) }
      assert.equal(f.git(['rev-parse', 'HEAD']), head); assert(index.equals(readFileSync(join(f.cwd, '.git/index')))); assert(!existsSync(join(f.cwd, 'never-executed'))); if (kind === 'ignored') assert.equal(readFileSync(join(f.cwd, 'new.txt'), 'utf8'), 'ignored safe\n')
    } finally { f.clean() }
  }
})
test('real linked worktree with split index continues only its own operation and root sessions are required', async () => {
  const f = fixture()
  try {
    const other = join(f.home, 'other'); f.git(['worktree', 'add', '-b', 'linked', other, 'main']); assert.throws(() => f.git(['merge', 'feature'], other)); solve(f, 'file.txt', 'linked\n', other); f.git(['update-index', '--split-index'], other)
    const index = readFileSync(join(f.cwd, '.git/index')), head = f.git(['rev-parse', 'HEAD']), shared = readFileSync(join(other, f.git(['rev-parse', '--shared-index-path'], other).trim())); const result = await applyOperation(other, await plan(other, 'continue'), join(f.home, 'recovery')); assert.equal(result.status, 'completed'); assert.equal(f.git(['show', 'HEAD:file.txt'], other), 'linked\n'); assert.equal(f.git(['rev-parse', 'HEAD']), head); assert(index.equals(readFileSync(join(f.cwd, '.git/index')))); assert(shared.equals(readFileSync(join(result.recoveryPath, 'shared-index'))))
    f.merge(); mkdirSync(join(f.cwd, 'subdir')); await assert.rejects(() => plan(join(f.cwd, 'subdir'), 'abort'), /仓库根目录/)
  } finally { f.clean() }
})
test('Manager binds and cancels single-use plans, reserves admission, expires idle drivers and keeps native identity and task baseline', async () => {
  const f = fixture(), store = new Store(join(f.home, 'data')), manager = new Manager(store, () => {})
  try {
    const cli = join(f.home, 'claude'); copyFileSync(new URL('../../../tests/fixtures/claude-agent.mjs', import.meta.url), cli); chmodSync(cli, 0o755); await manager.configureAgent('claude', cli); const project = await manager.addProject(f.cwd)
    const task = await manager.createTask({ projectId: project.id, agentId: 'claude', title: 'operation', goal: 'verify', plan: '', historyMode: 'local' }), id = task.currentSessionId, other = await manager.createSession({ projectId: project.id, agentId: 'claude', historyMode: 'local' })
    manager.send(id, 'fixture'); await until(() => store.session(id).state === 'awaiting'); await manager.stop(id); await until(() => store.session(id).state === 'idle')
    const pid = (manager as unknown as { drivers: Map<string, { process: { child: { pid: number } } }> }).drivers.get(id)!.process.child.pid; process.kill(pid, 0); const baseline = store.session(id).baseCommit, native = store.session(id).nativeId
    const run = store.startRun(id, 'done'); store.endRun(run, 'completed'); store.state(id, 'idle'); await manager.transitionTask(task.id, store.tasks.get(task.id).revision, 'review'); f.merge(); solve(f)
    let check = await manager.prepareGitOperation(id, 'continue', (await manager.gitState(id)).revision); await assert.rejects(() => manager.applyGitOperation(other.id, check.id), /失效/); manager.discardGitOperation(id, check.id); await assert.rejects(() => manager.applyGitOperation(id, check.id), /失效/)
    const terminal = await manager.openTerminal(id, randomUUID(), 80, 24); await assert.rejects(() => manager.prepareGitOperation(id, 'continue', ''), /已变化/); await manager.closeTerminal(id, terminal.id)
    manager.send(other.id, 'fixture'); await until(() => store.session(other.id).state === 'awaiting'); await assert.rejects(async () => manager.prepareGitOperation(id, 'continue', (await manager.gitState(id)).revision), /Agent 任务运行/); await manager.stop(other.id); await until(() => store.session(other.id).state === 'idle')
    check = await manager.prepareGitOperation(id, 'continue', (await manager.gitState(id)).revision); const applying = manager.applyGitOperation(id, check.id); assert(manager.activeCount() > 0); assert.throws(() => manager.send(other.id, 'race'), /Git 操作/); const result = await applying; assert.equal(result.status, 'completed'); await assert.rejects(() => manager.applyGitOperation(id, check.id), /失效/)
    assert.equal(store.session(id).baseCommit, baseline); assert.equal(store.session(id).nativeId, native); assert.equal(store.tasks.get(task.id).status, 'in_progress'); assert.equal(store.tasks.detail(task.id).events.at(-1)?.kind, 'git_operation'); assert.throws(() => process.kill(pid, 0), /ESRCH/)
  } finally { await manager.close(); f.clean() }
})
