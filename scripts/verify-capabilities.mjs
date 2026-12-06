// Real Electron/preload/backend, local config discovery; no Agent or MCP execution.
import { _electron, expect } from '@playwright/test'
import { createRequire } from 'node:module'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
const root = fileURLToPath(new URL('..', import.meta.url)), require = createRequire(import.meta.url), home = realpathSync(mkdtempSync(join(tmpdir(), 'kona-capability-ui-'))), project = join(home, 'project')
const put = (path, content) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, content); return path }
mkdirSync(project); execFileSync('git', ['init', '-q', project])
const skill = put(join(project, '.agents/skills/reviewer/SKILL.md'), '---\nname: 代码审阅\ndescription: 检查改动与验证结果。\n---\n只读正文 <script>window.CAP_XSS=true</script>\n![remote](https://example.invalid/secret.png)')
put(join(project, '.agents/skills/malicious/SKILL.md'), `---javascript\n(require('fs').writeFileSync(${JSON.stringify(join(home, 'executed'))},'bad'), {})\n---`)
put(join(home, 'codex/config.toml'), '[mcp_servers.files]\ncommand="never-execute-mcp"\nargs=["SECRET_ARG"]\nenv_vars=["KONA_CAP_MISSING"]\n[mcp_servers.remote]\nurl="https://example.invalid/mcp?token=SECRET_URL"\nhttp_headers={Authorization="SECRET_HEADER"}\n')
const env = { ...process.env, KONA_HOME: join(home, 'data'), HOME: home, CODEX_HOME: join(home, 'codex'), CLAUDE_CONFIG_DIR: join(home, 'claude'), KONA_TEST_MODE: '1' }; delete env.ELECTRON_RUN_AS_NODE; delete env.KONA_CAP_MISSING
const prefix = process.env.KONA_EXECUTABLE ? 'packaged-capabilities' : 'capabilities', errors = [], requests = [], result = { date: new Date().toISOString(), packaged: !!process.env.KONA_EXECUTABLE, evidence: 'real Electron/preload/backend/local config; no model or MCP execution', passed: false, checks: [] }
let app, page, pid
try {
  app = await _electron.launch({ executablePath: process.env.KONA_EXECUTABLE || require('electron'), args: process.env.KONA_EXECUTABLE ? [] : [root], env }); page = await app.firstWindow(); page.setDefaultTimeout(30000)
  page.on('pageerror', error => errors.push(error.message)); page.on('request', request => { if (/https?:/.test(request.url())) requests.push(request.url()) })
  await expect.poll(() => page.evaluate(async () => { try { return (await window.desktop.snapshot()).agents.length } catch { return 0 } })).toBeGreaterThan(0)
  pid = JSON.parse(readFileSync(join(env.KONA_HOME, 'service.json'), 'utf8')).pid
  const session = await page.evaluate(async project => { const p = await window.desktop.addProject(project); return window.desktop.createSession({ projectId: p.id, agentId: 'codex', model: '', historyMode: 'local' }) }, project)
  await page.locator('.navigation .session-link').first().click()
  await page.getByRole('button', { name: '会话操作', exact: true }).click(); await page.getByRole('menuitem', { name: 'Skills 与 MCP', exact: true }).click()
  const panel = page.getByRole('dialog', { name: 'Skills 与 MCP', exact: true }); await expect(panel.getByText('代码审阅', { exact: true })).toBeVisible()
  await expect(panel.getByText('本机配置 · 运行时未核验', { exact: true })).toBeVisible()
  const row = panel.locator('.capability-item').filter({ hasText: '代码审阅' }); await row.getByRole('button', { name: '查看正文', exact: true }).click(); await expect(row.locator('pre')).toContainText('<script>')
  assert.equal(await page.evaluate(() => window.CAP_XSS), undefined); assert(!existsSync(join(home, 'executed'))); assert.deepEqual(requests, [])
  await panel.getByRole('searchbox', { name: '筛选配置', exact: true }).fill('代码审阅'); await expect(panel.locator('.capability-item')).toHaveCount(1)
  for (const [name, size, scheme] of [['light', { width: 1180, height: 820 }, 'light'], ['dark', { width: 1180, height: 820 }, 'dark'], ['narrow', { width: 390, height: 844 }, 'dark']]) {
    await page.setViewportSize(size); await page.emulateMedia({ colorScheme: scheme }); await page.screenshot({ path: join(root, `.verification/${prefix}-${name}.png`), scale: 'css', animations: 'disabled' }); assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false); await expect(panel.getByRole('button', { name: '刷新', exact: true })).toBeVisible()
  }
  await panel.getByRole('button', { name: '会话加载范围', exact: true }).click(); await expect(panel.getByText(/未额外注入 Skills 或 MCP 清单/)).toBeVisible(); await panel.getByRole('button', { name: '会话加载范围', exact: true }).click()
  await panel.getByRole('searchbox', { name: '筛选配置', exact: true }).fill(''); await panel.getByRole('tab', { name: 'MCP 2', exact: true }).click(); await expect(panel.getByText('缺少引用：KONA_CAP_MISSING', { exact: true })).toBeVisible()
  const text = await panel.innerText(); for (const value of ['SECRET_ARG', 'SECRET_URL', 'SECRET_HEADER']) assert(!text.includes(value))
  await page.setViewportSize({ width: 1180, height: 820 }); await page.screenshot({ path: join(root, `.verification/${prefix}-mcp.png`), scale: 'css', animations: 'disabled' })
  await panel.getByRole('tab', { name: '扫描来源', exact: true }).click(); await expect(panel.getByText('未找到', { exact: true }).first()).toBeVisible()
  const report = await page.evaluate(id => window.desktop.inspectAgentCapabilities(id), session.id), entry = report.skills.find(x => x.path === skill)
  put(skill, readFileSync(skill, 'utf8') + '\nChanged'); assert.equal(await page.evaluate(async ({ id, revision, skillId }) => { try { await window.desktop.readCapabilitySkill(id, revision, skillId); return false } catch { return true } }, { id: session.id, revision: report.revision, skillId: entry.id }), true)
  await panel.getByRole('button', { name: '刷新', exact: true }).click(); await expect(panel.getByRole('tab', { name: 'Skills 2', exact: true })).toBeVisible()
  const latest = await page.evaluate(id => window.desktop.inspectAgentCapabilities(id), session.id)
  await panel.getByRole('button', { name: '关闭', exact: true }).click(); await expect(panel).toBeHidden()
  assert.equal(await page.evaluate(async ({ id, revision, skillId }) => { try { await window.desktop.readCapabilitySkill(id, revision, skillId); return false } catch { return true } }, { id: session.id, revision: latest.revision, skillId: entry.id }), true)
  const cancelled = await page.evaluate(async id => {
    const pending = window.desktop.inspectAgentCapabilities(id).then(report => report, () => null)
    await window.desktop.cancelCapabilityInspection(id)
    const completed = await pending
    if (!completed) return true
    const skill = completed.skills.find(item => item.hash && !item.problem)
    if (!skill) return false
    try { await window.desktop.readCapabilitySkill(id, completed.revision, skill.id); return false } catch { return true }
  }, session.id); assert(cancelled)

  const snapshot = await page.evaluate(() => window.desktop.snapshot()); assert.equal(snapshot.sessions[0].nativeId, null); assert.equal(snapshot.sessions[0].state, 'idle'); assert.equal(snapshot.tasks.length, 0)
  const bridge = await page.evaluate(() => ({ require: typeof window.require, process: typeof window.process })); assert.deepEqual(bridge, { require: 'undefined', process: 'undefined' })
  assert.equal(await page.evaluate(async id => (await window.desktop.session(id)).items.length, session.id), 0)
  assert.deepEqual(errors, []); result.passed = true; result.checks = ['read-only Skills/MCP via named preload', 'YAML-only metadata and plain text body; no script/image request', 'credential values excluded', 'search and source failures', 'stale body rejected and refresh', 'cancel running or completed scan invalidates report', 'no Agent launch, task or transcript mutation', 'sandbox/context isolation', 'desktop/light/dark/narrow no overflow']; result.provider = report.provider
} catch (error) { result.error = error.stack; throw error }
finally {
  if (app) await app.close().catch(() => {}); if (pid) { try { process.kill(pid, 'SIGTERM') } catch {} }; await new Promise(resolve => setTimeout(resolve, 500)); rmSync(home, { recursive: true, force: true }); writeFileSync(join(root, `.verification/${prefix}.json`), JSON.stringify(result, null, 2) + '\n'); console.log(JSON.stringify(result, null, 2))
}
