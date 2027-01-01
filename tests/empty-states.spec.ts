import { expect, test, type Page } from '@playwright/test';

async function deselect(page: Page) {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('Escape');
}

function contrast(first: string, second: string): number {
  const channels = (value: string) => {
    const match = value.match(/^rgba?\((\d+),\s*(\d+),\s*(\d+)/);
    if (!match) throw new Error(`Unparseable colour: ${value}`);
    return match.slice(1, 4).map(Number);
  };
  const luminance = (value: string) => {
    const [red, green, blue] = channels(value).map((channel) => {
      const normalized = channel / 255;
      return normalized <= 0.03928 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  };
  const a = luminance(first);
  const b = luminance(second);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

async function openExactPosition(page: Page) {
  const position = page.getByLabel('Position X', { exact: true });
  if (!(await position.isVisible())) {
    await page.getByText('Exact position & transform', { exact: true }).click();
  }
  return position;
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

    await page.locator('.preset-card', { hasText: 'Gold Bar' }).click();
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

    await page.locator('.preset-card', { hasText: 'Gold Bar' }).click();
    await expect(page.locator('.layer-main')).toHaveCount(1);
    await expect(page.getByLabel('Content')).toBeVisible();
    await expect(page.getByLabel('Content')).toHaveValue('New warp');
    await expect(page.locator('.empty-canvas')).toHaveCount(0);
    await expect(page.locator('.empty-canvas')).toHaveCount(0);
    await expect(page.locator('.effect-list li')).not.toHaveCount(0);
    await expect(page.locator('.layer-main').filter({ hasText: 'New warp' })).toBeVisible();
  });

  test('a locked selected layer refuses a style and keeps its lock', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('./');
    const lock = page.getByLabel('Lock layer');
    await lock.check();
    await expect(lock).toBeChecked();

    await page.locator('.preset-card', { hasText: 'Gold Bar' }).click();
    await expect(page.getByText('Unlock this layer before styling it')).toBeVisible();

    // One undo must remove the lock itself: the refused style added no history entry.
    await page.keyboard.press('Control+Z');
    await expect(lock).not.toBeChecked();
  });

  test('locked or hidden layers are never styled from the rack with no selection', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('./');
    await page.getByLabel('Lock layer').check();
    await deselect(page);
    await expect(page.locator('.no-selection')).toBeVisible();
    await page.locator('.preset-card', { hasText: 'Gold Bar' }).click();
    await expect(page.getByText('Select an unlocked layer to apply this style')).toBeVisible();
    await expect(page.locator('.no-selection')).toBeVisible();
    await expect(page.locator('.layer-main')).toHaveCount(1);
  });

  test('hidden layers are never styled from the rack with no selection', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('./');
    await page.getByRole('button', { name: 'WordWarp visible' }).click();
    await deselect(page);
    await page.locator('.preset-card', { hasText: 'Gold Bar' }).click();
    await expect(page.getByText('Select an unlocked layer to apply this style')).toBeVisible();
    await expect(page.getByRole('button', { name: 'WordWarp visible' })).toHaveAttribute('aria-pressed', 'false');
  });

  test('new text lands at the centre of a small canvas with a wrapped offset', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('./');
    await page.getByRole('tab', { name: 'Canvas', exact: true }).click();
    const canvasPanel = page.getByRole('tabpanel', { name: 'Canvas', exact: true });
    await canvasPanel.getByLabel('Width', { exact: true }).fill('400');
    await canvasPanel.getByLabel('Height', { exact: true }).fill('400');
    await page.getByRole('button', { name: 'Delete selected layer' }).click();
    await page.getByRole('tab', { name: 'Object', exact: true }).click();

    await page.locator('.empty-canvas').getByRole('button', { name: 'Add Text', exact: true }).click();
    await expect(page.getByLabel('Content')).toHaveValue('New warp');
    await expect(page.locator('.layer-main').filter({ hasText: 'New warp' })).toBeVisible();
    await expect(await openExactPosition(page)).toHaveValue('200');
    await expect(page.getByLabel('Position Y', { exact: true })).toHaveValue('200');

    const addLayer = page.getByRole('button', { name: 'Add text layer' });
    await addLayer.click();
    await expect(await openExactPosition(page)).toHaveValue('224');
    await expect(page.getByLabel('Position Y', { exact: true })).toHaveValue('224');

    for (let index = 0; index < 7; index += 1) await addLayer.click();
    await expect(page.locator('.layer-main')).toHaveCount(9);
    await expect(await openExactPosition(page)).toHaveValue('200');
    await expect(page.getByLabel('Position Y', { exact: true })).toHaveValue('200');
  });

  test('a style on an empty small canvas lands at its centre', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('./');
    await page.getByRole('tab', { name: 'Canvas', exact: true }).click();
    const canvasPanel = page.getByRole('tabpanel', { name: 'Canvas', exact: true });
    await canvasPanel.getByLabel('Width', { exact: true }).fill('400');
    await canvasPanel.getByLabel('Height', { exact: true }).fill('400');
    await page.getByRole('button', { name: 'Delete selected layer' }).click();
    await page.getByRole('tab', { name: 'Object', exact: true }).click();
    await page.locator('.preset-card', { hasText: 'Gold Bar' }).click();
    await expect(page.getByLabel('Content')).toHaveValue('New warp');
    await expect(await openExactPosition(page)).toHaveValue('200');
    await expect(page.getByLabel('Position Y', { exact: true })).toHaveValue('200');
  });

  test('the empty canvas message stays readable over dark backgrounds', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('./');
    await page.getByRole('tab', { name: 'Canvas', exact: true }).click();
    const canvasPanel = page.getByRole('tabpanel', { name: 'Canvas', exact: true });
    await page.getByRole('button', { name: 'Delete selected layer' }).click();
    await expect(page.locator('.empty-canvas')).toBeVisible();
    for (const swatch of ['Violet', 'Ink']) {
      await canvasPanel.getByRole('button', { name: swatch, exact: true }).click();
      const colours = await page.locator('.empty-canvas').evaluate((plate) => {
        const label = plate.querySelector('.empty-canvas-label');
        if (!label) throw new Error('Missing empty canvas label');
        return {
          text: getComputedStyle(label).color,
          background: getComputedStyle(plate).backgroundColor,
        };
      });
      expect(colours.background).not.toMatch(/rgba\(.*,\s*0(\.\d+)?\)$/);
      expect(contrast(colours.text, colours.background), `empty message on ${swatch}`).toBeGreaterThanOrEqual(4.5);
    }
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
