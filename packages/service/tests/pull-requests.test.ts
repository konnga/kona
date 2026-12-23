import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { appendFileSync, chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { DatabaseSync } from 'node:sqlite'
import { GitHub, githubRepository, pullRequestURL } from '@kona/service/github'
import { PullRequests } from '@kona/service/pull-requests'
import { Store } from '@kona/service/store'
import { Manager } from '@kona/service/manager'
import type { PullRequestInput } from '@kona/shared/pull-requests'

function fixture() {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'kona-pr-'))), cwd = join(home, 'repo'); mkdirSync(cwd)
  const git = (args: string[]) => execFileSync('git', ['-c', 'core.hooksPath=/dev/null', '-c', 'user.name=Kona PR', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd, stdio: 'pipe', encoding: 'utf8', env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' } })
  git(['init', '-qb', 'feature']); writeFileSync(join(cwd, 'file.txt'), 'base\n'); git(['add', '.']); git(['commit', '-qm', 'base']); const base = git(['rev-parse', 'HEAD']).trim(); writeFileSync(join(cwd, 'file.txt'), 'feature\n'); git(['add', '.']); git(['commit', '-qm', 'feature']); const tip = git(['rev-parse', 'HEAD']).trim()
  git(['remote', 'add', 'origin', 'git@github.com:tester/demo.git']); git(['remote', 'add', 'upstream', 'https://github.com/team/demo.git'])
  const cli = join(home, 'gh'); copyFileSync(new URL('../../../tests/fixtures/github-cli.mjs', import.meta.url), cli); chmodSync(cli, 0o755)
  const initial = { actor: { id: 1, login: 'tester' }, repos: { 'tester/demo': { id: 2, full_name: 'tester/demo', source: { id: 3 }, default_branch: 'main', permissions: { push: true }, branches: { feature: tip, main: base } }, 'team/demo': { id: 3, full_name: 'team/demo', default_branch: 'main', permissions: { push: false }, branches: { main: base } } }, pulls: [] }
  writeFileSync(cli + '.json', JSON.stringify(initial))
  let store = new Store(join(home, 'data')), project = store.addProject(cwd), task = store.createTask({ projectId: project.id, agentId: 'claude', title: 'Deliver feature', goal: 'goal', plan: '', historyMode: 'native' }, { cwd, baseCommit: base, worktree: false }), service = new PullRequests(store)
  const id = task.currentSessionId; store.nativeId(id, 'native-preserved'); store.setSetting('github.command', cli)
  const read = () => JSON.parse(readFileSync(cli + '.json', 'utf8')), change = (fn: (s: any) => void) => { const s = read(); fn(s); writeFileSync(cli + '.json', JSON.stringify(s)) }
  const input = async (): Promise<PullRequestInput> => ({ kind: 'create', revision: (await service.context(id)).revision, ref: 'refs/heads/feature', tip, headRemote: 'origin', baseRemote: 'upstream', headBranch: 'feature', baseBranch: '', title: 'Feature\n'.trim(), body: 'line one\n`literal` $(not a shell)\n<script>notExecuted()</script>', draft: true })
  const prepare = async (value?: PullRequestInput) => service.prepare(id, randomUUID(), value ?? await input())
  const calls = () => existsSync(cli + '.json.log') ? readFileSync(cli + '.json.log', 'utf8').trim().split('\n').filter(Boolean).map(line => JSON.parse(line)) : []
  return { home, cwd, cli, base, tip, git, id, task, get store() { return store }, get service() { return service }, read, change, input, prepare, calls, restart: () => { service.close(); store.close(); store = new Store(join(home, 'data')); service = new PullRequests(store) }, clean: () => { service.close(); store.close(); rmSync(home, { recursive: true, force: true }) } }
}
async function until(read: () => boolean) { const end = Date.now() + 10000; while (!read()) { if (Date.now() > end) throw new Error('timed out'); await new Promise(resolve => setTimeout(resolve, 20)) } }

test('repository and PR URL parsing rejects credentials, unsupported hosts, paths and malformed identifiers', () => {
  assert.equal(githubRepository('git@github.com:tester/demo.git'), 'tester/demo'); assert.equal(githubRepository('https://github.com/team/demo.git'), 'team/demo')
  for (const url of ['https://github.com.evil/team/demo', 'https://user:secret@github.com/team/demo', 'https://github.com/team/demo?token=x', 'ext::anything', 'https://gitlab.com/team/demo', 'https://github.com/team/../demo']) assert.equal(githubRepository(url), null)
  for (const url of ['https://github.com/a/b/pull/1?x=y', 'http://github.com/a/b/pull/1', 'https://github.com/a/b/issues/1', 'https://user@github.com/a/b/pull/1', 'https://github.com/a/b/pull/9007199254740999']) assert.throws(() => pullRequestURL(url))
  assert.equal(pullRequestURL('https://github.com/a/b/pull/12').number, 12)
})

test('protocol fixture: exact create preview, one POST, fixed payload, accepted task association and native identity persist without Git writes', async () => {
  const f = fixture()
  try {
    const run = f.store.startRun(f.id, 'done'); f.store.endRun(run, 'completed'); f.store.state(f.id, 'idle'); let task = f.store.tasks.get(f.task.id); task = f.store.tasks.transition(task.id, task.revision, 'review', '', null); f.store.tasks.transition(task.id, task.revision, 'accept', '', null)
    const index = readFileSync(join(f.cwd, '.git/index')), refs = f.git(['show-ref']), config = readFileSync(join(f.cwd, '.git/config'))
    const plan = await f.prepare(); assert.equal(plan.blocked, null); assert.equal(plan.baseRepo, 'team/demo'); assert.equal(plan.headOid, f.tip); assert.equal(plan.taskTitle, f.task.title); assert.equal(f.calls().filter(c => c.method === 'POST').length, 0)
    assert(f.calls().some(c => c.endpoint === `repos/team/demo/compare/${f.base}...${f.tip}?per_page=1`))
    const outcome = await f.service.apply(f.id, plan.id); assert.equal(outcome.status, 'created'); assert(outcome.linked); assert.equal(f.store.tasks.get(task.id).status, 'accepted'); assert.equal(f.store.session(f.id).nativeId, 'native-preserved'); assert.equal(f.store.session(f.id).baseCommit, f.base)
    const posts = f.calls().filter(c => c.method === 'POST'); assert.equal(posts.length, 1); assert.deepEqual(posts[0].body, { title: plan.title, body: plan.body, head: 'tester:feature', head_repo: 'demo', base: 'main', draft: true, maintainer_can_modify: false }); assert(posts[0].args.includes('--input')); assert(posts[0].args.includes('-'))
    await assert.rejects(() => f.service.apply(f.id, plan.id), /失效/); assert.deepEqual(readFileSync(join(f.cwd, '.git/index')), index); assert.equal(f.git(['show-ref']), refs); assert.deepEqual(readFileSync(join(f.cwd, '.git/config')), config); assert.equal(readFileSync(join(f.cwd, 'file.txt'), 'utf8'), 'feature\n')
    f.restart(); assert.equal(f.store.pullRequests.list(task.id)[0]?.url, outcome.pullRequest?.url); assert.equal(f.store.tasks.get(task.id).status, 'accepted')
    const duplicate = await f.prepare(); assert.match(duplicate.blocked!, /已有/); assert.equal(duplicate.existing.length, 1)
  } finally { f.clean() }
})

test('protocol fixture: existing PR association validates project, binds metadata and refreshes closed/merged state without touching acceptance', async () => {
  const f = fixture()
  try {
    const create = await f.prepare(); await f.service.apply(f.id, create.id); const context = await f.service.context(f.id)
    const input: PullRequestInput = { kind: 'link', revision: context.revision, url: 'https://github.com/team/demo/pull/1' }
    let plan = await f.prepare(input); f.change(s => { s.pulls[0].title = 'edited externally' }); await assert.rejects(() => f.service.apply(f.id, plan.id), /变化/)
    f.change(s => { s.pulls[0].state = 'closed'; s.pulls[0].merged = true }); plan = await f.prepare(input); const result = await f.service.apply(f.id, plan.id); assert.equal(result.status, 'linked'); assert.equal(f.store.pullRequests.list(f.task.id)[0]?.state, 'merged'); assert.equal(f.store.pullRequests.list(f.task.id).length, 1)
    await assert.rejects(() => f.prepare({ ...input, url: 'https://github.com/foreign/repo/pull/1' }), /不属于/)
    assert.equal(f.calls().filter(c => c.method === 'POST').length, 1)
  } finally { f.clean() }
})

test('protocol fixture: changed account, remote branches, config, task or CLI identity invalidate confirmation; cross-session and cancelled plans cannot apply', async () => {
  const f = fixture()
  try {
    let plan = await f.prepare(); f.change(s => { s.actor.id = 2 }); await assert.rejects(() => f.service.apply(f.id, plan.id), /变化/)
    f.change(s => { s.actor.id = 1 }); plan = await f.prepare(); f.change(s => { s.repos['team/demo'].branches.main = f.tip }); await assert.rejects(() => f.service.apply(f.id, plan.id), /变化/); f.change(s => { s.repos['team/demo'].branches.main = f.base })
    plan = await f.prepare(); f.git(['config', 'user.name', 'Changed']); await assert.rejects(() => f.service.apply(f.id, plan.id), /变化/)
    plan = await f.prepare(); const task = f.store.tasks.get(f.task.id); f.store.tasks.edit(task.id, task.revision, { title: 'Changed title', goal: 'goal', plan: '' }); await assert.rejects(() => f.service.apply(f.id, plan.id), /变化/)
    plan = await f.prepare(); appendFileSync(f.cli, '\n// executable changed\n'); await assert.rejects(() => f.service.apply(f.id, plan.id), /变化/)
    plan = await f.prepare(); plan.expiresAt = Date.now() - 1; await assert.rejects(() => f.service.apply(f.id, plan.id), /过期/)
    const early = randomUUID(), earlyInput = await f.input(); f.service.discard(f.id, early); await assert.rejects(() => f.service.prepare(f.id, early, earlyInput), /取消/)
    const req = randomUUID(); plan = await f.service.prepare(f.id, req, await f.input()); f.service.discard(f.id, req); const next = await f.service.prepare(f.id, req, await f.input()); assert.notEqual(plan.id, next.id); await assert.rejects(() => f.service.apply(f.id, plan.id), /失效/)
    const other = f.store.createSession(f.task.projectId, 'claude'); await assert.rejects(() => f.service.apply(other.id, next.id), /失效/); f.service.discard(f.id, next.id)
    assert.equal(f.calls().filter(c => c.method === 'POST').length, 0)
  } finally { f.clean() }
})

test('protocol fixture: uncertain creation persists across restart and only explicit acknowledgement allows a new check; lost successful response finds existing PR', async () => {
  const f = fixture()
  try {
    f.change(s => { s.rejectPost = true }); let plan = await f.prepare(), result = await f.service.apply(f.id, plan.id); assert.equal(result.status, 'uncertain'); f.restart()
    plan = await f.prepare(); assert.match(plan.blocked!, /上次创建/); assert(plan.attemptId); await assert.rejects(() => f.service.apply(f.id, plan.id), /上次创建/); assert.equal(f.calls().filter(c => c.method === 'POST').length, 1)
    f.service.acknowledge(f.id, plan.attemptId!); f.change(s => { s.rejectPost = false; s.dropResponse = true }); plan = await f.prepare(); result = await f.service.apply(f.id, plan.id); assert.equal(result.status, 'uncertain'); f.restart()
    plan = await f.prepare(); assert.match(plan.blocked!, /已有/); assert.equal(plan.existing.length, 1); assert.equal(f.calls().filter(c => c.method === 'POST').length, 2)
    const link = await f.prepare({ kind: 'link', revision: (await f.service.context(f.id)).revision, url: plan.existing[0]!.url }); assert.equal((await f.service.apply(f.id, link.id)).status, 'linked')
  } finally { f.clean() }
})

test('protocol fixture: unpublished source, unrelated networks, no diff, archived repo, missing CLI, safe errors and real cancellation', async () => {
  const f = fixture()
  try {
    f.change(s => { s.repos['tester/demo'].branches.feature = f.base }); await assert.rejects(() => f.prepare(), /先推送/); f.change(s => { s.repos['tester/demo'].branches.feature = f.tip; s.repos['tester/demo'].source.id = 8 }); await assert.rejects(() => f.prepare(), /fork 网络/)
    f.change(s => { s.repos['tester/demo'].source.id = 3; s.ahead = 0 }); assert.match((await f.prepare()).blocked!, /没有/); f.change(s => { s.ahead = 1; s.repos['team/demo'].archived = true }); await assert.rejects(() => f.prepare(), /归档/)
    f.change(s => { s.repos['team/demo'].archived = false; s.fail = 'user' }); await assert.rejects(() => f.prepare(), error => error instanceof Error && !error.message.includes('SYNTHETIC_GITHUB_SECRET')); f.change(s => { delete s.fail; s.hang = 'user' })
    const count = f.calls().length, request = randomUUID(), promise = f.service.prepare(f.id, request, await f.input()), rejection = assert.rejects(promise, /取消/); await until(() => f.calls().length > count); f.service.discard(f.id, request); await rejection
    f.store.setSetting('github.command', join(f.home, 'not-installed')); assert.equal((await f.service.context(f.id)).installed, false); await assert.rejects(() => f.prepare(), /未找到/)
    assert.equal(f.calls().filter(c => c.method === 'POST').length, 0)
  } finally { f.clean() }
})

test('schema v6 migration preserves tasks, native references and acceptance while adding empty PR metadata and recovery tables', () => {
  const f = fixture()
  try {
    f.store.close(); const path = join(f.home, 'data/kona.sqlite'), db = new DatabaseSync(path); db.exec('DROP TABLE task_pull_requests; DROP TABLE pull_request_attempts; PRAGMA user_version=6'); db.close()
    const migrated = new Store(join(f.home, 'data'))
    try { assert.equal(migrated.tasks.get(f.task.id).title, f.task.title); assert.equal(migrated.session(f.id).nativeId, 'native-preserved'); assert.deepEqual(migrated.pullRequests.list(f.task.id), []) } finally { migrated.close() }
  } finally { rmSync(f.home, { recursive: true, force: true }) }
})

test('Manager PR work reserves Git admission, can be cancelled, persists task links and exposes named task metadata', async () => {
  const f = fixture(), manager = new Manager(f.store, () => {})
  try {
    f.change(s => { s.hang = 'user' }); const context = await manager.pullRequestContext(f.id), request = randomUUID(), count = f.calls().length
    const pending = manager.preparePullRequest(f.id, request, await f.input()), rejection = assert.rejects(pending, /取消/); await until(() => f.calls().length > count)
    assert(manager.activeCount() > 0); await assert.rejects(() => manager.openTerminal(f.id, randomUUID(), 80, 24), /Git/); assert.throws(() => manager.send(f.id, 'must not run'), /Git/); manager.discardPullRequest(f.id, request); await rejection
    f.change(s => { delete s.hang }); const plan = await manager.preparePullRequest(f.id, randomUUID(), await f.input()); const result = await manager.applyPullRequest(f.id, plan.id); assert.equal(result.status, 'created'); assert.equal(manager.task(f.task.id).pullRequests.length, 1); assert.equal(context.task?.id, f.task.id)
  } finally { await manager.close(); rmSync(f.home, { recursive: true, force: true }) }
})

test('token transport: PR auto-detects saved GitHub Token without gh CLI, creates PR via REST API and invalidates plan if token changes', async () => {
  const f = fixture()
  try {
    const calls: { url: string; method: string; auth: string | null; body: unknown }[] = []
    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString()
      const method = init?.method ?? 'GET'
      const headers = new Headers(init?.headers)
      const body = init?.body ? JSON.parse(String(init.body)) : undefined
      calls.push({ url, method, auth: headers.get('authorization'), body })
      const path = url.replace(/^https:\/\/api\.github\.com\//, '')
      const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } })
      if (path === 'user') return json({ id: 7, login: 'token-user' })
      if (path === 'repos/tester/demo') return json({ id: 2, full_name: 'tester/demo', source: { id: 3 }, default_branch: 'main', permissions: { push: true } })
      if (path === 'repos/team/demo') return json({ id: 3, full_name: 'team/demo', default_branch: 'main', permissions: { push: false } })
      if (path === 'repos/tester/demo/branches/feature') return json({ name: 'feature', commit: { sha: f.tip } })
      if (path === 'repos/team/demo/branches/main') return json({ name: 'main', commit: { sha: f.base } })
      if (path.startsWith('repos/team/demo/pulls?')) return json([])
      if (path === `repos/team/demo/compare/${f.base}...${f.tip}?per_page=1`) return json({ status: 'ahead', ahead_by: 1, base_commit: { sha: f.base } })
      if (path === 'repos/team/demo/pulls' && method === 'POST') {
        return json({
          number: 42,
          html_url: 'https://github.com/team/demo/pull/42',
          title: (body as any).title,
          state: 'open',
          draft: (body as any).draft,
          base: { ref: 'main', sha: f.base, repo: { full_name: 'team/demo' } },
          head: { ref: 'feature', sha: f.tip, repo: { full_name: 'tester/demo' } },
        }, 201)
      }
      return json({ message: 'not found' }, 404)
    }
    f.store.setSetting('github.command', join(f.home, 'not-installed'))
    f.store.setSetting('phase3.github.token', 'ghp_test_token_1')
    const service = new PullRequests(f.store, mockFetch)
    try {
      const ctx = await service.context(f.id)
      assert.equal(ctx.installed, true)
      assert.equal(ctx.auth.ready, true)
      assert.equal(ctx.auth.source, 'token')
      assert.equal(ctx.auth.hasSavedToken, true)

      const reqInput: PullRequestInput = {
        kind: 'create',
        revision: ctx.revision,
        ref: 'refs/heads/feature',
        tip: f.tip,
        headRemote: 'origin',
        baseRemote: 'upstream',
        headBranch: 'feature',
        baseBranch: '',
        title: 'Token PR',
        body: 'Created via REST API',
        draft: true,
      }
      const plan1 = await service.prepare(f.id, randomUUID(), reqInput)
      assert.equal(plan1.actor, 'token-user')
      assert.equal(plan1.blocked, null)

      // Changing token invalidates the prepared plan
      f.store.setSetting('phase3.github.token', 'ghp_test_token_2')
      await assert.rejects(() => service.apply(f.id, plan1.id), /变化/)

      // Fresh prepare + apply succeeds with new token
      const plan2 = await service.prepare(f.id, randomUUID(), reqInput)
      const outcome = await service.apply(f.id, plan2.id)
      assert.equal(outcome.status, 'created')
      assert.equal(outcome.pullRequest?.number, 42)
      const post = calls.find(c => c.method === 'POST')
      assert(post)
      assert.equal(post.url, 'https://api.github.com/repos/team/demo/pulls')
      assert.equal(post.auth, 'Bearer ghp_test_token_2')
    } finally {
      service.close()
    }
  } finally { f.clean() }
})
