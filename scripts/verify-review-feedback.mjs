// One real configured Codex request in a test-owned Git worktree. Exercises the
// application's actual diff parser and review prompt, not model-generated tests.
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { CodexDriver } from '../src/service/agents/codex.ts'
import { findExecutable } from '../src/service/agents/catalog.ts'
import { Store } from '../src/service/store.ts'
import { diff, prepareWorkspace, changes } from '../src/service/workspace.ts'
import { parseUnifiedDiff, selectDiffLines, reviewNote, reviewFeedback } from '../src/renderer/src/diff-review.ts'

const command = await findExecutable(process.env.KONA_CODEX_BINARY || 'codex')
if (!command) throw new Error('Installed Codex required')
const home = mkdtempSync(join(tmpdir(), 'kona-review-live-')), project = join(home, 'project'), data = join(home, 'data')
mkdirSync(project)
const baseline = 'export const limit = 1\nexport const untouched = "keep"\n'
const file = 'limits.ts', store = new Store(data)
const git = args => execFileSync('git', ['-c', 'core.hooksPath=/dev/null', '-c', 'user.name=Kona Test', '-c', 'user.email=verification@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd: project, stdio: 'pipe' })
const report = { date: new Date().toISOString(), model: 'real configured Codex model', isolatedWorktree: false, lineFeedbackGenerated: false, staleSnapshotHandled: false, sourceUnchanged: false, onlyReviewedFileChanged: false, passed: false }
let driver, timer
try {
  git(['init', '-q']); writeFileSync(join(project, file), baseline); git(['add', file]); git(['commit', '-qm', 'review baseline'])
  const workspace = await prepareWorkspace(project, data, true), p = store.addProject(project)
  const session = store.createSession(p.id, 'codex', '', workspace, 'native')
  report.isolatedWorktree = workspace.cwd !== project
  writeFileSync(join(workspace.cwd, file), baseline.replace('limit = 1', 'limit = 2'))
  const patch = await diff(session, file), rows = parseUnifiedDiff(patch), row = rows.find(row => row.newLine === 1)
  assert(row)
  const note = reviewNote('verification-note', file, patch, selectDiffLines(rows, { index: row.index, side: 'new' }), '把 limit 改成 7，保留 untouched 导出及其他文件不变。')
  assert.equal(note.code, 'export const limit = 2'); report.lineFeedbackGenerated = true
  // Change the file after review: the Agent must find current code rather than
  // blindly overwrite using a stale source snippet.
  writeFileSync(join(workspace.cwd, file), baseline.replace('limit = 1', 'limit = 3'))
  const feedback = reviewFeedback([{ ...note, stale: true }])
  driver = new CodexDriver({ command, cwd: workspace.cwd, nativeId: null, model: '', probe: true }, event => {
    if (event.type === 'item' && event.item.state === 'pending' && event.item.requestId) driver.answer({ sessionId: 'test', requestId: event.item.requestId, allowed: event.item.kind === 'approval' && !event.item.approval })
  })
  timer = setTimeout(() => driver.dispose(), 60000)
  await driver.ready()
  await driver.prompt(`这是独立临时项目中的集成验证。只修改 limits.ts；不要联网、安装依赖、提交或修改其他文件。完成后简短回复。\n\n${feedback}`)
  assert.equal(readFileSync(join(workspace.cwd, file), 'utf8'), baseline.replace('limit = 1', 'limit = 7')); report.staleSnapshotHandled = true
  assert.equal(readFileSync(join(project, file), 'utf8'), baseline); report.sourceUnchanged = true
  assert.deepEqual((await changes(session)).files.map(file => file.path), ['limits.ts']); report.onlyReviewedFileChanged = true
  report.passed = true
  console.log('PASS: generated line review feedback drove a real Codex edit, handled a changed snapshot, and preserved the source checkout.')
} finally {
  clearTimeout(timer); driver?.dispose(); if (driver) await driver.process.closed
  store.close(); mkdirSync('.verification', { recursive: true }); writeFileSync('.verification/review-feedback-live.json', JSON.stringify(report, null, 2))
  rmSync(home, { recursive: true, force: true })
}
