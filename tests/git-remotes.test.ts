import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'
import { gitOutgoing, gitRemotes } from '../src/service/git-remotes.ts'
import type { GitRemoteState } from '../src/shared/git-remotes.ts'
import { Manager } from '../src/service/manager.ts'
import { Store } from '../src/service/store.ts'

function fixture(sha256 = false) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'kona-remote-'))), cwd = join(home, 'repo'), remote = join(home, 'origin.git'); mkdirSync(cwd)
  const git = (args: string[], input?: string, directory = cwd) => execFileSync('git', ['--no-pager', '--literal-pathspecs', '-c', 'core.hooksPath=/dev/null', '-c', 'user.name=Kona Remote Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd: directory, input, encoding: 'utf8', stdio: 'pipe', env: { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null' } })
  git(['init', '-qb', 'main', ...(sha256 ? ['--object-format=sha256'] : [])]); git(['config', 'user.name', 'Kona Remote Test']); git(['config', 'user.email', 'test@example.invalid']); git(['config', 'commit.gpgsign', 'false']); git(['config', 'push.default', 'simple']); git(['config', 'remote.pushDefault', 'origin'])
  writeFileSync(join(cwd, 'file.txt'), 'base\n'); git(['add', '.']); git(['commit', '-qm', 'base']); const base = git(['rev-parse', 'HEAD']).trim(), tree = git(['rev-parse', 'HEAD^{tree}']).trim()
  git(['clone', '--bare', '--no-hardlinks', '-q', cwd, remote]); git(['remote', 'add', 'origin', remote]); git(['config', 'branch.main.remote', 'origin']); git(['config', 'branch.main.merge', 'refs/heads/main']); git(['update-ref', 'refs/remotes/origin/main', base])
  const commit = (parent: string, message: string) => git(['commit-tree', tree, '-p', parent], message + '\n').trim()
  const chain = (count: number) => { let tip = base; for (let at = 1; at <= count; at++) tip = commit(tip, `local ${at}\n\nbody ${at}\n\x1e <script>neverExecute()</script>`); git(['update-ref', 'refs/heads/main', tip]); return tip }
  const addRemote = (name: string) => { const path = join(home, name.replaceAll('/', '_') + '.git'); git(['clone', '--bare', '--no-hardlinks', '-q', remote, path]); git(['remote', 'add', name, path]); return path }
  return { home, cwd, remote, git, base, commit, chain, addRemote, clean: () => rmSync(home, { recursive: true, force: true }) }
}
function input(state: GitRemoteState, ref = 'refs/heads/main', offset = 0) { return { ref, tip: state.branches.find(branch => branch.ref === ref)!.oid, revision: state.revision, offset } }
async function read(cwd: string) { const state = await gitRemotes(cwd); return gitOutgoing(cwd, input(state)) }
async function until(read: () => boolean) { const end = Date.now() + 10000; while (!read()) { if (Date.now() > end) throw new Error('protocol fixture timed out'); await new Promise(resolve => setTimeout(resolve, 20)) } }

test('outgoing pages use exact cached target and committed graph without contacting an already newer real bare remote or altering index/worktree', async () => {
  const f = fixture()
  try {
    const tip = f.chain(63); f.git(['push', '--no-verify', 'origin', 'main']); f.git(['update-ref', 'refs/remotes/origin/main', f.base])
    writeFileSync(join(f.cwd, 'file.txt'), 'staged\n'); f.git(['add', 'file.txt']); writeFileSync(join(f.cwd, 'file.txt'), 'unstaged\n')
    const index = readFileSync(join(f.cwd, '.git/index')), head = f.git(['rev-parse', 'HEAD']), status = f.git(['status', '--porcelain=v1', '-z']), actualRemote = f.git(['rev-parse', 'refs/heads/main'], undefined, f.remote)
    const state = await gitRemotes(f.cwd), first = await gitOutgoing(f.cwd, input(state)), second = await gitOutgoing(f.cwd, input(state, 'refs/heads/main', first.nextOffset!))
    assert.equal(state.remotes[0]?.name, 'origin'); assert.equal(state.remotes[0]?.sameAddresses, true); assert.equal(first.target?.remoteRef, 'refs/heads/main'); assert.equal(first.target?.oid, f.base); assert.equal(first.ahead, 63); assert.equal(first.behind, 0); assert.equal(first.status, 'ahead'); assert.equal(first.commits.length, 50); assert.equal(first.commits[0]?.oid, tip); assert.equal(second.commits.length, 13); assert.equal(second.nextOffset, null); assert.equal(new Set([...first.commits, ...second.commits].map(commit => commit.oid)).size, 63); assert.match(first.commits[0]!.body, /neverExecute/)
    assert.equal(f.git(['rev-parse', 'refs/heads/main'], undefined, f.remote), actualRemote); assert.equal(actualRemote.trim(), tip); assert.equal(f.git(['rev-parse', 'HEAD']), head); assert.equal(f.git(['status', '--porcelain=v1', '-z']), status); assert(index.equals(readFileSync(join(f.cwd, '.git/index')))); assert.equal(readFileSync(join(f.cwd, 'file.txt'), 'utf8'), 'unstaged\n')
  } finally { f.clean() }
})
test('triangular push target and branch pushRemote precedence match native file-only dry-run and differ from fetch upstream', async () => {
  const f = fixture()
  try {
    const tip = f.chain(3); f.addRemote('upstream'); const fork = f.addRemote('fork'); f.git(['config', 'branch.main.remote', 'upstream']); f.git(['config', 'branch.main.merge', 'refs/heads/release']); f.git(['config', 'remote.pushDefault', 'fork']); f.git(['update-ref', 'refs/remotes/upstream/release', f.commit(f.base, 'upstream-only')]); f.git(['update-ref', 'refs/remotes/fork/main', f.base])
    let page = await read(f.cwd); assert.equal(page.upstream?.remote, 'upstream'); assert.equal(page.upstream?.remoteRef, 'refs/heads/release'); assert.equal(page.target?.remote, 'fork'); assert.equal(page.target?.remoteRef, 'refs/heads/main'); assert.equal(page.ahead, 3); assert.equal(page.behind, 0)
    const before = f.git(['rev-parse', 'refs/heads/main'], undefined, fork), native = f.git(['push', '--dry-run', '--porcelain']); assert(native.includes('refs/heads/main:refs/heads/main')); assert.equal(f.git(['rev-parse', 'refs/heads/main'], undefined, fork), before)
    f.git(['config', 'branch.main.pushRemote', 'origin']); page = await read(f.cwd); assert.equal(page.target?.remote, 'origin'); assert.equal(page.tip, tip)
    f.git(['config', 'push.default', 'upstream']); page = await read(f.cwd); assert.equal(page.status, 'unknown'); assert.match(page.reason!, /同一远程/)
    f.git(['config', 'push.default', 'current']); page = await read(f.cwd); assert.equal(page.target?.remoteRef, 'refs/heads/main'); assert.equal(page.ahead, 3)
  } finally { f.clean() }
})
test('default modes, absent upstream, mirror, custom refspec, multiple push URLs and local-dot target stay explicit instead of guessing', async () => {
  const f = fixture()
  try {
    f.chain(1); f.git(['config', 'branch.main.merge', 'refs/heads/review']); f.git(['update-ref', 'refs/remotes/origin/review', f.base]); let page = await read(f.cwd); assert.equal(page.status, 'unknown'); assert.match(page.reason!, /同名/)
    for (const mode of ['upstream', 'tracking']) { f.git(['config', 'push.default', mode]); page = await read(f.cwd); assert.equal(page.target?.remoteRef, 'refs/heads/review'); assert.equal(page.ahead, 1) }
    f.git(['config', '--unset', 'branch.main.merge']); f.git(['config', 'push.default', 'simple']); page = await read(f.cwd); assert.equal(page.status, 'unknown'); assert.equal(page.ahead, null)
    f.git(['config', 'push.default', 'current']); page = await read(f.cwd); assert.equal(page.target?.remoteRef, 'refs/heads/main'); assert.equal(page.ahead, 1)
    for (const mode of ['matching', 'nothing']) { f.git(['config', 'push.default', mode]); page = await read(f.cwd); assert.equal(page.status, 'unknown'); assert.match(page.reason!, new RegExp(mode)); assert.deepEqual(page.commits, []) }
    f.git(['config', 'push.default', 'current']); f.git(['config', 'remote.origin.push', 'refs/heads/main:refs/heads/review']); page = await read(f.cwd); assert.equal(page.mode, 'custom'); assert.equal(page.pushRemote, 'origin'); assert.match(page.reason!, /显式推送规则/); f.git(['config', '--unset', 'remote.origin.push'])
    f.git(['config', 'remote.origin.mirror', 'true']); page = await read(f.cwd); assert.match(page.reason!, /mirror/); f.git(['config', 'remote.origin.mirror', 'false'])
    f.git(['config', '--add', 'remote.origin.pushurl', f.remote]); f.git(['config', '--add', 'remote.origin.pushurl', f.remote]); page = await read(f.cwd); assert.match(page.reason!, /多个推送地址/); f.git(['config', '--unset-all', 'remote.origin.pushurl'])
    f.git(['config', '--unset', 'remote.pushDefault']); f.git(['config', 'branch.main.remote', '.']); f.git(['config', 'branch.main.merge', 'refs/heads/review']); f.git(['branch', 'review', f.base]); page = await read(f.cwd); assert.equal(page.status, 'unknown'); assert.match(page.reason!, /本机仓库/)
  } finally { f.clean() }
})
test('fetch refspec mappings, exclusions, missing cache, divergence and target changes bind the comparison and pagination', async () => {
  const f = fixture()
  try {
    f.chain(2); f.git(['config', 'push.default', 'current']); f.git(['config', '--replace-all', 'remote.origin.fetch', '+refs/heads/main:refs/remotes/custom/cache']); f.git(['update-ref', 'refs/remotes/custom/cache', f.commit(f.base, 'remote-only')])
    let state = await gitRemotes(f.cwd), page = await gitOutgoing(f.cwd, input(state)); assert.equal(page.target?.trackingRef, 'refs/remotes/custom/cache'); assert.equal(page.status, 'diverged'); assert.equal(page.ahead, 2); assert.equal(page.behind, 1)
    f.git(['update-ref', 'refs/remotes/custom/cache', f.base]); await assert.rejects(() => gitOutgoing(f.cwd, input(state)), /已变化/)
    state = await gitRemotes(f.cwd); writeFileSync(join(f.cwd, 'file.txt'), 'uncommitted is not outgoing\n'); page = await gitOutgoing(f.cwd, input(state)); assert.equal(page.ahead, 2)
    f.git(['config', '--add', 'remote.origin.fetch', '^refs/heads/main']); page = await read(f.cwd); assert.equal(page.status, 'unknown'); assert.match(page.reason!, /排除/)
    f.git(['config', '--unset-all', 'remote.origin.fetch']); f.git(['config', 'remote.origin.fetch', '+refs/heads/*:refs/remotes/custom/*']); page = await read(f.cwd); assert.equal(page.target?.trackingRef, 'refs/remotes/custom/main'); assert.equal(page.target?.oid, null); assert.equal(page.ahead, null); assert.match(page.reason!, /无法判断远端分支是否存在/)
    f.git(['update-ref', 'refs/remotes/custom/main', f.base]); f.git(['config', '--add', 'remote.origin.fetch', '+refs/heads/main:refs/remotes/custom/another']); page = await read(f.cwd); assert.equal(page.status, 'unknown'); assert.match(page.reason!, /多个缓存/)
  } finally { f.clean() }
})
test('expanded fetch/push addresses redact credentials and query/fragment data, hide custom helpers and never execute remote transports', async () => {
  const f = fixture()
  try {
    const secret = 'SYNTHETIC_URL_CREDENTIAL', marker = join(f.home, 'transport-called')
    f.git(['config', 'url.https://reader:FETCH_SECRET@example.invalid/fetch/.insteadOf', 'kona-alias:']); f.git(['config', 'url.ssh://writer:PUSH_SECRET@example.invalid/push/.pushInsteadOf', 'kona-alias:']); f.git(['config', 'remote.origin.url', `kona-alias:repo.git?token=${secret}#private`])
    let state = await gitRemotes(f.cwd), remote = state.remotes.find(remote => remote.name === 'origin')!; assert.equal(remote.sameAddresses, false); assert.equal(remote.fetch[0]?.label, 'https://example.invalid/fetch/repo.git'); assert.equal(remote.push[0]?.label, 'ssh://example.invalid/push/repo.git'); assert(remote.fetch[0]?.redacted); assert(remote.push[0]?.redacted); assert(!JSON.stringify(state).includes(secret)); assert(!JSON.stringify(state).includes('FETCH_SECRET')); assert(!JSON.stringify(state).includes('PUSH_SECRET'))
    f.git(['config', 'remote.origin.pushurl', `ssh://user:${secret}@example.invalid/explicit.git?password=${secret}#fragment`]); remote = (await gitRemotes(f.cwd)).remotes[0]!; assert.equal(remote.push[0]?.label, 'ssh://example.invalid/explicit.git')
    state = await gitRemotes(f.cwd); f.git(['config', 'remote.origin.pushurl', `ssh://user:CHANGED_SECRET@example.invalid/explicit.git?password=${secret}#fragment`]); await assert.rejects(() => gitOutgoing(f.cwd, input(state)), /已变化/)
    f.git(['config', '--unset', 'remote.origin.pushurl']); f.git(['config', 'remote.origin.url', `ext::sh -c 'touch ${marker}' ${secret}`]); f.git(['config', 'protocol.ext.allow', 'always']); state = await gitRemotes(f.cwd); await gitOutgoing(f.cwd, input(state)); assert.equal(state.remotes[0]?.fetch[0]?.label, '自定义传输地址（已隐藏）'); assert(!JSON.stringify(state).includes(secret)); assert(!JSON.stringify(state).includes(marker)); assert(!existsSync(marker))
    f.git(['config', 'remote.origin.fetch', secret + ' malformed refspec']); await assert.rejects(() => gitRemotes(f.cwd), error => error instanceof Error && !error.message.includes(secret))
  } finally { f.clean() }
})
test('non-Git/unborn, actual shallow clone, promisor, limits, invalid input, SHA-256 and noncurrent branches have explicit read-only boundaries', async () => {
  const f = fixture(true)
  try {
    const empty = join(f.home, 'empty'); mkdirSync(empty); assert.equal((await gitRemotes(empty)).isGit, false); f.git(['init', '-qb', 'new', empty]); let state = await gitRemotes(empty); assert.equal(state.isGit, true); assert.equal(state.head, null); assert.deepEqual(state.branches, [])
    f.chain(2); f.git(['branch', 'feature/中文', f.base]); f.git(['config', 'push.default', 'current']); f.git(['update-ref', 'refs/remotes/origin/feature/中文', f.base]); state = await gitRemotes(f.cwd); const page = await gitOutgoing(f.cwd, input(state, 'refs/heads/feature/中文')); assert.equal(page.status, 'equal'); assert.equal(page.tip.length, 64); assert.equal(f.git(['symbolic-ref', 'HEAD']).trim(), 'refs/heads/main')
    for (const bad of [{ ...input(state), ref: 'refs/remotes/origin/main' }, { ...input(state), offset: 1 }, { ...input(state), tip: 'HEAD' }, { ...input(state), offset: 10000 }]) await assert.rejects(() => gitOutgoing(f.cwd, bad), /参数无效/)
    const shallow = join(f.home, 'shallow'); f.git(['clone', '-q', '--depth=1', pathToFileURL(f.remote).href, shallow]); f.git(['config', 'push.default', 'current'], undefined, shallow); f.git(['config', 'remote.pushDefault', 'origin'], undefined, shallow); const limited = await read(shallow); assert.equal(limited.status, 'unknown'); assert.match(limited.reason!, /浅克隆/)
    f.git(['config', 'remote.origin.promisor', 'true']); await assert.rejects(() => gitRemotes(f.cwd), /partial clone/); f.git(['config', '--unset', 'remote.origin.promisor'])
    for (let at = 0; at < 17; at++) f.git(['config', '--add', 'remote.origin.pushurl', f.remote]); await assert.rejects(() => gitRemotes(f.cwd), /16 个/)
  } finally { f.clean() }
})
test('Manager reads preserve live Agent state, accepted task/native metadata and remain available with an actual terminal', async () => {
  const f = fixture(), store = new Store(join(f.home, 'data')), manager = new Manager(store, () => {})
  try {
    f.chain(2); const cli = join(f.home, 'claude'); copyFileSync('tests/fixtures/claude-agent.mjs', cli); chmodSync(cli, 0o755); await manager.configureAgent('claude', cli); const project = await manager.addProject(f.cwd), task = await manager.createTask({ projectId: project.id, agentId: 'claude', title: 'read remotes', goal: 'inspect only', plan: '', historyMode: 'local' }), id = task.currentSessionId
    manager.send(id, 'protocol fixture'); await until(() => store.session(id).state === 'awaiting'); const live = await manager.gitRemotes(id); await manager.gitOutgoing(id, input(live)); assert.equal(store.session(id).state, 'awaiting'); assert.equal(store.session(id).nativeId, 'fixture-native'); await manager.stop(id); await until(() => store.session(id).state === 'idle')
    const terminal = await manager.openTerminal(id, crypto.randomUUID(), 80, 24); const state = await manager.gitRemotes(id), page = await manager.gitOutgoing(id, input(state)); assert.equal(page.ahead, 2); await manager.closeTerminal(id, terminal.id)
    const run = store.startRun(id, 'done'); store.endRun(run, 'completed'); store.state(id, 'idle'); await manager.transitionTask(task.id, store.tasks.get(task.id).revision, 'review'); await manager.transitionTask(task.id, store.tasks.get(task.id).revision, 'accept')
    const before = store.tasks.detail(task.id), session = store.session(id), index = readFileSync(join(f.cwd, '.git/index')); const next = await manager.gitRemotes(id); await manager.gitOutgoing(id, input(next))
    assert.deepEqual(store.tasks.detail(task.id), before); assert.equal(store.session(id).nativeId, session.nativeId); assert.equal(store.session(id).baseCommit, session.baseCommit); assert(index.equals(readFileSync(join(f.cwd, '.git/index'))))
  } finally { await manager.close(); f.clean() }
})
test('noncommit cached objects and oversized remote/refspec sets never become an empty confirmed outgoing range', async () => {
  const f = fixture()
  try {
    f.chain(1); const index = readFileSync(join(f.cwd, '.git/index')); f.git(['update-ref', 'refs/remotes/origin/main', f.git(['rev-parse', 'HEAD^{tree}']).trim()]); let page = await read(f.cwd); assert.equal(page.status, 'unknown'); assert.equal(page.ahead, null); assert.match(page.reason!, /提交对象/)
    f.git(['update-ref', 'refs/remotes/origin/main', f.base]); f.git(['config', 'push.default', 'current']); for (let at = 0; at < 129; at++) f.git(['config', '--add', 'remote.origin.fetch', '+refs/heads/*:refs/remotes/origin/*']); page = await read(f.cwd); assert.equal(page.status, 'unknown'); assert.match(page.reason!, /128 条/)
    for (let at = 0; at < 64; at++) f.git(['config', `remote.extra${at}.url`, f.remote]); await assert.rejects(() => gitRemotes(f.cwd), /64 个/); assert(index.equals(readFileSync(join(f.cwd, '.git/index'))))
  } finally { f.clean() }
})
