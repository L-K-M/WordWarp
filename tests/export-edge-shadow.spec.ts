import { readFile } from 'node:fs/promises';

import { expect, test, type Download, type Page } from '@playwright/test';
import { decode } from 'fast-png';

import { createEffect } from '../src/effects/defaults';
import { createDefaultDocument, createDefaultTextElement, createStampElement } from '../src/model/defaults';
import type { Point, WordWarpDocument } from '../src/model/types';
import { encodeShareFragment } from '../src/share/url';

Object.assign(globalThis, { __APP_VERSION__: 'test' });

async function downloadImage(download: Download) {
  const path = await download.path();
  if (!path) throw new Error('Playwright did not provide the downloaded PNG path');
  return decode(await readFile(path));
}

function shadowStarDocument(position: Point, glowSize?: number): WordWarpDocument {
  const document = createDefaultDocument({
    documentId: 'edge-shadow-document',
    elementId: 'text',
    fillId: 'fill',
    now: '2026-01-02T03:04:05.000Z',
  });
  const star = createStampElement('star', position);
  if (glowSize) {
    const glow = createEffect('outerGlow');
    glow.size = glowSize;
    star.effects.push(glow);
  }
  const shadow = createEffect('longShadow');
  shadow.length = 'toEdge';
  shadow.angle = 45;
  star.effects.push(shadow);
  document.elements = [star];
  return document;
}

function alphaAt(image: { data: ArrayLike<number>; width: number }, x: number, y: number): number {
  return Number(image.data[(y * image.width + x) * 4 + 3]);
}

function expectShadowAtBottom(image: ReturnType<typeof decode>) {
  expect(image.channels).toBe(4);
  let painted = 0;
  for (let x = 0; x < image.width; x += 1) {
    if (alphaAt(image, x, image.height - 1) > 100) painted += 1;
  }
  expect(painted).toBeGreaterThan(0);
}

async function exportShared(page: Page, document: WordWarpDocument, scale: number) {
  await page.goto('about:blank');
  await page.goto(`./#${encodeShareFragment(document)}`);
  await page.getByRole('button', { name: 'WordWarp Your Gooey Type Lab' }).waitFor();
  await page.getByLabel('Export resolution').selectOption(String(scale));
  const downloadPromise = page.waitForEvent('download', { timeout: 20_000 });
  await page.getByRole('button', { name: /Export PNG/ }).click();
  return downloadImage(await downloadPromise);
}

test('crops text to the artwork only when its edge shadow is disabled', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium');

  const document = createDefaultDocument();
  const text = createDefaultTextElement();
  text.text = 'EDGE';
  text.layout.size = 120;
  const fill = createEffect('fill');
  fill.paint = { kind: 'solid', color: [1, 0.3, 0.2, 1] };
  const shadow = createEffect('longShadow');
  shadow.length = 'toEdge';
  shadow.angle = 45;
  shadow.paint = { kind: 'solid', color: [0, 0, 0.2, 1] };
  text.effects = [fill, shadow];
  document.elements = [text];

  const enabled = await exportShared(page, document, 1);
  expect(enabled.width).toBe(1200);
  expect(enabled.height).toBe(630);
  expectShadowAtBottom(enabled);

  shadow.enabled = false;
  const disabled = await exportShared(page, document, 1);
  expect(disabled.width).toBeLessThan(1200);
  expect(disabled.height).toBeLessThan(630);
});

test('exports an edge-reaching shadow at the exact canvas size on a font-independent stamp', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium');
  for (const [scale, width, height] of [[1, 1200, 630], [2, 2400, 1260]] as const) {
    const image = await exportShared(page, shadowStarDocument([600, 315]), scale);
    expect(image.width).toBe(width);
    expect(image.height).toBe(height);
    expectShadowAtBottom(image);
    expect(alphaAt(image, 0, 0)).toBe(0);
    let painted = 0;
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const alpha = alphaAt(image, x, y);
        if (alpha > 128) painted += 1;
      }
    }
    expect(painted).toBeGreaterThan(width * height * 0.1);
  }
});

test('keeps the ink and glow of an edge-shadow stamp that sticks out past the canvas', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium');
  // Star at x 1180 spans 1090..1270, with a 60 px outer glow reaching 1330. The export keeps it
  // whole at 1330 x 630 instead of cutting at the 1200 px canvas edge.
  const image = await exportShared(page, shadowStarDocument([1180, 315], 60), 1);
  expect(image.width).toBe(1330);
  expect(image.height).toBe(630);
  let paintedOutsideCanvas = 0;
  for (let y = 180; y < 450; y += 1) {
    for (let x = 1210; x < 1320; x += 1) {
      if (alphaAt(image, x, y) > 20) paintedOutsideCanvas += 1;
    }
  }
  expect(paintedOutsideCanvas).toBeGreaterThan(2_000);
});

test('keeps a second layer that reaches past the canvas beside an edge shadow', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium');
  const document = shadowStarDocument([600, 315]);
  // A diamond stamp at x 1300 reaches past the 1200 px canvas; its normal 48 px padding still
  // applies, so the export is 1443 x 630 rather than being cut to the unpadded canvas.
  document.elements.push(createStampElement('diamond', [1300, 315]));
  const image = await exportShared(page, document, 1);
  expect(image.width).toBe(1443);
  expect(image.height).toBe(630);

  let outside = 0;
  for (let y = 225; y < 405; y += 1) {
    for (let x = 1265; x < 1435; x += 1) {
      if (Number(image.data[(y * image.width + x) * 4 + 3]) > 200) outside += 1;
    }
  }
  expect(outside).toBeGreaterThan(10_000);
});
