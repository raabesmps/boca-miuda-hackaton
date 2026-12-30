import { expect, test } from '@playwright/test'

// D191: in the normal build there is nothing to open, nothing to guess and nothing downloaded.
test('the normal build has no inspector in the page, the scripts or the network', async ({ page }) => {
  const requested: string[] = []
  page.on('request', (r) => requested.push(r.url()))
  await page.goto('/')
  await expect(page.locator('main')).toBeVisible()
  await expect(page.getByTestId('engine-inspector')).toHaveCount(0)
  await page.goto('/?inspector=1&debug=1')
  await expect(page.locator('main')).toBeVisible()
  await page.keyboard.press('Control+Shift+I')
  await page.keyboard.type('inspector')
  await expect(page.getByTestId('engine-inspector')).toHaveCount(0)
  await expect(page.getByText('Engine Inspector')).toHaveCount(0)
  const scripts = [...new Set(requested.filter((u) => /\.js(\?|$)/.test(u)))]
  expect(scripts.length).toBeGreaterThan(0)
  expect(scripts.filter((u) => /inspector|hook/i.test(u))).toEqual([])
  for (const u of scripts) {
    const body = await (await page.request.get(u)).text()
    expect(body).not.toContain('Engine Inspector')
    expect(body).not.toContain('engine-snapshot')
  }
})
