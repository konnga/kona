import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { randomUUID } from 'node:crypto'
import { Store } from '../src/service/store'

test('session reads preserve profile bindings and flags with bounded database queries', t => {
  const home = mkdtempSync(join(tmpdir(), 'kona-session-reads-'))
  const store = new Store(home)
  try {
    const project = store.addProject(home)
    const legacy = store.createSession(project.id, 'codex')
    const profiles = Array.from({ length: 20 }, (_, index) => ({
      id: randomUUID(), agentId: 'codex', name: `Account ${index}`, kind: 'native', endpoint: '', model: '', createdAt: index,
    }))
    const selected = profiles.at(-1)!
    store.setSetting('agent-profiles', JSON.stringify(profiles))
    store.setSetting('agent.codex.profile', selected.id)
    const named = store.createSession(project.id, 'codex', '', { cwd: home, baseCommit: 'base', worktree: true }, 'native')
    store.archive(named.id, true)
    const linked = store.linkNative(project.id, 'codex', 'native-id', 'Imported session')
    store.setSetting('agent.codex.profile', '')

    // Seed old unbound sessions without exercising the read path during setup.
    const db = store['db']
    db.prepare('DELETE FROM settings WHERE key=?').run(`session.${legacy.id}.profile`)
    const insert = db.prepare("INSERT INTO sessions(id,project_id,agent_id,title,model,state,created_at,updated_at,cwd) VALUES(?,?,'codex','Old session','','idle',1,1,?)")
    for (let i = 0; i < 500; i++) insert.run(randomUUID(), project.id, home)

    const queries = t.mock.method(db, 'prepare')
    const sessions = store.sessions()
    assert.equal(sessions.length, 503)
    assert(queries.mock.callCount() <= 4, 'listing must not query settings separately for each session/profile')
    const archived = sessions.find(session => session.id === named.id)!
    assert.equal(archived.profileId, selected.id)
    assert.equal(archived.profileName, selected.name)
    assert.equal(archived.archived, true)
    assert.equal(archived.worktree, true)
    assert.equal(archived.nativeLinked, false)
    assert.equal(archived.historyMode, 'native')
    assert.equal(sessions.find(session => session.id === linked.id)?.nativeLinked, true)
    assert.equal(sessions.find(session => session.id === legacy.id)?.profileId, '')
    assert.equal(sessions.find(session => session.id === legacy.id)?.profileName, '')
    assert(sessions.every((session, index) => !index || sessions[index - 1]!.updatedAt >= session.updatedAt))

    t.mock.method(store, 'sessions', () => { assert.fail('A single-session read must not load the entire session list') })
    const previousReads = queries.mock.callCount()
    assert.deepEqual(store.session(named.id), archived)
    assert(queries.mock.callCount() - previousReads <= 4, 'point reads must use a bounded number of queries')
    assert.throws(() => store.session('missing'), /会话不存在/)

    // Metadata changes stay visible; no cache may silently serve another profile.
    selected.name = 'Renamed account'
    store.setSetting('agent-profiles', JSON.stringify(profiles))
    assert.equal(store.session(named.id).profileName, 'Renamed account')
    store.setSetting(`session.${legacy.id}.profile`, profiles[0]!.id)
    assert.equal(store.session(legacy.id).profileName, profiles[0]!.name)
  } finally {
    store.close()
    rmSync(home, { recursive: true, force: true })
  }
})

test('deleteSession cascades session/runs/items/attachments/settings and hides linked native thread', () => {
  const home = mkdtempSync(join(tmpdir(), 'kona-session-delete-'))
  const store = new Store(home)
  try {
    const project = store.addProject(home)
    const localSession = store.createSession(project.id, 'codex')
    const attachment = { id: randomUUID(), name: 'note.txt', size: 12 }
    store.addAttachment(attachment, join(home, 'note.txt'))
    store.startRun(localSession.id, 'hello world', [attachment])
    store.setSetting(`session.${localSession.id}.usage`, JSON.stringify({ tokens: null }))

    const deleted = store.deleteSession(localSession.id)
    assert.equal(deleted.session.id, localSession.id)
    assert.deepEqual(deleted.attachmentPaths, [join(home, 'note.txt')])
    assert.throws(() => store.session(localSession.id), /会话不存在/)
    assert.equal(store.setting(`session.${localSession.id}.usage`), undefined)

    // Deleting a native-linked session also hides that native thread from sidebar discovery
    const linked = store.linkNative(project.id, 'workbuddy', 'wb-native-1', 'WorkBuddy chat')
    store.deleteSession(linked.id)
    assert.throws(() => store.session(linked.id), /会话不存在/)
    const hiddenKey = `native:${JSON.stringify([project.id, 'workbuddy', '', 'wb-native-1'])}`
    assert.equal(store.hiddenNativeThreads().includes(hiddenKey), true)

    // Explicitly re-linking the native thread unhides it again
    const relinked = store.linkNative(project.id, 'workbuddy', 'wb-native-1', 'WorkBuddy chat')
    assert.equal(relinked.nativeId, 'wb-native-1')
    assert.equal(store.hiddenNativeThreads().includes(hiddenKey), false)
  } finally {
    store.close()
    rmSync(home, { recursive: true, force: true })
  }
})
