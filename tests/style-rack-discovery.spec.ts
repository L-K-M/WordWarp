import { expect, test } from '@playwright/test';

test('keeps favourite styles across filters and reloads', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('./');
  await expect(page.locator('.preset-card')).toHaveCount(125);

  const goldBar = page.locator('.preset-tile', {
    has: page.locator('strong', { hasText: /^Gold Bar$/ }),
  });
  const favourite = goldBar.locator('.preset-favourite');
  await goldBar.getByRole('button', { name: 'Add to favourites' }).click();
  await expect(favourite).toHaveAttribute('aria-pressed', 'true');
  await expect(goldBar.getByRole('button', { name: 'Remove from favourites' })).toBeVisible();

  await page.locator('.preset-categories button', { hasText: /^Favourites$/ }).click();
  await expect(page.locator('.preset-card')).toHaveCount(1);
  await expect(page.locator('.preset-card strong')).toHaveText('Gold Bar');

  await page.reload();
  await expect(page.locator('.preset-card')).toHaveCount(125);
  await page.locator('.preset-categories button', { hasText: /^Favourites$/ }).click();
  await expect(page.locator('.preset-card strong')).toHaveText('Gold Bar');

  await page.getByRole('button', { name: 'Remove from favourites' }).click();
  await expect(page.getByText('No favourites yet. Tap the heart on a style to keep it here.')).toBeVisible();
  await page.getByRole('button', { name: 'Show all styles' }).click();
  await expect(page.locator('.preset-card')).toHaveCount(125);
});

test('surprises with a curated style, says how to go back, and Undo restores it', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium');
  await page.addInitScript(() => {
    Math.random = () => 0.02;
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('./');
  await page.getByRole('tab', { name: 'Effects', exact: true }).click();
  const effectList = page.locator('#inspector-effects .effect-list');
  const before = await effectList.innerText();

  await page.getByRole('button', { name: 'Surprise me' }).click();
  const firstToast = page.locator('.toast').last();
  await expect(firstToast).toContainText('Surprise:');
  await expect(firstToast).toContainText('Undo goes back to your last look');
  const firstName = /Surprise: (.+?)\./.exec(await firstToast.innerText())?.[1];
  expect(firstName).toBeTruthy();
  expect(firstName).not.toBe('Chrome Classic');
  await expect.poll(() => effectList.innerText()).not.toBe(before);

  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect.poll(() => effectList.innerText()).toBe(before);

  await page.getByRole('button', { name: 'Surprise me' }).click();
  await expect(page.locator('.toast').last()).toContainText('Surprise:');
  await expect(page.locator('.toast').last()).not.toContainText(`Surprise: ${firstName}.`);
});

test('applies a preset with nothing selected and creates a layer for an empty document', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('./');
  const canvas = page.locator('canvas');
  const box = (await canvas.boundingBox())!;
  await page.mouse.click(box.x + 8, box.y + 8);
  await expect(page.locator('.no-selection')).toBeVisible();

  await page.locator('#preset-search').fill('Gold Bar');
  await page.locator('.preset-card').first().click();
  await expect(page.locator('.no-selection')).toHaveCount(0);
  await expect(page.getByLabel('Content')).toHaveValue('WordWarp');

  await page.getByRole('button', { name: 'Delete selected layer' }).click();
  await expect(page.locator('.layer-main')).toHaveCount(0);
  await page.locator('.preset-card').first().click();
  await expect(page.locator('.layer-main')).toHaveCount(1);
  await expect(page.getByLabel('Content')).toHaveValue('New warp');
});

test('explains an empty search and offers a way back to all styles', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('./');

  await page.locator('#preset-search').fill('zzzzz');
  await expect(page.getByText('No styles match this search.')).toBeVisible();
  await page.getByRole('button', { name: 'Show all styles' }).click();
  await expect(page.locator('#preset-search')).toHaveValue('');
  await expect(page.locator('.preset-card')).toHaveCount(125);

  await page.locator('#preset-search').fill('halloween');
  await expect(page.locator('.preset-card')).toHaveCount(8);
  await page.locator('#preset-search').fill('wedding');
  await expect(page.locator('.preset-card').filter({ hasText: 'Rose Gold' })).toHaveCount(1);
});
