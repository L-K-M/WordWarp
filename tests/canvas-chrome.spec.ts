import { expect, test } from '@playwright/test';

test.describe('canvas chrome', () => {
  test.skip(({ browserName, isMobile }) => browserName !== 'chromium' || isMobile, 'Desktop Chromium only');

  test('keeps the size label clear of Add Stamp at every desktop width', async ({ page }) => {
    for (const [width, height] of [[768, 1024], [1024, 768], [1280, 800], [1440, 900]] as const) {
      await page.setViewportSize({ width, height });
      await page.goto('./');
      await expect(page.getByRole('button', { name: 'Add Stamp', exact: true })).toBeVisible();

      const layout = await page.evaluate(() => {
        const rect = (selector: string) => {
          const node = document.querySelector(selector);
          if (!node) throw new Error(`Missing ${selector}`);
          return node.getBoundingClientRect();
        };
        const toolbar = rect('.canvas-toolbar');
        // Measure the Stamp button itself: the tool group can report a narrower box while its
        // unshrunken buttons overflow it, which is exactly how the label used to collide.
        const stamp = rect('.tool-group button:last-child');
        const status = rect('.canvas-status');
        return {
          toolsRight: stamp.right,
          statusLeft: status.left,
          statusRight: status.right,
          toolbarRight: toolbar.right,
          statusText: document.querySelector('.canvas-status')!.textContent ?? '',
        };
      });

      expect(layout.statusLeft, `size label overlaps Add Stamp at ${width}px`)
        .toBeGreaterThanOrEqual(layout.toolsRight + 4);
      expect(layout.statusRight, `size label escapes the toolbar at ${width}px`)
        .toBeLessThanOrEqual(layout.toolbarRight);
      expect(layout.statusText).toContain('1200 × 630 · Transparent');
    }
  });

  test('removes the hardcoded rulers and labels the zoom reset 1:1', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('./');
    await expect(page.locator('.canvas-rulers')).toHaveCount(0);

    const zoom = page.locator('.zoom-strip output');
    await expect(zoom).toHaveText('100%');
    const actual = page.getByRole('button', { name: '1:1', exact: true });
    await expect(actual).toBeVisible();
    await page.getByRole('button', { name: 'Zoom in' }).click();
    await expect(zoom).toHaveText('110%');
    await actual.click();
    await expect(zoom).toHaveText('100%');
  });

  test('fits the background heading inside its card', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('./');
    await page.getByRole('tab', { name: 'Canvas', exact: true }).click();
    const heading = page.locator('.background-section h2');
    await expect(heading).toContainText('Transparent');
    const fits = await heading.evaluate((node) => node.scrollWidth <= node.clientWidth + 1);
    expect(fits).toBe(true);
  });
});
