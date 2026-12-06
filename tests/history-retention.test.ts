import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { Store } from '../src/service/store.ts'
import type { ChatItem } from '../src/shared/protocol.ts'

test('native mode keeps prompt/tool/approval/error bodies in memory and survives restart as references only', () => {
  const home = mkdtempSync(join(tmpdir(), 'kona-retention-')), marker = 'PRIVATE_TRANSCRIPT_NEVER_IN_KONA_SQLITE_1937'
  let store = new Store(home)
  try {
    const project = store.addProject(home), session = store.createSession(project.id, 'codex', '', undefined, 'native')
    const run = store.startRun(session.id, marker)
    store.nativeId(session.id, 'original-native-id')
    for (const kind of ['assistant', 'tool', 'approval', 'thinking'] as const) store.put({ id: kind, sessionId: session.id, runId: run, kind, title: marker, text: marker, state: kind === 'approval' ? 'pending' : 'done', createdAt: 1, ...(kind === 'approval' ? { requestId: 'permission' } : {}) })
    store.put({ id: 'mcp-form', sessionId: session.id, runId: run, kind: 'question', title: 'MCP form', text: marker, state: 'pending', requestId: 'form-request', createdAt: 2, form: { server: 'fixture', fields: [{ id: 'name', type: 'string', required: true, label: marker, description: marker, default: marker }] } })
    assert.equal(store.items(session.id).length, 6)
    store.endRun(run, 'failed', marker); store.state(session.id, 'error')
    const inspection = new DatabaseSync(join(home, 'kona.sqlite'), { readOnly: true })
    assert.equal(inspection.prepare('SELECT count(*) AS n FROM items WHERE session_id=?').get(session.id)?.n, 0)
    assert(!JSON.stringify(inspection.prepare('SELECT * FROM sessions').all()).includes(marker))
    assert(!JSON.stringify(inspection.prepare('SELECT * FROM runs').all()).includes(marker)); inspection.close()
    store.close(); assert(!readFileSync(join(home, 'kona.sqlite')).includes(Buffer.from(marker)))
    store = new Store(home); store.recover()
    assert.equal(store.session(session.id).historyMode, 'native'); assert.equal(store.session(session.id).nativeId, 'original-native-id')
    assert.equal(store.items(session.id).length, 1); assert.equal(store.items(session.id)[0]?.kind, 'notice')
    assert(!JSON.stringify(store.items(session.id)).includes(marker)); assert(!store.items(session.id).some(item => item.state === 'pending'))
  } finally { store.close(); rmSync(home, { recursive: true, force: true }) }
})

test('crash recovery expires native execution without restoring approval payload; each new run replaces transient content', () => {
  const home = mkdtempSync(join(tmpdir(), 'kona-native-recovery-'))
  let store = new Store(home)
  try {
    const project = store.addProject(home), session = store.linkNative(project.id, 'codex', 'native', 'Imported')
    assert.equal(session.historyMode, 'native')
    const run = store.startRun(session.id, 'first turn')
    store.put({ id: 'pending', sessionId: session.id, runId: run, kind: 'approval', title: 'secret request', text: 'secret body', state: 'pending', requestId: 'pending-id', createdAt: 1 })
    store.close(); store = new Store(home); store.recover()
    assert.equal(store.session(session.id).state, 'error')
    assert(store.items(session.id).some(item => item.title === '运行已中断'))
    assert.equal(store.items(session.id).some(item => item.state === 'pending' || item.text.includes('secret')), false)
    store.startRun(session.id, 'second turn')
    assert.deepEqual(store.items(session.id).map(item => item.text), ['second turn'])
  } finally { store.close(); rmSync(home, { recursive: true, force: true }) }
})

test('native start transaction rolls back attachment binding and preserves earlier transient content on failure', () => {
  const home = mkdtempSync(join(tmpdir(), 'kona-native-transaction-')), store = new Store(home)
  try {
    const project = store.addProject(home), native = store.createSession(project.id, 'codex', '', undefined, 'native'), other = store.createSession(project.id, 'codex')
    const a = { id: 'a', name: 'a.txt', size: 1 }, b = { id: 'b', name: 'b.txt', size: 1 }
    store.addAttachment(a, '/tmp/a'); store.addAttachment(b, '/tmp/b')
    store.startRun(other.id, 'bind b', [b]); const first = store.startRun(native.id, 'original'); store.endRun(first, 'completed'); store.state(native.id, 'idle')
    assert.throws(() => store.startRun(native.id, 'must not appear', [a, b]), /其他会话/)
    assert.equal(store.attachment(a.id).sessionId, null)
    assert.deepEqual(store.items(native.id).map(item => item.text), ['original'])
    assert.equal(store.session(native.id).state, 'idle')
  } finally { store.close(); rmSync(home, { recursive: true, force: true }) }
})

test('v4 migration preserves existing local transcripts; native cache eviction never removes persisted history', () => {
  const home = mkdtempSync(join(tmpdir(), 'kona-retention-migrate-'))
  let store = new Store(home)
  try {
    const project = store.addProject(home), local = store.createSession(project.id, 'claude'), run = store.startRun(local.id, 'Keep existing local history')
    store.endRun(run, 'completed'); store.state(local.id, 'idle'); store.close()
    const old = new DatabaseSync(join(home, 'kona.sqlite')); old.exec('ALTER TABLE sessions DROP COLUMN history_mode; PRAGMA user_version=4'); old.close()
    store = new Store(home); store.recover()
    assert.equal(store.session(local.id).historyMode, 'local'); assert.equal(store.items(local.id)[0]?.text, 'Keep existing local history')
    const ids: string[] = []
    for (let i = 0; i < 25; i++) {
      const session = store.createSession(project.id, 'codex', '', undefined, 'native'); ids.push(session.id)
      const run = store.startRun(session.id, `Transient ${i}`); store.endRun(run, 'completed'); store.state(session.id, 'idle')
    }
    assert.equal(store.items(ids[0]!)[0]?.kind, 'notice')
    assert.equal(store.items(ids.at(-1)!)[0]?.text, 'Transient 24')
    assert.equal(store.items(local.id)[0]?.text, 'Keep existing local history')
  } finally { store.close(); rmSync(home, { recursive: true, force: true }) }
})
