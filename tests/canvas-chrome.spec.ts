import { expect, test } from '@playwright/test';

test.describe('canvas chrome', () => {
  test.skip(({ browserName, isMobile }) => browserName !== 'chromium' || isMobile, 'Desktop Chromium only');

  test('keeps the size label clear of Add Stamp at every desktop width', async ({ page }) => {
    for (const [width, height] of [[768, 1024], [1024, 768], [1280, 800], [1440, 900]] as const) {
      await page.setViewportSize({ width, height });
      await page.goto('./');
      await expect(page.getByRole('button', { name: 'Add Stamp', exact: true })).toBeVisible();

      const layout = await page.evaluate(() => {
        const rect = (selector: string) => {
          const node = document.querySelector(selector);
          if (!node) throw new Error(`Missing ${selector}`);
          return node.getBoundingClientRect();
        };
        const toolbar = rect('.canvas-toolbar');
        // Measure the Stamp button itself: the tool group can report a narrower box while its
        // unshrunken buttons overflow it, which is exactly how the label used to collide.
        const stamp = rect('.tool-group button:last-child');
        const status = rect('.canvas-status');
        return {
          toolsRight: stamp.right,
          statusLeft: status.left,
          statusRight: status.right,
          toolbarRight: toolbar.right,
          statusText: document.querySelector('.canvas-status')!.textContent ?? '',
        };
      });

      expect(layout.statusLeft, `size label overlaps Add Stamp at ${width}px`)
        .toBeGreaterThanOrEqual(layout.toolsRight + 4);
      expect(layout.statusRight, `size label escapes the toolbar at ${width}px`)
        .toBeLessThanOrEqual(layout.toolbarRight);
      expect(layout.statusText).toContain('1200 × 630 · Transparent');
    }
  });

  test('removes the hardcoded rulers and resets zoom without promising actual size', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('./');
    await expect(page.locator('.canvas-rulers')).toHaveCount(0);

    const zoom = page.locator('.zoom-strip output');
    const artboard = page.locator('.render-artboard');
    await expect(zoom).toHaveText('100%');
    const initialWidth = Math.round((await artboard.boundingBox())!.width);
    const canvasWidth = await page.locator('.render-artboard canvas').evaluate((node) => Number(node.getAttribute('width')));

    const reset = page.getByRole('button', { name: 'Reset', exact: true });
    await expect(reset).toBeVisible();
    // The zoom is relative to the artboard wrap, not physical canvas pixels: at 100% a 1200px
    // canvas measures ~340 CSS px here. A button that claimed 1:1 or actual size would be lying,
    // so the test rejects those labels and checks that Reset restores the measured width.
    expect(`${await reset.innerText()} ${await reset.getAttribute('title')}`).not.toMatch(/1:1|actual size/i);
    expect(initialWidth).not.toBe(canvasWidth);
    await page.getByRole('button', { name: 'Zoom in' }).click();
    await expect(zoom).toHaveText('110%');
    await expect.poll(async () => Math.round((await artboard.boundingBox())!.width)).toBeGreaterThan(initialWidth);
    await reset.click();
    await expect(zoom).toHaveText('100%');
    await expect.poll(async () => Math.round((await artboard.boundingBox())!.width)).toBe(initialWidth);
  });

  test('gives every zoom strip button a touch target and fits the strip at 360px', async ({ page }) => {
    for (const width of [390, 360]) {
      await page.setViewportSize({ width, height: 760 });
      await page.goto('./');
      const metrics = await page.evaluate(() => {
        const strip = document.querySelector('.zoom-strip');
        if (!strip) throw new Error('Missing zoom strip');
        const buttons = [...strip.querySelectorAll('button')].filter((button) => {
          const styles = getComputedStyle(button);
          return styles.display !== 'none' && styles.visibility !== 'hidden' && button.getBoundingClientRect().width > 0;
        }).map((button) => {
          const bounds = button.getBoundingClientRect();
          return {
            label: button.getAttribute('aria-label') || button.textContent?.trim() || 'button',
            width: bounds.width,
            height: bounds.height,
            left: bounds.left,
            right: bounds.right,
          };
        });
        const rect = strip.getBoundingClientRect();
        return { buttons, stripLeft: rect.left, stripRight: rect.right, scrollWidth: strip.scrollWidth, clientWidth: strip.clientWidth };
      });
      expect(metrics.buttons.length).toBe(5);
      for (const button of metrics.buttons) {
        expect(button.width, `${button.label} width at ${width}px`).toBeGreaterThanOrEqual(44);
        expect(button.height, `${button.label} height at ${width}px`).toBeGreaterThanOrEqual(44);
        expect(button.left, `${button.label} starts inside the strip at ${width}px`).toBeGreaterThanOrEqual(metrics.stripLeft - 0.5);
        expect(button.right, `${button.label} ends inside the strip at ${width}px`).toBeLessThanOrEqual(metrics.stripRight + 0.5);
      }
      expect(metrics.scrollWidth, `zoom strip scrolls sideways at ${width}px`).toBeLessThanOrEqual(metrics.clientWidth + 1);
    }
  });

  test('fits the background heading inside its card', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('./');
    await page.getByRole('tab', { name: 'Canvas', exact: true }).click();
    const heading = page.locator('.background-section h2');
    await expect(heading).toContainText('Transparent');
    const fits = await heading.evaluate((node) => node.scrollWidth <= node.clientWidth + 1);
    expect(fits).toBe(true);
  });
});
