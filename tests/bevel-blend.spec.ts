import { readFile } from 'node:fs/promises';

import { expect, test, type Page } from '@playwright/test';
import { decode } from 'fast-png';

import { createEffect } from '../src/effects/defaults';
import { createDefaultDocument } from '../src/model/defaults';
import { encodeShareFragment } from '../src/share/url';
import type { BlendMode, TextElement } from '../src/model/types';

const testGlobals = globalThis as unknown as { __APP_VERSION__?: string };
testGlobals.__APP_VERSION__ ??= '0.0.0-test';

function bevelFragment(highlightBlendMode: BlendMode, effectBlendMode: BlendMode = 'normal'): string {
  const document = createDefaultDocument({ now: '2020-01-01T00:00:00.000Z', documentId: 'bevel-blend' });
  const element = document.elements[0] as TextElement;
  element.text = 'BEVEL';
  element.layout.size = 160;
  element.transform.rotation = 0;
  element.transform.skewX = 0;
  const fill = createEffect('fill');
  fill.paint = { kind: 'solid', color: [0.5, 0.5, 0.5, 1] };
  const bevel = createEffect('bevel');
  bevel.size = 18;
  bevel.depth = 180;
  bevel.blendMode = effectBlendMode;
  bevel.highlight = { color: [0, 1, 0, 1], blendMode: highlightBlendMode, opacity: 1 };
  bevel.shadow = { color: [0, 0, 1, 1], blendMode: 'normal', opacity: 0 };
  element.effects = [fill, bevel];
  return encodeShareFragment(document);
}

async function exportPixels(page: Page, fragment: string): Promise<Uint8Array> {
  await page.goto(`/#${encodeURI(fragment)}`);
  await expect(page.getByLabel('Content')).toHaveValue('BEVEL');
  await page.getByLabel('Export resolution').selectOption('1');
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: /Export PNG/ }).click();
  const download = await downloadPromise;
  const path = await download.path();
  if (!path) throw new Error('Playwright did not provide the downloaded PNG path');
  return decode(await readFile(path)).data as Uint8Array;
}

function differingPixels(left: Uint8Array, right: Uint8Array): number {
  let count = 0;
  for (let index = 0; index < left.length; index += 4) {
    if (left[index] !== right[index] || left[index + 1] !== right[index + 1] || left[index + 2] !== right[index + 2]) {
      count += 1;
    }
  }
  return count;
}

test('bevel highlight honours its own blend mode', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium');

  const screen = await exportPixels(page, bevelFragment('screen'));
  const normal = await exportPixels(page, bevelFragment('normal'));
  // The highlight is green over a mid-grey face. Screen leaves the red channel of the face in
  // place while normal replaces it, so the two modes must not render identically.
  expect(differingPixels(screen, normal)).toBeGreaterThan(200);

  // A non-normal blend mode on the effect itself remains an explicit override.
  const overrideScreen = await exportPixels(page, bevelFragment('screen', 'multiply'));
  const overrideNormal = await exportPixels(page, bevelFragment('normal', 'multiply'));
  expect(differingPixels(overrideScreen, overrideNormal)).toBe(0);
});
