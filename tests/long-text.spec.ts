import { readFile } from 'node:fs/promises';

import { expect, test } from '@playwright/test';
import { decode } from 'fast-png';

test('keeps long text raster work near the visible canvas', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium');
  await page.addInitScript(() => {
    type Allocation = { width: number; height: number };
    const allocations: Allocation[] = [];
    (window as unknown as { __canvasAllocations: Allocation[] }).__canvasAllocations = allocations;
    const NativeOffscreenCanvas = window.OffscreenCanvas;
    if (NativeOffscreenCanvas) {
      class ObservedOffscreenCanvas extends NativeOffscreenCanvas {
        constructor(width: number, height: number) {
          super(width, height);
          allocations.push({ width, height });
        }
      }
      Object.defineProperty(window, 'OffscreenCanvas', {
        configurable: true,
        writable: true,
        value: ObservedOffscreenCanvas,
      });
    }
  });
  await page.goto('./');
  await expect(page.locator('canvas')).toBeVisible();
  await page.waitForTimeout(300);
  await page.evaluate(() => {
    (window as unknown as { __canvasAllocations: unknown[] }).__canvasAllocations.length = 0;
  });

  await page.getByLabel('Content').fill('Mia turns 7! '.repeat(100));
  await page.waitForTimeout(1000);

  const stats = await page.evaluate(() => {
    const allocations = (window as unknown as {
      __canvasAllocations: Array<{ width: number; height: number }>;
    }).__canvasAllocations;
    return {
      count: allocations.length,
      maxWidth: Math.max(0, ...allocations.map((canvas) => canvas.width)),
      maxPixels: Math.max(0, ...allocations.map((canvas) => canvas.width * canvas.height)),
    };
  });
  expect(stats.count).toBeGreaterThan(0);
  expect(stats.maxWidth).toBeLessThan(10_000);
  expect(stats.maxPixels).toBeLessThan(5_000_000);

  await page.getByRole('tab', { name: 'Canvas', exact: true }).click();
  await page.locator('.background-swatch', { hasText: 'Violet' }).click();
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: /Export PNG/ }).click();
  const download = await downloadPromise;
  const downloadPath = await download.path();
  if (!downloadPath) throw new Error('Playwright did not provide the downloaded PNG path');
  const image = decode(await readFile(downloadPath));
  expect(image.width).toBe(2400);
  expect(image.height).toBe(1260);

  let artworkPixels = 0;
  let rightEdgeArtworkPixels = 0;
  for (let index = 0; index < image.data.length; index += 4) {
    if (image.data[index] !== 0x5b || image.data[index + 1] !== 0x5b || image.data[index + 2] !== 0xd6) {
      artworkPixels += 1;
      if ((index / 4) % image.width >= image.width - 120) rightEdgeArtworkPixels += 1;
    }
  }
  expect(artworkPixels).toBeGreaterThan(10_000);
  expect(rightEdgeArtworkPixels).toBeGreaterThan(1_000);
});
