import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { Store } from '../src/service/store'
import { Manager } from '../src/service/manager'
import { SCRATCH_PROJECT_ID, SCRATCH_PROJECT_NAME, isScratchProject } from '../src/shared/workspace'
import { navigationGroups } from '../src/renderer/src/session-navigation'

test('Store lazily provisions hidden scratch project without exposing it in projects()', () => {
  const home = mkdtempSync(join(tmpdir(), 'kona-scratch-store-'))
  const store = new Store(home)
  try {
    assert.deepEqual(store.projects(), [])
    const scratch = store.project(SCRATCH_PROJECT_ID)
    assert.equal(scratch.id, SCRATCH_PROJECT_ID)
    assert.equal(scratch.name, SCRATCH_PROJECT_NAME)
    assert.ok(existsSync(scratch.path))
    // Scratch project never pollutes user projects list
    assert.deepEqual(store.projects(), [])

    const session = store.createSession(SCRATCH_PROJECT_ID, 'codex', '', { cwd: join(scratch.path, 's1'), baseCommit: null, worktree: false }, 'local')
    assert.equal(session.projectId, SCRATCH_PROJECT_ID)
    assert.equal(store.sessions().length, 1)
    assert.deepEqual(store.projects(), [])
  } finally {
    store.close()
    rmSync(home, { recursive: true, force: true })
  }
})

test('Manager creates isolated per-session scratch directories, forces local history, and blocks scratch tasks', async () => {
  const home = mkdtempSync(join(tmpdir(), 'kona-scratch-manager-'))
  const store = new Store(home)
  const manager = new Manager(store, () => {})
  try {
    await manager.configureAgent('codex', process.execPath)
    const first = await manager.createSession({
      projectId: SCRATCH_PROJECT_ID,
      agentId: 'codex',
      isolated: true,
      historyMode: 'native',
    })
    const second = await manager.createSession({
      projectId: SCRATCH_PROJECT_ID,
      agentId: 'codex',
      isolated: false,
      historyMode: 'local',
    })
    assert.equal(first.projectId, SCRATCH_PROJECT_ID)
    assert.equal(first.worktree, false)
    assert.equal(first.historyMode, 'local')
    assert.ok(existsSync(first.cwd))
    assert.ok(existsSync(second.cwd))
    assert.notEqual(first.cwd, second.cwd)
    assert.deepEqual(manager.snapshot().projects, [])

    await assert.rejects(
      () => manager.createTask({ projectId: SCRATCH_PROJECT_ID, agentId: 'codex', title: 't', goal: 'g' }),
      /项目/,
    )
  } finally {
    await manager.close()
    rmSync(home, { recursive: true, force: true })
  }
})

test('navigationGroups includes scratch group only when scratch sessions exist', () => {
  const baseSnapshot = {
    projects: [{ id: 'p1', path: '/tmp/p1', name: 'Alpha', createdAt: 1 }],
    agents: [{
      id: 'codex' as const, name: 'Codex', command: '/usr/bin/codex', version: '1.0',
      installed: true, supported: true, detail: '', probe: null, transport: 'codex' as const,
    }],
    sessions: [],
  }
  const withoutScratch = navigationGroups(baseSnapshot, {}, false, '')
  assert.equal(withoutScratch.some(g => isScratchProject(g.project.id)), false)

  const withScratch = navigationGroups({
    ...baseSnapshot,
    sessions: [{
      id: 's-scratch', projectId: SCRATCH_PROJECT_ID, agentId: 'codex', title: '快速提问',
      model: '', state: 'idle', nativeId: null, archived: false, createdAt: 10, updatedAt: 10,
      cwd: '/tmp/scratch/s1', baseCommit: null, worktree: false, handoffFrom: null,
      nativeLinked: false, historyMode: 'local',
    }],
  }, {}, false, '')
  assert.equal(withScratch[0]?.project.id, SCRATCH_PROJECT_ID)
  assert.equal(withScratch[0]?.project.name, SCRATCH_PROJECT_NAME)
  assert.equal(withScratch[0]?.rows.length, 1)
})
