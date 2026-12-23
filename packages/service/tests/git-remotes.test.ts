import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { gitRemotes } from '@kona/service/git/remotes'
import { Manager } from '@kona/service/manager'
import { Store } from '@kona/service/store'

function fixture(sha256 = false) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'kona-remote-'))), cwd = join(home, 'repo'), remote = join(home, 'origin.git'); mkdirSync(cwd)
  const git = (args: string[], input?: string, directory = cwd) => execFileSync('git', ['--no-pager', '--literal-pathspecs', '-c', 'core.hooksPath=/dev/null', '-c', 'user.name=Kona Remote Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd: directory, input, encoding: 'utf8', stdio: 'pipe', env: { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null' } })
  git(['init', '-qb', 'main', ...(sha256 ? ['--object-format=sha256'] : [])]); git(['config', 'user.name', 'Kona Remote Test']); git(['config', 'user.email', 'test@example.invalid']); git(['config', 'commit.gpgsign', 'false']); git(['config', 'push.default', 'simple']); git(['config', 'remote.pushDefault', 'origin'])
  writeFileSync(join(cwd, 'file.txt'), 'base\n'); git(['add', '.']); git(['commit', '-qm', 'base']); const base = git(['rev-parse', 'HEAD']).trim(), tree = git(['rev-parse', 'HEAD^{tree}']).trim()
  git(['clone', '--bare', '--no-hardlinks', '-q', cwd, remote]); git(['remote', 'add', 'origin', remote]); git(['config', 'branch.main.remote', 'origin']); git(['config', 'branch.main.merge', 'refs/heads/main']); git(['update-ref', 'refs/remotes/origin/main', base])
  const commit = (parent: string, message: string) => git(['commit-tree', tree, '-p', parent], message + '\n').trim()
  const chain = (count: number) => { let tip = base; for (let at = 1; at <= count; at++) tip = commit(tip, `local ${at}\n\nbody ${at}`); git(['update-ref', 'refs/heads/main', tip]); return tip }
  return { home, cwd, remote, git, base, commit, chain, clean: () => rmSync(home, { recursive: true, force: true }) }
}
async function until(read: () => boolean) { const end = Date.now() + 10000; while (!read()) { if (Date.now() > end) throw new Error('protocol fixture timed out'); await new Promise(resolve => setTimeout(resolve, 20)) } }

test('expanded fetch/push addresses redact credentials and query/fragment data, hide custom helpers and never execute remote transports', async () => {
  const f = fixture()
  try {
    const secret = 'SYNTHETIC_URL_CREDENTIAL', marker = join(f.home, 'transport-called')
    f.git(['config', 'url.https://reader:FETCH_SECRET@example.invalid/fetch/.insteadOf', 'kona-alias:']); f.git(['config', 'url.ssh://writer:PUSH_SECRET@example.invalid/push/.pushInsteadOf', 'kona-alias:']); f.git(['config', 'remote.origin.url', `kona-alias:repo.git?token=${secret}#private`])
    let state = await gitRemotes(f.cwd), remote = state.remotes.find(remote => remote.name === 'origin')!; assert.equal(remote.sameAddresses, false); assert.equal(remote.fetch[0]?.label, 'https://example.invalid/fetch/repo.git'); assert.equal(remote.push[0]?.label, 'ssh://example.invalid/push/repo.git'); assert(remote.fetch[0]?.redacted); assert(remote.push[0]?.redacted); assert(!JSON.stringify(state).includes(secret)); assert(!JSON.stringify(state).includes('FETCH_SECRET')); assert(!JSON.stringify(state).includes('PUSH_SECRET'))
    f.git(['config', 'remote.origin.pushurl', `ssh://user:${secret}@example.invalid/explicit.git?password=${secret}#fragment`]); remote = (await gitRemotes(f.cwd)).remotes[0]!; assert.equal(remote.push[0]?.label, 'ssh://example.invalid/explicit.git')
    const rev1 = (await gitRemotes(f.cwd)).revision
    f.git(['config', 'remote.origin.pushurl', `ssh://user:CHANGED_SECRET@example.invalid/explicit.git?password=${secret}#fragment`])
    assert.notEqual((await gitRemotes(f.cwd)).revision, rev1)
    f.git(['config', '--unset', 'remote.origin.pushurl']); f.git(['config', 'remote.origin.url', `ext::sh -c 'touch ${marker}' ${secret}`]); f.git(['config', 'protocol.ext.allow', 'always']); state = await gitRemotes(f.cwd); assert.equal(state.remotes[0]?.fetch[0]?.label, '自定义传输地址（已隐藏）'); assert(!JSON.stringify(state).includes(secret)); assert(!JSON.stringify(state).includes(marker)); assert(!existsSync(marker))
    f.git(['config', 'remote.origin.fetch', secret + ' malformed refspec']); await assert.rejects(() => gitRemotes(f.cwd), error => error instanceof Error && !error.message.includes(secret))
  } finally { f.clean() }
})

test('non-Git/unborn, promisor, and remote/url limits have explicit read-only boundaries', async () => {
  const f = fixture(true)
  try {
    const empty = join(f.home, 'empty'); mkdirSync(empty); assert.equal((await gitRemotes(empty)).isGit, false); f.git(['init', '-qb', 'new', empty]); const state = await gitRemotes(empty); assert.equal(state.isGit, true); assert.equal(state.head, null); assert.deepEqual(state.branches, [])
    f.git(['config', 'remote.origin.promisor', 'true']); await assert.rejects(() => gitRemotes(f.cwd), /partial clone/); f.git(['config', '--unset', 'remote.origin.promisor'])
    for (let at = 0; at < 17; at++) f.git(['config', '--add', 'remote.origin.pushurl', f.remote]); await assert.rejects(() => gitRemotes(f.cwd), /16 个/)
    f.git(['config', '--unset-all', 'remote.origin.pushurl'])
    const index = readFileSync(join(f.cwd, '.git/index'))
    for (let at = 0; at < 64; at++) f.git(['config', `remote.extra${at}.url`, f.remote]); await assert.rejects(() => gitRemotes(f.cwd), /64 个/); assert(index.equals(readFileSync(join(f.cwd, '.git/index'))))
  } finally { f.clean() }
})

test('Manager gitRemotes reads preserve live Agent state, accepted task/native metadata and remain available with an actual terminal', async () => {
  const f = fixture(), store = new Store(join(f.home, 'data')), manager = new Manager(store, () => {})
  try {
    f.chain(2); const cli = join(f.home, 'claude'); copyFileSync(new URL('../../../tests/fixtures/claude-agent.mjs', import.meta.url), cli); chmodSync(cli, 0o755); await manager.configureAgent('claude', cli); const project = await manager.addProject(f.cwd), task = await manager.createTask({ projectId: project.id, agentId: 'claude', title: 'read remotes', goal: 'inspect only', plan: '', historyMode: 'local' }), id = task.currentSessionId
    manager.send(id, 'protocol fixture'); await until(() => store.session(id).state === 'awaiting'); const live = await manager.gitRemotes(id); assert.equal(live.remotes[0]?.name, 'origin'); assert.equal(store.session(id).state, 'awaiting'); assert.equal(store.session(id).nativeId, 'fixture-native'); await manager.stop(id); await until(() => store.session(id).state === 'idle')
    const terminal = await manager.openTerminal(id, crypto.randomUUID(), 80, 24); const state = await manager.gitRemotes(id); assert.equal(state.remotes[0]?.name, 'origin'); await manager.closeTerminal(id, terminal.id)
    const run = store.startRun(id, 'done'); store.endRun(run, 'completed'); store.state(id, 'idle'); await manager.transitionTask(task.id, store.tasks.get(task.id).revision, 'review'); await manager.transitionTask(task.id, store.tasks.get(task.id).revision, 'accept')
    const before = store.tasks.detail(task.id), session = store.session(id), index = readFileSync(join(f.cwd, '.git/index')); await manager.gitRemotes(id)
    assert.deepEqual(store.tasks.detail(task.id), before); assert.equal(store.session(id).nativeId, session.nativeId); assert.equal(store.session(id).baseCommit, session.baseCommit); assert(index.equals(readFileSync(join(f.cwd, '.git/index'))))
  } finally { await manager.close(); f.clean() }
})
