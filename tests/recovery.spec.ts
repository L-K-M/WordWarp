import { expect, test } from '@playwright/test';

test.describe('recovery screen', () => {
  test.skip(({ browserName, isMobile }) => browserName !== 'chromium' || isMobile, 'Desktop Chromium only');

  test('starting a new document replaces the unreadable record for the next reload', async ({ page }) => {
    await page.goto('./');
    await page.evaluate(() => localStorage.setItem('wordwarp:document', 'not a document'));
    await page.reload();
    await expect(page.getByText('Could not restore your saved document')).toBeVisible();

    await page.getByRole('button', { name: 'Start a new document' }).click();
    await expect(page.getByRole('button', { name: 'WordWarp Your Gooey Type Lab' })).toBeVisible();
    await expect(page.getByLabel('Content')).toHaveValue('WordWarp');

    // No edit, no visibility change: the fresh document must already be the active record.
    await page.reload();
    await expect(page.getByText('Could not restore your saved document')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'WordWarp Your Gooey Type Lab' })).toBeVisible();
    await expect(page.getByLabel('Content')).toHaveValue('WordWarp');
  });
});

test('opening a link preserves the only local project at startup and on hash changes', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium');
  Object.assign(globalThis, { __APP_VERSION__: 'test' });
  const { createDefaultDocument } = await import('../src/model/defaults');
  const { encodeShareFragment } = await import('../src/share/url');
  const saved = createDefaultDocument();
  const shared = createDefaultDocument();
  if (shared.elements[0].type !== 'text') throw new Error('Expected text');
  shared.elements[0].text = 'Shared';
  const fragment = encodeShareFragment(shared);
  await page.addInitScript((local) => {
    Object.defineProperty(indexedDB, 'open', { value() { throw new DOMException('Blocked', 'InvalidStateError'); } });
    localStorage.setItem('wordwarp:document', JSON.stringify(local));
  }, saved);
  await page.goto(`./#${fragment}`);
  await expect(page.getByLabel('Content')).toHaveValue('WordWarp');
  await expect(page.locator('.toast').last()).toContainText('only one project');
  await page.evaluate((hash) => { location.hash = hash; }, fragment);
  await expect(page.locator('.toast')).toHaveCount(2);
  await expect(page.getByLabel('Content')).toHaveValue('WordWarp');
  expect(await page.evaluate(() => localStorage.getItem('wordwarp:document'))).toBe(JSON.stringify(saved));
});
