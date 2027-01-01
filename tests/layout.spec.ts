import { expect, test } from '@playwright/test';

test.describe('workspace proportions', () => {
  test.skip(({ browserName, isMobile }) => browserName !== 'chromium' || isMobile, 'Desktop Chromium only');

  test('gives the canvas room beside the rack and never scrolls it sideways', async ({ page }) => {
    for (const [width, height] of [[1051, 800], [1100, 800], [1280, 800], [1440, 900], [1600, 900], [2560, 1440]] as const) {
      await page.setViewportSize({ width, height });
      await page.goto('./');
      await expect(page.getByRole('button', { name: 'WordWarp Your Gooey Type Lab' })).toBeVisible();

      const metrics = await page.evaluate(() => {
        const widthOf = (selector: string) => {
          const node = document.querySelector(selector);
          if (!node) throw new Error(`Missing ${selector}`);
          return node.getBoundingClientRect().width;
        };
        const viewport = document.querySelector('.canvas-viewport');
        if (!viewport) throw new Error('Missing canvas viewport');
        return {
          rack: widthOf('.preset-panel'),
          canvas: widthOf('.canvas-panel'),
          artboard: widthOf('.render-artboard'),
          viewportOverflow: viewport.scrollWidth - viewport.clientWidth,
        };
      });

      expect(metrics.viewportOverflow, `the canvas viewport scrolls sideways at ${width}px`).toBeLessThanOrEqual(1);
      if (width === 1280) expect(metrics.canvas).toBeGreaterThanOrEqual(520);
      if (width === 1440) {
        // The rack used to be 636px beside a 452px canvas with a 340px artboard.
        expect(metrics.canvas).toBeGreaterThan(metrics.rack);
        expect(metrics.artboard).toBeGreaterThanOrEqual(440);
      }
      if (width === 2560) expect(metrics.artboard).toBeGreaterThanOrEqual(1100);
    }
  });

  test('Fit fits very tall and very wide documents inside the canvas viewport', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    for (const [width, height] of [[200, 3000], [3000, 200]] as const) {
      await page.goto('./');
      await page.getByRole('tab', { name: 'Canvas', exact: true }).click();
      const canvasPanel = page.getByRole('tabpanel', { name: 'Canvas', exact: true });
      await canvasPanel.getByLabel('Width', { exact: true }).fill(String(width));
      await canvasPanel.getByLabel('Height', { exact: true }).fill(String(height));
      await page.getByRole('button', { name: 'Fit', exact: true }).click();

      const fitsInViewport = () => page.evaluate(() => {
        const viewport = document.querySelector('.canvas-viewport');
        const wrap = document.querySelector('.artboard-wrap');
        if (!viewport || !wrap) throw new Error('Canvas viewport is unavailable');
        const styles = getComputedStyle(viewport);
        const availableWidth = viewport.clientWidth
          - Number.parseFloat(styles.paddingLeft) - Number.parseFloat(styles.paddingRight);
        const availableHeight = viewport.clientHeight
          - Number.parseFloat(styles.paddingTop) - Number.parseFloat(styles.paddingBottom);
        const rect = wrap.getBoundingClientRect();
        return {
          fits: rect.width <= availableWidth + 1 && rect.height <= availableHeight + 1,
          rectHeight: Math.round(rect.height),
          availableHeight: Math.round(availableHeight),
          zoom: document.querySelector('.zoom-strip output')?.textContent?.trim(),
        };
      });
      await expect.poll(async () => (await fitsInViewport()).fits,
        `full ${width}x${height} canvas is not visible after Fit`).toBe(true);
      const measured = await fitsInViewport();
      expect(Number.parseFloat(measured.zoom ?? '0')).toBeGreaterThanOrEqual(10);
      expect(measured.rectHeight).toBeLessThanOrEqual(measured.availableHeight + 1);
    }
  });

  test('uses the tablet canvas width for a larger artboard', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 768 });
    await page.goto('./');
    const widths = await page.evaluate(() => {
      const viewport = document.querySelector('.canvas-viewport')!;
      const artboard = document.querySelector('.render-artboard')!.getBoundingClientRect();
      return { overflow: viewport.scrollWidth - viewport.clientWidth, artboard: artboard.width };
    });
    expect(widths.overflow).toBeLessThanOrEqual(1);
    expect(widths.artboard).toBeGreaterThanOrEqual(520);
  });
});
