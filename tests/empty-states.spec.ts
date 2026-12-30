import { expect, test, type Page } from '@playwright/test';

async function deselect(page: Page) {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('Escape');
}

test.describe('productive empty states', () => {
  test.skip(({ browserName, isMobile }) => browserName !== 'chromium' || isMobile, 'Desktop Chromium only');

  test('a preset with nothing selected styles the top layer and selects it', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('./');
    await expect(page.getByRole('button', { name: 'WordWarp Your Gooey Type Lab' })).toBeVisible();

    await deselect(page);
    await expect(page.locator('.no-selection')).toBeVisible();
    await expect(page.getByLabel('Content')).toHaveCount(0);

    await page.getByRole('button', { name: 'Gold Bar' }).click();
    await expect(page.getByLabel('Content')).toBeVisible();
    await expect(page.locator('.layer-item.selected')).toHaveCount(1);
    await expect(page.locator('.no-selection')).toHaveCount(0);
    await expect(page.locator('.layer-main')).toHaveCount(1);
  });

  test('a preset on an empty document creates a styled text layer', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('./');
    await page.getByRole('button', { name: 'Delete selected layer' }).click();
    await expect(page.locator('.empty-canvas')).toBeVisible();
    await expect(page.locator('.layer-main')).toHaveCount(0);

    await page.getByRole('button', { name: 'Gold Bar' }).click();
    await expect(page.locator('.layer-main')).toHaveCount(1);
    await expect(page.getByLabel('Content')).toBeVisible();
    await expect(page.getByLabel('Content')).toHaveValue('WordWarp');
    await expect(page.locator('.empty-canvas')).toHaveCount(0);
    await expect(page.locator('.effect-list li')).not.toHaveCount(0);
  });

  test('empty canvas and no-selection panel both offer actions', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('./');
    await page.getByRole('button', { name: 'Delete selected layer' }).click();
    const empty = page.locator('.empty-canvas');
    await expect(empty).toBeVisible();
    await expect(empty).toContainText('Nothing on the canvas yet');
    await empty.getByRole('button', { name: 'Add Text', exact: true }).click();
    await expect(page.locator('.layer-main')).toHaveCount(1);
    await expect(page.getByLabel('Content')).toBeVisible();

    await deselect(page);
    const none = page.locator('.no-selection');
    await expect(none).toBeVisible();
    await expect(none).toContainText('Nothing selected');
    await none.getByRole('button', { name: 'Add Text', exact: true }).click();
    await expect(page.locator('.layer-main')).toHaveCount(2);

    await deselect(page);
    await none.getByRole('button', { name: 'Browse styles', exact: true }).click();
    await expect(page.locator('#preset-search')).toBeFocused();
  });

  test('empty preset results say so and can be cleared', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('./');
    await page.locator('#preset-search').fill('zzzz');
    const empty = page.locator('.preset-empty');
    await expect(empty).toContainText('No styles match these filters.');
    await expect(page.locator('.preset-card')).toHaveCount(0);
    await empty.getByRole('button', { name: 'Clear filters', exact: true }).click();
    await expect(page.locator('#preset-search')).toHaveValue('');
    await expect(page.locator('.preset-empty')).toHaveCount(0);
    expect(await page.locator('.preset-card').count()).toBeGreaterThan(12);
  });
});
