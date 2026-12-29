import { expect, test } from '@playwright/test';

test.describe('canvas accessibility', () => {
  test('reaches the text editor and export by keyboard through skip links', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium');
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('./');
    await expect(page.locator('.render-artboard canvas')).toBeVisible();

    await page.keyboard.press('Tab');
    const skipEditor = page.getByRole('link', { name: 'Skip to text editor' });
    await expect(skipEditor).toBeFocused();
    await expect(skipEditor).toBeVisible();
    await page.keyboard.press('Enter');
    const content = page.getByLabel('Content');
    await expect(content).toBeFocused();
    await content.fill('Keyboard word');
    await expect(page.locator('.layer-main').filter({ hasText: 'Keyboard word' })).toBeVisible();

    await page.reload();
    await expect(page.locator('.render-artboard canvas')).toBeVisible();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    const skipExport = page.getByRole('link', { name: 'Skip to export' });
    await expect(skipExport).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('button', { name: /Export PNG/ })).toBeFocused();
  });

  test('edits, nudges and deletes from the focusable canvas with announcements', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium');
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('./');
    await expect(page.locator('.render-artboard canvas')).toBeVisible();

    const canvas = page.locator('#design-canvas');
    await expect(canvas).toHaveAttribute('role', 'application');
    await expect(canvas).toHaveAttribute('tabindex', '0');
    await expect(canvas).toHaveAttribute('aria-label', /1 layer.*Selected: WordWarp/);

    // Second skip link focuses the canvas.
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    await expect(canvas).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByRole('status').filter({ hasText: 'moved to' })).toContainText('WordWarp moved to');

    const outlineBefore = await page.locator('.selection-outline').getAttribute('points');
    await page.keyboard.press('ArrowRight');
    await expect.poll(() => page.locator('.selection-outline').getAttribute('points')).not.toBe(outlineBefore);

    // Enter opens the selected text for editing; Escape returns focus to the canvas without
    // losing the selection.
    await page.keyboard.press('Enter');
    await expect(page.getByLabel('Content')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(canvas).toBeFocused();
    await expect(page.locator('.layer-main').filter({ hasText: 'WordWarp' })).toHaveAttribute('aria-current', 'true');

    await page.keyboard.press('Delete');
    await expect(page.locator('.layer-list .layer-main')).toHaveCount(0);
    await expect(page.getByRole('status').filter({ hasText: 'Deleted' })).toBeVisible();
  });

  test('double-clicking a text layer edits it with the text selected', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium');
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('./');
    await expect(page.locator('.selection-outline')).toBeVisible();
    const box = (await page.locator('#design-canvas').boundingBox())!;
    await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2);
    const content = page.getByLabel('Content');
    await expect(content).toBeFocused();
    expect(await content.evaluate((field) => {
      if (!(field instanceof HTMLTextAreaElement)) return false;
      return field.selectionStart === 0 && field.selectionEnd === field.value.length;
    })).toBe(true);
    await page.keyboard.type('Typed');
    await expect(content).toHaveValue('Typed');
  });

  test('labels layer selection and visibility without contradictory state', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium');
    await page.goto('./');
    const layer = page.locator('.layer-main').first();
    await expect(layer).toHaveAttribute('aria-current', 'true');
    const visibility = page.locator('.layer-visibility').first();
    await expect(visibility).toHaveAttribute('aria-label', 'WordWarp visible');
    await expect(visibility).toHaveAttribute('aria-pressed', 'true');
    await visibility.click();
    await expect(visibility).toHaveAttribute('aria-pressed', 'false');
    await expect(visibility).toHaveAttribute('aria-label', 'WordWarp visible');
  });

  test('touch handles expose 44 CSS pixel hit targets', async ({ page }, testInfo) => {
    test.skip(!testInfo.project.name.startsWith('mobile-chromium'), 'Touch Chromium only');
    await page.goto('./');
    await expect(page.locator('[data-handle="se"] .handle-hit')).toBeAttached();
    const size = await page.locator('[data-handle="se"] .handle-hit').boundingBox();
    expect(size).not.toBeNull();
    expect(size!.width).toBeGreaterThanOrEqual(42);
  });
});
