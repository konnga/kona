// Isolated Electron window using the packaged renderer, preload and local service.
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, realpath, rm, writeFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createRequire } from 'node:module'
import { _electron, expect } from '@playwright/test'
import { capabilityTab, managerMenu } from './capability-ui.mjs'

const projectRoot = process.cwd(),
  require = createRequire(import.meta.url)
const temp = await realpath(await mkdtemp(join(tmpdir(), 'kona-capability-workbench-ui-')))
const env = {
  ...process.env,
  HOME: temp,
  CODEX_HOME: join(temp, 'codex'),
  CLAUDE_CONFIG_DIR: join(temp, 'claude'),
  KONA_HOME: join(temp, 'data'),
  KONA_TEST_MODE: '1',
}
delete env.ELECTRON_RUN_AS_NODE
const put = async (dir, path, body) => {
  await mkdir(dir, { recursive: true })
  await writeFile(join(dir, path), body)
}
const source = join(temp, 'source'),
  target = join(temp, 'target')
let app, page, servicePid
const errors = []
const button = (root, name) => root.getByRole('button', { name, exact: true })
const filter = (panel, group, name) => button(panel.getByRole('group', { name: group, exact: true }), name)
async function combo(root, name, option) {
  await root.getByRole('combobox', { name, exact: true }).click()
  await page.getByRole('option', { name: option, exact: true }).click()
}
const status = { passed: false, checks: [] }
try {
  await mkdir(target)
  await mkdir(env.CODEX_HOME)
  await put(join(temp, '.agents/skills/home-only'), 'SKILL.md.disabled', '---\nname: home-only\ndescription: 全局技能\n---\n# Home')
  await put(join(temp, '.agents/skills/release-notes'), 'SKILL.md', '---\nname: release-notes\ndescription: 全局说明\n---\n# Global release notes')
  await put(
    join(source, '.agents/skills/writer'),
    'SKILL.md',
    '---\nname: writer\ndescription: 文档编辑\n---\n# Writer',
  )
  await put(join(source, '.agents/skills/writer/examples'), 'sample.md', 'A real resource')
  await put(join(source, '.agents/skills/code-review'), 'SKILL.md', '---\nname: code-review\ndescription: 检查代码改动与验证记录\n---\n# Code review')
  await put(join(source, '.agents/skills/release-notes'), 'SKILL.md', '---\nname: release-notes\ndescription: 整理版本变更说明\n---\n# Release notes')
  await put(join(target, '.codex'), 'config.toml', '[mcp_servers.files]\ncommand="files"\n[mcp_servers.docs]\nurl="https://example.invalid/mcp"\n')
  await put(
    join(source, 'node_modules/demo-mcp'),
    'package.json',
    JSON.stringify({
      name: 'demo-mcp',
      version: '1.2.3',
      keywords: ['mcp'],
      bin: { 'demo-mcp': 'index.js' },
    }),
  )
  await put(
    join(source, 'node_modules/demo-mcp'),
    'index.js',
    'throw new Error("discovery must not run package bins")',
  )
  await put(
    source,
    'package.json',
    JSON.stringify({ name: 'workspace-fixture', dependencies: { 'demo-mcp': '1.2.3' } }),
  )
  app = await _electron.launch({
    executablePath: process.env.KONA_EXECUTABLE || require('electron'),
    args: process.env.KONA_EXECUTABLE ? [] : [projectRoot],
    env,
  })
  page = await app.firstWindow()
  page.setDefaultTimeout(30000)
  page.on('pageerror', (err) => errors.push(err.message))
  await page.setViewportSize({ width: 1280, height: 880 })
  await expect
    .poll(() =>
      page.evaluate(async () => {
        try {
          return (await window.desktop.snapshot()).agents.length
        } catch {
          return 0
        }
      }),
    )
    .toBeGreaterThan(0)
  servicePid = JSON.parse(await readFile(join(env.KONA_HOME, 'service.json'), 'utf8')).pid
  await page.evaluate(
    async (roots) => {
      for (const root of roots) await window.desktop.addProject(root)
    },
    [source, target],
  )
  const workspace = page.getByRole('complementary', { name: '会话工作区', exact: true })
  const conversation = page.locator('.conversation-primary')
  async function expectSidebar() {
    await expect(conversation).toBeVisible()
    await expect(workspace.locator('.workspace-expand')).toHaveCount(0)
    const chat = await conversation.boundingBox()
    const sidebar = await workspace.boundingBox()
    assert(chat && sidebar && chat.x + chat.width <= sidebar.x + 1)
  }
  await button(workspace, '新建标签页').click()
  await button(workspace, '展开工作区').click()
  await expect(conversation).toBeHidden()
  const skills = await capabilityTab(page, 'Skills')
  await expectSidebar()
  await expect(page.getByRole('complementary', { name: '会话导航', exact: true })).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(button(skills, '刷新')).toBeVisible({timeout: 30000})
  const codex = filter(skills, '管理 Agent', 'Codex')
  await filter(skills, '管理范围', 'target').click()
  await expect(skills.locator('.cap-tree-skill')).toHaveCount(0)
  await codex.click()
  await expect(codex).toHaveAttribute('aria-pressed', 'true')
  const codexCount = Number(await codex.locator('.cap-nav-count').textContent())
  assert(codexCount >= 4)
  const tree = skills.getByRole('tree', { name: '按 Agent 与来源浏览 Skills' })
  await expect(tree.getByRole('treeitem', { name: 'Codex', exact: true })).toContainText(`${codexCount} 个 Skill`)
  await expect(tree.getByRole('treeitem', { name: '全局', exact: true })).toContainText('2')
  await expect(tree.getByRole('treeitem', { name: '项目 · source', exact: true })).toContainText('3')
  await expect(tree.getByRole('treeitem', { name: 'home-only', exact: true })).toContainText('已禁用')
  await tree.getByRole('treeitem', { name: '全局', exact: true }).click()
  await expect(button(tree, '查看 home-only')).toHaveCount(0)
  await tree.getByRole('treeitem', { name: '全局', exact: true }).press('ArrowRight')
  await button(tree, '查看 home-only').click()
  await button(skills, '查看正文').click()
  await expect(skills.locator('pre:visible')).toContainText('# Home')
  await button(skills, '返回清单').click()
  await button(tree, 'home-only 操作').click()
  await expect(page.getByRole('menuitem', { name: '启用…', exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(button(skills, '查看 writer')).toBeVisible()
  await button(skills, '技能包').click()
  await expect(button(skills, '技能包')).toHaveAttribute('aria-current', 'page')
  await button(skills, '新建技能包').click()
  await skills.getByRole('textbox', { name: '技能包名称' }).fill('文档编辑')
  await skills.getByRole('textbox', { name: 'Skill 名称（每行一个）' }).fill('writer')
  await managerMenu(page, skills, '扫描来源')
  await expect(skills.getByRole('searchbox', { name: '筛选来源' })).toBeVisible()
  await button(skills, '技能包').click()
  await expect(skills.getByRole('textbox', { name: '技能包名称' })).toHaveValue('文档编辑')
  await button(skills, '保存技能包').click()
  await button(skills, '查看成员（1）').click()
  await expect(skills.locator('.cap-tree-skill')).toHaveCount(1)
  await button(skills, '全部 Skills').click()
  await expect(tree.getByRole('treeitem', { name: 'Codex', exact: true })).toContainText(`${codexCount} 个 Skill`)
  for (const [mode, width, scheme] of [
    ['light', 1280, 'light'],
    ['dark', 1280, 'dark'],
    ['narrow', 390, 'dark'],
  ]) {
    await page.setViewportSize({ width, height: 850 })
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' })
    await capabilityTab(page, 'Skills')
    await expect(button(skills, '查看 writer')).toBeVisible()
    if (mode !== 'narrow') await expectSidebar()
    await expect
      .poll(() =>
        page.evaluate(() => {
          const p = document.querySelector('.cap-workbench:has(.cap-tree-skill)')
          const left = p?.querySelector('.cap-sidebar')?.getBoundingClientRect()
          const right = p?.querySelector('.cap-content')?.getBoundingClientRect()
          return (
            !!left && !!right && left.width > 0 && right.width > 0 && left.right <= right.left + 1 &&
            p.scrollWidth <= p.clientWidth + 1 && document.documentElement.scrollWidth <= innerWidth
          )
        }),
      )
      .toBe(true)
    if (mode === 'narrow') {
      await button(skills, '展开管理侧栏').click()
      await expect(filter(skills, '管理 Agent', 'Codex')).toHaveAttribute('aria-pressed', 'true')
      await filter(skills, '管理范围', 'target').click()
      await expect(skills.getByText('没有发现已安装的 Skill', { exact: true })).toBeVisible()
      await codex.click()
      await button(skills, '收起管理侧栏').click()
      await expect(button(skills, '查看 writer')).toBeVisible()
    }
    await page.screenshot({
      path: join(projectRoot, '.verification', 'capability-workbench-' + mode + '.png'),
      scale: 'css',
      animations: 'disabled',
    })
    if (mode === 'light') {
      await page.setViewportSize({ width: 2240, height: 850 })
      await button(skills, '仅看漂移').click()
      await expect(skills.locator('.cap-tree-skill')).toHaveCount(2)
      await button(skills, '仅看漂移').click()
      await combo(skills, '排序', '最近修改')
      await combo(skills, '配置来源', '全局')
      await expect(skills.locator('.cap-tree-skill')).toHaveCount(2)
      await combo(skills, '配置来源', '全部来源')
      await combo(skills, '排序', '按名称')
      await skills.getByRole('switch', { name: '批量管理' }).click()
      await skills.getByRole('checkbox', { name: '选择 writer', exact: true }).check()
      await expect(button(skills, '操作（1）')).toBeEnabled()
      await skills.getByRole('switch', { name: '批量管理' }).click()
      await button(skills, '平铺').click()
      const cards = skills.locator('.cap-grid .cap-resource')
      const first = await cards.nth(0).boundingBox()
      const second = await cards.nth(1).boundingBox()
      assert(first && second && second.x > first.x && Math.abs(second.y - first.y) < 1)
      await page.screenshot({ path: join(projectRoot, '.verification', 'capability-workbench-skills.png'), scale: 'css', animations: 'disabled' })
      await button(skills, '树形列表').click()
    }
  }
  await page.setViewportSize({ width: 1280, height: 880 })
  await capabilityTab(page, 'Skills')
  await button(skills, '查看 writer').click()
  await expect(button(skills, '返回清单')).toBeFocused()
  await button(skills, '返回清单').click()
  await expect(tree.getByRole('treeitem', { name: 'writer', exact: true })).toBeFocused()
  await button(skills, '查看 writer').click()
  await button(skills, '查看正文').click()
  await combo(skills, 'Skill 文件', 'examples/sample.md')
  await expect(skills.locator('pre:visible')).toHaveText('A real resource')
  const skillTab = page
    .getByRole('tablist', { name: '工作区视图' })
    .getByRole('tab', { name: 'Skills', exact: true })
  const originalId = await skillTab.getAttribute('id')
  await capabilityTab(page, 'MCP')
  await capabilityTab(page, 'Skills')
  await expect(skillTab).toBeFocused()
  await expect(skillTab).toHaveAttribute('id', originalId)
  await expect(button(skills, '刷新')).toBeVisible({ timeout: 30000 })
  await expect(skills.locator('pre:visible')).toHaveText('A real resource')
  await capabilityTab(page, 'MCP')
  await writeFile(join(source, '.agents/skills/writer/examples/sample.md'), 'Updated resource')
  await capabilityTab(page, 'Skills')
  await button(skills, '查看正文').click()
  await combo(skills, 'Skill 文件', 'examples/sample.md')
  await expect(skills.locator('pre:visible')).toHaveText('Updated resource')
  await button(skills, 'Codex 安装操作').click()
  await page.getByRole('menuitem', { name: '安装到其他位置…', exact: true }).click()
  const distribute = page.getByRole('dialog', { name: '安装到其他位置', exact: true })
  await combo(distribute, '目标范围', 'target')
  await distribute.getByRole('checkbox', { name: 'Claude Code', exact: true }).check()
  await button(distribute, '预览变更').click()
  await expect(distribute).toContainText('writer')
  await assert.rejects(stat(join(target, '.claude/skills/writer')))
  await button(distribute, '应用此变更').click()
  await expect(distribute.getByRole('status')).toContainText('已保存')
  assert.equal(
    await readFile(join(target, '.claude/skills/writer/examples/sample.md'), 'utf8'),
    'Updated resource',
  )
  await button(distribute, '完成').click()
  status.checks.push('真实 Skill 正文与附属文件、跨项目/Agent 分发', '桌面、窄屏及深色')
  const mcp = await capabilityTab(page, 'MCP')
  await expectSidebar()
  await page.setViewportSize({ width: 2240, height: 880 })
  await filter(mcp, '管理范围', 'target').click()
  await expect(button(mcp, '刷新')).toBeVisible({ timeout: 30000 })
  await expectSidebar()
  await expect(mcp.getByRole('heading', { name: 'docs', exact: true })).toBeVisible()
  await button(mcp, '查看 files').click()
  await expect(button(mcp, '查看 docs')).toBeVisible()
  await expect(mcp.getByRole('heading', { name: 'files', exact: true })).toBeVisible()
  const listBounds = await mcp.getByRole('region', { name: '已安装清单', exact: true }).boundingBox()
  const detailBounds = await mcp.getByRole('region', { name: 'files 详情', exact: true }).boundingBox()
  assert(listBounds && detailBounds && listBounds.x + listBounds.width <= detailBounds.x + 1)
  await page.screenshot({ path: join(projectRoot, '.verification', 'capability-workbench-mcp.png'), scale: 'css', animations: 'disabled' })
  await mcp.getByRole('searchbox', { name: '筛选配置' }).fill('docs')
  await expect(mcp.getByRole('heading', { name: 'docs', exact: true })).toBeVisible()
  await mcp.getByRole('searchbox', { name: '筛选配置' }).fill('')
  await page.setViewportSize({ width: 1280, height: 880 })
  await expect(button(mcp, '返回清单')).toBeVisible()
  await filter(mcp, '管理范围', 'source').click()
  status.checks.push('底栏在右侧工作区打开管理标签', '侧栏范围与视图切换、技能包草稿、详情返回焦点', 'MCP 清单与详情并排、筛选与窄分屏切换')
  await button(mcp, '新增 MCP').click()
  const destination = page.getByRole('dialog', { name: '选择安装位置', exact: true })
  await destination.getByRole('button', { name: /^Codex .*config\.toml/ }).click()
  const editor = page.getByRole('dialog', { name: '新增 MCP', exact: true })
  await button(editor, '粘贴 MCP 配置').click()
  await editor
    .getByRole('textbox', { name: 'MCP JSON 或 JSONC', exact: true })
    .fill('{"mcpServers":{"sample":{"command":"node","args":["read only"],"env":{"TOKEN":"${TOKEN}"}}}}')
  await button(editor, '解析配置').click()
  await button(editor, 'sample · stdio').click()
  await button(editor, '预览保存').click()
  const previewError = editor.getByRole('alert')
  await expect(button(editor, '应用此变更').or(previewError).first()).toBeVisible()
  assert.deepEqual(await previewError.allTextContents(), [])
  await button(editor, '应用此变更').click()
  await expect(editor.getByRole('status')).toContainText('已保存')
  await button(editor, '关闭').last().click()
  await expect(button(mcp, '查看 sample')).toBeVisible()
  assert((await readFile(join(source, '.codex/config.toml'), 'utf8')).includes('read only'))
  await managerMenu(page, mcp, '发现')
  await combo(mcp, '市场来源', '本机 npm / npx')
  await mcp.getByRole('button', { name: /预览 .*demo-mcp/ }).click()
  await expect(mcp.locator('code').filter({ hasText: 'npx' })).toBeVisible()
  await expect(mcp).toContainText('--package=demo-mcp@1.2.3')
  await button(mcp, '返回清单').first().click()
  await managerMenu(page, mcp, '恢复记录')
  await page.getByRole('dialog', { name: '选择恢复记录的范围' }).getByRole('button', { name: /^Codex ·/ }).click()
  const recovery = page.getByRole('dialog', { name: '能力恢复记录' })
  await button(recovery, '检查恢复').click()
  await button(recovery, '应用此变更').click()
  await expect(recovery.getByRole('status')).toContainText('已恢复')
  await assert.rejects(stat(join(source, '.codex/config.toml')))
  assert.equal((await page.evaluate(() => window.desktop.snapshot())).sessions.length, 0)
  await button(recovery, '关闭').last().click()
  await button(mcp, '技能包').click()
  await expect(button(skills, '新建技能包')).toBeVisible()
  await button(skills, 'MCP Servers').click()
  await expect(button(mcp.getByRole('navigation', {name:'管理视图'}), 'MCP Servers')).toHaveAttribute('aria-current', 'page')
  await expect(page.getByRole('tab', {name:'MCP', exact:true})).toHaveCount(1)
  await expectSidebar()
  await workspace.getByRole('tab', { name: '新标签页', exact: true }).click()
  await expect(conversation).toBeHidden()
  await button(workspace, '还原工作区').click()
  await expect(conversation).toBeVisible()
  assert.deepEqual(errors, [])
  status.checks.push('MCP 粘贴、配置预览、写入与恢复', '本机项目 npm 包静态发现', '全程没有创建会话')
  status.passed = true
} catch (error) {
  if (page) console.error(await page.getByRole('alert').allTextContents())
  throw error
} finally {
  if (app) await app.close().catch(() => {})
  if (servicePid)
    try {
      process.kill(servicePid, 'SIGTERM')
    } catch {}
  await rm(temp, { recursive: true, force: true })
  console.log(status)
}
