import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Store } from '../src/service/store.ts'
import { projectWorkspace } from '../src/shared/workspace.ts'
import { prepareWorkspace, changes, diff } from '../src/service/workspace.ts'
import { importAttachment, attachmentContext, readAttachment } from '../src/service/attachments.ts'
import { parseUnifiedDiff } from '../src/renderer/src/diff-review.ts'

test('worktree isolation, tracked/staged/untracked diffs and literal filenames remain scoped', async () => {
  const home = mkdtempSync(join(tmpdir(), 'kona-workspace-')), project = join(home, 'project'), data = join(home, 'data')
  mkdirSync(project)
  const git = (args: string[], cwd = project) => execFileSync('git', ['--literal-pathspecs', '-c', 'core.hooksPath=/dev/null', '-c', 'user.name=Kona Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd, stdio: 'pipe' }).toString()
  const store = new Store(data)
  try {
    git(['init', '-q']); writeFileSync(join(project, 'source.txt'), 'old\n'); writeFileSync(join(project, ':(glob)*.txt'), 'literal\n'); git(['add', '.']); git(['commit', '-qm', 'baseline'])
    writeFileSync(join(project, 'source.txt'), 'unsaved original\n')
    const isolated = await prepareWorkspace(project, data, true)
    assert.equal(readFileSync(join(isolated.cwd, 'source.txt'), 'utf8'), 'old\n')
    const p = store.addProject(project), session = store.createSession(p.id, 'codex', '', isolated)
    const directory = projectWorkspace(p)
    assert.deepEqual(store.workspace(directory.id), directory)
    assert.equal(store.workspace(session.id).cwd, isolated.cwd)
    assert.throws(() => store.session(directory.id), /会话不存在/)
    assert.throws(() => store.workspace('project:' + home), /项目不存在/)
    writeFileSync(join(isolated.cwd, 'source.txt'), 'new\n')
    git(['add', 'source.txt'], isolated.cwd)
    writeFileSync(join(isolated.cwd, ':(glob)*.txt'), 'literal changed\n')
    writeFileSync(join(isolated.cwd, 'new.txt'), 'fresh\n')
    const status = await changes(session)
    assert.equal(status.files.length, 3)
    assert.deepEqual(status.totals, { additions: 3, deletions: 2 })
    assert.match(status.branch, /^kona\//)
    assert.match(await diff(session, 'source.txt'), /\+new/)
    assert.match(await diff(session, 'new.txt'), /\+fresh/)
    assert.deepEqual(parseUnifiedDiff(await diff(session, 'new.txt')).filter(row => row.newLine !== null).map(row => [row.newLine, row.text]), [[1, '+fresh']])
    const literal = await diff(session, ':(glob)*.txt')
    assert.match(literal, /literal changed/); assert.doesNotMatch(literal, /\+new/)
    const privatePath = join(home, 'private.txt'); writeFileSync(privatePath, 'do not read')
    symlinkSync(privatePath, join(isolated.cwd, 'outside.txt'))
    assert.equal((await changes(session)).totals, undefined)
    await assert.rejects(() => diff(session, 'outside.txt'), /之外/)
    await assert.rejects(() => diff(session, '../private.txt'), /列表/)
    assert.equal(readFileSync(join(project, 'source.txt'), 'utf8'), 'unsaved original\n')
  } finally { store.close(); rmSync(home, { recursive: true, force: true }) }
})

test('untracked diff hunk lengths match empty files, trailing newlines and literal special filenames', async () => {
  const home = mkdtempSync(join(tmpdir(), 'kona-new-diff-')), store = new Store(join(home, 'data')), cwd = join(home, 'project')
  mkdirSync(cwd)
  const git = (args: string[]) => execFileSync('git', ['-c', 'core.hooksPath=/dev/null', '-c', 'user.name=Kona Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd, stdio: 'pipe' })
  try {
    git(['init', '-q']); git(['commit', '--allow-empty', '-qm', 'baseline'])
    const project = store.addProject(cwd), session = store.createSession(project.id, 'codex')
    for (const [name, content, expected] of [['empty.txt', '', []], ['no-newline.txt', 'one', ['+one']], ['blank.txt', '\n', ['+']], ['name\n@@ -1 +1 @@.txt', 'one\ntwo\n', ['+one', '+two']]] as const) {
      writeFileSync(join(cwd, name), content)
      const patch = await diff(session, name), rows = parseUnifiedDiff(patch).filter(row => row.newLine !== null)
      assert.deepEqual(rows.map(row => row.text), expected)
      assert.deepEqual(rows.map(row => row.newLine), expected.map((_, i) => i + 1))
      if (content && !content.endsWith('\n')) assert.match(patch, /No newline at end of file/)
    }
  } finally { store.close(); rmSync(home, { recursive: true, force: true }) }
})

test('attachments are stored under generated IDs and bind atomically to one conversation', async () => {
  const home = mkdtempSync(join(tmpdir(), 'kona-attachments-')), store = new Store(home)
  try {
    const p = store.addProject(home), one = store.createSession(p.id, 'codex'), two = store.createSession(p.id, 'claude')
    const input = { name: '../../brief.txt', data: Buffer.from('真实文件内容').toString('base64') }
    const attached = await importAttachment(store, input)
    assert.equal(attached.name, 'brief.txt')
    await assert.rejects(() => readAttachment(store, one.id, attached.id), /不属于/)
    assert.equal(readFileSync(store.attachment(attached.id).path, 'utf8'), '真实文件内容')
    const context = attachmentContext(store, one.id, [attached.id])
    assert.match(context.context, /brief.txt/)
    store.startRun(one.id, '阅读', context.attachments)
    const preview = await readAttachment(store, one.id, attached.id)
    assert.equal(preview.kind, 'text')
    if (preview.kind === 'text') { assert.equal(preview.text, '真实文件内容'); assert.equal(preview.saveRevision, null) }
    await assert.rejects(() => readAttachment(store, two.id, attached.id), /不属于/)
    assert.throws(() => attachmentContext(store, two.id, [attached.id]), /其他会话/)
    assert.throws(() => store.startRun(two.id, '阅读', context.attachments), /其他会话/)
    assert.equal(store.items(two.id).length, 0)
    assert.equal(store.items(one.id)[0]?.attachments?.[0]?.id, attached.id)
    assert.throws(() => attachmentContext(store, one.id, [attached.id, attached.id]), /不重复/)
    await assert.rejects(() => importAttachment(store, { name: 'bad.txt', data: '!!!!' }), /编码无效/)
    await assert.rejects(() => importAttachment(store, { name: '..', data: '' }), /名称无效/)
    const storedPath = store.attachment(attached.id).path
    rmSync(storedPath); symlinkSync(join(home, 'kona.sqlite'), storedPath)
    await assert.rejects(() => readAttachment(store, one.id, attached.id), /软链接/)
  } finally { store.close(); rmSync(home, { recursive: true, force: true }) }
})

test('sent reviews stay in the originating session without persisting native chat', () => {
  const home = mkdtempSync(join(tmpdir(), 'kona-code-reviews-')), store = new Store(home)
  try {
    const project = store.addProject(home)
    const one = store.createSession(project.id, 'codex', '', undefined, 'native')
    const two = store.createSession(project.id, 'claude')
    const review = { id: 'review-id', path: 'index.ts', side: 'new' as const, start: 1, end: 1, code: 'oldValue', comment: 'update value' }
    const runId = store.startRun(one.id, 'unrelated chat plus the review', [], undefined, [review])

    assert.deepEqual(store.codeReviews.list(one.id).reviews, [{ ...review, resolved: false }])
    assert.deepEqual(store.codeReviews.list(two.id).reviews, [])
    assert.throws(() => store.codeReviews.resolve(two.id, review.id, true), /此会话/)
    assert.equal(store.codeReviews.get(two.id, review.id), null)
    assert.deepEqual(store.codeReviews.get(one.id, review.id), { ...review, resolved: false })
    const { code, comment, ...summary } = review
    assert.deepEqual(store.codeReviews.pending(), [{ ...summary, sessionId: one.id }])
    store.codeReviews.resolve(one.id, review.id, true)
    assert.deepEqual(store.codeReviews.pending(), [])
    store.codeReviews.resolve(one.id, review.id, false)
    store.archive(one.id, true)
    assert.deepEqual(store.codeReviews.pending(), [])

    const db = new DatabaseSync(join(home, 'kona.sqlite'), { readOnly: true })
    try {
      assert.deepEqual(db.prepare('SELECT data FROM items WHERE session_id=?').all(one.id), [])
      assert.equal(db.prepare('SELECT run_id FROM code_reviews WHERE session_id=?').get(one.id)?.run_id, runId)
    } finally { db.close() }
  } finally { store.close(); rmSync(home, { recursive: true, force: true }) }
})

test('existing v1 data migrates work directories without losing history', () => {
  const home = mkdtempSync(join(tmpdir(), 'kona-migration-'))
  const db = new DatabaseSync(join(home, 'kona.sqlite'))
  db.exec(`CREATE TABLE projects (id TEXT PRIMARY KEY,path TEXT UNIQUE NOT NULL,name TEXT NOT NULL,created_at INTEGER NOT NULL);
    CREATE TABLE sessions (id TEXT PRIMARY KEY,project_id TEXT NOT NULL,agent_id TEXT NOT NULL,title TEXT NOT NULL,model TEXT NOT NULL,state TEXT NOT NULL,native_id TEXT,archived INTEGER NOT NULL DEFAULT 0,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL);
    INSERT INTO projects VALUES ('p','/tmp/original','original',1);
    INSERT INTO sessions VALUES ('s','p','codex','title','','idle','native',0,1,1); PRAGMA user_version=1;`)
  db.close()
  const store = new Store(home)
  try { const session = store.session('s'); assert.equal(session.cwd, '/tmp/original'); assert.equal(session.nativeId, 'native'); assert.equal(session.worktree, false) }
  finally { store.close(); rmSync(home, { recursive: true, force: true }) }
})
