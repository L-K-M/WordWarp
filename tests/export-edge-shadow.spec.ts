import { readFile } from 'node:fs/promises';

import { expect, test } from '@playwright/test';
import { decode } from 'fast-png';

test('exports a long shadow reaching the canvas edge at the default resolution', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium');
  await page.goto('./');
  await page.getByRole('button', { name: 'WordWarp Your Gooey Type Lab' }).waitFor();

  await page.getByRole('tab', { name: 'Effects', exact: true }).click();
  await page.getByLabel('New effect').selectOption('longShadow');
  await page.locator('#inspector-effects .effect-adder button').click();
  const card = page.locator('.inspector-stack-card', { hasText: 'Long Shadow' }).last();
  if (!(await card.locator('.inspector-stack-body').isVisible())) {
    await card.locator('.inspector-stack-disclosure').click();
  }
  await page.getByRole('checkbox', { name: /Extend to canvas edge/ }).check();

  // The default resolution is 2x. Before the fix the auto-fit bounds added the canvas diagonal on
  // every side, needed 2711 px of tile overlap and refused this export.
  await page.getByLabel('Export resolution').selectOption('2');
  const downloadPromise = page.waitForEvent('download', { timeout: 20_000 });
  await page.getByRole('button', { name: /Export PNG/ }).click();
  const download = await downloadPromise;
  const path = await download.path();
  if (!path) throw new Error('Playwright did not provide the downloaded PNG path');
  const image = decode(await readFile(path));

  // 1200 x 630 canvas plus the default 48 px export padding, at 2x.
  expect(image.width).toBe(2592);
  expect(image.height).toBe(1452);
  expect(image.channels).toBe(4);
  // The padding keeps its transparent corner, and the 65% shadow still paints a broad band inside
  // the canvas rather than being clipped away with the oversized bounds.
  expect(image.data[3]).toBe(0);
  let painted = 0;
  for (let index = 3; index < image.data.length; index += 4) {
    if (Number(image.data[index]) > 128) painted += 1;
  }
  expect(painted).toBeGreaterThan(1_000_000);
});
