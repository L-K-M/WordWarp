import { expect, test } from '@playwright/test';

test('scrubs an animation, pauses playback and exports the current frame', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('./');
  const timeline = page.getByRole('group', { name: 'Animation timeline' });
  await expect(timeline).toHaveCount(0);

  await page.locator('.preset-card', { hasText: 'Glitter Text' }).click();
  await expect(timeline).toBeVisible();
  const slider = page.getByRole('slider', { name: 'Animation time' });
  const play = page.locator('.zoom-strip button[aria-pressed]').first();
  await play.click();
  await expect(play).toHaveAttribute('aria-pressed', 'true');

  await slider.fill('0.5');
  await expect(play).toHaveAttribute('aria-pressed', 'false');
  await expect(timeline.locator('.motion-time')).toHaveText('1.0 / 2.0 s');
  await expect(slider).toHaveAttribute('aria-valuetext', '1.0 of 2.0 seconds');

  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export frame' }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/-1\.0s\.png$/);
  await expect(page.locator('.toast').last()).toContainText('Exported frame at 1.0 s');
  await expect(page.getByRole('button', { name: 'Export frame' })).toBeEnabled();

  await page.locator('.preset-card', { hasText: 'Chrome Classic' }).click();
  await expect(timeline).toHaveCount(0);
  await expect(play).toBeDisabled();
});
