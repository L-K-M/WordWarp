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
});
