// Real Electron UI; explicit protocol fixture for deterministic writer conflicts.
import assert from 'node:assert/strict'
import { _electron, expect } from '@playwright/test'
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { Store } from '../src/service/store.ts'

const root = realpathSync(mkdtempSync(join(tmpdir(), 'kona-resume-ui-')))
const cwd = join(root, 'project'), data = join(root, 'data'), account = join(root, 'account'), command = join(root, 'codex')
for (const dir of [cwd, account, '.verification']) mkdirSync(dir, { recursive: true })
copyFileSync('tests/fixtures/codex-history-agent.mjs', command)
chmodSync(command, 0o755)
const name = '原生会话续聊'
const fixture = writerBusy => writeFileSync(join(cwd, '.native-history-fixture.json'), JSON.stringify({
  writerBusy, threads: [{ id: 'native', cwd, name, preview: '', createdAt: 1, updatedAt: 2, status: { type: 'notLoaded' } }],
  items: { native: [{ turnId: 'previous', item: { type: 'agentMessage', id: 'reply', text: '已完成上一次修改。' } }] },
}))
fixture(true)
const calls = method => readFileSync(join(cwd, '.native-history-calls.jsonl'), 'utf8').trim().split('\n').map(line => JSON.parse(line)).filter(call => call.method === method)
const store = new Store(data), project = store.addProject(cwd)
store.linkNative(project.id, 'codex', 'native', name)
store.setSetting('agent.codex.command', command)
for (const id of ['claude', 'pi', 'dsh', 'antigravity', 'zcode', 'workbuddy', 'workbuddy-ai']) store.setSetting(`agent.${id}.command`, join(root, 'missing'))
store.close()
const env = { ...process.env, CODEX_HOME: account, KONA_HOME: data, KONA_TEST_MODE: '1' }
delete env.ELECTRON_RUN_AS_NODE
delete env.ELECTRON_RENDERER_URL
let app, page, pid
try {
  app = await _electron.launch({ executablePath: createRequire(import.meta.url)('electron'), args: [resolve(process.argv[2] || '.')], env })
  page = await app.firstWindow()
  page.setDefaultTimeout(15000)
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].show())
  await page.setViewportSize({ width: 1360, height: 900 })
  await page.getByRole('treeitem', { name, exact: true }).click()
  pid = JSON.parse(readFileSync(join(data, 'service.json'), 'utf8')).pid
  const close = page.getByRole('button', { name: '关闭工作区', exact: true })
  if (await close.count()) await close.click()
  const input = page.getByRole('textbox', { name: '消息', exact: true })
  const send = page.getByRole('button', { name: '发送消息', exact: true })
  const attachment = page.getByRole('button', { name: '移除 readme.txt' })
  const notice = page.locator('.agent-setup-prompt')
  await expect(page.getByText('已完成上一次修改。', { exact: true })).toBeVisible()
  await input.fill('继续检查修改')
  await page.locator('.composer-area input[type=file]').setInputFiles({ name: 'readme.txt', mimeType: 'text/plain', buffer: Buffer.from('local fixture') })
  await expect(attachment).toBeVisible()
  await send.click()
  await expect(notice).toContainText('消息未发送')
  await expect(notice).not.toContainText('额度')
  await expect(input).toHaveValue('继续检查修改')
  await expect(attachment).toBeVisible()
  await expect(page.getByText('已完成上一次修改。', { exact: true })).toBeVisible()
  assert.equal(calls('thread/resume').length, 2)
  assert.equal(calls('turn/start').length, 0)
  for (const [variant, width, colorScheme] of [['desktop', 1360, 'light'], ['dark', 1180, 'dark'], ['narrow', 390, 'dark']]) {
    await page.setViewportSize({ width, height: 880 })
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })
    await expect(notice).toBeInViewport()
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await page.screenshot({ path: `.verification/codex-resume-${variant}.png` })
  }
  await send.click()
  await expect(input).toHaveValue('')
  await input.fill('另一条草稿')
  const append = page.getByRole('button', { name: '追加未发消息' })
  await expect(append).toBeVisible()
  await expect(input).toHaveValue('另一条草稿')
  await append.click()
  await expect(input).toHaveValue('另一条草稿\n\n继续检查修改')
  await expect(attachment).toBeVisible()
  fixture(false)
  await send.click()
  await expect(page.getByText('NATIVE_RESUMED', { exact: true })).toBeVisible()
  await expect(notice).toHaveCount(0)
  await expect(input).toHaveValue('')
  assert.equal(calls('turn/start').length, 1)
  console.log('PASS: writer notice, draft, attachment, preserved edit, native history and one explicit resend')
} catch (error) {
  await page?.screenshot({ path: '.verification/codex-resume-error.png' }).catch(() => {})
  throw error
} finally {
  await app?.close().catch(() => {})
  try { process.kill(pid ?? JSON.parse(readFileSync(join(data, 'service.json'), 'utf8')).pid, 'SIGTERM') } catch {}
  rmSync(root, { force: true, recursive: true })
}
