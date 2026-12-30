import { expect, test, type Locator } from '@playwright/test';

/** Count pixels of a rendered card preview in the browser so the check measures the real output. */
async function previewStats(cardImage: Locator) {
  return cardImage.evaluate(async (node) => {
    const image = new Image();
    image.src = (node as HTMLImageElement).src;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Expected a 2D canvas');
    context.drawImage(image, 0, 0);
    const data = context.getImageData(0, 0, canvas.width, canvas.height).data;
    let maxAlpha = 0;
    let opaque = 0;
    let brightCyan = 0;
    for (let index = 0; index < data.length; index += 4) {
      const alpha = data[index + 3];
      maxAlpha = Math.max(maxAlpha, alpha);
      if (alpha >= 180) opaque += 1;
      if (alpha > 100 && data[index + 1] > 160 && data[index + 2] > 160 && data[index] < 140) {
        brightCyan += 1;
      }
    }
    return { maxAlpha, opaque, brightCyan };
  });
}

test('Neon Grid and Laser Beam keep their face and outline on transparency', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('./');
  await page.waitForSelector('.preset-card');

  for (const name of ['Neon Grid', 'Laser Beam']) {
    await page.locator('#preset-search').fill(name);
    const image = page.locator('.preset-card').first().locator('.preset-preview img');
    await image.scrollIntoViewIfNeeded();
    await expect(image).toBeVisible({ timeout: 20_000 });
    const stats = await previewStats(image);
    expect(stats.maxAlpha, name).toBeGreaterThanOrEqual(200);
    expect(stats.opaque, name).toBeGreaterThan(1000);
    if (name === 'Neon Grid') expect(stats.brightCyan, name).toBeGreaterThan(100);
  }
});
