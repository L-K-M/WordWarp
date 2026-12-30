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
