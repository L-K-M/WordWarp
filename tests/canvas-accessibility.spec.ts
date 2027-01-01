import { expect, test, type Page } from '@playwright/test';


async function shrinkSelection(page: Page): Promise<void> {
  const size = () => page.evaluate(() => {
    const canvas = document.querySelector('#design-canvas');
    const outline = document.querySelector('.selection-outline');
    if (!(canvas instanceof HTMLCanvasElement) || !outline) throw new Error('Selection is missing');
    const rect = canvas.getBoundingClientRect();
    const points = (outline.getAttribute('points') ?? '').split(' ').map((pair) => pair.split(',').map(Number));
    const xs = points.map((point) => point[0]);
    const ys = points.map((point) => point[1]);
    return {
      width: ((Math.max(...xs) - Math.min(...xs)) / 1200) * rect.width,
      height: ((Math.max(...ys) - Math.min(...ys)) / 630) * rect.height,
    };
  });
  const initial = await size();
  const factor = Math.max(0.01, Math.min(40 / initial.width, 20 / initial.height));
  await page.getByRole('button', { name: 'Inspect', exact: true }).click();
  await expect(page.getByLabel('Inspector')).toBeVisible();
  const setRange = (label: string, value: number) => page
    .locator('.transform-section .range-field', { hasText: label })
    .locator('input')
    .evaluate((input, nextValue) => {
      if (!(input instanceof HTMLInputElement)) throw new Error('Range input is missing');
      const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
      descriptor?.set?.call(input, String(nextValue));
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    }, value);
  await setRange('Scale X', factor);
  await setRange('Scale Y', factor);
  await expect.poll(async () => (await size()).width).toBeLessThanOrEqual(44);
  await page.getByRole('button', { name: 'Inspect', exact: true }).click();
  await expect(page.getByLabel('Inspector')).not.toBeVisible();
  const finalSize = await size();
  expect(finalSize.width).toBeLessThanOrEqual(44);
  expect(finalSize.height).toBeLessThanOrEqual(44);
}

test.describe('canvas accessibility', () => {
  test('reaches the text editor and export by keyboard through skip links', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium');
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('./');
    await expect(page.locator('.render-artboard canvas')).toBeVisible();

    await page.keyboard.press('Tab');
    const skipEditor = page.getByRole('link', { name: 'Skip to text editor' });
    await expect(skipEditor).toBeFocused();
    await expect(skipEditor).toBeVisible();
    await page.keyboard.press('Enter');
    const content = page.getByLabel('Content');
    await expect(content).toBeFocused();
    await content.fill('Keyboard word');
    await expect(page.locator('.layer-main').filter({ hasText: 'Keyboard word' })).toBeVisible();

    await page.reload();
    await expect(page.locator('.render-artboard canvas')).toBeVisible();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    const skipExport = page.getByRole('link', { name: 'Skip to export' });
    await expect(skipExport).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('button', { name: /Export PNG/ })).toBeFocused();
  });

  test('edits, nudges and deletes from the focusable canvas with announcements', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium');
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('./');
    await expect(page.locator('.render-artboard canvas')).toBeVisible();

    const canvas = page.locator('#design-canvas');
    await expect(canvas).toHaveAttribute('role', 'application');
    await expect(canvas).toHaveAttribute('tabindex', '0');
    await expect(canvas).toHaveAttribute('aria-label', /1 layer.*Selected: WordWarp/);

    // Second skip link focuses the canvas.
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    await expect(canvas).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByRole('status').filter({ hasText: 'moved to' })).toContainText('WordWarp moved to');

    const outlineBefore = await page.locator('.selection-outline').getAttribute('points');
    await page.keyboard.press('ArrowRight');
    await expect.poll(() => page.locator('.selection-outline').getAttribute('points')).not.toBe(outlineBefore);

    // Enter opens the selected text for editing; Escape returns focus to the canvas without
    // losing the selection.
    await page.keyboard.press('Enter');
    await expect(page.getByLabel('Content')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(canvas).toBeFocused();
    await expect(page.locator('.layer-main').filter({ hasText: 'WordWarp' })).toHaveAttribute('aria-current', 'true');

    await page.keyboard.press('Delete');
    await expect(page.locator('.layer-list .layer-main')).toHaveCount(0);
    await expect(page.getByRole('status').filter({ hasText: 'Deleted' })).toBeVisible();
  });

  test('double-clicking a text layer edits it with the text selected', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium');
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('./');
    await expect(page.locator('.selection-outline')).toBeVisible();
    const box = (await page.locator('#design-canvas').boundingBox())!;
    await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2);
    const content = page.getByLabel('Content');
    await expect(content).toBeFocused();
    expect(await content.evaluate((field) => {
      if (!(field instanceof HTMLTextAreaElement)) return false;
      return field.selectionStart === 0 && field.selectionEnd === field.value.length;
    })).toBe(true);
    await page.keyboard.type('Typed');
    await expect(content).toHaveValue('Typed');
  });

  test('labels layer selection and visibility without contradictory state', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium');
    await page.goto('./');
    const layer = page.locator('.layer-main').first();
    await expect(layer).toHaveAttribute('aria-current', 'true');
    const visibility = page.locator('.layer-visibility').first();
    await expect(visibility).toHaveAttribute('aria-label', 'WordWarp visible');
    await expect(visibility).toHaveAttribute('aria-pressed', 'true');
    await visibility.click();
    await expect(visibility).toHaveAttribute('aria-pressed', 'false');
    await expect(visibility).toHaveAttribute('aria-label', 'WordWarp visible');
  });

  test('touch handles expose 44 CSS pixel hit targets', async ({ page }, testInfo) => {
    test.skip(!testInfo.project.name.startsWith('mobile-chromium'), 'Touch Chromium only');
    await page.goto('./');
    await expect(page.locator('[data-handle="se"] .handle-hit')).toBeAttached();
    const size = await page.locator('[data-handle="se"] .handle-hit').boundingBox();
    expect(size).not.toBeNull();
    expect(size!.width).toBeGreaterThanOrEqual(42);
  });

  test('double-click edits only the topmost unlocked text layer', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium');
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('./');
    await expect(page.locator('.selection-outline')).toBeVisible();

    // Locked text is selected but not opened for editing.
    await page.getByLabel('Lock layer').check();
    const box = (await page.locator('#design-canvas').boundingBox())!;
    await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2);
    await expect(page.getByLabel('Content')).not.toBeFocused();
    await page.getByLabel('Lock layer').uncheck();

    // A stamp on top of the text wins the double-click instead of opening the hidden text.
    await page.getByRole('button', { name: 'Add Stamp', exact: true }).click();
    await page.locator('.stamp-choice', { hasText: /^Bolt$/ }).click();
    await expect(page.getByLabel('Shape')).toHaveValue('bolt');
    await page.locator('details.metadata-section summary', { hasText: 'Exact position & transform' }).click();
    await page.getByLabel('Position X').fill('600');
    await page.getByLabel('Position Y').fill('315');
    await page.keyboard.press('Tab');
    await expect.poll(async () => {
      const outline = await page.locator('.selection-outline').boundingBox();
      const canvas = await page.locator('#design-canvas').boundingBox();
      if (!outline || !canvas) return Number.POSITIVE_INFINITY;
      return Math.hypot(
        outline.x + outline.width / 2 - (canvas.x + canvas.width / 2),
        outline.y + outline.height / 2 - (canvas.y + canvas.height / 2),
      );
    }).toBeLessThan(3);
    const currentBox = (await page.locator('#design-canvas').boundingBox())!;
    await page.mouse.dblclick(currentBox.x + currentBox.width / 2, currentBox.y + currentBox.height / 2);
    await expect(page.getByLabel('Shape')).toHaveValue('bolt');
    await expect(page.getByLabel('Content')).toHaveCount(0);
  });

  test('a touch in the middle of a small layer moves it', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'mobile-chromium', 'Touch Chromium only');
    await page.goto('./');
    await expect(page.locator('.selection-outline')).toBeVisible();
    await shrinkSelection(page);

    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
    const canvasBox = (await page.locator('#design-canvas').boundingBox())!;
    const pointsOf = async () => (await page.locator('.selection-outline').getAttribute('points'))!
      .split(' ').map((pair) => pair.split(',').map(Number) as [number, number]);
    const before = await pointsOf();
    const centre = before.reduce((sum, point) => [sum[0] + point[0] / 4, sum[1] + point[1] / 4], [0, 0]);
    const startX = canvasBox.x + (centre[0] / 1200) * canvasBox.width;
    const startY = canvasBox.y + (centre[1] / 630) * canvasBox.height;
    const moveX = 60;
    const moveY = 40;
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ id: 1, x: startX, y: startY, radiusX: 2, radiusY: 2, force: 1 }],
    });
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ id: 1, x: startX + moveX, y: startY + moveY, radiusX: 2, radiusY: 2, force: 1 }],
    });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    const expectedX = (moveX / canvasBox.width) * 1200;
    const expectedY = (moveY / canvasBox.height) * 630;
    await expect.poll(async () => (await pointsOf())[0][0]).toBeCloseTo(before[0][0] + expectedX, 0);
    const after = await pointsOf();
    for (const [index, point] of after.entries()) {
      expect(Math.abs(point[0] - before[index][0] - expectedX)).toBeLessThan(1.5);
      expect(Math.abs(point[1] - before[index][1] - expectedY)).toBeLessThan(1.5);
    }
    await cdp.detach();
  });

  test('the nearest handle takes an overlapping touch on a small layer', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'mobile-chromium', 'Touch Chromium only');
    await page.goto('./');
    await expect(page.locator('.selection-outline')).toBeVisible();
    await shrinkSelection(page);

    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
    const pointsOf = async () => (await page.locator('.selection-outline').getAttribute('points'))!
      .split(' ').map((pair) => pair.split(',').map(Number) as [number, number]);
    const before = await pointsOf();
    const handle = (await page.locator('[data-handle="nw"] .handle-glyph').boundingBox())!;
    const startX = handle.x + handle.width / 2;
    const startY = handle.y + handle.height / 2;
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ id: 1, x: startX, y: startY, radiusX: 2, radiusY: 2, force: 1 }],
    });
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ id: 1, x: startX - 10, y: startY - 8, radiusX: 2, radiusY: 2, force: 1 }],
    });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    const distance = (a: [number, number], b: [number, number]) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    await expect.poll(async () => distance((await pointsOf())[0], before[0])).toBeGreaterThan(2);
    const after = await pointsOf();
    expect(distance(after[2], before[2])).toBeLessThan(0.75);
    await cdp.detach();
  });

  test('announces a held nudge once after a pause', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium');
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('./');
    const canvas = page.locator('#design-canvas');
    await expect(canvas).toBeVisible();
    await canvas.focus();
    const live = page.locator('.sr-only[role="status"]').nth(1);
    await expect(live).toHaveText('');
    await page.evaluate(() => {
      const node = document.querySelectorAll('.sr-only[role="status"]')[1];
      const announcements: string[] = [];
      (window as unknown as { __announcements: string[] }).__announcements = announcements;
      new MutationObserver(() => {
        const text = (node.textContent ?? '').trim();
        if (text && announcements.at(-1) !== text) announcements.push(text);
      }).observe(node, { subtree: true, childList: true, characterData: true });
    });

    await page.evaluate(async () => {
      const canvasNode = document.getElementById('design-canvas')!;
      for (let index = 0; index < 10; index += 1) {
        canvasNode.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
    });
    expect((await live.textContent())?.trim()).toBe('');
    await expect(live).toContainText('moved to', { timeout: 2000 });
    const announcements = await page.evaluate(() => (window as unknown as { __announcements: string[] }).__announcements);
    expect(announcements).toHaveLength(1);
  });

  test('undo and redo announce only when history moves', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium');
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('./');
    const live = page.locator('.sr-only[role="status"]').nth(1);
    await expect(live).toHaveText('');
    await page.keyboard.press('Control+z');
    await page.waitForTimeout(80);
    expect((await live.textContent())?.trim()).toBe('');
    await page.keyboard.press('Control+Shift+z');
    await page.waitForTimeout(80);
    expect((await live.textContent())?.trim()).toBe('');

    // Undo while a drag transaction is open is refused by the store and must not announce.
    const box = (await page.locator('#design-canvas').boundingBox())!;
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.mouse.move(cx + 20, cy, { steps: 2 });
    await page.keyboard.press('Control+z');
    await page.waitForTimeout(80);
    expect((await live.textContent())?.trim()).toBe('');
    await page.mouse.up();
    await page.keyboard.press('Control+z');
    await expect(live).toHaveText('Undid last change');
    await page.keyboard.press('Control+Shift+z');
    await expect(live).toHaveText('Redid last change');
  });

  test('focuses the text editor on mobile when the inspector starts closed', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'mobile-chromium', 'Touch Chromium only');
    await page.goto('./');
    const inspector = page.getByLabel('Inspector');
    await expect(inspector).not.toBeVisible();

    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await expect(page.getByRole('link', { name: 'Skip to canvas' })).toBeFocused();
    await page.keyboard.press('Enter');
    const canvas = page.locator('#design-canvas');
    await expect(canvas).toBeFocused();
    await page.keyboard.press('Enter');
    const content = page.getByLabel('Content');
    await expect(content).toBeFocused();
    expect(await content.evaluate((field) => {
      if (!(field instanceof HTMLTextAreaElement)) return false;
      return field.selectionStart === 0 && field.selectionEnd === field.value.length;
    })).toBe(true);
    await expect(inspector).toBeVisible();

    await page.reload();
    await expect(page.locator('#design-canvas')).toBeAttached();
    await expect(page.getByLabel('Inspector')).not.toBeVisible();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('link', { name: 'Skip to text editor' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByLabel('Content')).toBeFocused();
  });
});
