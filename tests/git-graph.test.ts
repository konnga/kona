import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { buildCommitRefs, buildGitGraph } from '../src/renderer/src/git-graph.ts'
import { gitLog, gitRepository } from '../src/service/git/history.ts'
import type { GitCommit, GitRepository } from '../src/shared/git-history.ts'

function commit(oid: string, parents: string[], subject = oid): GitCommit {
  return { oid, parents, author: 'Tester', email: 'test@example.invalid', authoredAt: 1700000000000, subject, body: '' }
}

test('buildGitGraph lays out linear history in a single compact lane', () => {
  const layout = buildGitGraph([
    commit('c3', ['c2']),
    commit('c2', ['c1']),
    commit('c1', []),
  ], 'c3')

  assert.equal(layout.maxCols, 1)
  assert.equal(layout.width, 20)
  assert.equal(layout.rows[0]?.nodeKind, 'head')
  assert.equal(layout.rows[0]?.topEdges.length, 0)
  assert.deepEqual(layout.rows[0]?.bottomEdges, [{ fromCol: 0, toCol: 0, color: 0 }])
  assert.deepEqual(layout.rows[1]?.topEdges, [{ fromCol: 0, toCol: 0, color: 0 }])
  assert.deepEqual(layout.rows[1]?.bottomEdges, [{ fromCol: 0, toCol: 0, color: 0 }])
  assert.deepEqual(layout.rows[2]?.topEdges, [{ fromCol: 0, toCol: 0, color: 0 }])
  assert.equal(layout.rows[2]?.bottomEdges.length, 0)
})

test('buildGitGraph splits on merge commits and converges back onto fork base', () => {
  const layout = buildGitGraph([
    commit('m1', ['a1', 'b1']),
    commit('b1', ['base']),
    commit('a1', ['base']),
    commit('base', []),
  ], 'm1')

  assert.equal(layout.maxCols, 2)
  assert.equal(layout.rows[0]?.col, 0)
  assert.equal(layout.rows[0]?.bottomEdges.length, 2)
  assert.equal(layout.rows[1]?.col, 1)
  assert.equal(layout.rows[2]?.col, 0)
  // Both lanes converge cleanly onto base at col 0
  assert.equal(layout.rows[3]?.col, 0)
  assert.deepEqual(
    layout.rows[3]?.topEdges.map(edge => [edge.fromCol, edge.toCol]),
    [[1, 0], [0, 0]],
  )
  assert.equal(layout.rows[3]?.bottomEdges.length, 0)
})

test('buildGitGraph supports multiple unmerged branch tips and compacts closed lanes', () => {
  const layout = buildGitGraph([
    commit('main2', ['main1']),
    commit('feat1', ['base']),
    commit('main1', ['base']),
    commit('base', ['root']),
    commit('root', []),
  ], 'main2')

  assert.equal(layout.maxCols, 2)
  assert.equal(layout.rows[0]?.col, 0)
  assert.equal(layout.rows[0]?.color, 0)
  assert.equal(layout.rows[1]?.col, 1)
  assert.notEqual(layout.rows[1]?.color, 0)
  assert.equal(layout.rows[1]?.topEdges.length, 1) // lane 0 passing through
  assert.equal(layout.rows[3]?.col, 0)
  assert.equal(layout.rows[3]?.topEdges.length, 2) // lane 1 bends into base at col 0
  assert.deepEqual(layout.rows[3]?.bottomEdges, [{ fromCol: 0, toCol: 0, color: 0 }])
})

test('buildCommitRefs orders current branch, local branches, remote branches and detached HEAD', () => {
  const repo: GitRepository = {
    isGit: true,
    root: '/repo',
    head: 'c2',
    currentRef: 'refs/heads/main',
    revision: '0'.repeat(64),
    shallow: false,
    branches: [
      { ref: 'refs/remotes/origin/main', name: 'origin/main', remote: true, oid: 'c2', upstream: null, upstreamOid: null, worktrees: [] },
      { ref: 'refs/heads/feature', name: 'feature', remote: false, oid: 'c2', upstream: null, upstreamOid: null, worktrees: ['/wt/feature'] },
      { ref: 'refs/heads/main', name: 'main', remote: false, oid: 'c2', upstream: 'refs/remotes/origin/main', upstreamOid: 'c2', worktrees: ['/repo'] },
    ],
    tags: [
      { ref: 'refs/tags/v1.0.0', name: 'v1.0.0', oid: 'c2', annotated: true, taggedAt: 1700000000000, message: 'Release 1.0.0' },
    ],
  }
  const refs = buildCommitRefs(repo).get('c2')
  assert.deepEqual(refs, [
    { key: 'refs/heads/main', label: 'main', kind: 'current' },
    { key: 'refs/heads/feature', label: 'feature', kind: 'local', worktree: true },
    { key: 'refs/remotes/origin/main', label: 'origin/main', kind: 'remote' },
    { key: 'refs/tags/v1.0.0', label: 'v1.0.0', kind: 'tag' },
  ])

  const detached = buildCommitRefs({ ...repo, currentRef: null }).get('c2')
  assert.equal(detached?.[0]?.kind, 'head')
})

test('gitLog with ref=ALL returns commits across local and remote branches in topo order', async () => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'kona-git-all-')))
  const cwd = join(home, 'repo')
  mkdirSync(cwd)
  const git = (args: string[]) => execFileSync('git', [
    '--literal-pathspecs', '-c', 'core.hooksPath=/dev/null', '-c', 'user.name=Graph Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', ...args,
  ], { cwd, encoding: 'utf8', stdio: 'pipe', env: { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null' } })

  try {
    git(['init', '-qb', 'main'])
    writeFileSync(join(cwd, 'a.txt'), 'base\n')
    git(['add', '.'])
    git(['commit', '-qm', 'base'])
    const base = git(['rev-parse', 'HEAD']).trim()

    git(['checkout', '-qb', 'feature/side'])
    writeFileSync(join(cwd, 'side.txt'), 'side\n')
    git(['add', '.'])
    git(['commit', '-qm', 'side commit'])
    const side = git(['rev-parse', 'HEAD']).trim()

    git(['checkout', '-q', 'main'])
    writeFileSync(join(cwd, 'main.txt'), 'main\n')
    git(['add', '.'])
    git(['commit', '-qm', 'main commit'])
    const mainTip = git(['rev-parse', 'HEAD']).trim()
    git(['update-ref', 'refs/remotes/origin/main', base])

    const repo = await gitRepository(cwd)
    const page = await gitLog(cwd, { ref: 'ALL', tip: repo.head, revision: repo.revision, offset: 0, search: '', path: '' })
    assert.equal(page.tracking, null)
    assert.equal(page.tip, mainTip)
    assert.deepEqual(new Set(page.commits.map(item => item.oid)), new Set([mainTip, side, base]))
    // Children must appear before their parent base in topo order
    const indexOf = (id: string) => page.commits.findIndex(item => item.oid === id)
    assert(indexOf(mainTip) < indexOf(base))
    assert(indexOf(side) < indexOf(base))

    const layout = buildGitGraph(page.commits, repo.head)
    assert.equal(layout.maxCols, 2)
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})
