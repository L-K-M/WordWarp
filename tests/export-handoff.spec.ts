import { expect, test, type Page } from '@playwright/test';
import { decode } from 'fast-png';

interface CopiedCapture {
  type: string;
  size: number;
  base64: string;
}

async function stubClipboard(page: Page, failWrite = false) {
  await page.addInitScript((shouldFail) => {
    class FakeClipboardItem {
      readonly items: Record<string, Promise<Blob | string> | Blob | string>;
      constructor(items: Record<string, Promise<Blob | string> | Blob | string>) {
        this.items = items;
      }
      async getType(type: string) {
        return await this.items[type];
      }
    }
    Object.defineProperty(window, 'ClipboardItem', { configurable: true, value: FakeClipboardItem });
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        write: async (items: FakeClipboardItem[]) => {
          if (shouldFail) throw new DOMException('Write permission denied', 'NotAllowedError');
          const blob = items[0] ? await items[0].getType('image/png') as Blob : null;
          if (!blob) throw new Error('No PNG was written to the clipboard');
          const bytes = new Uint8Array(await blob.arrayBuffer());
          let binary = '';
          for (let offset = 0; offset < bytes.length; offset += 0x8000) {
            binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
          }
          (window as unknown as { __copied: CopiedCapture }).__copied = {
            type: blob.type,
            size: blob.size,
            base64: btoa(binary),
          };
        },
        writeText: () => Promise.resolve(),
      },
    });
  }, failWrite);
}

test('names PNG exports after the artwork and keeps non-ASCII names', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium');
  await page.goto('./');
  await page.getByRole('button', { name: 'WordWarp Your Gooey Type Lab' }).waitFor();

  await page.getByLabel('Content').fill('Chrome test');
  await page.getByLabel('Export resolution').selectOption('1');
  let downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: /Export PNG/ }).click();
  expect((await downloadPromise).suggestedFilename()).toBe('Chrome-test.png');

  await page.getByRole('tab', { name: 'Canvas', exact: true }).click();
  await page.getByLabel('Document name').fill('Café 日本');
  downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: /Export PNG/ }).click();
  expect((await downloadPromise).suggestedFilename()).toBe('Café-日本.png');

  // A background makes the export opaque, so the toast must not call it transparent.
  await page.locator('.background-swatch', { hasText: 'Violet' }).click();
  await page.getByLabel('Export resolution').selectOption('2');
  downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: /Export PNG/ }).click();
  expect((await downloadPromise).suggestedFilename()).toBe('Café-日本.png');
  await expect(page.getByText('Exported 2400 x 1260 PNG with background')).toBeVisible();
  await expect(page.getByText('Exported 2400 x 1260 transparent PNG')).toHaveCount(0);
});

test('copies a PNG at the chosen resolution to the clipboard', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium');
  await stubClipboard(page);
  await page.goto('./');
  await page.getByRole('button', { name: 'WordWarp Your Gooey Type Lab' }).waitFor();
  // An uncropped canvas has a fixed 1200 x 630 size at 2x whatever system font renders the word.
  await page.getByRole('tab', { name: 'Canvas', exact: true }).click();
  await page.getByRole('checkbox', { name: 'Crop export to artwork' }).uncheck();

  await page.getByRole('button', { name: 'Copy PNG' }).click();
  await expect(page.getByText('Copied 2400 x 1260 PNG')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Copy PNG' })).toBeEnabled();
  const copied = await page.evaluate(() => (window as unknown as { __copied: CopiedCapture }).__copied);
  expect(copied.type).toBe('image/png');
  const image = decode(new Uint8Array(Buffer.from(copied.base64, 'base64')));
  expect(image.width).toBe(2400);
  expect(image.height).toBe(1260);
  expect(image.channels).toBe(4);
});

test('explains a clipboard permission failure beside the copy action', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium');
  await stubClipboard(page, true);
  await page.goto('./');
  await page.getByRole('button', { name: 'WordWarp Your Gooey Type Lab' }).waitFor();

  await page.getByRole('button', { name: 'Copy PNG' }).click();
  await expect(page.getByText('Could not copy the image to the clipboard. Use Export PNG to save the file instead.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Copy PNG' })).toBeEnabled();
});

test('names animated exports from the same filename helper', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium');
  test.setTimeout(60_000);
  await page.goto('./');
  await page.getByRole('button', { name: 'WordWarp Your Gooey Type Lab' }).waitFor();
  await page.getByLabel('Content').fill('Dance loop');
  await page.getByRole('spinbutton', { name: 'Size' }).fill('48');
  await page.locator('#preset-search').fill('Glitter Text');
  await page.locator('.preset-card').first().click();
  await page.getByLabel('Export format').selectOption('gif');
  await page.getByLabel('Export resolution').selectOption('1');
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: /Export GIF/ }).click();
  expect((await downloadPromise).suggestedFilename()).toBe('Dance-loop.gif');
});

test('renders no Copy button when the browser cannot copy images', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium');
  await page.addInitScript(() => {
    Object.defineProperty(window, 'ClipboardItem', { configurable: true, value: undefined });
  });
  await page.goto('./');
  await page.getByRole('button', { name: 'WordWarp Your Gooey Type Lab' }).waitFor();
  await expect(page.getByRole('button', { name: 'Copy PNG' })).toHaveCount(0);
  await page.getByRole('tab', { name: 'Canvas', exact: true }).click();
  await expect(page.getByRole('checkbox', { name: 'Crop export to artwork' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Copy PNG' })).toHaveCount(0);
});

test('keeps one Copy button reachable in the narrow header and uses a symbol on phones', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium');
  await stubClipboard(page);
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.goto('./');
  await page.getByRole('button', { name: 'WordWarp Your Gooey Type Lab' }).waitFor();
  const copy = page.getByRole('button', { name: 'Copy PNG' });
  await expect(copy).toHaveCount(1);
  await expect(copy).toContainText('Copy');
  await page.getByRole('tab', { name: 'Canvas', exact: true }).click();
  await page.getByRole('checkbox', { name: 'Crop export to artwork' }).uncheck();
  await page.getByLabel('Export resolution').selectOption('1');
  await copy.click();
  await expect(page.getByText('Copied 1200 x 630 PNG')).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(copy).toHaveCount(1);
  await expect(copy).toHaveAttribute('aria-label', 'Copy PNG');
  await expect(copy).toHaveAttribute('title', 'Copy a PNG at 1x to the clipboard');
  await expect(copy.locator('.export-copy-symbol')).toBeVisible();
  await expect(copy.locator('.export-copy-label')).toBeHidden();

  await page.setViewportSize({ width: 360, height: 800 });
  const box = await copy.boundingBox();
  expect(box?.width).toBeGreaterThanOrEqual(43.5);
  expect(box?.height).toBeGreaterThanOrEqual(43.5);
});
