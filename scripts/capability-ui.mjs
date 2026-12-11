import { expect } from '@playwright/test'

export async function selectCapabilitySession(page, session) {
  const title = '能力配置验收会话'
  await page.evaluate(({ id, title }) => window.desktop.rename(id, title), { id: session.id, title })
  await page.locator('.session-tree').getByRole('button', { name: title, exact: true }).click()
}
export async function capabilityTab(page, name) {
  await page.locator('.agent-status-bar').getByRole('button', { name, exact: true }).click()
  const panel = page.getByRole('tabpanel', { name, exact: true })
  await expect(panel.getByRole('navigation', { name: '管理视图' }).getByRole('button', { name: name === 'Skills' ? 'Skills' : 'MCP Servers', exact: true })).toBeVisible()
  return panel
}
export async function manageInstallation(page, panel, name, action) {
  const back = panel.getByRole('button', { name: '返回清单', exact: true })
  if (!(await back.isVisible()))
    await panel.getByRole('button', { name: '查看 ' + name, exact: true }).click()
  await panel
    .getByRole('button', { name: /安装操作$/ })
    .first()
    .click()
  await page.getByRole('menuitem', { name: action, exact: true }).click()
}
export async function managerMenu(page, panel, name) {
  await panel.getByRole('button', { name: '管理菜单', exact: true }).click()
  await page.getByRole('menuitem', { name, exact: true }).click()
}
