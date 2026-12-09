// Actual Electron, backend and files; synthetic account/protocol fixtures and program dialog selection.
import { _electron, expect } from '@playwright/test'
import { createRequire } from 'node:module'
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
const root = fileURLToPath(new URL('..', import.meta.url)), require = createRequire(import.meta.url)
const home = mkdtempSync(join(tmpdir(), 'kona-setup-ui-')), command = join(home, 'codex'), project = join(home, 'project'), data = join(home, 'data')
mkdirSync(project); copyFileSync(join(root, 'tests/fixtures/native-account-agent.mjs'), command); chmodSync(command, 0o755)
const env = { ...process.env, KONA_HOME: data, KONA_ACCOUNT_FIXTURE_HOME: home, KONA_TEST_MODE: '1' }; delete env.ELECTRON_RUN_AS_NODE
let app, page, pid
const errors = [], report = { date: new Date().toISOString(), passed: false, evidence: 'real Electron/backend/SQLite; synthetic CLI authentication and model protocol; file-dialog selection simulated' }
try {
  app = await _electron.launch({ executablePath: require('electron'), args: [root], env }); page = await app.firstWindow(); page.on('pageerror', e => errors.push(e.message)); page.setDefaultTimeout(15000)
  await expect.poll(() => page.evaluate(async () => { try { return (await window.desktop.snapshot()).agents.length } catch { return 0 } }), { timeout: 30000 }).toBeGreaterThan(0)
  const service = JSON.parse(readFileSync(join(data, 'service.json'), 'utf8'))
  pid = service.pid
  const waitForIdle = () => expect.poll(async () => {
    const response = await fetch(`http://127.0.0.1:${service.port}/health`, {
      headers: { Authorization: `Bearer ${service.token}` },
    })
    return (await response.json()).activeOperations
  }).toBe(0)
  await app.evaluate(({ dialog, shell }, command) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [command] }); globalThis.setupUrls = []; shell.openExternal = async url => { globalThis.setupUrls.push(url) } }, command)
  await page.evaluate(async ({ project, missing }) => {
    // Keep host-installed agents out of the fixture's automatic history discovery.
    for (const agent of (await window.desktop.snapshot()).agents) {
      if (agent.installed || agent.id === 'codex') await window.desktop.configureAgent(agent.id, missing)
    }
    await window.desktop.addProject(project)
  }, { project, missing: join(home, 'missing') })
  await page.getByRole('button', { name: '新会话', exact: true }).first().click()
  await page.getByRole('combobox', { name: 'Agent', exact: true }).click(); await page.getByRole('option', { name: /Codex/ }).click()
  await page.getByRole('textbox', { name: '消息', exact: true }).fill('Keep this task draft')
  await page.locator('.agent-setup-prompt').getByRole('button', { name: '选择已有程序', exact: true }).click()
  const setup = page.getByRole('dialog', { name: 'Codex 设置', exact: true })
  await setup.getByRole('button', { name: '选择已有程序', exact: true }).click()
  await setup.getByRole('button', { name: '检查原生账号', exact: true }).click()
  await expect(setup.getByRole('button', { name: '返回任务', exact: true })).toBeDisabled()
  await expect(setup).toContainText('需要登录')
  await waitForIdle()
  writeFileSync(join(home, 'mode'), 'hold')
  await setup.getByRole('button', { name: '登录账号', exact: true }).click()
  await setup.getByRole('button', { name: '取消登录', exact: true }).click()
  await expect(setup).toContainText('登录已取消')
  await waitForIdle()
  writeFileSync(join(home, 'mode'), '')
  await setup.getByRole('button', { name: '登录账号', exact: true }).click()
  await expect(setup).toContainText('已识别原生登录')
  const calls = readFileSync(join(home, 'calls'), 'utf8'); assert(!calls.includes('turn/start'))
  for (const [name, size, scheme] of [['desktop', { width: 1180, height: 800 }, 'light'], ['dark', { width: 1180, height: 800 }, 'dark'], ['narrow', { width: 390, height: 844 }, 'dark']]) {
    await page.setViewportSize(size); await page.emulateMedia({ colorScheme: scheme }); await expect(setup.getByRole('button', { name: '返回任务', exact: true })).toBeInViewport()
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
    await page.screenshot({ path: join(root, `.verification/agent-setup-${name}.png`), animations: 'disabled' })
  }
  await setup.getByRole('button', { name: '返回任务', exact: true }).click()
  await expect(page.getByRole('textbox', { name: '消息', exact: true })).toHaveValue('Keep this task draft')
  await expect(page.getByRole('textbox', { name: '消息', exact: true })).toBeFocused()
  await page.setViewportSize({ width: 1180, height: 800 })
  await page.locator('.navigation').getByRole('button', { name: /^任务/ }).click(); await page.getByRole('button', { name: '新建任务', exact: true }).click()
  const create = page.getByRole('dialog', { name: '新建任务', exact: true })
  await create.getByRole('textbox', { name: '目标与验收要求', exact: true }).fill('Retain the goal across setup')
  await create.getByRole('combobox', { name: '执行 Agent', exact: true }).click(); await page.getByRole('option', { name: 'Codex', exact: true }).click()
  await create.getByRole('button', { name: '更多选项', exact: true }).click()
  await page.getByRole('dialog', { name: '任务选项', exact: true }).getByRole('button', { name: '执行设置', exact: true }).click()
  await create.getByRole('button', { name: '连接与账号', exact: true }).click()
  await expect(setup.getByRole('button', { name: '返回任务', exact: true })).toBeEnabled()
  await setup.getByRole('button', { name: '验证默认模型', exact: true }).click()
  await expect(setup).toContainText('默认模型已完成一次测试回复')
  await setup.getByRole('button', { name: '返回任务', exact: true }).click()
  await expect(create.getByRole('textbox', { name: '目标与验收要求', exact: true })).toHaveValue('Retain the goal across setup')
  await create.getByRole('button', { name: '开始执行', exact: true }).click()
  await expect.poll(() => page.evaluate(async () => (await window.desktop.snapshot()).tasks[0]?.latestRun?.status)).toBe('completed')
  assert.deepEqual(errors, []); report.passed = true
  report.checks = ['unavailable Agent remains selectable', 'native file picker configures actual executable', 'native login status and cancel', 'existing account proceeds without model request', 'conversation draft and task goal survive setup', 'explicit optional model verification', 'task starts through configured Agent', 'desktop/dark/narrow']
} catch (error) { report.error = String(error); if (page) await page.screenshot({ path: join(root, '.verification/agent-setup-failure.png') }).catch(() => {}); throw error }
finally {
  if (app) await app.close()
  if (pid) { try { process.kill(pid, 'SIGTERM') } catch {} }
  for (let i = 0; pid && i < 200; i++) { try { process.kill(pid, 0) } catch { pid = undefined; break }; await new Promise(r => setTimeout(r, 50)) }
  writeFileSync(join(root, '.verification/agent-setup.json'), JSON.stringify(report, null, 2))
  if (!pid) rmSync(home, { recursive: true, force: true })
}
console.log('PASS: Agent setup, native account flow, explicit verification, draft/goal preservation and task start; synthetic CLI protocol.')
