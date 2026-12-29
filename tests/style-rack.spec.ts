import { expect, test } from '@playwright/test';

test('style cards sample the document word and return to Ww when it is empty', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('./');

  const preview = page.locator('.preset-card').first().locator('.preset-preview img');
  await expect(preview).toBeVisible({ timeout: 15_000 });
  const initial = await preview.getAttribute('src');
  expect(initial).toBeTruthy();

  await page.getByLabel('Content').fill('Invitation');
  await expect.poll(() => preview.getAttribute('src'), { timeout: 15_000 }).not.toBe(initial);
  const withInvitation = await preview.getAttribute('src');

  await page.getByLabel('Content').fill('   ');
  await expect.poll(() => preview.getAttribute('src'), { timeout: 15_000 }).not.toBe(withInvitation);
});
