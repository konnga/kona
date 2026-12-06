export async function openWorkspace(page, label) {
  const toggle = page.getByRole('button', { name: '工作区', exact: true })
  if (await toggle.getAttribute('aria-pressed') !== 'true') await toggle.click()
  await page.getByRole('tab', { name: label, exact: true }).click()
  return page.getByRole('tabpanel', { name: label, exact: true })
}
