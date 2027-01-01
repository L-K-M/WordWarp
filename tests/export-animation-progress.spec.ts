import { readFile } from 'node:fs/promises';

import { expect, test } from '@playwright/test';

test('reports an encoding phase instead of stalling at the last rendering percentage', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium');
  await page.goto('./');
  await page.getByRole('button', { name: 'WordWarp Your Gooey Type Lab' }).waitFor();
  await page.getByLabel('Content').fill('WW');
  await page.getByRole('spinbutton', { name: 'Size' }).fill('120');
  await page.locator('#preset-search').fill('Glitter Text');
  await page.locator('.preset-card').first().click();
  await page.getByLabel('Export format').selectOption('gif');
  await page.getByLabel('Export resolution').selectOption('1');

  await page.evaluate(() => {
    const seen: string[] = [];
    (window as unknown as { __exportLabels: string[] }).__exportLabels = seen;
    const record = () => {
      const text = document.querySelector('.export-status strong')?.textContent?.trim();
      if (text && seen.at(-1) !== text) seen.push(text);
    };
    const observer = new MutationObserver(record);
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
    (window as unknown as { __stopExportObserver: () => void }).__stopExportObserver = () => observer.disconnect();
  });

  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: /Export GIF/ }).click();
  const download = await downloadPromise;
  const labels = await page.evaluate(() => {
    (window as unknown as { __stopExportObserver: () => void }).__stopExportObserver();
    return (window as unknown as { __exportLabels: string[] }).__exportLabels;
  });

  expect(labels.some((label) => /^Exporting GIF \d+%$/.test(label))).toBe(true);
  expect(labels).toContain('Encoding GIF…');
  const path = await download.path();
  if (!path) throw new Error('Playwright did not provide the downloaded GIF path');
  const bytes = await readFile(path);
  expect(bytes.subarray(0, 6).toString()).toBe('GIF89a');
  await expect(page.locator('.export-status')).toHaveCount(0);
});

test('cancels a running animation export and exports again afterwards', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium');
  test.setTimeout(120_000);
  await page.goto('./');
  await page.getByRole('button', { name: 'WordWarp Your Gooey Type Lab' }).waitFor();
  await page.locator('#preset-search').fill('Glitter Text');
  await page.locator('.preset-card').first().click();
  await page.getByLabel('Export format').selectOption('gif');
  await page.getByLabel('Export resolution').selectOption('3');

  const downloads: string[] = [];
  page.on('download', (download) => downloads.push(download.suggestedFilename()));
  await page.getByRole('button', { name: /Export GIF/ }).click();
  const cancel = page.getByRole('button', { name: 'Cancel export' });
  await expect(cancel).toBeVisible({ timeout: 5_000 });
  const progress = page.getByRole('progressbar', { name: 'Export progress' });
  await expect.poll(async () => Number(await progress.getAttribute('aria-valuenow'))).toBeGreaterThan(0);

  await page.getByLabel('Export format').selectOption('png');
  await page.getByLabel('Export resolution').selectOption('1');
  await expect(page.locator('.export-status')).toContainText('GIF');
  await expect(page.locator('.export-status')).toContainText('3x');
  await expect(cancel).toBeVisible();
  await page.getByLabel('Export format').selectOption('gif');
  const cancelledAt = Date.now();
  await cancel.click();
  await expect(page.getByRole('button', { name: /Export GIF/ })).toBeEnabled({ timeout: 5_000 });
  await expect(page.locator('.export-status')).toHaveCount(0);
  expect(Date.now() - cancelledAt).toBeLessThan(5_000);
  expect(await page.locator('.toast-error').count()).toBe(0);
  expect(downloads).toHaveLength(0);

  // The same controls work for the next export after the worker is terminated.
  await page.getByLabel('Content').fill('A');
  await page.getByRole('spinbutton', { name: 'Size' }).fill('48');
  await page.getByLabel('Export resolution').selectOption('1');
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: /Export GIF/ }).click();
  const download = await downloadPromise;
  const path = await download.path();
  if (!path) throw new Error('Playwright did not provide the downloaded GIF path');
  expect((await readFile(path)).subarray(0, 6).toString()).toBe('GIF89a');
});
