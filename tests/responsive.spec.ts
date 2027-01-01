import { expect, test, type Page } from '@playwright/test';

/** Whether every visible button, select and link in the header sits fully inside the window. */
async function headerControlsInsideViewport(page: Page) {
  return page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('.topbar button, .topbar select, .topbar a')]
      .filter((element) => {
        const styles = getComputedStyle(element);
        return styles.display !== 'none' && styles.visibility !== 'hidden' && element.getBoundingClientRect().width > 0;
      })
      .map((element) => {
        const bounds = element.getBoundingClientRect();
        return {
          label: element.getAttribute('aria-label') || element.textContent?.trim() || element.tagName,
          left: bounds.left,
          right: bounds.right,
          width: window.innerWidth,
        };
      })
      .filter((item) => item.left < -1 || item.right > item.width + 1),
  );
}

test.describe('responsive header and touch actions', () => {
  test.skip(({ browserName, isMobile }) => browserName !== 'chromium' || isMobile, 'Desktop Chromium only');

  test('keeps every header action on screen from phone to tablet', async ({ page }) => {
    for (const [width, height] of [[320, 568], [390, 844], [768, 1024], [1024, 768]] as const) {
      await page.setViewportSize({ width, height });
      await page.goto('./');
      await expect(page.getByRole('button', { name: 'WordWarp Your Gooey Type Lab' })).toBeVisible();

      const outside = await headerControlsInsideViewport(page);
      expect(outside, `header controls outside the window at ${width}x${height}`).toEqual([]);
      expect(await page.evaluate(() =>
        document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);

      const exportButton = page.getByRole('button', { name: /Export PNG/ });
      await expect(exportButton).toBeVisible();
      const exportBox = (await exportButton.boundingBox())!;
      expect(exportBox.x).toBeGreaterThanOrEqual(0);
      expect(exportBox.x + exportBox.width).toBeLessThanOrEqual(width + 0.5);

      // Pressing it must be possible without horizontal scrolling: a click is dispatched at the
      // element's own screen position, which Playwright refuses outside the viewport.
      const downloadPromise = page.waitForEvent('download');
      await exportButton.click();
      const download = await downloadPromise;
      expect(download.suggestedFilename()).toMatch(/\.png$/);
    }
  });

  test('keeps format, resolution and Export grouped together at narrow desktop and tablet widths', async ({ page }) => {
    for (const [width, height] of [[768, 1024], [1024, 768], [1050, 800]] as const) {
      await page.setViewportSize({ width, height });
      await page.goto('./');
      await expect(page.getByRole('button', { name: /Export PNG/ })).toBeVisible();
      const boxes = await page.evaluate(() => {
        const box = (selector: string) => {
          const node = document.querySelector(selector);
          if (!node) throw new Error(`Missing ${selector}`);
          const bounds = node.getBoundingClientRect();
          return { left: bounds.left, right: bounds.right };
        };
        return {
          format: box('.export-format:not(.export-scale)'),
          scale: box('.export-scale'),
          exportButton: box('.export-button'),
        };
      });
      expect(boxes.scale.left - boxes.format.right, `format to resolution gap at ${width}`).toBeLessThanOrEqual(12);
      expect(boxes.scale.left, `format overlaps resolution at ${width}`).toBeGreaterThanOrEqual(boxes.format.right);
      expect(boxes.exportButton.left - boxes.scale.right, `resolution to Export gap at ${width}`).toBeLessThanOrEqual(12);
      expect(boxes.exportButton.left, `resolution overlaps Export at ${width}`).toBeGreaterThanOrEqual(boxes.scale.right);
    }
  });

  test('groups the document actions in the header for narrow rows', async ({ page }) => {
    for (const width of [360, 390, 768]) {
      await page.setViewportSize({ width, height: 760 });
      await page.goto('./');
      const share = page.locator('.document-actions .share-button');
      await expect(share).toBeVisible();
      const box = (await share.boundingBox())!;
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(width + 0.5);

      const smallTargets = await page.evaluate(() =>
        [...document.querySelectorAll<HTMLElement>('.topbar button, .topbar select, .topbar a')]
          .filter((element) => {
            const styles = getComputedStyle(element);
            return styles.display !== 'none' && styles.visibility !== 'hidden' && element.getBoundingClientRect().width > 0;
          })
          .map((element) => {
            const bounds = element.getBoundingClientRect();
            return {
              label: element.getAttribute('aria-label') || element.textContent?.trim() || element.tagName,
              width: bounds.width,
              height: bounds.height,
            };
          })
          .filter((item) => item.width < 43.5 || item.height < 43.5));
      expect(smallTargets, `header targets under 44px at ${width}px`).toEqual([]);
    }
  });

  test('keeps undo, redo and delete reachable on a phone', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('./');
    await expect(page.getByRole('button', { name: 'WordWarp Your Gooey Type Lab' })).toBeVisible();

    const addLayer = page.getByRole('button', { name: 'Add text layer' });
    const undo = page.getByRole('button', { name: 'Undo', exact: true });
    const redo = page.getByRole('button', { name: 'Redo', exact: true });
    const remove = page.getByRole('button', { name: 'Delete selected layer' });
    await expect(undo).toBeVisible();
    await expect(redo).toBeVisible();
    await expect(remove).toBeVisible();
    await expect(undo).toBeDisabled();
    await expect(remove).toBeEnabled();

    await addLayer.click();
    await expect(page.locator('.layer-main')).toHaveCount(2);
    await expect(undo).toBeEnabled();
    await undo.click();
    await expect(page.locator('.layer-main')).toHaveCount(1);
    await expect(redo).toBeEnabled();
    await redo.click();
    await expect(page.locator('.layer-main')).toHaveCount(2);

    await remove.click();
    await expect(page.locator('.layer-main')).toHaveCount(1);
  });

  test('gives the canvas room in phone landscape', async ({ page }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    await page.goto('./');
    await expect(page.getByRole('button', { name: 'WordWarp Your Gooey Type Lab' })).toBeVisible();

    expect(await headerControlsInsideViewport(page)).toEqual([]);
    const viewport = (await page.locator('.canvas-viewport').boundingBox())!;
    expect(viewport.height).toBeGreaterThanOrEqual(140);
    const artboard = (await page.locator('.render-artboard').boundingBox())!;
    expect(artboard.width).toBeGreaterThanOrEqual(200);
    expect(artboard.y + artboard.height).toBeLessThanOrEqual(390);
  });
});
