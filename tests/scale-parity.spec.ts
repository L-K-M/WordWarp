import { readFile } from 'node:fs/promises';

import { expect, test, type Page } from '@playwright/test';
import { decode } from 'fast-png';

import { createEffect } from '../src/effects/defaults';
import { createDefaultDocument, createStampElement } from '../src/model/defaults';
import { encodeShareFragment } from '../src/share/url';

const testGlobals = globalThis as unknown as { __APP_VERSION__?: string };
testGlobals.__APP_VERSION__ ??= '0.0.0-test';

function scaledDocument(): string {
  const document = createDefaultDocument({ now: '2020-01-01T00:00:00.000Z', documentId: 'scale-parity' });
  document.canvas = { width: 1200, height: 630, background: null, autoFit: true, exportPadding: 0 };
  const bar = createStampElement('rectangle', [50, 30]);
  bar.width = 100;
  bar.height = 60;
  bar.transform.rotation = 0;
  const fill = createEffect('fill');
  fill.paint = { kind: 'solid', color: [0.8, 0.4, 0.2, 1] };
  const weave = createEffect('textureOverlay');
  weave.source = { type: 'procedural', pattern: 'weave' };
  weave.opacity = 1;
  weave.blendMode = 'normal';
  weave.clipToShape = true;
  const aberration = createEffect('post');
  aberration.type = 'aberration';
  aberration.seed = 7;
  aberration.params = { amount: 3 };
  aberration.opacity = 1;
  const glitch = createEffect('post');
  glitch.type = 'glitch';
  glitch.seed = 11;
  glitch.opacity = 1;
  const scanlines = createEffect('post');
  scanlines.type = 'scanlines';
  scanlines.seed = 5;
  scanlines.params = { amount: 0.4, period: 4, offset: 0 };
  scanlines.opacity = 1;
  const grain = createEffect('post');
  grain.type = 'grain';
  grain.seed = 13;
  grain.params = { amount: 0.4 };
  grain.opacity = 1;
  bar.effects = [fill, weave, aberration, glitch, scanlines, grain];
  document.elements = [bar];
  return encodeShareFragment(document);
}

async function exportPixels(page: Page, fragment: string, scale: number) {
  await page.goto(`/#${encodeURI(fragment)}`);
  await expect(page.getByRole('button', { name: /Export PNG/ })).toBeVisible();
  await page.waitForTimeout(250);
  await page.getByLabel('Export resolution').selectOption(String(scale));
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: /Export PNG/ }).click();
  const download = await downloadPromise;
  const path = await download.path();
  if (!path) throw new Error('Playwright did not provide the downloaded PNG path');
  const image = decode(await readFile(path));
  return { width: image.width, height: image.height, data: image.data as Uint8Array };
}

test('texture and post effects keep their look at 2x export', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium');

  const fragment = scaledDocument();
  const single = await exportPixels(page, fragment, 1);
  const double = await exportPixels(page, fragment, 2);
  expect(double.width).toBe(single.width * 2);
  expect(double.height).toBe(single.height * 2);

  let differing = 0;
  for (let y = 0; y < single.height; y += 1) {
    for (let x = 0; x < single.width; x += 1) {
      const target = (y * single.width + x) * 4;
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let dy = 0; dy < 2; dy += 1) {
        for (let dx = 0; dx < 2; dx += 1) {
          const source = ((y * 2 + dy) * double.width + x * 2 + dx) * 4;
          r += double.data[source];
          g += double.data[source + 1];
          b += double.data[source + 2];
          a += double.data[source + 3];
        }
      }
      const averaged = [r / 4, g / 4, b / 4, a / 4];
      for (let channel = 0; channel < 4; channel += 1) {
        if (Math.abs(Math.round(averaged[channel]) - single.data[target + channel]) > 1) {
          differing += 1;
          break;
        }
      }
    }
  }
  expect(differing).toBeLessThanOrEqual(2);
});
