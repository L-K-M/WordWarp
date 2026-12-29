import { expect, test } from '@playwright/test';

test.describe('alignment guides', () => {
  test('snaps an element edge to the canvas and shows a guide while dragging', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium');
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('./');
    await expect(page.locator('.selection-outline')).toBeVisible();

    const corners = async () => page.locator('.selection-outline').getAttribute('points').then((points) => {
      if (!points) throw new Error('Selection outline is missing');
      return points.split(' ').map((pair) => pair.split(',').map(Number) as [number, number]);
    });
    const minX = (points: Array<[number, number]>) => Math.min(...points.map((point) => point[0]));

    const box = (await page.locator('.render-artboard canvas').boundingBox())!;
    const scaleX = 1200 / box.width;
    const startX = box.x + box.width / 2;
    const startY = box.y + box.height / 2;
    const left = minX(await corners());
    // Aim four document units past the canvas edge: inside the 8 CSS px snap range.
    const wantLeft = 4;
    const cssDelta = (wantLeft - left) / scaleX;

    await page.mouse.move(startX, startY);
    await page.mouse.down();
    await page.mouse.move(startX + cssDelta, startY, { steps: 8 });
    const vertical = page.locator('.snap-guide[y1="0"][y2="630"]');
    await expect(vertical).toHaveCount(1);
    await expect(vertical).toHaveAttribute('x2', '0');
    await page.mouse.up();
    await expect(page.locator('.snap-guide')).toHaveCount(0);
    expect(Math.abs(minX(await corners()))).toBeLessThan(0.05);

    // Holding Alt bypasses snapping, so the same near-edge drop stays where the pointer put it.
    await page.keyboard.down('Alt');
    await page.mouse.move(startX, startY);
    await page.mouse.down();
    await page.mouse.move(startX + 10, startY + 10, { steps: 4 });
    await page.mouse.up();
    await page.keyboard.up('Alt');
    expect(Math.abs(minX(await corners()))).toBeGreaterThan(5);
  });
});
