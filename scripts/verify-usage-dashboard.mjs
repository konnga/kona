// Real Electron/preload/service/SQLite with explicit synthetic usage logs; no model calls.
import { _electron, expect } from '@playwright/test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { Store } from '@kona/service/store'
const root = fileURLToPath(new URL('..', import.meta.url)), require = createRequire(import.meta.url)
const home = realpathSync(mkdtempSync(join(tmpdir(), 'kona-usage-ui-'))), data = join(home, 'data')
const projectPath = join(home, 'Kona'), codexHome = join(home, 'codex'), claudeHome = join(home, 'claude')
mkdirSync(projectPath); mkdirSync(join(codexHome, 'sessions'), { recursive: true }); mkdirSync(join(claudeHome, 'projects', 'kona'), { recursive: true })
const store = new Store(data), project = store.addProject(projectPath)
const session = store.createSession(project.id, 'codex', '', undefined, 'native'); store.nativeId(session.id, 'native-codex'); store.rename(session.id, '工作区改进')
const codex = [{ type: 'session_meta', payload: { id: 'native-codex', cwd: projectPath } }], claude = []
let input = 0, output = 0, cache = 0, expected = 0
for (let day = 364; day >= 0; day--) for (let i = 0; i < (day % 7 === 3 ? 0 : 12 + day * 13 % 36); i++) {
  if (day < 7) expected += 241500 + 13200
  const at = Date.now() - day * 86400000 - 600000 + i * 1000, timestamp = new Date(at).toISOString()
  input += 240000; output += 1500; cache += 120000
  const model = day % 2 ? 'gpt-6.2-sol' : 'gpt-6-astra'
  codex.push({ type: 'turn_context', payload: { model } }, { type: 'event_msg', timestamp, payload: { type: 'token_count', info: { total_token_usage: { input_tokens: input, output_tokens: output, cached_input_tokens: cache, total_tokens: input + output }, last_token_usage: { input_tokens: 240000, output_tokens: 1500, cached_input_tokens: 120000, total_tokens: 241500 } } } })
  claude.push({ type: 'assistant', timestamp, cwd: projectPath, sessionId: 'native-claude', message: { id: `msg-${day}-${i}`, model: i === 0 ? 'workbuddy/deepseek-v4.1-flash' : 'claude-sonnet-4-5', usage: { input_tokens: 7000, output_tokens: 1200, cache_read_input_tokens: 5000, cache_creation_input_tokens: 0 } } })
}
claude.push({ type: 'assistant', timestamp: new Date(Date.now() - 1000).toISOString(), cwd: projectPath, sessionId: 'native-claude', message: { id: 'missing-usage', model: 'claude-sonnet-4-5' } })
writeFileSync(join(codexHome, 'sessions/session.jsonl'), codex.map(v => JSON.stringify(v)).join('\n') + '\n')
writeFileSync(join(claudeHome, 'projects/kona/session.jsonl'), claude.map(v => JSON.stringify(v)).join('\n') + '\n')
store.close()
const env = { ...process.env, KONA_HOME: data, KONA_TEST_MODE: '1', CODEX_HOME: codexHome, CLAUDE_CONFIG_DIR: claudeHome, PI_CODING_AGENT_DIR: join(home, 'pi'), DSH_HOME: join(home, 'dsh'), WORKBUDDY_CONFIG_DIR: join(home, 'workbuddy'), WORKBUDDY_AI_CONFIG_DIR: join(home, 'workbuddy-ai'), ZCODE_HOME: join(home, 'zcode'), GEMINI_HOME: join(home, 'gemini') }; delete env.ELECTRON_RUN_AS_NODE
const report = { date: new Date().toISOString(), evidence: 'real Electron/preload/service/SQLite; synthetic log data, not native integration evidence', passed: false, checks: [] }
let app, pid; const errors = []
try {
  app = await _electron.launch({ executablePath: require('electron'), args: [root], env })
  const page = await app.firstWindow(); page.setDefaultTimeout(20000); page.on('pageerror', error => errors.push(error.message))
  await expect.poll(() => page.evaluate(async () => { try { return (await window.desktop.snapshot()).projects.length } catch { return 0 } }).catch(() => 0), { timeout: 30000 }).toBe(1)
  pid = JSON.parse(readFileSync(join(data, 'service.json'), 'utf8')).pid
  const firstOpen = performance.now()
  await page.locator('.navigation').getByRole('button', { name: '用量', exact: true }).click()
  const panel = page.getByRole('region', { name: '用量看板', exact: true })
  const range = panel.getByRole('radiogroup', { name: '统计时间', exact: true })
  const todayOption = range.getByRole('radio', { name: '今天', exact: true })
  const weekOption = range.getByRole('radio', { name: '7 天', exact: true })
  await expect(todayOption).toBeChecked()
  await expect(panel.locator('[data-usage-total]')).not.toHaveText('0')
  await expect(panel).toHaveAttribute('aria-busy', 'false')
  const firstOpenMs = performance.now() - firstOpen
  const before = await page.evaluate(() => window.desktop.usageDashboard({ days: 7, timeZone: 'Asia/Shanghai' }))
  assert.equal(before.totals.tokens, expected)
  assert(before.totals.costUsd > 0)
  assert.equal(before.totals.pricedTokens, before.totals.tokens, 'long requests must be included in the standard-price estimate')
  assert.equal(before.totals.requests, before.totals.records)
  await expect(panel.locator('.usage-metrics')).toContainText('预估费用')
  await expect(panel.locator('.usage-metrics')).toContainText('命中率')
  const calendar = await page.evaluate(() => window.desktop.usageDashboard({ days: 365, timeZone: 'Asia/Shanghai' }))
  const today = calendar.daily.at(-1)
  assert(today.models.length >= 2)
  const hoverCell = panel.locator(`[data-usage-date="${today.id}"]`)

  await panel.getByRole('button', { name: '刷新用量' }).click(); await expect(panel).toHaveAttribute('aria-busy', 'false')
  const after = await page.evaluate(() => window.desktop.usageDashboard({ days: 7, timeZone: 'Asia/Shanghai' }))
  assert.deepEqual(after.totals, before.totals)
  const shownTotal = await panel.locator('[data-usage-total]').innerText()
  await weekOption.click()
  await expect(panel).toHaveAttribute('aria-busy', 'false')
  const weekTotal = await panel.locator('[data-usage-total]').innerText()
  await page.locator('.navigation').getByRole('button', { name: '工作区改进', exact: true }).click()
  await expect(panel).toHaveCount(0)
  const reopened = performance.now()
  await page.locator('.navigation').getByRole('button', { name: '用量', exact: true }).click()
  await expect(todayOption).toBeChecked()
  await expect(panel.locator('[data-usage-total]')).toHaveText(shownTotal)
  const reopenMs = performance.now() - reopened
  assert(reopenMs < 1500, 'reopening the indexed view must not wait for a new collection')
  await range.getByRole('radio', { name: '30 天', exact: true }).click()
  await expect(panel.locator('.usage-metrics')).toBeVisible()
  await expect(panel).toHaveAttribute('aria-busy', 'false')
  const backToSeven = performance.now()
  await weekOption.click()
  await expect(panel.locator('[data-usage-total]')).toHaveText(weekTotal)
  const cachedRangeMs = performance.now() - backToSeven
  assert(cachedRangeMs < 1500, 'returning to a cached range must not wait for collection')
  report.timings = { firstOpenMs, reopenMs, cachedRangeMs }
  for (const [name, viewport, scheme] of [['desktop', { width: 1440, height: 960 }, 'light'], ['dark', { width: 1280, height: 900 }, 'dark'], ['narrow', { width: 390, height: 844 }, 'dark']]) {
    await page.setViewportSize(viewport); await page.emulateMedia({ colorScheme: scheme })
    await expect(panel.getByRole('heading', { name: '用量', exact: true })).toBeVisible()
    await expect(weekOption).toBeChecked()
    await expect(range).toBeInViewport()
    await expect(panel.locator('.usage-metric')).toHaveCount(4)
    await expect(panel.getByRole('region', { name: '会话用量', exact: true })).toHaveCount(0)
    await expect(panel.getByText('部分记录未完整计入', { exact: true })).toHaveCount(0)
    await expect(panel.getByRole('button', { name: '查看来源', exact: true })).toHaveCount(0)
    await expect(panel.getByText('数据来源与统计口径', { exact: true })).toHaveCount(0)
    await expect(panel.locator('.usage-calendar')).toBeVisible()
    await expect.poll(() => panel.locator('.usage-trend svg').count()).toBeGreaterThan(1)
    if (name === 'narrow') await expect.poll(() => panel.locator('.usage-calendar-scroll > .au-scroll-area-viewport').evaluate(el => el.scrollLeft)).toBeGreaterThan(0)
    if (name !== 'narrow') {
      const charts = await panel.locator('.usage-trend').evaluateAll(els => els.map(el => el.getBoundingClientRect().top))
      assert.equal(charts[0], charts[1], 'trend cards must sit side by side')
    }
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
    assert.equal(await panel.evaluate(el => el.scrollWidth > el.clientWidth), false)
    await page.screenshot({ path: join(root, `.verification/usage-dashboard-${name}.png`), animations: 'disabled' })
    if (name === 'narrow') await hoverCell.click(); else await hoverCell.hover()
    const popup = page.getByRole('dialog', { name: `${today.id} 用量详情`, exact: true })
    await expect(popup).toBeVisible()
    await expect(popup).toContainText(today.id)
    await expect(popup).toContainText('命中率')
    await expect(popup).toContainText(`${today.requests.toLocaleString('zh-CN')} 次请求`)
    await expect(popup.getByRole('table', { name: '当日模型 Token 构成' })).toContainText('gpt-6-astra')
    await expect(popup.getByRole('table', { name: '当日模型 Token 构成' })).toContainText('claude-sonnet-4-5')
    await expect(popup.locator('.usage-day-cost')).not.toHaveText('—')
    const brand = popup.getByRole('row').filter({ hasText: 'workbuddy/deepseek-v4.1-flash' }).locator('[data-agent-icon="workbuddy"]')
    await expect(brand).toBeVisible()
    await expect(brand).toHaveJSProperty('complete', true)
    await expect.poll(() => brand.evaluate(image => image.naturalWidth)).toBeGreaterThan(0)
    const cellBox = await hoverCell.boundingBox(), popupBox = await popup.boundingBox()
    assert(popupBox.x >= 0 && popupBox.x + popupBox.width <= viewport.width + 1)
    assert(popupBox.y >= 0 && popupBox.y + popupBox.height <= viewport.height + 1)
    assert(cellBox.x + cellBox.width >= popupBox.x && cellBox.x <= popupBox.x + popupBox.width, 'popover must anchor near the hovered cell, including far-right columns')
    await page.screenshot({ path: join(root, `.verification/usage-dashboard-hover-${name}.png`), animations: 'disabled' })
    await page.keyboard.press('Escape'); await page.mouse.move(0, 0); await expect(popup).toHaveCount(0)

  }
  await page.setViewportSize({ width: 1280, height: 900 })
  await panel.getByRole('radiogroup', { name: 'Token 展示方式' }).getByRole('radio', { name: '明细', exact: true }).click()
  await expect(panel.getByRole('group', { name: '每日 Token 用量图例', exact: true })).toBeVisible()
  await panel.getByRole('radiogroup', { name: '每日趋势指标' }).getByRole('radio', { name: '费用', exact: true }).click()
  await expect(panel.getByRole('radio', { name: '费用', exact: true }).first()).toHaveAttribute('aria-checked', 'true')
  await page.screenshot({ path: join(root, '.verification/usage-dashboard-detail-cost.png'), animations: 'disabled' })
  // Selecting a date projects every card onto that day and uses hourly buckets.
  await hoverCell.click(); await expect(panel).toHaveAttribute('aria-busy', 'false')
  await expect(panel.getByRole('heading', { name: '小时趋势', exact: true })).toBeVisible()
  const selected = await page.evaluate(date => window.desktop.usageDashboard({ days: 7, date, timeZone: 'Asia/Shanghai' }), today.id)
  assert.equal(selected.totals.tokens, today.tokens)
  assert.equal(selected.hourly.reduce((n, row) => n + row.tokens, 0), today.tokens)
  await panel.getByRole('button', { name: '清除日期筛选', exact: true }).click(); await expect(panel).toHaveAttribute('aria-busy', 'false')
  await expect(panel.getByRole('heading', { name: '每日趋势', exact: true })).toBeVisible()
  assert(before.comparison.previous.tokens > 0)
  await expect(panel.locator('.usage-change')).toHaveCount(4)
  const firstDay = calendar.daily[0].id
  const heatCell = panel.locator(`[data-usage-date="${firstDay}"]`)
  await heatCell.focus(); await heatCell.press('ArrowRight')
  const nextWeek = calendar.daily[7].id
  await expect(panel.locator(`[data-usage-date="${nextWeek}"]`)).toBeFocused()
  await expect(page.getByRole('dialog', { name: `${nextWeek} 用量详情`, exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  const distributions = panel.getByRole('region', { name: '用量分布', exact: true })
  await distributions.scrollIntoViewIfNeeded()
  const tools = distributions.getByRole('region', { name: '工具分布', exact: true })
  const models = distributions.getByRole('region', { name: '模型分布', exact: true })
  for (const [card, label] of [[tools, '工具'], [models, '模型']]) {
    await expect(card.locator('.usage-distribution-header span')).toHaveText([label, 'Token', '占比'])
    const widths = await card.locator('.usage-distribution-bar').evaluateAll(bars => bars.map(bar => parseFloat(bar.style.width)))
    assert.equal(widths[0], 100)
    assert.deepEqual(widths, [...widths].sort((a, b) => b - a))
  }
  await expect(models.getByRole('button', { name: /workbuddy\/deepseek-v4\.1-flash/ }).locator('[data-agent-icon="workbuddy"]')).toBeVisible()
  await page.screenshot({ path: join(root, '.verification/usage-dashboard-distribution.png'), animations: 'disabled' })
  await models.getByRole('radio', { name: '费用', exact: true }).click()
  await expect(models.locator('.usage-distribution-header span')).toHaveText(['模型', '预估费用', '占比'])
  await expect(tools.locator('.usage-distribution-header span')).toHaveText(['工具', 'Token', '占比'])
  await expect(models.locator('.usage-distribution-row strong').first()).toHaveText(/^\$/)
  await panel.getByRole('combobox', { name: '用量 Agent' }).click(); await page.getByRole('checkbox', { name: 'Claude Code', exact: true }).click(); await page.keyboard.press('Escape')
  await expect(panel).toHaveAttribute('aria-busy', 'false')
  await expect(panel.getByRole('region', { name: '用量分布' })).toContainText('claude-sonnet-4-5')
  await expect(panel.getByRole('region', { name: '用量分布' })).not.toContainText('gpt-6-astra')
  await panel.getByRole('combobox', { name: '用量 Agent' }).click(); await page.getByRole('button', { name: '所有 Agent', exact: true }).click(); await page.keyboard.press('Escape')
  await expect(panel).toHaveAttribute('aria-busy', 'false')
  await panel.getByRole('combobox', { name: '统计范围' }).click(); await page.getByRole('option', { name: 'Kona 会话', exact: true }).click()
  await expect(panel).toHaveAttribute('aria-busy', 'false')
  await expect(panel.getByRole('region', { name: '用量分布' })).not.toContainText('claude-sonnet-4-5')
  await page.reload(); await expect(panel).toBeVisible(); await expect(panel).toHaveAttribute('aria-busy', 'false')
  const rejected = await page.evaluate(async () => { try { await window.desktop.usageDashboard({ days: 999, timeZone: 'invalid/zone' }); return false } catch { return true } }); assert(rejected)
  assert.deepEqual(errors, [])
  report.passed = true; report.checks = ['desktop/dark/narrow', 'four metric cards', 'two-column trends', 'year heatmap keyboard', 'anchored rich day popover', 'touch popover', 'daily model/cost/request/cache facts', 'long-context estimates', 'trend/detail/cost switches', 'exact total', 'idempotent refresh', 'agent filter', 'date-linked hourly trends', 'period comparison', 'Kona scope', 'no recent sessions, completeness banner or source disclosure', 'WorkBuddy route brand in distribution and day details', 'reload', 'invalid query rejected']; report.totals = before.totals
} finally {
  await app?.close()
  if (!pid) try { pid = JSON.parse(readFileSync(join(data, 'service.json'), 'utf8')).pid } catch {}
  if (pid) { try { process.kill(pid, 'SIGTERM') } catch {} await expect.poll(() => { try { process.kill(pid, 0); return true } catch { return false } }, { timeout: 15000 }).toBe(false) }
  writeFileSync(join(root, '.verification/usage-dashboard-ui.json'), JSON.stringify(report, null, 2)); console.log(JSON.stringify(report, null, 2)); rmSync(home, { recursive: true, force: true })
}
