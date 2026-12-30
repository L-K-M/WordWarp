import { expect, test } from '@playwright/test';

import { BUILT_IN_PRESETS } from '../src/presets/library';

const TOTAL_PRESETS = BUILT_IN_PRESETS.length;

test('keeps favourite styles across filters and reloads', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('./');
  await expect(page.locator('.preset-card')).toHaveCount(TOTAL_PRESETS);

  const goldBar = page.locator('.preset-tile', {
    has: page.locator('strong', { hasText: /^Gold Bar$/ }),
  });
  const favourite = goldBar.locator('.preset-favourite');
  await expect(favourite).toHaveAttribute('aria-label', 'Favourite: Gold Bar');
  await expect(favourite).toHaveAttribute('aria-pressed', 'false');
  await favourite.click();
  await expect(favourite).toHaveAttribute('aria-pressed', 'true');
  await expect(favourite).toHaveAttribute('aria-label', 'Favourite: Gold Bar');
  await expect(favourite).toHaveAttribute('title', 'Remove Gold Bar from favourites');

  await page.locator('.preset-categories button', { hasText: /^Favourites$/ }).click();
  await expect(page.locator('.preset-card')).toHaveCount(1);
  await expect(page.locator('.preset-card strong')).toHaveText('Gold Bar');

  await page.reload();
  await expect(page.locator('.preset-card')).toHaveCount(TOTAL_PRESETS);
  await page.locator('.preset-categories button', { hasText: /^Favourites$/ }).click();
  await expect(page.locator('.preset-card strong')).toHaveText('Gold Bar');

  await page.getByRole('button', { name: 'Favourite: Gold Bar' }).click();
  await expect(page.getByText('No favourites yet. Tap the heart on a style to keep it here.')).toBeVisible();
  await page.getByRole('button', { name: 'Show all styles' }).click();
  await expect(page.locator('.preset-card')).toHaveCount(TOTAL_PRESETS);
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

test('explains an empty search and finds occasion aliases', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('./');

  await page.locator('#preset-search').fill('zzzzz');
  await expect(page.locator('.preset-panel').getByText('No styles match these filters.')).toBeVisible();
  await expect(page.locator('.preset-panel').getByRole('button', { name: 'Show all styles' })).toHaveCount(0);

  await page.locator('#preset-search').fill('halloween');
  await expect(page.locator('.preset-card')).toHaveCount(8);
  await page.locator('#preset-search').fill('wedding');
  await expect(page.locator('.preset-card').filter({ hasText: 'Rose Gold' })).toHaveCount(1);
});

test('surprise with nothing selected styles the topmost layer in one undo step', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('./');
  const canvas = page.locator('canvas');
  const box = (await canvas.boundingBox())!;
  await page.mouse.click(box.x + 8, box.y + 8);
  await expect(page.locator('.no-selection')).toBeVisible();
  await page.getByRole('button', { name: 'Surprise me' }).click();
  await expect(page.locator('.toast').last()).toContainText('Surprise:');
  await expect(page.locator('.no-selection')).toHaveCount(0);
  await expect(page.locator('.layer-item.selected')).toHaveCount(1);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  expect(await page.locator('.history-actions button').first().evaluate((node) => (node as HTMLButtonElement).disabled)).toBe(true);
});

test('keeps the card height, full name width and heart on the category line', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('./');
  await page.waitForSelector('.preset-card', { state: 'attached' });
  if (!(await page.locator('#preset-search').isVisible())) {
    await page.getByRole('button', { name: 'Presets' }).click();
  }
  const readout = page.locator('.preset-size-controls output');
  const smaller = page.getByRole('button', { name: 'Smaller previews' });
  for (let step = 0; step < 4; step += 1) {
    if ((await readout.innerText()) === 'S') break;
    await smaller.click();
  }
  await expect(readout).toHaveText('S');

  const names = ['Satin Stitch Sampler', 'Cross-Polar Crystal'];
  for (const name of names) {
    await page.locator('#preset-search').fill(name);
    const tile = page.locator('.preset-tile').first();
    await expect(tile.locator('strong')).toHaveText(name);
    const layout = await tile.evaluate((node) => {
      const card = node.querySelector('.preset-card')!.getBoundingClientRect();
      const titleNode = node.querySelector('.preset-meta strong')!;
      const category = node.querySelector('.preset-meta small')!.getBoundingClientRect();
      const heart = node.querySelector('.preset-favourite')!.getBoundingClientRect();
      const coarse = matchMedia('(pointer: coarse)').matches;
      return {
        tileHeight: node.getBoundingClientRect().height,
        cardHeight: card.height,
        cardWidth: card.width,
        cardBottom: card.bottom,
        titleClientWidth: titleNode.clientWidth,
        titleScrollWidth: titleNode.scrollWidth,
        titleBottom: titleNode.getBoundingClientRect().bottom,
        categoryCenter: category.top + category.height / 2,
        heartTop: heart.top,
        heartBottom: heart.bottom,
        heartCenter: heart.top + heart.height / 2,
        heartWidth: heart.width,
        heartHeight: heart.height,
        coarse,
      };
    });
    expect(layout.tileHeight, name).toBeCloseTo(layout.cardHeight, 1);
    expect(layout.titleClientWidth, name).toBeCloseTo(layout.cardWidth - 6, 0);
    expect(Math.abs(layout.heartCenter - layout.categoryCenter), name).toBeLessThanOrEqual(2);
    expect(layout.heartTop, name).toBeLessThan(layout.titleBottom);
    expect(layout.heartBottom, name).toBeGreaterThan(layout.cardBottom);
    expect(layout.heartBottom - layout.cardBottom, name).toBeLessThanOrEqual(14);
    const minimum = layout.coarse ? 44 : 36;
    expect(layout.heartWidth, name).toBeGreaterThanOrEqual(minimum);
    expect(layout.heartHeight, name).toBeGreaterThanOrEqual(minimum);
    if (name === 'Cross-Polar Crystal') {
      // This name fits at size S on main; the heart must not make it clip.
      expect(layout.titleScrollWidth, name).toBeLessThanOrEqual(layout.titleClientWidth + 0.5);
    }
  }
});
