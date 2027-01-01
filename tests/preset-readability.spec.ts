import { expect, test, type Locator } from '@playwright/test';

/**
 * Presets whose recipes were repaired for transparent, light and dark grounds. The contrast check
 * measures the real rendered card image: pixels with alpha >= 64 are letter pixels (face, outline
 * or glow), and a ground pass means enough of those composite to a colour at least 3:1 away from
 * white (#fff) and dark (#111827), while the transparent ground means enough are at least half
 * opaque rather than washed out.
 */
const REPAIRED_PRESETS = [
  'Neon Grid', 'Laser Beam', 'Lollipop', 'Galaxy Spiral', 'Black Hole',
  'Web 2.0 Gloss', 'Letterpress', 'Frosted Glass', 'VHS Title Card',
  'Liquid Glass', 'Prism Glass', 'Frosted Ice', 'Ghost', 'Starfield', 'Turbine',
];

const MIN_TRANSPARENT_SHARE = 0.5;
const MIN_GROUND_SHARE = 0.1;

async function groundShares(cardImage: Locator) {
  return cardImage.evaluate(async (node) => {
    const image = new Image();
    image.src = (node as HTMLImageElement).src;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Expected a 2D canvas');
    context.drawImage(image, 0, 0);
    const data = context.getImageData(0, 0, canvas.width, canvas.height).data;
    const linear = (channel: number) => {
      const value = channel / 255;
      return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    };
    const luminance = (red: number, green: number, blue: number) =>
      0.2126 * linear(red) + 0.7152 * linear(green) + 0.0722 * linear(blue);
    const contrast = (left: number, right: number) =>
      (Math.max(left, right) + 0.05) / (Math.min(left, right) + 0.05);
    const white = luminance(255, 255, 255);
    const dark = luminance(17, 24, 39);
    let letters = 0;
    let solid = 0;
    let whiteHits = 0;
    let darkHits = 0;
    for (let index = 0; index < data.length; index += 4) {
      const alpha = data[index + 3];
      if (alpha < 64) continue;
      letters += 1;
      if (alpha >= 128) solid += 1;
      const opacity = alpha / 255;
      const composite = (ground: number, channel: number) =>
        channel * opacity + ground * (1 - opacity);
      const overWhite = luminance(
        composite(255, data[index]),
        composite(255, data[index + 1]),
        composite(255, data[index + 2]),
      );
      const overDark = luminance(
        composite(17, data[index]),
        composite(24, data[index + 1]),
        composite(39, data[index + 2]),
      );
      if (contrast(overWhite, white) >= 3) whiteHits += 1;
      if (contrast(overDark, dark) >= 3) darkHits += 1;
    }
    return {
      letters,
      transparent: solid / Math.max(1, letters),
      white: whiteHits / Math.max(1, letters),
      dark: darkHits / Math.max(1, letters),
    };
  });
}

test('keeps every repaired preset legible on transparent, white and dark grounds', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('./');
  await page.waitForSelector('.preset-card');

  for (const name of REPAIRED_PRESETS) {
    await page.locator('#preset-search').fill(name);
    const image = page.locator('.preset-card').first().locator('.preset-preview img');
    await image.scrollIntoViewIfNeeded();
    await expect(image).toBeVisible({ timeout: 20_000 });
    const shares = await groundShares(image);
    expect(shares.letters, `${name} draws letter pixels`).toBeGreaterThan(500);
    expect(
      shares.transparent,
      `${name} transparent share ${shares.transparent.toFixed(2)}`,
    ).toBeGreaterThanOrEqual(MIN_TRANSPARENT_SHARE);
    expect(shares.white, `${name} white contrast share ${shares.white.toFixed(2)}`)
      .toBeGreaterThanOrEqual(MIN_GROUND_SHARE);
    expect(shares.dark, `${name} dark contrast share ${shares.dark.toFixed(2)}`)
      .toBeGreaterThanOrEqual(MIN_GROUND_SHARE);
  }
});
