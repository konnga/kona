import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'
import { gitRepository, gitLog, gitCommitDetail, gitComparison, gitHistoryPatch } from '../src/service/git/history.ts'
import type { GitLogInput, GitRepository } from '../src/shared/git-history.ts'

function fixture(initial = true, sha256 = false) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'kona-git-history-'))), cwd = join(home, 'repo'); mkdirSync(cwd)
  const git = (args: string[], input?: string | Buffer, directory = cwd) => execFileSync('git', ['--literal-pathspecs', '-c', 'core.hooksPath=/dev/null', '-c', 'user.name=History Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd: directory, encoding: 'utf8', stdio: 'pipe', env: { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null' }, ...(input !== undefined ? { input } : {}) })
  git(['init', '-qb', 'main', ...(sha256 ? ['--object-format=sha256'] : [])])
  if (initial) { writeFileSync(join(cwd, 'a.txt'), 'base\n'); git(['add', '.']); git(['commit', '-qm', 'initial']) }
  return { home, cwd, git, clean: () => rmSync(home, { recursive: true, force: true }) }
}
const input = (repo: GitRepository, ref = 'refs/heads/main'): GitLogInput => ({ ref, tip: ref === 'HEAD' ? repo.head! : repo.branches.find(branch => branch.ref === ref)!.oid, revision: repo.revision, offset: 0, search: '', path: '' })

test('branches include remote tracking, ahead/behind and literal worktree paths without fetching', async () => {
  const f = fixture()
  try {
    const base = f.git(['rev-parse', 'HEAD']).trim()
    f.git(['update-ref', 'refs/remotes/origin/main', base]); f.git(['symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main'])
    f.git(['config', 'branch.main.remote', 'origin']); f.git(['config', 'branch.main.merge', 'refs/heads/main']); f.git(['config', 'remote.origin.fetch', '+refs/heads/*:refs/remotes/origin/*'])
    const tree = f.git(['rev-parse', 'HEAD^{tree}']).trim(), remote = f.git(['commit-tree', tree, '-p', base], 'remote-only\n').trim()
    f.git(['update-ref', 'refs/remotes/origin/main', remote]); f.git(['commit', '--allow-empty', '-qm', 'local-only'])
    const worktree = join(f.home, '工作 副本\nsecond'); f.git(['worktree', 'add', '-qb', 'feature/中文', worktree])
    const repo = await gitRepository(f.cwd)
    assert.equal(repo.currentRef, 'refs/heads/main'); assert.equal(repo.branches.length, 3)
    assert.deepEqual(repo.branches.find(branch => branch.name === 'feature/中文')?.worktrees, [worktree])
    assert.equal(repo.branches.find(branch => branch.name === 'origin/main')?.remote, true)
    const page = await gitLog(f.cwd, input(repo)); assert.deepEqual(page.tracking, { upstream: 'refs/remotes/origin/main', ahead: 1, behind: 1 })
    // Same commit on another branch must not inherit main's upstream relation.
    const other = await gitLog(f.cwd, input(repo, 'refs/heads/feature/中文')); assert.equal(other.tracking, null)
    f.git(['update-ref', '-d', 'refs/remotes/origin/main'])
    const missing = await gitRepository(f.cwd); assert.equal(missing.branches.find(branch => branch.name === 'main')?.upstreamOid, null)
    assert.equal((await gitLog(f.cwd, input(missing))).tracking, null)
  } finally { f.clean() }
})

test('history pagination is bound to refs, supports literal message and file filtering, and preserves metadata', async () => {
  const f = fixture()
  try {
    const tree = f.git(['rev-parse', 'HEAD^{tree}']).trim(); let tip = f.git(['rev-parse', 'HEAD']).trim()
    for (let i = 0; i < 62; i++) tip = f.git(['commit-tree', tree, '-p', tip], `change ${i}${i === 42 ? ' [literal.*]' : ''}\n\nbody ${i}\n\x1e record separator data\n`).trim()
    f.git(['update-ref', 'refs/heads/main', tip])
    const repo = await gitRepository(f.cwd), request = input(repo), first = await gitLog(f.cwd, request)
    assert.equal(first.commits.length, 50); assert.equal(first.nextOffset, 50)
    const second = await gitLog(f.cwd, { ...request, offset: first.nextOffset! }); assert.equal(second.commits.length, 13); assert.equal(second.nextOffset, null)
    assert.equal(new Set([...first.commits, ...second.commits].map(commit => commit.oid)).size, 63)
    const search = await gitLog(f.cwd, { ...request, search: '[literal.*]' }); assert.equal(search.commits.length, 1); assert.equal(search.commits[0]?.subject, 'change 42 [literal.*]'); assert(search.commits[0]?.body.includes('\x1e record separator data'))
    assert.equal(search.commits[0]?.author, 'History Test'); assert.equal(search.commits[0]?.email, 'test@example.invalid')
    assert.equal((await gitLog(f.cwd, { ...request, path: 'a.txt' })).commits.length, 1)
    f.git(['commit', '--allow-empty', '-qm', 'moved'])
    await assert.rejects(() => gitLog(f.cwd, { ...request, offset: 50 }), /已变化/)
    assert.equal((await gitCommitDetail(f.cwd, first.commits[0]!.oid)).subject, 'change 61')
  } finally { f.clean() }
})

test('root/parent/version diffs use exact historical content, literal paths and remain entirely read-only', async () => {
  const f = fixture(), name = ':(glob)*\n文件\t".txt'
  try {
    const initial = f.git(['rev-parse', 'HEAD']).trim()
    const rootFiles = await gitComparison(f.cwd, null, initial, true)
    assert.deepEqual(rootFiles.files, [{ path: 'a.txt', status: 'A' }])
    assert.deepEqual(rootFiles.totals, { additions: 1, deletions: 0 })
    assert.match((await gitHistoryPatch(f.cwd, null, initial, 'a.txt')).patch, /\+base/)
    writeFileSync(join(f.cwd, name), 'old\r\nlast'); writeFileSync(join(f.cwd, 'binary'), Buffer.from([0,1,2])); f.git(['add', '.']); f.git(['commit', '-qm', 'add special'])
    const added = f.git(['rev-parse', 'HEAD']).trim()
    writeFileSync(join(f.cwd, name), 'new\r\nlast'); writeFileSync(join(f.cwd, 'binary'), Buffer.from([0,2,3])); f.git(['mv', 'a.txt', 'moved.txt']); f.git(['add', '.']); f.git(['commit', '-qm', 'historical edits'])
    const edited = f.git(['rev-parse', 'HEAD']).trim()
    writeFileSync(join(f.cwd, name), 'staged'); f.git(['add', '--', name]); writeFileSync(join(f.cwd, name), 'unstaged')
    const index = readFileSync(join(f.cwd, '.git/index')), state = f.git(['status', '--porcelain=v1', '-z'])
    const diff = await gitComparison(f.cwd, added, edited, true)
    assert.deepEqual(diff.totals, { additions: 2, deletions: 2 })
    assert.equal(diff.files.find(file => file.path === 'a.txt')?.status, 'D'); assert.equal(diff.files.find(file => file.path === 'moved.txt')?.status, 'A')
    const patch = await gitHistoryPatch(f.cwd, added, edited, name)
    assert.match(patch.patch, /\+new\r\n/); assert.match(patch.patch, /No newline at end of file/); assert(!patch.patch.includes('unstaged'))
    assert.match((await gitHistoryPatch(f.cwd, added, edited, 'binary')).patch, /Binary files/)
    assert.equal((await gitComparison(f.cwd, edited, edited)).files.length, 0)
    assert(index.equals(readFileSync(join(f.cwd, '.git/index')))); assert.equal(f.git(['status', '--porcelain=v1', '-z']), state); assert.equal(f.git(['rev-parse', 'HEAD']).trim(), edited)
    assert(!existsSync(join(f.cwd, '.git/index.lock')))
  } finally { f.clean() }
})

test('merge commits retain real parents and explicitly compare either parent', async () => {
  const f = fixture()
  try {
    f.git(['checkout', '-qb', 'feature']); writeFileSync(join(f.cwd, 'feature.txt'), 'feature'); f.git(['add', '.']); f.git(['commit', '-qm', 'feature'])
    const feature = f.git(['rev-parse', 'HEAD']).trim()
    f.git(['checkout', '-q', 'main']); writeFileSync(join(f.cwd, 'main.txt'), 'main'); f.git(['add', '.']); f.git(['commit', '-qm', 'main'])
    const main = f.git(['rev-parse', 'HEAD']).trim(); f.git(['merge', '--no-ff', 'feature', '-m', 'merge'])
    const merged = f.git(['rev-parse', 'HEAD']).trim(), detail = await gitCommitDetail(f.cwd, merged)
    assert.deepEqual(detail.parents, [main, feature])
    assert.deepEqual((await gitComparison(f.cwd, main, merged)).files, [{ path: 'feature.txt', status: 'A' }])
    assert.deepEqual((await gitComparison(f.cwd, feature, merged)).files, [{ path: 'main.txt', status: 'A' }])
    await assert.rejects(() => gitComparison(f.cwd, null, merged), /仅根提交/)
    assert.deepEqual((await gitLog(f.cwd, input(await gitRepository(f.cwd)))).commits[0]?.parents, detail.parents)
  } finally { f.clean() }
})

test('unborn and non-Git repositories, detached HEAD and shallow clone have explicit boundaries', async () => {
  const f = fixture(false)
  try {
    const unborn = await gitRepository(f.cwd); assert(unborn.isGit); assert.equal(unborn.head, null); assert.equal(unborn.currentRef, 'refs/heads/main'); assert.deepEqual(unborn.branches, [])
    assert.equal((await gitRepository(f.home)).isGit, false)
    writeFileSync(join(f.cwd, 'a.txt'), 'base'); f.git(['add', '.']); f.git(['commit', '-qm', 'first']); f.git(['commit', '--allow-empty', '-qm', 'second'])
    const tip = f.git(['rev-parse', 'HEAD']).trim(); f.git(['checkout', '--detach', '-q', tip])
    const detached = await gitRepository(f.cwd); assert.equal(detached.currentRef, null); assert.equal((await gitLog(f.cwd, input(detached, 'HEAD'))).commits.length, 2)
    const clone = join(f.home, 'shallow'); f.git(['clone', '--depth=1', pathToFileURL(f.cwd).href, clone])
    const repo = await gitRepository(clone); assert(repo.shallow)
    const page = await gitLog(clone, input(repo, 'HEAD')); assert.equal(page.commits.length, 1)
    await assert.rejects(() => gitComparison(clone, page.commits[0]!.parents[0]!, tip), /对象不存在/)
  } finally { f.clean() }
})

test('history rejects injection and missing paths, disables textconv/external diff and honors exact objects despite replace refs', async () => {
  const f = fixture()
  try {
    const old = f.git(['rev-parse', 'HEAD']).trim(); writeFileSync(join(f.cwd, 'a.txt'), 'new\n'); f.git(['add', '.']); f.git(['commit', '-qm', 'new'])
    const tip = f.git(['rev-parse', 'HEAD']).trim(), marker = join(f.home, 'external-ran'), script = join(f.home, 'external')
    writeFileSync(script, `#!/bin/sh\ntouch '${marker}'\nexit 1\n`); chmodSync(script, 0o755)
    f.git(['config', 'diff.external', script]); f.git(['config', 'diff.custom.textconv', script]); writeFileSync(join(f.cwd, '.gitattributes'), 'a.txt diff=custom\n')
    f.git(['config', 'diff.noprefix', 'true']); f.git(['config', 'diff.context', '100']); f.git(['replace', tip, old])
    assert.equal((await gitCommitDetail(f.cwd, tip)).subject, 'new')
    assert.match((await gitHistoryPatch(f.cwd, old, tip, 'a.txt')).patch, /\+new/); assert(!existsSync(marker))
    await assert.rejects(() => gitCommitDetail(f.cwd, '--output=/tmp/evil'), /ID 无效/)
    await assert.rejects(() => gitHistoryPatch(f.cwd, old, tip, 'missing'), /不在所选/)
    await assert.rejects(() => gitHistoryPatch(f.cwd, old, tip, '../outside'), /路径无效/)
    const request = input(await gitRepository(f.cwd))
    await assert.rejects(() => gitLog(f.cwd, { ...request, ref: '--all' }), /已变化/)
    await assert.rejects(() => gitLog(f.cwd, { ...request, search: 'line\npattern' }), /参数无效/)
    await assert.rejects(() => gitLog(f.cwd, { ...request, offset: 10000 }), /参数无效/)
  } finally { f.clean() }
})

test('SHA-256 repositories and bounded large patches preserve full commit identity', async () => {
  const f = fixture(true, true)
  try {
    writeFileSync(join(f.cwd, 'large.txt'), 'a'.repeat(110000) + '\n'); f.git(['add', '.']); f.git(['commit', '-qm', 'large original'])
    const from = f.git(['rev-parse', 'HEAD']).trim(); writeFileSync(join(f.cwd, 'large.txt'), 'b'.repeat(110000) + '\n'); f.git(['commit', '-qam', 'large edit'])
    const to = f.git(['rev-parse', 'HEAD']).trim(), repo = await gitRepository(f.cwd)
    assert.equal(to.length, 64); assert.equal(repo.head, to); assert.equal((await gitLog(f.cwd, input(repo))).commits[0]?.oid, to)
    const patch = await gitHistoryPatch(f.cwd, from, to, 'large.txt'); assert(patch.truncated); assert.equal(patch.patch.length, 200000)
    assert.deepEqual((await gitCommitDetail(f.cwd, to)).parents, [from])
  } finally { f.clean() }
})

test('partial clone and legacy grafts are refused before object access can contact remote or rewrite ancestry', async () => {
  const f = fixture()
  try {
    const id = f.git(['rev-parse', 'HEAD']).trim(), marker = join(f.home, 'network-called'), script = join(f.home, 'ssh')
    writeFileSync(script, `#!/bin/sh\ntouch '${marker}'\nexit 1\n`); chmodSync(script, 0o755)
    f.git(['config', 'core.sshCommand', script]); f.git(['config', 'remote.origin.url', 'ssh://example.invalid/repo']); f.git(['config', 'remote.origin.promisor', 'true'])
    await assert.rejects(() => gitRepository(f.cwd), /partial clone/)
    await assert.rejects(() => gitCommitDetail(f.cwd, id), /partial clone/)
    assert(!existsSync(marker))
    f.git(['config', 'remote.origin.promisor', 'false']); assert((await gitRepository(f.cwd)).isGit)
    writeFileSync(join(f.cwd, '.git/info/grafts'), `${id}\n`)
    await assert.rejects(() => gitRepository(f.cwd), /grafts/)
  } finally { f.clean() }
})
