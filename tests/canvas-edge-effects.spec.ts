import { readFile } from 'node:fs/promises';

import { expect, test, type Page } from '@playwright/test';
import { decode } from 'fast-png';

import { createEffect } from '../src/effects/defaults';
import { createDefaultDocument, createStampElement } from '../src/model/defaults';
import { encodeShareFragment } from '../src/share/url';
import type { WordWarpDocument } from '../src/model/types';

const testGlobals = globalThis as unknown as { __APP_VERSION__?: string };
testGlobals.__APP_VERSION__ ??= '0.0.0-test';

test('effects from just outside the canvas bleed onto it', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium');

  const document = createDefaultDocument({ now: '2020-01-01T00:00:00.000Z', documentId: 'edge-effects' });
  document.canvas = {
    width: 200,
    height: 100,
    background: { kind: 'solid', color: [1, 1, 1, 1] },
    autoFit: false,
    exportPadding: 0,
  };
  // A bar ending 5px left of the canvas with a 10px outside stroke: 5px of stroke belongs on the
  // canvas even though the bar itself never crosses its border.
  const bar = createStampElement('rectangle', [-25, 50]);
  bar.width = 40;
  bar.height = 60;
  const fill = createEffect('fill');
  fill.paint = { kind: 'solid', color: [0.8, 0.8, 0.8, 1] };
  const stroke = createEffect('stroke');
  stroke.width = 10;
  stroke.position = 'outside';
  stroke.paint = { kind: 'solid', color: [0, 0, 0, 1] };
  bar.effects = [fill, stroke];
  document.elements = [bar];

  await page.goto(`/#${encodeURI(encodeShareFragment(document))}`);
  await expect(page.getByRole('button', { name: /Export PNG/ })).toBeVisible();
  await page.waitForTimeout(400);
  await page.getByLabel('Export resolution').selectOption('1');
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: /Export PNG/ }).click();
  const download = await downloadPromise;
  const path = await download.path();
  if (!path) throw new Error('Playwright did not provide the downloaded PNG path');
  const image = decode(await readFile(path));
  expect({ width: image.width, height: image.height }).toEqual({ width: 200, height: 100 });

  let darkInBleed = 0;
  for (let y = 25; y < 75; y += 1) {
    for (let x = 0; x < 5; x += 1) {
      if (Number(image.data[(y * image.width + x) * 4]) < 40) darkInBleed += 1;
    }
  }
  expect(darkInBleed).toBeGreaterThan(150);
});

async function exportDocument(page: Page, document: WordWarpDocument, scale: number) {
  await page.goto('about:blank');
  await page.goto(`/#${encodeURI(encodeShareFragment(document))}`);
  await expect(page.getByRole('button', { name: /Export PNG/ })).toBeVisible();
  await page.waitForTimeout(400);
  await page.getByLabel('Export resolution').selectOption(String(scale));
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: /Export PNG/ }).click();
  const download = await downloadPromise;
  const path = await download.path();
  if (!path) throw new Error('Playwright did not provide the downloaded PNG path');
  return decode(await readFile(path));
}

function rotatedBevelDocument(centerX: number, canvasWidth: number): WordWarpDocument {
  const document = createDefaultDocument({ now: '2020-01-01T00:00:00.000Z', documentId: 'edge-inner-bevel' });
  document.canvas = {
    width: canvasWidth,
    height: 200,
    background: { kind: 'solid', color: [1, 1, 1, 1] },
    autoFit: false,
    exportPadding: 0,
  };
  const bar = createStampElement('rectangle', [centerX, 100]);
  bar.width = 200;
  bar.height = 80;
  bar.transform.rotation = 25;
  const fill = createEffect('fill');
  fill.paint = { kind: 'solid', color: [0.5, 0.5, 0.5, 1] };
  const bevel = createEffect('bevel');
  bevel.size = 20;
  bevel.depth = 180;
  bar.effects = [fill, bevel];
  document.elements = [bar];
  return document;
}

test('an inner bevel reads enough source beyond a clipped canvas edge', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium');
  const cut = await exportDocument(page, rotatedBevelDocument(-20, 400), 1);
  expect({ width: cut.width, height: cut.height }).toEqual({ width: 400, height: 200 });

  // The bar's bottom edge crosses the canvas border near x=0: the bevel band that belongs
  // inside the canvas (lit edge at x=1,y=132) needs the source coverage outside the border.
  const lit = (cut.data[(132 * cut.width + 1) * 4] + cut.data[(132 * cut.width + 1) * 4 + 1]
    + cut.data[(132 * cut.width + 1) * 4 + 2]) / 3;
  expect(lit).toBeGreaterThan(160);
});
