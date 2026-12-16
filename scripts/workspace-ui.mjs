import { expect } from '@playwright/test'

export async function openNativeSessions(page, projectId) {
  const id = projectId ?? await page.evaluate(() => localStorage.getItem('kona.lastProject'))
  const project = page.locator(`.project-sessions[data-project-id="${id}"]:visible`)
  if (!await project.isVisible()) await page.getByRole('button', { name: '打开会话导航', exact: true }).click()
  await project.locator('.project-native-sessions').click()
}

export function fileWorkspace(page) {
  return page.locator('.workspace-dock-pane[data-kind="files"]:visible')
}

export async function changeScope(panel, label) {
  const trigger = panel.getByRole('combobox', { name: '变更范围', exact: true })
  await expect(trigger).toBeVisible()
  if ((await trigger.innerText()).trim() === label) return
  await trigger.click()
  await panel.page().getByRole('option', { name: label, exact: true }).click()
  await expect(trigger).toHaveText(label)
}

export function changedFile(panel, path) {
  return panel.getByRole('tree', { name: '已更改的文件', exact: true }).getByRole('treeitem', { name: path, exact: true })
}

export async function openGitCommit(panel) {
  await panel.getByRole('button', { name: 'Git 操作', exact: true }).click()
  const page = panel.page()
  await page.getByRole('button', { name: '提交…', exact: true }).click()
  return page.getByRole('dialog', { name: '提交', exact: true })
}

export async function openWorkspace(page, label) {
  const compact = await page.evaluate(() => matchMedia('(max-width: 767px)').matches)
  await expect(page.locator('.workspace')).toHaveAttribute('data-workspace-layout', compact ? 'compact' : 'columns')
  if (!await page.locator('.session-workspace').isVisible()) await page.getByRole('button', { name: '工作区', exact: true }).click()
  if (label === '文件' && await fileWorkspace(page).isVisible()) return fileWorkspace(page)
  const tabLabel = ['改动', '提交', '冲突', '历史'].includes(label) ? '变更' : label
  const tab = page.getByRole('tablist', { name: '工作区视图', exact: true }).getByRole('tab', { name: tabLabel, exact: true })
  if (await tab.count()) await tab.first().click()
  else { await page.getByRole('button', { name: '工作区视图菜单', exact: true }).click(); await page.getByRole('menuitem', { name: tabLabel, exact: true }).click() }
  const panel = label === '文件' ? fileWorkspace(page) : page.getByRole('tabpanel', { name: tabLabel, exact: true })
  if (label === '改动' || label === '提交') await changeScope(panel, label === '提交' ? '未暂存' : '会话变更')
  if (label === '冲突') await changeScope(panel, '冲突')
  if (label === '历史') await changeScope(panel, '提交历史')
  return panel
}
