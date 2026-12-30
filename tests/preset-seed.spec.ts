import { readFile } from 'node:fs/promises';

import { expect, test, type Page } from '@playwright/test';
import { decode } from 'fast-png';

import { createDefaultDocument } from '../src/model/defaults';
import { BUILT_IN_PRESETS, applyPresetToElement } from '../src/presets/library';
import { encodeShareFragment } from '../src/share/url';
import type { TextElement } from '../src/model/types';

const testGlobals = globalThis as unknown as { __APP_VERSION__?: string };
testGlobals.__APP_VERSION__ ??= '0.0.0-test';

function presetFragment(presetId: string): string {
  const document = createDefaultDocument({ now: '2020-01-01T00:00:00.000Z', documentId: 'seed-a' });
  const element = document.elements[0] as TextElement;
  element.text = 'SEED';
  element.layout.size = 150;
  const preset = BUILT_IN_PRESETS.find((candidate) => candidate.id === presetId);
  if (!preset) throw new Error(`Missing preset ${presetId}`);
  applyPresetToElement(element, preset);
  return encodeShareFragment(document);
}

async function exportPixels(page: Page, fragment: string) {
  await page.goto(`/#${encodeURI(fragment)}`);
  await expect(page.getByLabel('Content')).toHaveValue('SEED');
  await page.waitForTimeout(250);
  await page.getByLabel('Export resolution').selectOption('1');
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: /Export PNG/ }).click();
  const download = await downloadPromise;
  const path = await download.path();
  if (!path) throw new Error('Playwright did not provide the downloaded PNG path');
  const image = decode(await readFile(path));
  return { width: image.width, height: image.height, data: image.data as Uint8Array };
}

test('applying the same preset twice produces the same texture', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium');

  const first = await exportPixels(page, presetFragment('cross-polar-crystal'));
  const second = await exportPixels(page, presetFragment('cross-polar-crystal'));
  expect(second.width).toBe(first.width);
  expect(second.height).toBe(first.height);
  let differing = 0;
  for (let offset = 0; offset < first.data.length; offset += 4) {
    if (
      first.data[offset] !== second.data[offset]
      || first.data[offset + 1] !== second.data[offset + 1]
      || first.data[offset + 2] !== second.data[offset + 2]
      || first.data[offset + 3] !== second.data[offset + 3]
    ) differing += 1;
  }
  expect(differing).toBe(0);
});
