import test from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { git } from '@kona/service/git/command'
import { gitEnvironment, gitExecutable, initializeGit } from '@kona/service/git/executable'
import { head, prepareWorkspace } from '@kona/service/workspace'
import { Store } from '@kona/service/store'

test('custom Git works without PATH, persists, and never falls back after a failed check', async () => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'kona-git-path-')))
  let store = new Store(home)
  const originalPath = process.env.PATH
  try {
    const automatic = await gitEnvironment(store)
    assert.ok(automatic.installed && automatic.path)
    const tools = join(home, 'Git 工具')
    mkdirSync(tools)
    const windows = process.platform === 'win32'
    const path = windows ? automatic.path : join(tools, 'git')
    if (!windows) symlinkSync(automatic.path, path)
    const selected = await gitEnvironment(store, windows ? '"' + path + '"' : path)
    assert.equal(selected.path, path)
    assert.equal(selected.custom, true)
    assert.equal(selected.version, automatic.version)
    assert.equal(process.env.PATH, originalPath)
    for (const invalid of ['git', tools, process.execPath, join(home, 'absent')]) {
      await assert.rejects(gitEnvironment(store, invalid))
      assert.equal(gitExecutable(), path)
    }
    initializeGit({ setting: () => undefined })
    store.close()
    store = new Store(home)
    initializeGit(store)
    assert.equal(gitExecutable(), path)
    assert.deepEqual(await gitEnvironment(store), selected)

    process.env.PATH = home
    const repo = join(home, 'repo')
    mkdirSync(repo)
    await git(repo, ['init', '-q'])
    await git(repo, ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=' + tools, 'commit', '--allow-empty', '-qm', 'base'])
    const sha = await head(repo)
    assert.ok(sha)
    const worktree = await prepareWorkspace(repo, home, true)
    assert.equal(await head(worktree.cwd), sha)
    if (originalPath === undefined) delete process.env.PATH
    else process.env.PATH = originalPath
    if (!windows) {
      unlinkSync(path)
      assert.deepEqual(await gitEnvironment(store), { ...selected, version: null, installed: false })
      await assert.rejects(git(repo, ['status']))
    }
    const reset = await gitEnvironment(store, null)
    assert.equal(reset.custom, false)
    assert.equal(reset.installed, true)
    assert.equal(gitExecutable(), reset.path)
  } finally {
    if (originalPath === undefined) delete process.env.PATH
    else process.env.PATH = originalPath
    store.close()
    rmSync(home, { recursive: true, force: true })
  }
})

test('auto-detect skips broken Git stubs and serializes concurrent configure calls', async () => {
  if (process.platform === 'win32') return
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'kona-git-auto-')))
  const store = new Store(home)
  const originalPath = process.env.PATH
  try {
    const initial = await gitEnvironment(store)
    assert.ok(initial.installed && initial.path)
    const brokenDir = join(home, 'broken')
    const workingDir = join(home, 'working')
    const slowDir = join(home, 'slow')
    mkdirSync(brokenDir)
    mkdirSync(workingDir)
    mkdirSync(slowDir)
    const brokenGit = join(brokenDir, 'git')
    writeFileSync(brokenGit, '#!/bin/sh\necho "xcrun: error: invalid active developer path" >&2\nexit 1\n')
    chmodSync(brokenGit, 0o755)
    const workingGit = join(workingDir, 'git')
    symlinkSync(initial.path, workingGit)
    const slowGit = join(slowDir, 'git')
    writeFileSync(slowGit, `#!/bin/sh\nsleep 0.25\nexec "${initial.path}" "$@"\n`)
    chmodSync(slowGit, 0o755)

    process.env.PATH = `${brokenDir}:${workingDir}`
    const detected = await gitEnvironment(store, null)
    assert.equal(detected.installed, true)
    assert.notEqual(detected.path, brokenGit)

    // Slow first configure must complete before the fast reset so final state reflects the last call.
    const first = gitEnvironment(store, slowGit)
    const second = gitEnvironment(store, null)
    await Promise.all([first, second])
    const finalEnv = await gitEnvironment(store)
    assert.equal(finalEnv.custom, false)
    assert.equal(finalEnv.installed, true)
    assert.notEqual(gitExecutable(), slowGit)
  } finally {
    if (originalPath === undefined) delete process.env.PATH
    else process.env.PATH = originalPath
    store.close()
    rmSync(home, { recursive: true, force: true })
  }
})
