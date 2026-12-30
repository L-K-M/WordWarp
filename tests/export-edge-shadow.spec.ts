import { readFile } from 'node:fs/promises';

import { expect, test, type Download } from '@playwright/test';
import { decode } from 'fast-png';

import { createEffect } from '../src/effects/defaults';
import { createDefaultDocument, createStampElement } from '../src/model/defaults';
import type { TextElement } from '../src/model/types';
import { encodeShareFragment } from '../src/share/url';

async function downloadImage(download: Download) {
  const path = await download.path();
  if (!path) throw new Error('Playwright did not provide the downloaded PNG path');
  return decode(await readFile(path));
}

test('exports a long shadow reaching the canvas edge at the exact canvas size', async ({ page }, testInfo) => {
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

  // Before the fix, auto-fit bounds added the canvas diagonal on every side and 2x needed 2711 px
  // of tile overlap. Now the visible extent is the 1200 x 630 canvas itself, with no padding.
  for (const [scale, width, height] of [[1, 1200, 630], [2, 2400, 1260]] as const) {
    await page.getByLabel('Export resolution').selectOption(String(scale));
    const downloadPromise = page.waitForEvent('download', { timeout: 20_000 });
    await page.getByRole('button', { name: /Export PNG/ }).click();
    const image = await downloadImage(await downloadPromise);
    expect(image.width).toBe(width);
    expect(image.height).toBe(height);
    expect(image.channels).toBe(4);

    const alphaAt = (x: number, y: number) => Number(image.data[(y * width + x) * 4 + 3]);
    // The top-left corner is outside the word and its down-right shadow; the shadow really reaches
    // the last row and column instead of stopping at an invisible padding line.
    expect(alphaAt(0, 0)).toBe(0);
    let painted = 0;
    let lastRow = 0;
    let lastColumn = 0;
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        if (alphaAt(x, y) > 128) painted += 1;
        if (y === height - 1 && alphaAt(x, y) > 100) lastRow += 1;
        if (x === width - 1 && alphaAt(x, y) > 100) lastColumn += 1;
      }
    }
    expect(painted).toBeGreaterThan(width * height * 0.2);
    expect(lastRow).toBeGreaterThan(0);
    expect(lastColumn).toBeGreaterThan(0);
    await page.waitForTimeout(250);
  }
});

test('keeps a second layer that reaches past the canvas beside an edge shadow', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium');
  Object.assign(globalThis, { __APP_VERSION__: 'test' });
  const document = createDefaultDocument({
    documentId: 'edge-shadow-document',
    elementId: 'text',
    fillId: 'fill',
    now: '2026-01-02T03:04:05.000Z',
  });
  const text = document.elements[0] as TextElement;
  const shadow = createEffect('longShadow');
  shadow.length = 'toEdge';
  shadow.angle = 45;
  text.effects.push(shadow);
  // A diamond stamp at x 1350 reaches past the 1200 px canvas; its normal 48 px padding still
  // applies, so the export is 1493 x 630 rather than being cut to the unpadded 1200 x 630 canvas.
  document.elements.push(createStampElement('diamond', [1350, 315]));

  await page.goto(`./#${encodeShareFragment(document)}`);
  await page.getByRole('button', { name: 'WordWarp Your Gooey Type Lab' }).waitFor();
  await page.getByLabel('Export resolution').selectOption('1');
  const downloadPromise = page.waitForEvent('download', { timeout: 20_000 });
  await page.getByRole('button', { name: /Export PNG/ }).click();
  const image = await downloadImage(await downloadPromise);
  expect(image.width).toBe(1493);
  expect(image.height).toBe(630);

  // The diamond paints beyond the canvas's right edge (x > 1200).
  let outside = 0;
  for (let y = 225; y < 405; y += 1) {
    for (let x = 1265; x < 1435; x += 1) {
      if (Number(image.data[(y * image.width + x) * 4 + 3]) > 200) outside += 1;
    }
  }
  expect(outside).toBeGreaterThan(10_000);
});
