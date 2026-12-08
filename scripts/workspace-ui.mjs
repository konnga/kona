import { expect } from '@playwright/test'

export async function openNativeSessions(page, projectId) {
  const id = projectId ?? await page.evaluate(() => localStorage.getItem('kona.lastProject'))
  const project = page.locator(`.project-sessions[data-project-id="${id}"]:visible`)
  if (!await project.isVisible()) await page.getByRole('button', { name: '打开会话导航', exact: true }).click()
  await project.locator('.project-native-sessions').click()
}

export async function openWorkspace(page, label) {
  const compact = await page.evaluate(() => matchMedia('(max-width: 767px)').matches)
  await expect(page.locator('.workspace')).toHaveAttribute('data-workspace-layout', compact ? 'compact' : 'columns')
  if (!await page.locator('.session-workspace').isVisible()) await page.getByRole('button', { name: '工作区', exact: true }).click()
  const tab = page.getByRole('tablist', { name: '工作区视图', exact: true }).getByRole('tab', { name: label, exact: true })
  if (await tab.count()) await tab.first().click()
  else { await page.getByRole('button', { name: '工作区视图菜单', exact: true }).click(); await page.getByRole('menuitem', { name: label, exact: true }).click() }
  return page.getByRole('tabpanel', { name: label, exact: true })
}
