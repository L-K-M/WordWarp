import { readFile } from 'node:fs/promises';

import { expect, test } from '@playwright/test';
import { decode } from 'fast-png';

test('reports a worker export error without rerendering on the main thread', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium');
  await page.addInitScript(() => {
    const original = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, 'getContext')!
      .value as typeof HTMLCanvasElement.prototype.getContext;
    const counts = { readback2d: 0 };
    Object.defineProperty(window, '__mainThreadReadbacks', { get: () => counts.readback2d });
    Object.defineProperty(window, '__resetMainThreadReadbacks', {
      value: () => { counts.readback2d = 0; },
    });
    const patched = function (this: HTMLCanvasElement, type: string, options?: unknown) {
      if (type === '2d' && (options as { willReadFrequently?: boolean } | undefined)?.willReadFrequently) {
        counts.readback2d += 1;
      }
      return original.call(this, type as '2d', options as CanvasRenderingContext2DSettings);
    };
    HTMLCanvasElement.prototype.getContext = patched as unknown as typeof HTMLCanvasElement.prototype.getContext;
  });
  await page.goto('./');
  await page.getByRole('button', { name: 'WordWarp Your Gooey Type Lab' }).waitFor();

  // A full-canvas export of an 8192 x 8192 document at 2x is over the single-canvas limit. The worker
  // rejects with that domain error; falling back to the main renderer would allocate its
  // readback canvas and redo the work before showing the same toast.
  await page.getByRole('tab', { name: 'Canvas', exact: true }).click();
  await page.getByRole('checkbox', { name: 'Crop export to artwork' }).uncheck();
  await page.getByRole('spinbutton', { name: 'Width' }).fill('8192');
  await page.getByRole('spinbutton', { name: 'Height' }).fill('8192');
  await page.evaluate(() => (window as unknown as { __resetMainThreadReadbacks: () => void }).__resetMainThreadReadbacks());

  await page.getByRole('button', { name: /Export PNG/ }).click();
  await expect(page.getByText('This export exceeds the current single-canvas limit')).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { __mainThreadReadbacks: number }).__mainThreadReadbacks)).toBe(0);

  // The failed attempt leaves the controls usable for the next export. With auto-fit off the
  // output is the fixed 1200 x 630 canvas, independent of which system font renders the word.
  await page.getByRole('spinbutton', { name: 'Width' }).fill('1200');
  await page.getByRole('spinbutton', { name: 'Height' }).fill('630');
  await page.getByLabel('Export resolution').selectOption('1');
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: /Export PNG/ }).click();
  const download = await downloadPromise;
  const path = await download.path();
  if (!path) throw new Error('Playwright did not provide the downloaded PNG path');
  const image = decode(await readFile(path));
  expect(image.width).toBe(1200);
  expect(image.height).toBe(630);
});

test('falls back to the main renderer only when a worker cannot be created', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium');
  await page.addInitScript(() => {
    Object.defineProperty(window, 'Worker', {
      configurable: true,
      value: class {
        constructor() {
          throw new Error('Worker creation is blocked');
        }
      },
    });
  });
  await page.goto('./');
  await page.getByRole('button', { name: 'WordWarp Your Gooey Type Lab' }).waitFor();
  await page.getByRole('tab', { name: 'Canvas', exact: true }).click();
  await page.getByRole('checkbox', { name: 'Crop export to artwork' }).uncheck();
  await page.getByLabel('Export resolution').selectOption('1');

  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: /Export PNG/ }).click();
  const download = await downloadPromise;
  const path = await download.path();
  if (!path) throw new Error('Playwright did not provide the downloaded PNG path');
  const image = decode(await readFile(path));
  expect(image.width).toBe(1200);
  expect(image.height).toBe(630);
});
