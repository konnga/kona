import { _electron } from '@playwright/test'
import { createRequire } from 'node:module'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'

const root = fileURLToPath(new URL('..', import.meta.url)), require = createRequire(import.meta.url)
const home = mkdtempSync(join(tmpdir(), 'kona-workbuddy-ui-')), env = { ...process.env, KONA_HOME: home }; delete env.ELECTRON_RUN_AS_NODE
mkdirSync(join(root, '.verification'), { recursive: true })
let app
const errors = []
try {
  app = await _electron.launch({ executablePath: require('electron'), args: [join(root, 'tests/fixtures/workbuddy-desktop.mjs')], env })
  const page = await app.firstWindow({ timeout: 30000 }); page.setDefaultTimeout(20000); page.on('pageerror', error => errors.push(error.message))
  async function openPanel() {
    await page.getByRole('button', { name: /^Agent/ }).click()
    await page.getByRole('button', { name: '配置与连接', exact: true }).click()
    await page.getByRole('dialog', { name: 'WorkBuddy', exact: true }).waitFor()
  }
  await openPanel()
  await page.getByText('测试消息 100', { exact: true }).waitFor()
  await page.waitForFunction(() => { const e = document.querySelector('.workbuddy-messages'); return e && e.scrollHeight - e.scrollTop - e.clientHeight < 5 })
  assert.equal(await page.locator('.workbuddy-message').count(), 100)
  await page.getByRole('button', { name: '加载更早消息', exact: true }).click()
  await page.getByText('测试消息 0', { exact: true }).waitFor()
  await app.evaluate(() => { const f = globalThis.konaWorkBuddyFixture; f.messages.push({ message_id: 'incremental', role: 'assistant', content: ['自动到达的回复'], msg_type: 'text', created_at: new Date(f.epoch + 150).toISOString() }) })
  await page.getByText('自动到达的回复', { exact: true }).waitFor({ timeout: 15000 })
  assert((await app.evaluate(() => globalThis.konaWorkBuddyFixture.calls)).some(call => call.query.includes('message_id=')))
  await page.getByRole('button', { name: '检查在线状态', exact: true }).click()
  await page.getByText('本机助手在线', { exact: true }).waitFor()
  await page.getByRole('textbox', { name: '发送给 WorkBuddy', exact: true }).fill('只提交一次的测试消息')
  await page.getByRole('button', { name: '发送', exact: true }).click()
  await page.getByText('消息已提交，收到回复后会自动更新。', { exact: true }).waitFor()
  await page.getByText('只提交一次的测试消息', { exact: true }).waitFor()
  await page.waitForFunction(() => { const e = document.querySelector('.workbuddy-messages'); return e && e.scrollHeight - e.scrollTop - e.clientHeight < 5 })
  assert.equal(await app.evaluate(() => globalThis.konaWorkBuddyFixture.sends), 1)
  await page.screenshot({ path: join(root, '.verification/workbuddy-feed-light.png'), scale: 'css', animations: 'disabled' })
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: '切换外观', exact: true }).click()
  await openPanel(); await page.getByText('自动到达的回复', { exact: true }).waitFor()
  await page.screenshot({ path: join(root, '.verification/workbuddy-feed-dark.png'), scale: 'css', animations: 'disabled' })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.screenshot({ path: join(root, '.verification/workbuddy-feed-narrow.png'), scale: 'css', animations: 'disabled' })
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
  await app.evaluate(() => { globalThis.konaWorkBuddyFixture.offline = true })
  await page.getByRole('button', { name: '刷新消息', exact: true }).click()
  await page.getByRole('alert').filter({ hasText: '网络请求未确认' }).waitFor()
  await page.getByText('自动到达的回复', { exact: true }).waitFor()
  await app.evaluate(() => { const f = globalThis.konaWorkBuddyFixture; f.offline = false; f.unauthorized = true })
  await page.getByRole('button', { name: '刷新消息', exact: true }).click()
  await page.getByText('待授权', { exact: true }).waitFor()
  assert.equal(await page.locator('.workbuddy-message').count(), 0)
  assert.equal(await app.evaluate(() => globalThis.konaWorkBuddyFixture.sends), 1)
  assert.deepEqual(errors, [])
  writeFileSync(join(root, '.verification/workbuddy-feed-ui.json'), JSON.stringify({ date: new Date().toISOString(), passed: true, environment: 'real Electron/preload/main client with synthetic OAuth and injected HTTP fixture; no vendor network or model', checks: ['initial history', 'older pagination', 'incremental polling', 'send once', 'offline history retained', 'revoked authorization disables sending', 'desktop dark narrow'] }, null, 2))
  console.log('PASS: WorkBuddy authenticated UI, pagination/incremental updates/send/revocation with synthetic HTTP and authorization only.')
} finally { if (app) await app.close(); rmSync(home, { recursive: true, force: true }) }
