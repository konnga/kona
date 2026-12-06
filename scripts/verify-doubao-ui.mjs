import { _electron, expect } from '@playwright/test'
import { createRequire } from 'node:module'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'

const root = fileURLToPath(new URL('..', import.meta.url)), require = createRequire(import.meta.url), home = mkdtempSync(join(tmpdir(), 'kona-doubao-ui-'))
const env = { ...process.env, KONA_HOME: home }; delete env.ELECTRON_RUN_AS_NODE
mkdirSync(join(root, '.verification'), { recursive: true })
let app; const errors = []
try {
  app = await _electron.launch({ executablePath: require('electron'), args: [join(root, 'tests/fixtures/doubao-desktop.mjs')], env, timeout: 30000 })
  const page = await app.firstWindow({ timeout: 30000 }); page.setDefaultTimeout(20000); page.on('pageerror', error => errors.push(error.message))
  async function openPanel() { await page.getByRole('button', { name: /^Agent/ }).click(); await page.getByRole('button', { name: '配置与连接', exact: true }).click(); await page.getByRole('dialog', { name: '豆包', exact: true }).waitFor() }
  await openPanel(); await page.getByRole('button', { name: '读取豆包会话', exact: true }).click()
  await page.getByRole('button', { name: '已有豆包会话', exact: true }).click()
  await page.getByText('可以在原生会话继续。', { exact: true }).waitFor()
  await page.getByRole('button', { name: '加载更早消息', exact: true }).click(); await page.getByText('既有上下文保存在豆包。', { exact: true }).waitFor()
  await page.getByRole('textbox', { name: '发送给豆包', exact: true }).fill('请继续这个原生任务')
  await page.getByRole('button', { name: '发送', exact: true }).click()
  await page.getByText('豆包测试回复已完成。', { exact: true }).waitFor({ timeout: 12000 })
  assert.equal(await app.evaluate(() => globalThis.konaDoubaoFixture.sends), 1)
  assert.equal(await page.getByText('已提交，正在等待豆包回复。', { exact: true }).count(), 0)
  await page.screenshot({ path: join(root, '.verification/doubao-chat-light.png'), scale: 'css', animations: 'disabled' })
  await app.evaluate(() => { globalThis.konaDoubaoFixture.delayNextMessages = true })
  await page.getByRole('button', { name: '刷新消息', exact: true }).click()
  await expect.poll(() => app.evaluate(() => !!globalThis.konaDoubaoFixture.releaseMessages)).toBe(true)
  await page.getByRole('button', { name: '返回会话列表', exact: true }).click()
  await expect(page.getByRole('status', { name: '正在连接豆包' })).toHaveCount(0)
  await page.getByRole('button', { name: '已有豆包会话', exact: true }).click()
  await app.evaluate(() => { globalThis.konaDoubaoFixture.releaseMessages() })
  await page.getByText('豆包测试回复已完成。', { exact: true }).waitFor()
  await expect(page.getByRole('button', { name: '刷新消息', exact: true })).toBeEnabled()
  await app.evaluate(() => { globalThis.konaDoubaoFixture.hold = true })
  await page.getByRole('textbox', { name: '发送给豆包', exact: true }).fill('测试停止这一条回复')
  await page.getByRole('button', { name: '发送', exact: true }).click()
  await page.getByRole('button', { name: '停止回复', exact: true }).click()
  await page.getByText('豆包 · 已停止', { exact: true }).waitFor()
  assert.equal(await app.evaluate(() => globalThis.konaDoubaoFixture.interrupts), 1)
  await page.keyboard.press('Escape'); await page.getByRole('button', { name: '切换外观', exact: true }).click()
  await openPanel(); await page.getByRole('button', { name: '读取豆包会话', exact: true }).click(); await page.getByRole('button', { name: '已有豆包会话', exact: true }).click()
  await page.getByText('豆包 · 已停止', { exact: true }).waitFor()
  await page.screenshot({ path: join(root, '.verification/doubao-chat-dark.png'), scale: 'css', animations: 'disabled' })
  await page.setViewportSize({ width: 390, height: 844 }); await page.screenshot({ path: join(root, '.verification/doubao-chat-narrow.png'), scale: 'css', animations: 'disabled' })
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
  await page.getByRole('button', { name: '返回会话列表', exact: true }).click(); await page.getByRole('button', { name: '新建豆包会话', exact: true }).click()
  await page.getByRole('textbox', { name: '豆包会话名称', exact: true }).fill('Kona 新会话验证'); await page.getByRole('button', { name: '创建会话', exact: true }).click()
  await page.getByRole('dialog', { name: 'Kona 新会话验证', exact: true }).waitFor(); assert.equal(await app.evaluate(() => globalThis.konaDoubaoFixture.creates), 1)
  await page.getByRole('textbox', { name: '发送给豆包', exact: true }).fill('关闭不会停止供应商任务')
  await page.getByRole('button', { name: '发送', exact: true }).click(); await page.getByRole('button', { name: '停止回复', exact: true }).waitFor()
  await page.keyboard.press('Escape')
  assert.equal(await app.evaluate(() => globalThis.konaDoubaoFixture.interrupts), 1)
  await page.setViewportSize({ width: 1180, height: 800 }); await openPanel(); await page.getByRole('button', { name: '读取豆包会话', exact: true }).click(); await page.getByRole('button', { name: /Kona 新会话验证/ }).click()
  await page.getByRole('button', { name: '停止回复', exact: true }).waitFor()
  await app.evaluate(() => { globalThis.konaDoubaoFixture.delayNextMessages = true })
  await page.getByRole('button', { name: '刷新消息', exact: true }).click()
  await expect.poll(() => app.evaluate(() => !!globalThis.konaDoubaoFixture.releaseMessages)).toBe(true)
  await app.evaluate(() => { globalThis.konaDoubaoFixture.revoked = true })
  await page.evaluate(async () => { await window.desktop.doubaoSessions().catch(() => {}) })
  await page.getByText('待授权', { exact: true }).waitFor()
  await app.evaluate(() => { globalThis.konaDoubaoFixture.releaseMessages() })
  // The stale read is delivered after revocation; a subsequent status roundtrip
  // gives Vue time to process it before inspecting the user-visible result.
  await page.evaluate(async () => { await window.desktop.doubaoStatus(); await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))) })
  await expect(page.getByText('待授权', { exact: true })).toBeVisible(); assert.equal(await page.locator('.doubao-message').count(), 0)
  await expect.poll(() => app.evaluate(() => globalThis.konaDoubaoFixture.sends)).toBe(3)
  assert.deepEqual(errors, [])
  writeFileSync(join(root, '.verification/doubao-ui.json'), JSON.stringify({ date: new Date().toISOString(), passed: true, environment: 'real Electron/preload/main Doubao client, synthetic OAuth and injected vendor HTTP fixture; no vendor network or model', checks: ['native session list', 'message pagination', 'send once', 'poll terminal completion', 'navigate during delayed poll without stale spinner or history', 'targeted interrupt', 'create native session', 'closing view does not interrupt', 'revocation rejects late successful history read', 'desktop dark narrow'] }, null, 2))
  console.log('PASS: Doubao native session, history, message/stop lifecycle and UI through synthetic authenticated HTTP.')
} finally { if (app) await app.close(); rmSync(home, { recursive: true, force: true }) }
