import { expect, test } from '@playwright/test';

test.describe('canvas hand', () => {
  test('renders the preview at displayed resolution and follows zoom', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium');
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('./');
    await expect(page.locator('.render-artboard canvas')).toBeVisible();

    const measure = () => page.locator('.render-artboard canvas').evaluate((node) => {
      if (!(node instanceof HTMLCanvasElement)) throw new Error('Expected a canvas');
      const rect = node.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      return { backingWidth: node.width, cssWidth: rect.width, dpr };
    });

    // The document is 1200 wide but the artboard is displayed much smaller at this viewport. The
    // preview should spend pixels on what is displayed, not on the full document resolution.
    const initial = await measure();
    expect(initial.backingWidth).toBeLessThan(600);
    expect(Math.abs(initial.backingWidth - initial.cssWidth * initial.dpr)).toBeLessThanOrEqual(3);

    await page.getByRole('button', { name: 'Zoom in' }).click();
    await page.getByRole('button', { name: 'Zoom in' }).click();
    await expect.poll(async () => (await measure()).backingWidth).toBeGreaterThan(initial.backingWidth * 1.15);
    // The artboard animates its CSS scale over 120 ms while the canvas redraws at the committed
    // zoom immediately, so wait for the displayed width to catch up before comparing the two.
    await expect.poll(async () => {
      const zoomed = await measure();
      return Math.abs(zoomed.backingWidth - zoomed.cssWidth * zoomed.dpr);
    }).toBeLessThanOrEqual(3);
  });
});
