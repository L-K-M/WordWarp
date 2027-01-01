import { readFile } from 'node:fs/promises';

import { expect, test, type Page } from '@playwright/test';
import { decode } from 'fast-png';

import { createEffect } from '../src/effects/defaults';
import { createDefaultDocument } from '../src/model/defaults';
import { encodeShareFragment } from '../src/share/url';
import type { TextElement, WordWarpDocument } from '../src/model/types';

const testGlobals = globalThis as unknown as { __APP_VERSION__?: string };
testGlobals.__APP_VERSION__ ??= '0.0.0-test';

function longShadowDocument(enabled: boolean): string {
  const document = createDefaultDocument({ now: '2020-01-01T00:00:00.000Z', documentId: 'to-edge-bounds' });
  const element = document.elements[0] as TextElement;
  element.text = 'EDGE';
  element.layout.size = 120;
  const fill = createEffect('fill');
  fill.paint = { kind: 'solid', color: [1, 0.3, 0.2, 1] };
  const shadow = createEffect('longShadow');
  shadow.length = 'toEdge';
  shadow.enabled = enabled;
  shadow.paint = { kind: 'solid', color: [0, 0, 0.2, 1] };
  element.effects = [fill, shadow];
  return encodeShareFragment(document);
}

async function exportSize(page: Page, document: WordWarpDocument | string) {
  const fragment = typeof document === 'string' ? document : encodeShareFragment(document);
  await page.goto(`./#${encodeURI(fragment.replace(/^#/, ''))}`);
  await expect(page.getByLabel('Content')).toHaveValue('EDGE');
  await page.getByLabel('Export resolution').selectOption('1');
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: /Export PNG/ }).click();
  const download = await downloadPromise;
  const path = await download.path();
  if (!path) throw new Error('Playwright did not provide the downloaded PNG path');
  const image = decode(await readFile(path));
  return { width: image.width, height: image.height };
}

test('cropped export keeps a to-edge long shadow inside the canvas', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium');

  const enabled = await exportSize(page, longShadowDocument(true));
  expect(enabled).toEqual({ width: 1200, height: 630 });

  // With the shadow off, the same document still crops to the artwork.
  const disabled = await exportSize(page, longShadowDocument(false));
  expect(disabled.width).toBeLessThan(1200);
  expect(disabled.height).toBeLessThan(630);
});
