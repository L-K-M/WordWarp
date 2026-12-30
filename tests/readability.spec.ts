import { expect, test } from '@playwright/test';

function contrast(foreground: string, background: string): number {
  const parse = (value: string) => {
    const trimmed = value.trim();
    const hex = trimmed.match(/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
    if (hex) return hex.slice(1).map((channel) => Number.parseInt(channel, 16));
    const rgb = trimmed.match(/^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/i);
    if (rgb) return rgb.slice(1).map(Number);
    throw new Error(`Unparseable colour: ${value}`);
  };
  const luminance = (value: string) => {
    const [red, green, blue] = parse(value).map((channel) => {
      const normalized = channel / 255;
      return normalized <= 0.03928 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  };
  const first = luminance(foreground);
  const second = luminance(background);
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}

test.describe('readability and control state', () => {
  test.skip(({ browserName, isMobile }) => browserName !== 'chromium' || isMobile, 'Desktop Chromium only');

  test('every candy flavour keeps at least 4.5:1 across its gradient', async ({ page }) => {
    await page.goto('./');
    await expect(page.getByRole('button', { name: 'WordWarp Your Gooey Type Lab' })).toBeVisible();
    const ratios = await page.evaluate(() => {
      const probes = [
        ['orb', ['grape', 'berry', 'cherry', 'tangerine', 'sun', 'lime', 'aqua']],
        ['bean', ['0', '1', '2', '3', '4', '5', '6']],
      ] as const;
      return probes.flatMap(([kind, flavours]) =>
        flavours.map((flavour) => {
          const node = document.createElement('span');
          node.className = `${kind} ${kind}-${flavour}`;
          node.textContent = 'Word';
          document.body.append(node);
          const styles = getComputedStyle(node);
          const stops = [styles.getPropertyValue(`--${kind}-hi`), styles.getPropertyValue(`--${kind}`), styles.getPropertyValue(`--${kind}-lo`)]
            .map((value) => value.trim());
          const result = { name: node.className, color: styles.color, stops };
          node.remove();
          return result;
        }),
      );
    });

    for (const item of ratios) {
      for (const stop of item.stops) {
        expect(stop, `${item.name} is missing a gradient stop`).toMatch(/^#[0-9a-f]{6}$/i);
        expect(contrast(item.color, stop), `${item.name} text on ${stop}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  test('small labels and inspector metadata meet the type floor', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('./');
    await expect(page.getByRole('button', { name: 'WordWarp Your Gooey Type Lab' })).toBeVisible();

    const size = async (selector: string) =>
      Number.parseFloat(await page.locator(selector).first().evaluate((node) => getComputedStyle(node).fontSize));

    expect(await size('.preset-meta small')).toBeGreaterThanOrEqual(12);
    expect(await size('.metadata-field')).toBeGreaterThanOrEqual(13);
    await page.getByRole('button', { name: 'Add Stamp', exact: true }).click();
    expect(await size('.stamp-group h3')).toBeGreaterThanOrEqual(11);
    expect(await size('.stamp-choice')).toBeGreaterThanOrEqual(12);
    await page.keyboard.press('Escape');
    await page.getByRole('tab', { name: 'Canvas', exact: true }).click();
    expect(await size('.background-swatch')).toBeGreaterThanOrEqual(12);
  });

  test('exposes pressed state and group roles for filters and layers', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('./');
    await expect(page.getByRole('button', { name: 'WordWarp Your Gooey Type Lab' })).toBeVisible();

    const categories = page.getByRole('group', { name: 'Preset categories' });
    await expect(categories).toBeVisible();
    const all = categories.getByRole('button', { name: 'All', exact: true });
    const metal = categories.getByRole('button', { name: 'Metal', exact: true });
    await expect(all).toHaveAttribute('aria-pressed', 'true');
    await expect(metal).toHaveAttribute('aria-pressed', 'false');
    await metal.click();
    await expect(metal).toHaveAttribute('aria-pressed', 'true');
    await expect(all).toHaveAttribute('aria-pressed', 'false');

    await expect(page.getByRole('group', { name: 'Canvas tools' })).toBeVisible();
    await expect(page.getByRole('group', { name: 'Layer actions' })).toBeVisible();
    const layer = page.locator('.layer-main').first();
    await expect(layer).toHaveAttribute('aria-current', 'true');
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('Escape');
    await expect(layer).not.toHaveAttribute('aria-current', 'true');
    await layer.click();
    await expect(layer).toHaveAttribute('aria-current', 'true');
  });
});
