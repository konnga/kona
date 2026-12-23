import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { execFileSync, spawn } from 'node:child_process'
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createServer } from 'node:http'
import { pathToFileURL } from 'node:url'
import { preparePush, applyPush } from '@kona/service/git/push'
import { gitRemotes } from '@kona/service/git/remotes'
import { Store } from '@kona/service/store'
import { Manager } from '@kona/service/manager'

function fixture(sha256 = false) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'kona-push-'))), cwd = join(home, 'repo'), remote = join(home, 'origin.git'); mkdirSync(cwd)
  const git = (args: string[], input?: string, directory = cwd) => execFileSync('git', ['--no-pager', '--literal-pathspecs', '-c', 'core.hooksPath=/dev/null', '-c', 'user.name=Kona Push Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd: directory, input, encoding: 'utf8', stdio: 'pipe', env: { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null' } })
  git(['init', '-qb', 'main', ...(sha256 ? ['--object-format=sha256'] : [])]); git(['config', 'user.name', 'Kona Push Test']); git(['config', 'user.email', 'test@example.invalid']); git(['config', 'commit.gpgsign', 'false']); git(['config', 'push.default', 'current'])
  writeFileSync(join(cwd, 'file.txt'), 'base\n'); git(['add', '.']); git(['commit', '-qm', 'base']); const base = git(['rev-parse', 'HEAD']).trim(), tree = git(['rev-parse', 'HEAD^{tree}']).trim()
  git(['clone', '--bare', '--no-hardlinks', '-q', cwd, remote]); git(['remote', 'add', 'origin', remote]); git(['update-ref', 'refs/remotes/origin/main', base])
  const commit = (parent: string, message: string, dir = cwd) => git(['commit-tree', tree, '-p', parent], message + '\n', dir).trim()
  const chain = (count: number) => { let tip = base; for (let at = 1; at <= count; at++) tip = commit(tip, `local ${at}\n\n<script>notExecuted()</script>`); git(['update-ref', 'refs/heads/main', tip]); return tip }
  const hook = (name: string, script: string, dir = cwd) => { const path = join(dir, dir === cwd ? '.git/hooks' : 'hooks', name); writeFileSync(path, '#!/bin/sh\n' + script + '\n'); chmodSync(path, 0o755); return path }
  const input = async (remoteRef = 'refs/heads/main', ref = 'refs/heads/main', remoteName = 'origin') => { const state = await gitRemotes(cwd); return { revision: state.revision, ref, tip: state.branches.find(branch => branch.ref === ref)!.oid, remote: remoteName, remoteRef } }
  const prepare = async (remoteRef = 'refs/heads/main', ref = 'refs/heads/main', remoteName = 'origin') => preparePush(cwd, randomUUID(), await input(remoteRef, ref, remoteName))
  return { home, cwd, remote, git, base, commit, chain, hook, input, prepare, clean: () => rmSync(home, { recursive: true, force: true }) }
}
async function until(read: () => boolean) { const end = Date.now() + 10000; while (!read()) { if (Date.now() > end) throw new Error('timed out'); await new Promise(resolve => setTimeout(resolve, 20)) } }
const quote = (text: string) => `'${text.replaceAll("'", "'\\''")}'`

test('preflight reads the actual push endpoint; confirmed fixed-tip push preserves partial index, files, refs, FETCH_HEAD and excludes tags', async () => {
  const f = fixture()
  try {
    const tip = f.chain(55), marker = join(f.home, 'hook-called'); f.hook('pre-push', `printf called >> ${quote(marker)}`)
    f.git(['tag', '-a', 'should-not-push', '-m', 'tag']); f.git(['config', 'push.followTags', 'true']); f.git(['config', 'push.autoSetupRemote', 'true'])
    writeFileSync(join(f.cwd, 'file.txt'), 'staged\n'); f.git(['add', '.']); writeFileSync(join(f.cwd, 'file.txt'), 'working\n'); writeFileSync(join(f.cwd, '.git/FETCH_HEAD'), 'existing fetch state\n')
    const index = readFileSync(join(f.cwd, '.git/index')), refs = f.git(['show-ref']), config = readFileSync(join(f.cwd, '.git/config'))
    const plan = await f.prepare(); assert.equal(plan.view.kind, 'fast-forward'); assert.equal(plan.view.remoteOid, f.base); assert.equal(plan.view.ahead, 55); assert.equal(plan.view.commits.length, 50); assert.equal(plan.view.capped, true); assert.equal(plan.view.prePushHook, true)
    assert(!existsSync(marker)); assert.equal(f.git(['rev-parse', 'main'], undefined, f.remote).trim(), f.base)
    const result = await applyPush(f.cwd, plan); assert.equal(result.status, 'pushed', JSON.stringify(result)); assert.equal(result.localChanged, false); assert.equal(result.remoteOid, tip)
    assert.equal(readFileSync(marker, 'utf8'), 'called'); assert.equal(f.git(['rev-parse', 'main'], undefined, f.remote).trim(), tip); assert.equal(f.git(['tag'], undefined, f.remote).trim(), '')
    assert.deepEqual(readFileSync(join(f.cwd, '.git/index')), index); assert.equal(readFileSync(join(f.cwd, 'file.txt'), 'utf8'), 'working\n'); assert.equal(f.git(['show-ref']), refs); assert.deepEqual(readFileSync(join(f.cwd, '.git/config')), config); assert.equal(readFileSync(join(f.cwd, '.git/FETCH_HEAD'), 'utf8'), 'existing fetch state\n')
    assert.equal((await f.prepare()).view.kind, 'equal') // cache still intentionally points to base
  } finally { f.clean() }
})

test('new SHA-256 remote branch uses explicit destination and a noncurrent fixed local branch without setting upstream', async () => {
  const f = fixture(true)
  try {
    const tip = f.chain(2); f.git(['branch', 'feature/中文', tip]); const config = readFileSync(join(f.cwd, '.git/config'))
    const plan = await f.prepare('refs/heads/review/中文', 'refs/heads/feature/中文'); assert.equal(plan.view.kind, 'new'); assert.equal(plan.view.remoteOid, null); assert.equal(plan.view.ahead, 3)
    assert.equal((await applyPush(f.cwd, plan)).status, 'pushed'); assert.equal(f.git(['rev-parse', 'refs/heads/review/中文'], undefined, f.remote).trim(), tip); assert.equal(f.git(['symbolic-ref', 'HEAD']).trim(), 'refs/heads/main'); assert.deepEqual(readFileSync(join(f.cwd, '.git/config')), config)
  } finally { f.clean() }
})

test('missing remote objects are fetched without changing refs or FETCH_HEAD; behind and diverged graphs cannot push', async () => {
  const f = fixture()
  try {
    const remoteOnly = f.commit(f.base, 'remote-only', f.remote); f.git(['update-ref', 'refs/heads/main', remoteOnly], undefined, f.remote)
    assert.throws(() => f.git(['cat-file', '-t', remoteOnly])); const refs = f.git(['show-ref']), index = readFileSync(join(f.cwd, '.git/index'))
    let plan = await f.prepare(); assert.equal(plan.view.kind, 'behind'); assert.equal(plan.view.behind, 1); assert.equal(plan.view.remoteOid, remoteOnly); await assert.rejects(() => applyPush(f.cwd, plan), /合并或变基/)
    assert.equal(f.git(['cat-file', '-t', remoteOnly]).trim(), 'commit'); assert.equal(f.git(['show-ref']), refs); assert(!existsSync(join(f.cwd, '.git/FETCH_HEAD'))); assert.deepEqual(readFileSync(join(f.cwd, '.git/index')), index)
    f.chain(2); plan = await f.prepare(); assert.equal(plan.view.kind, 'diverged'); assert.equal(plan.view.ahead, 2); assert.equal(plan.view.behind, 1); await assert.rejects(() => applyPush(f.cwd, plan), /合并或变基/)
    assert.equal(f.git(['rev-parse', 'main'], undefined, f.remote).trim(), remoteOnly)
  } finally { f.clean() }
})

test('local config, worktree, index, refs, hook, expiry and external lock invalidate the exact checked plan', async () => {
  const f = fixture()
  try {
    f.chain(2)
    for (const mutate of [
      () => f.git(['config', 'user.name', 'Changed User']),
      () => writeFileSync(join(f.cwd, 'file.txt'), 'changed\n'),
      () => f.git(['add', '.']),
      () => f.git(['branch', 'new-branch']),
      () => f.hook('pre-push', 'exit 0'),
    ]) { const plan = await f.prepare(); mutate(); await assert.rejects(() => applyPush(f.cwd, plan), /变化/); assert.equal(f.git(['rev-parse', 'main'], undefined, f.remote).trim(), f.base) }
    const expired = await f.prepare(); expired.view.expiresAt = Date.now() - 1; await assert.rejects(() => applyPush(f.cwd, expired), /过期/)
    const locked = await f.prepare(), path = join(f.cwd, '.git/kona-push.lock'); writeFileSync(path, 'external'); await assert.rejects(() => applyPush(f.cwd, locked), /锁/); assert.equal(readFileSync(path, 'utf8'), 'external'); rmSync(path)
    const remoteChanged = await f.prepare(); const other = f.commit(f.base, 'remote moved', f.remote); f.git(['update-ref', 'refs/heads/main', other], undefined, f.remote); await assert.rejects(() => applyPush(f.cwd, remoteChanged), /远端分支已变化/)
  } finally { f.clean() }
})

test('remote receive CAS rejects a change made by pre-push after the final check, without rewriting concurrent remote history', async () => {
  const f = fixture()
  try {
    f.chain(2); const other = f.commit(f.base, 'concurrent', f.remote)
    f.hook('pre-push', `git --git-dir=${quote(f.remote)} update-ref refs/heads/main ${other}`)
    const plan = await f.prepare(), result = await applyPush(f.cwd, plan)
    assert.equal(result.status, 'uncertain'); assert.equal(result.remoteOid, other); assert.equal(f.git(['rev-parse', 'main'], undefined, f.remote).trim(), other)
  } finally { f.clean() }
})

test('native pre-push and server rejection are respected; post-receive changes become uncertain and output never leaks secrets', async () => {
  const f = fixture()
  try {
    f.chain(1); const secret = 'SYNTHETIC_PUSH_SECRET'
    f.hook('pre-push', `echo ${secret} >&2; exit 1`); let plan = await f.prepare(), result = await applyPush(f.cwd, plan); assert.equal(result.status, 'uncertain'); assert(!JSON.stringify(result).includes(secret)); assert.equal(result.remoteOid, f.base)
    rmSync(join(f.cwd, '.git/hooks/pre-push')); f.hook('pre-receive', `echo ${secret} >&2; exit 1`, f.remote); plan = await f.prepare(); result = await applyPush(f.cwd, plan); assert.equal(result.status, 'rejected'); assert(!JSON.stringify(result).includes(secret)); rmSync(join(f.remote, 'hooks/pre-receive'))
    const other = f.commit(f.base, 'post receive move', f.remote); f.hook('post-receive', `git update-ref refs/heads/main ${other}`, f.remote); plan = await f.prepare(); result = await applyPush(f.cwd, plan); assert.equal(result.status, 'uncertain'); assert.equal(result.commandAccepted, true); assert.equal(result.remoteOid, other)
  } finally { f.clean() }
})

test('HTTP authentication errors are redacted and cancelling a real connection prevents a late plan', async () => {
  const f = fixture(), secret = 'SYNTHETIC_HTTP_SECRET'; let pending = false, requests = 0
  const server = createServer((_request, response) => { requests++; if (!pending) { response.writeHead(401, { 'WWW-Authenticate': 'Basic realm="test"' }); response.end(secret) } })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve)); const address = server.address(); assert(address && typeof address !== 'string')
  try {
    f.chain(1); f.git(['config', 'remote.origin.pushurl', `http://user:${secret}@127.0.0.1:${address.port}/repo.git`]); f.git(['config', 'credential.helper', ''])
    await assert.rejects(() => f.prepare(), error => error instanceof Error && /认证/.test(error.message) && !error.message.includes(secret)); assert(requests > 0)
    pending = true; const before = requests, abort = new AbortController(), promise = preparePush(f.cwd, randomUUID(), await f.input(), abort.signal); const assertion = assert.rejects(promise, /取消/)
    await until(() => requests > before); abort.abort(); await assertion; assert.equal(f.git(['rev-parse', 'main'], undefined, f.remote).trim(), f.base)
  } finally { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); f.clean() }
})

test('authenticated smart HTTP uses real git-http-backend for inspection and one confirmed push while keeping URL credentials out of the plan', async () => {
  const f = fixture(), secret = 'SYNTHETIC_HTTP_PASSWORD', auth = 'Basic ' + Buffer.from('tester:' + secret).toString('base64'); let pushes = 0
  const server = createServer((request, response) => {
    if (request.headers.authorization !== auth) { response.writeHead(401, { 'WWW-Authenticate': 'Basic realm="Kona test"' }); response.end(); request.resume(); return }
    const url = new URL(request.url!, 'http://127.0.0.1'); if (url.pathname.endsWith('/git-receive-pack')) pushes++
    const child = spawn('git', ['http-backend'], { env: { ...process.env, GIT_PROJECT_ROOT: f.home, GIT_HTTP_EXPORT_ALL: '1', PATH_INFO: url.pathname, QUERY_STRING: url.search.slice(1), REQUEST_METHOD: request.method!, CONTENT_TYPE: request.headers['content-type'] ?? '', CONTENT_LENGTH: request.headers['content-length'] ?? '', REMOTE_USER: 'tester' }, stdio: ['pipe', 'pipe', 'pipe'] })
    request.pipe(child.stdin); child.stdin.on('error', () => {}); child.stderr.resume(); let header = Buffer.alloc(0), started = false
    child.stdout.on('data', (bytes: Buffer) => {
      if (started) { response.write(bytes); return }
      header = Buffer.concat([header, bytes]); const split = header.indexOf('\r\n\r\n'); if (split < 0) return
      const headers = new Map(header.subarray(0, split).toString().split('\r\n').map(line => { const at = line.indexOf(':'); return [line.slice(0, at).toLowerCase(), line.slice(at + 1).trim()] }))
      response.statusCode = Number(headers.get('status')?.split(' ')[0] ?? 200); for (const [key, value] of headers) if (key !== 'status') response.setHeader(key, value)
      started = true; response.write(header.subarray(split + 4))
    })
    child.on('close', () => response.end()); child.on('error', () => { response.statusCode = 500; response.end() })
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve)); const address = server.address(); assert(address && typeof address !== 'string')
  try {
    const tip = f.chain(2); f.git(['config', 'http.receivepack', 'true'], undefined, f.remote); f.git(['config', 'credential.helper', '']); f.git(['config', 'remote.origin.pushurl', `http://tester:${secret}@127.0.0.1:${address.port}/origin.git`])
    const plan = await f.prepare(); assert.equal(plan.view.kind, 'fast-forward'); assert.equal(pushes, 0); assert(!JSON.stringify(plan.view).includes(secret)); assert(!plan.view.address.includes('tester:'))
    const result = await applyPush(f.cwd, plan); assert.equal(result.status, 'pushed'); assert.equal(pushes, 1); assert.equal(f.git(['rev-parse', 'main'], undefined, f.remote).trim(), tip); assert(!JSON.stringify(result).includes(secret))
  } finally { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); f.clean() }
})

test('custom helpers, mirror, multi-target, push options, signed pushes, stale and invalid input never start a transport', async () => {
  const f = fixture(), marker = join(f.home, 'helper-called')
  try {
    f.chain(1); f.git(['config', 'remote.origin.pushurl', `ext::sh -c 'touch ${marker}'`]); f.git(['config', 'protocol.ext.allow', 'always']); await assert.rejects(() => f.prepare(), /地址暂不支持/); assert(!existsSync(marker)); f.git(['config', '--unset', 'remote.origin.pushurl'])
    for (const [key, value, pattern] of [['remote.origin.mirror', 'true', /镜像/], ['remote.origin.push', 'refs/heads/*:refs/heads/*', /显式推送规则/], ['push.pushOption', 'SYNTHETIC_SECRET', /推送选项/], ['push.gpgSign', 'if-asked', /签名推送/]] as const) { f.git(['config', key, value]); await assert.rejects(() => f.prepare(), pattern); f.git(['config', '--unset', key]) }
    f.git(['config', '--add', 'remote.origin.pushurl', f.remote]); f.git(['config', '--add', 'remote.origin.pushurl', f.remote]); await assert.rejects(() => f.prepare(), /一个有效/); f.git(['config', '--unset-all', 'remote.origin.pushurl'])
    const input = await f.input(); await assert.rejects(() => preparePush(f.cwd, randomUUID(), { ...input, remoteRef: 'refs/tags/not-a-branch' }), /参数无效/); await assert.rejects(() => preparePush(f.cwd, randomUUID(), { ...input, remoteRef: 'refs/heads/../bad' }), /分支名无效/)
    const shallow = join(f.home, 'shallow'); f.git(['clone', '-q', '--depth=1', pathToFileURL(f.remote).href, shallow]); const state = await gitRemotes(shallow); await assert.rejects(() => preparePush(shallow, randomUUID(), { ...input, tip: state.head!, revision: state.revision }), /浅克隆/)
    f.git(['config', 'remote.origin.promisor', 'true']); await assert.rejects(() => f.prepare(), /partial clone/)
  } finally { f.clean() }
})

test('chained pushInsteadOf and insteadOf rewrites cannot redirect execution away from the inspected push endpoint', async () => {
  const f = fixture()
  try {
    f.chain(1)
    for (const rule of ['insteadOf', 'pushInsteadOf']) {
      // Explicit pushurl bypasses pushInsteadOf during expansion, but a later URL
      // push would apply it again. Inspect both read and write expansion locally.
      f.git(['config', 'remote.origin.pushurl', rule === 'insteadOf' ? 'test-alias:repo' : f.remote]); const key = `url.${join(f.home, 'wrong.git')}.${rule}`; f.git(['config', key, f.remote])
      if (rule === 'insteadOf') f.git(['config', `url.${f.remote}.insteadOf`, 'test-alias:repo'])
      await assert.rejects(() => f.prepare(), /再次重写/); assert.equal(f.git(['rev-parse', 'main'], undefined, f.remote).trim(), f.base); f.git(['config', '--unset', key])
      if (rule === 'insteadOf') f.git(['config', '--unset', `url.${f.remote}.insteadOf`])
    }
    f.git(['config', '--unset', 'remote.origin.pushurl']); f.git(['config', 'remote.origin.url', 'kona-alias:repo']); f.git(['config', `url.${f.remote}.pushInsteadOf`, 'kona-alias:repo'])
    const plan = await f.prepare(); assert.equal(plan.view.address, f.remote); assert.equal((await applyPush(f.cwd, plan)).status, 'pushed')
  } finally { f.clean() }
})

test('Manager binds, cancels and consumes plans; pushes preserve accepted tasks and native IDs; Agent admission remains coordinated', async () => {
  const f = fixture(), store = new Store(join(f.home, 'data')), manager = new Manager(store, () => {})
  try {
    f.chain(1); const cli = join(f.home, 'claude'); copyFileSync(new URL('../../../tests/fixtures/claude-agent.mjs', import.meta.url), cli); chmodSync(cli, 0o755); await manager.configureAgent('claude', cli)
    const project = await manager.addProject(f.cwd), task = await manager.createTask({ projectId: project.id, agentId: 'claude', title: 'deliver', goal: 'push', plan: '', historyMode: 'local' }), id = task.currentSessionId
    const other = await manager.createSession({ projectId: project.id, agentId: 'claude', historyMode: 'local' })
    manager.send(id, 'protocol fixture'); await until(() => store.session(id).state === 'awaiting')
    await assert.rejects(manager.prepareGitPush(id, randomUUID(), await f.input()), /Agent/); await manager.stop(id); await until(() => store.session(id).state === 'idle')
    const terminal = await manager.openTerminal(id, randomUUID(), 80, 24); const termPlan = await manager.prepareGitPush(id, randomUUID(), await f.input()); manager.discardGitPush(id, termPlan.id); await manager.closeTerminal(id, terminal.id)
    const run = store.startRun(id, 'done'); store.endRun(run, 'completed'); store.state(id, 'idle'); await manager.transitionTask(task.id, store.tasks.get(task.id).revision, 'review'); await manager.transitionTask(task.id, store.tasks.get(task.id).revision, 'accept')
    const before = store.tasks.detail(task.id), session = store.session(id)
    let plan = await manager.prepareGitPush(id, randomUUID(), await f.input()); await assert.rejects(() => manager.applyGitPush(other.id, plan.id), /失效/); manager.discardGitPush(id, plan.id); await assert.rejects(() => manager.applyGitPush(id, plan.id), /失效/)
    plan = await manager.prepareGitPush(id, randomUUID(), await f.input()); assert.equal((await manager.applyGitPush(id, plan.id)).status, 'pushed'); await assert.rejects(() => manager.applyGitPush(id, plan.id), /失效/)
    assert.deepEqual(store.tasks.detail(task.id), before); assert.equal(store.session(id).nativeId, session.nativeId); assert.equal(store.session(id).baseCommit, session.baseCommit)
    const request = randomUUID(), old = await manager.prepareGitPush(id, request, await f.input()); manager.discardGitPush(id, request)
    const again = await manager.prepareGitPush(id, request, await f.input()); assert.notEqual(old.id, again.id); await assert.rejects(() => manager.applyGitPush(id, old.id), /失效/); manager.discardGitPush(id, request)
  } finally { await manager.close(); f.clean() }
})

test('Manager cancels in-flight checks and keeps Git execution exclusive; hook file changes invalidate accepted review without changing native identity', async () => {
  const f = fixture(), store = new Store(join(f.home, 'data')), manager = new Manager(store, () => {}); let requests = 0
  const server = createServer(() => { requests++ }); await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve)); const address = server.address(); assert(address && typeof address !== 'string')
  try {
    f.chain(1); const cli = join(f.home, 'claude'); copyFileSync(new URL('../../../tests/fixtures/claude-agent.mjs', import.meta.url), cli); chmodSync(cli, 0o755); await manager.configureAgent('claude', cli)
    const project = await manager.addProject(f.cwd), task = await manager.createTask({ projectId: project.id, agentId: 'claude', title: 'push hooks', goal: 'deliver', plan: '', historyMode: 'local' }), id = task.currentSessionId
    const other = await manager.createSession({ projectId: project.id, agentId: 'claude', historyMode: 'local' }); store.nativeId(id, 'preserved-native')
    f.git(['config', 'remote.origin.pushurl', `http://127.0.0.1:${address.port}/repo.git`]); f.git(['config', 'credential.helper', ''])
    const request = randomUUID(), check = manager.prepareGitPush(id, request, await f.input()), rejection = assert.rejects(check, /取消/)
    await until(() => requests > 0); assert(manager.activeCount() > 0); assert.throws(() => manager.send(other.id, 'must not run'), /Git/); const terminal = await manager.openTerminal(other.id, randomUUID(), 80, 24); await manager.closeTerminal(other.id, terminal.id); manager.discardGitPush(id, request); await rejection
    f.git(['config', '--unset', 'remote.origin.pushurl']); const run = store.startRun(id, 'done'); store.endRun(run, 'completed'); store.state(id, 'idle'); await manager.transitionTask(task.id, store.tasks.get(task.id).revision, 'review'); await manager.transitionTask(task.id, store.tasks.get(task.id).revision, 'accept')
    const marker = join(f.home, 'push-started'); f.hook('pre-push', `printf started > ${quote(marker)}\nsleep 1\nprintf 'hook modification\\n' > file.txt`)
    const plan = await manager.prepareGitPush(id, randomUUID(), await f.input()), beforeSession = store.session(id), execution = manager.applyGitPush(id, plan.id)
    await until(() => existsSync(marker)); assert.throws(() => manager.send(other.id, 'must not run'), /Git/); assert.throws(() => manager.archive(id, true), /Git/)
    const result = await execution; assert.equal(result.status, 'pushed'); assert.equal(result.localChanged, true); assert.equal(store.tasks.get(task.id).status, 'in_progress'); assert.equal(store.session(id).nativeId, beforeSession.nativeId); assert.equal(store.session(id).baseCommit, beforeSession.baseCommit)
  } finally { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); await manager.close(); f.clean() }
})
