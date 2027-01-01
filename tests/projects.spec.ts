import { readFile } from 'node:fs/promises';

import { expect, test } from '@playwright/test';

import { DOC_VERSION } from '../src/model/types';

test.describe('projects and files', () => {
  test('renames a project, saves it to a file, and opens the file back', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium');
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('./');

    await page.getByRole('button', { name: 'Projects', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Projects' });
    await expect(dialog).toBeVisible();

    // Centred at every size: the same room on the left and right, and above and below.
    for (const [width, height] of [[1440, 900], [390, 844]] as const) {
      await page.setViewportSize({ width, height });
      const box = (await dialog.boundingBox())!;
      expect(Math.abs(box.x - (width - box.x - box.width))).toBeLessThanOrEqual(2);
      expect(Math.abs(box.y - (height - box.y - box.height))).toBeLessThanOrEqual(2);
    }
    await page.setViewportSize({ width: 1440, height: 900 });

    const name = dialog.getByLabel('Project name');
    await name.fill('Garden Flyer');
    await name.press('Enter');
    await expect(dialog.locator('.project-open', { hasText: 'Garden Flyer' })).toBeVisible();

    const downloadPromise = page.waitForEvent('download');
    await dialog.getByRole('button', { name: 'Save file', exact: true }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe('Garden-Flyer.wordwarp');
    const filePath = await download.path();
    if (!filePath) throw new Error('Playwright did not provide the downloaded project file');
    const saved = JSON.parse(await readFile(filePath, 'utf8')) as {
      version: number;
      name: string;
      elements: Array<{ type: string; text?: string }>;
    };
    expect(saved.version).toBe(DOC_VERSION);
    expect(saved.name).toBe('Garden Flyer');
    expect(saved.elements[0]).toMatchObject({ type: 'text', text: 'WordWarp' });

    await dialog.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(dialog).toBeHidden();
    await page.getByLabel('Content').fill('Changed on the canvas');

    await page.getByRole('button', { name: 'Projects', exact: true }).click();
    await page.locator('input[type="file"]').setInputFiles(filePath);
    await expect(page.getByRole('dialog', { name: 'Projects' })).toBeHidden();
    await expect(page.getByLabel('Content')).toHaveValue('WordWarp');
  });

  test('keeps several projects and starts a new one safely', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium');
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('./');

    await page.getByLabel('Content').fill('First project');
    await page.getByRole('button', { name: 'Projects', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Projects' });
    const name = dialog.getByLabel('Project name');
    await name.fill('First');
    await name.press('Enter');
    await expect(dialog.locator('.project-open', { hasText: 'First' })).toBeVisible();

    await dialog.getByRole('button', { name: 'New project', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'Projects' })).toBeHidden();
    await expect(page.getByLabel('Content')).toHaveValue('WordWarp');

    await page.getByRole('button', { name: 'Projects', exact: true }).click();
    await expect(dialog.getByRole('button', { name: /^First/ })).toBeVisible();
    await dialog.getByRole('button', { name: 'Done', exact: true }).click();

    await page.getByRole('button', { name: 'Projects', exact: true }).click();
    await dialog.getByRole('button', { name: /^First/ }).click();
    await expect(page.getByRole('dialog', { name: 'Projects' })).toBeHidden();
    await expect(page.getByLabel('Content')).toHaveValue('First project');

    await page.getByRole('button', { name: 'Projects', exact: true }).click();
    await dialog.getByRole('button', { name: 'Duplicate First', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'Projects' })).toBeHidden();
    await page.getByRole('button', { name: 'Projects', exact: true }).click();
    await expect(dialog.getByLabel('Project name')).toHaveValue('First copy');
    await expect(dialog.getByRole('button', { name: /^First copy/ })).toHaveCount(0);
    await expect(dialog.locator('.project-open.is-current', { hasText: 'First copy' })).toBeVisible();
    await expect(dialog.getByRole('button', { name: /^First\s/ })).toBeVisible();
  });

  test('rejects a file that is not a WordWarp project without losing the canvas', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium');
    await page.goto('./');
    await page.getByLabel('Content').fill('Still here');

    await page.getByRole('button', { name: 'Projects', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Projects' });
    await page.locator('input[type="file"]').setInputFiles({
      name: 'notes.wordwarp',
      mimeType: 'application/json',
      buffer: Buffer.from('{"not":"a project"}'),
    });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('alert')).toContainText('valid WordWarp project');
    await dialog.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(page.getByLabel('Content')).toHaveValue('Still here');
  });

  test('deletes a saved project only after confirming', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium');
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('./');

    await page.getByRole('button', { name: 'Projects', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Projects' });
    const name = dialog.getByLabel('Project name');
    await name.fill('Keeper');
    await name.press('Enter');
    await expect(dialog.locator('.project-open', { hasText: 'Keeper' })).toBeVisible();
    await dialog.getByRole('button', { name: 'New project', exact: true }).click();

    await page.getByRole('button', { name: 'Projects', exact: true }).click();
    await dialog.getByRole('button', { name: 'Delete Keeper', exact: true }).click();
    await expect(dialog.getByText('Delete "Keeper"? This can\'t be undone.')).toBeVisible();
    await dialog.getByRole('button', { name: 'Keep', exact: true }).click();
    await expect(dialog.getByRole('button', { name: /^Keeper/ })).toBeVisible();

    await dialog.getByRole('button', { name: 'Delete Keeper', exact: true }).click();
    await dialog.getByRole('button', { name: 'Delete project', exact: true }).click();
    await expect(dialog.getByRole('button', { name: /^Keeper/ })).toHaveCount(0);
  });

  test('says so instead of replacing the only project when the browser blocks its database', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium');
    await page.addInitScript(() => {
      IDBFactory.prototype.open = () => {
        throw new DOMException('Blocked by the browser', 'SecurityError');
      };
    });
    await page.goto('./');
    await page.getByLabel('Content').fill('The only one');

    await page.getByRole('button', { name: 'Projects', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Projects' });
    await dialog.getByRole('button', { name: 'New project', exact: true }).click();
    await expect(dialog.getByRole('alert')).toContainText('only one project');
    await dialog.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(page.getByLabel('Content')).toHaveValue('The only one');

    await page.getByRole('button', { name: 'Projects', exact: true }).click();
    await dialog.getByRole('button', { name: /^Delete / }).click();
    await dialog.getByRole('button', { name: 'Delete project', exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByLabel('Content')).toHaveValue('WordWarp');
  });

  test('deletes projects while the storage is full, and they stay deleted', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium');
    await page.goto('./');
    const open = page.getByRole('button', { name: 'Projects', exact: true });
    const dialog = page.getByRole('dialog', { name: 'Projects' });
    for (const project of ['Old', 'Open']) {
      await open.click();
      if (project === 'Open') {
        await dialog.getByRole('button', { name: 'New project', exact: true }).click();
        await open.click();
      }
      await dialog.getByLabel('Project name').fill(project);
      await dialog.getByLabel('Project name').press('Enter');
      await expect(dialog.locator('.project-open.is-current', { hasText: project })).toBeVisible();
      await dialog.getByRole('button', { name: 'Done', exact: true }).click();
    }

    // Full: nothing with this text fits any more, however often the app tries.
    await page.evaluate(() => {
      const put = Object.getOwnPropertyDescriptor(IDBObjectStore.prototype, 'put')!.value as IDBObjectStore['put'];
      IDBObjectStore.prototype.put = function (value: unknown, key?: IDBValidKey) {
        if (JSON.stringify(value).includes('Too much')) throw new DOMException('Full', 'QuotaExceededError');
        return put.call(this, value, key);
      };
    });
    await page.getByLabel('Content').fill('Too much');

    await open.click();
    await dialog.getByRole('button', { name: 'Delete Old', exact: true }).click();
    await dialog.getByRole('button', { name: 'Delete project', exact: true }).click();
    await expect(dialog.getByRole('button', { name: 'Delete Old', exact: true })).toHaveCount(0);

    await dialog.getByRole('button', { name: 'Delete Open', exact: true }).click();
    await dialog.getByRole('button', { name: 'Delete project', exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByLabel('Content')).toHaveValue('WordWarp');
    await page.reload();
    await expect(page.getByLabel('Content')).toHaveValue('WordWarp');
    await open.click();
    await expect(dialog.locator('.project-row')).toHaveCount(1);
  });

  test('stays open while a project is being saved', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium');
    await page.goto('./');
    await page.getByLabel('Content').fill('Slow');
    await page.getByRole('button', { name: 'Projects', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Projects' });
    await expect(dialog.getByRole('button', { name: 'New project', exact: true })).toBeEnabled();

    // The next file takes until the test lets it finish, and then turns out to be unreadable.
    await page.evaluate(() => {
      Blob.prototype.text = () => new Promise((_, reject) => {
        window.addEventListener('finish-reading', () => reject(new Error('The disk went away')), { once: true });
      });
    });
    await page.locator('input[type="file"]').setInputFiles({
      name: 'slow.wordwarp', mimeType: 'application/json', buffer: Buffer.from('{}'),
    });
    await expect(dialog.getByRole('button', { name: 'New project', exact: true })).toBeDisabled();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeVisible();
    await page.evaluate(() => window.dispatchEvent(new Event('finish-reading')));
    await expect(dialog.getByRole('alert')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
  });
});
