// Real Electron/preload/service/SQLite/Git verification for multi-agent platform governance & collaboration.
import { _electron, expect } from '@playwright/test'
import { createRequire } from 'node:module'
import { execFileSync } from 'node:child_process'
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'

const root = fileURLToPath(new URL('..', import.meta.url))
const require = createRequire(import.meta.url)
const home = realpathSync(mkdtempSync(join(tmpdir(), 'kona-platform-')))
const repoA = join(home, 'RepoAlpha')
const repoB = join(home, 'RepoBeta')
mkdirSync(repoA)
mkdirSync(repoB)

function initRepo(dir, files) {
  execFileSync('git', ['init', '-b', 'main'], { cwd: dir })
  execFileSync('git', ['config', 'user.email', 'test@kona.local'], { cwd: dir })
  execFileSync('git', ['config', 'user.name', 'Kona Test'], { cwd: dir })
  for (const [name, content] of Object.entries(files)) {
    writeFileSync(join(dir, name), content)
  }
  execFileSync('git', ['add', '.'], { cwd: dir })
  execFileSync('git', ['commit', '-m', 'init'], { cwd: dir })
}

initRepo(repoA, {
  'README.md': '# RepoAlpha\n',
  '.gitignore': '.env\n',
  '.worktreeinclude': '.env\n',
})
writeFileSync(join(repoA, '.env'), 'LOCAL_TOKEN=from-worktreeinclude\n')
initRepo(repoB, { 'README.md': '# RepoBeta\n' })

const agentFixture = join(home, 'codex-history')
copyFileSync(join(root, 'tests/fixtures/codex-history-agent.mjs'), agentFixture)
chmodSync(agentFixture, 0o755)

const env = { ...process.env, KONA_HOME: join(home, 'data'), KONA_TEST_MODE: '1' }
delete env.ELECTRON_RUN_AS_NODE
const mod = process.platform === 'darwin' ? 'Meta' : 'Control'

let app, page, pid
const errors = []

async function resize(width, height = 900) {
  await app.evaluate(({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0].setSize(size.width, size.height), { width, height })
  await expect.poll(() => page.evaluate(() => innerWidth)).toBe(width)
}

try {
  app = await _electron.launch({ executablePath: require('electron'), args: [root], env })
  page = await app.firstWindow()
  page.setDefaultTimeout(15000)
  page.on('pageerror', e => errors.push(e.message))

  await resize(1440)
  await expect.poll(() => page.evaluate(async () => {
    try { return (await window.desktop.snapshot()).agents.length } catch { return 0 }
  }), { timeout: 30000 }).toBeGreaterThan(0)
  pid = JSON.parse(readFileSync(join(env.KONA_HOME, 'service.json'), 'utf8')).pid

  const setup = await page.evaluate(async ({ repoA, repoB, agentFixture }) => {
    await window.desktop.configureAgent('codex', agentFixture)
    const pA = await window.desktop.addProject(repoA)
    const pB = await window.desktop.addProject(repoB)
    const s = await window.desktop.createSession({ projectId: pA.id, agentId: 'codex', isolated: true, historyMode: 'local' })
    const attached = await window.desktop.attachSessionProject({ sessionId: s.id, projectId: pB.id, mode: 'readonly' })
    const worktrees = await window.desktop.platformWorktrees()
    const bundle = await window.desktop.platformContextBundle(s.id)
    const companionOn = await window.desktop.companionConfigure(true)
    const companionOff = await window.desktop.companionConfigure(false)
    const syncedRules = await window.desktop.platformSyncRules(pA.id, '# Unified Kona Rules\n', ['AGENTS.md', 'CLAUDE.md'])
    const hosts = await window.desktop.saveRemoteHost({ name: 'BuildBox', host: '127.0.0.1', user: 'dev', port: 22, defaultPath: '/srv' })
    return { pA, pB, s, attached, worktrees, bundle, companionOn, companionOff, syncedRules, hosts }
  }, { repoA, repoB, agentFixture })

  assert.equal(existsSync(join(setup.s.cwd, '.env')), true, '.worktreeinclude must copy .env into new worktree')
  assert.equal(readFileSync(join(setup.s.cwd, '.env'), 'utf8'), 'LOCAL_TOKEN=from-worktreeinclude\n')
  assert.equal(setup.attached.length, 1)
  assert.equal(setup.attached[0].mode, 'readonly')
  assert.ok(setup.worktrees.some(w => w.path === setup.s.cwd))
  assert.ok(setup.bundle.markdown.includes(setup.s.cwd))
  assert.equal(setup.companionOn.enabled, true)
  assert.ok(setup.companionOn.urls.length >= 1)
  assert.equal(setup.companionOff.enabled, false)
  assert.equal(readFileSync(join(repoA, 'CLAUDE.md'), 'utf8'), '# Unified Kona Rules\n')
  assert.equal(setup.hosts.length, 1)

  // Verify Overview tabs render cleanly in desktop, dark, and narrow layouts
  await page.getByRole('button', { name: '总览', exact: true }).click()
  for (const label of ['工作卡片', '并行监控', '收件箱', '盲审讨论', '多 Agent 对比', 'Worktree', '效能基准']) {
    await page.getByRole('radio', { name: label, exact: true }).click()
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `no overflow on ${label}`)
  }

  // Verify Command Palette -> Global Search & Audit Sheet
  await page.keyboard.press(mod + '+Shift+P')
  await expect(page.getByRole('dialog', { name: '命令面板' })).toBeVisible()
  await page.keyboard.press('Escape')

  // Verify Settings page: 13 grouped categories, direct search jump, appearance light/dark toggle, governance cards
  await page.keyboard.press(mod + '+,')
  const settings = page.getByRole('region', { name: '设置', exact: true })
  const nav = page.getByRole('navigation', { name: '设置分类', exact: true })
  await expect(settings).toBeVisible()
  await expect(nav.getByRole('button')).toHaveCount(13)
  const settingsSearch = settings.getByRole('searchbox', { name: '搜索设置', exact: true })
  await settingsSearch.fill('审批')
  await expect(settings.getByRole('region', { name: '匹配的设置项' })).toBeVisible()
  await settingsSearch.press('Escape')
  await expect(settingsSearch).toHaveValue('')
  await nav.getByRole('button', { name: '外观', exact: true }).click()
  await settings.getByRole('button', { name: '深色', exact: true }).click()
  await expect(settings.getByRole('region', { name: '深色主题', exact: true })).toBeVisible()
  await expect(settings.getByRole('region', { name: '浅色主题', exact: true })).toHaveCount(0)
  await nav.getByRole('button', { name: '项目', exact: true }).click()
  await expect(settings).toContainText('Worktree 环境初始化')
  await page.getByRole('button', { name: '返回应用', exact: true }).click()

  // Verify dark & narrow layout overflow
  await page.emulateMedia({ colorScheme: 'dark' })
  await resize(390, 844)
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)

  assert.deepEqual(errors, [])
  console.log('PASS: platform governance, worktreeinclude, multi-repo attach, companion, rules sync, settings, overview views, desktop/dark/narrow.')
} finally {
  if (app) {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach(w => w.destroy())).catch(() => {})
    await app.close()
  }
  if (pid) { try { process.kill(pid, 'SIGTERM') } catch {} }
  rmSync(home, { recursive: true, force: true })
}
