import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { Manager } from '../packages/service/src/manager'
import { Store } from '../packages/service/src/store'

function setupProject(withGitHubRemote = true) {
  const home = mkdtempSync(join(tmpdir(), 'kona-inbox-'))
  const repo = join(home, 'repo')
  mkdirSync(repo, { recursive: true })
  execFileSync('git', ['init', '-b', 'main'], { cwd: repo, stdio: 'ignore' })
  if (withGitHubRemote) {
    execFileSync('git', ['remote', 'add', 'origin', 'https://github.com/acme/demo.git'], { cwd: repo, stdio: 'ignore' })
  }
  const store = new Store(join(home, 'data'))
  const manager = new Manager(store, () => {})
  const project = store.addProject(repo)
  return {
    home,
    repo,
    store,
    manager,
    project,
    cleanup: async () => {
      await manager.close()
      rmSync(home, { recursive: true, force: true })
    },
  }
}

test('IssueInboxService separates GitHub Issues and Pull Requests via gh CLI', async () => {
  const ctx = setupProject()
  try {
    const logPath = join(ctx.home, 'gh-calls.log')
    const fakeGh = join(ctx.home, 'fake-gh.sh')
    writeFileSync(fakeGh, `#!/bin/sh
echo "$@" >> "${logPath}"
if [ "$1" = "issue" ] && [ "$2" = "list" ]; then
  printf '[{"number":12,"title":"Fix login","body":"Issue body","url":"https://github.com/acme/demo/issues/12","state":"OPEN","updatedAt":"2026-12-24T01:00:00Z","author":{"login":"alice"},"labels":[{"name":"bug"}]}]'
  exit 0
fi
if [ "$1" = "pr" ] && [ "$2" = "list" ]; then
  printf '[{"number":34,"title":"Add PR inbox","body":"PR description","url":"https://github.com/acme/demo/pull/34","state":"OPEN","updatedAt":"2026-12-24T02:00:00Z","isDraft":true,"headRefName":"feat/pr-inbox","baseRefName":"main","additions":48,"deletions":6,"changedFiles":4,"reviewDecision":"REVIEW_REQUIRED","author":{"login":"bob"},"labels":[{"name":"enhancement"}]}]'
  exit 0
fi
if [ "$1" = "pr" ] && [ "$2" = "view" ]; then
  printf '{"comments":[{"id":"c-1","author":{"login":"carol"},"body":"Looks good","createdAt":"2026-12-24T03:00:00Z","url":"https://github.com/acme/demo/pull/34#issuecomment-1"}]}'
  exit 0
fi
if [ "$1" = "pr" ] && [ "$2" = "comment" ]; then
  exit 0
fi
exit 1
`)
    chmodSync(fakeGh, 0o755)
    ctx.store.setSetting('github.command', fakeGh)

    const issueRes = await ctx.manager.inbox.list(ctx.project.id, 'github', 'issues')
    assert.equal(issueRes.kind, 'issues')
    assert.equal(issueRes.issues.length, 1)
    assert.equal(issueRes.issues[0]?.id, `gh-${ctx.project.id}-12`)
    assert.equal(issueRes.issues[0]?.kind, 'issue')
    assert.equal(issueRes.issues[0]?.number, '#12')

    const prRes = await ctx.manager.inbox.list(ctx.project.id, 'github', 'pulls')
    assert.equal(prRes.kind, 'pulls')
    assert.equal(prRes.issues.length, 1)
    const pr = prRes.issues[0]!
    assert.equal(pr.id, `gh-pr-${ctx.project.id}-34`)
    assert.equal(pr.kind, 'pull_request')
    assert.equal(pr.number, '#34')
    assert.equal(pr.draft, true)
    assert.equal(pr.headRef, 'feat/pr-inbox')
    assert.equal(pr.baseRef, 'main')
    assert.equal(pr.additions, 48)
    assert.equal(pr.deletions, 6)
    assert.equal(pr.changedFiles, 4)

    const commentsRes = await ctx.manager.inbox.listGitHubComments(ctx.project.id, '#34', 'pull_request')
    assert.equal(commentsRes.comments.length, 1)
    assert.equal(commentsRes.comments[0]?.author, 'carol')

    const postRes = await ctx.manager.inbox.commentGitHub(ctx.project.id, '#34', 'LGTM!', 'pull_request')
    assert.equal(postRes.ok, true)
    assert.match(postRes.message, /Pull Request #34/)

    const calls = readFileSync(logPath, 'utf8').trim().split('\n')
    assert.ok(calls.some(line => line.startsWith('issue list ')))
    assert.ok(calls.some(line => line.startsWith('pr list ')))
    assert.ok(calls.some(line => line.startsWith('pr view 34 ')))
    assert.ok(calls.some(line => line.startsWith('pr comment 34 ')))
  } finally {
    await ctx.cleanup()
  }
})

test('IssueInboxService falls back to GitHub REST API for Issues and Pull Requests', async () => {
  const ctx = setupProject()
  const originalFetch = globalThis.fetch
  const requestedUrls: string[] = []
  try {
    ctx.store.setSetting('github.command', join(ctx.home, 'missing-gh-binary'))
    globalThis.fetch = (async (input: string | URL | Request) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      requestedUrls.push(url)
      if (url.includes('/repos/acme/demo/issues')) {
        return new Response(JSON.stringify([
          { number: 1, title: 'Real issue', body: 'Body 1', html_url: 'https://github.com/acme/demo/issues/1', state: 'open', updated_at: '2026-12-24T00:00:00Z', user: { login: 'alice' }, labels: [{ name: 'bug' }] },
          { number: 2, title: 'PR in issues endpoint', body: 'Filtered out', html_url: 'https://github.com/acme/demo/pull/2', state: 'open', updated_at: '2026-12-24T00:00:00Z', pull_request: {} },
        ]), { status: 200, headers: { 'Content-Type': 'application/json' } })
      }
      if (url.includes('/repos/acme/demo/pulls')) {
        return new Response(JSON.stringify([
          { number: 2, title: 'Real PR', body: 'PR body', html_url: 'https://github.com/acme/demo/pull/2', state: 'open', updated_at: '2026-12-24T01:00:00Z', draft: false, user: { login: 'bob' }, labels: [{ name: 'feat' }], head: { ref: 'feat/x' }, base: { ref: 'main' } },
        ]), { status: 200, headers: { 'Content-Type': 'application/json' } })
      }
      return new Response('[]', { status: 404 })
    }) as typeof fetch

    const issuesRes = await ctx.manager.inbox.list(ctx.project.id, 'github', 'issues')
    assert.equal(issuesRes.issues.length, 1)
    assert.equal(issuesRes.issues[0]?.number, '#1')
    assert.equal(issuesRes.issues[0]?.kind, 'issue')

    const pullsRes = await ctx.manager.inbox.list(ctx.project.id, 'github', 'pulls')
    assert.equal(pullsRes.issues.length, 1)
    assert.equal(pullsRes.issues[0]?.number, '#2')
    assert.equal(pullsRes.issues[0]?.kind, 'pull_request')
    assert.equal(pullsRes.issues[0]?.headRef, 'feat/x')
    assert.equal(pullsRes.issues[0]?.baseRef, 'main')

    assert.ok(requestedUrls.some(url => url.includes('/repos/acme/demo/issues?')))
    assert.ok(requestedUrls.some(url => url.includes('/repos/acme/demo/pulls?')))
  } finally {
    globalThis.fetch = originalFetch
    await ctx.cleanup()
  }
})
