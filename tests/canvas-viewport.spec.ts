import { expect, test, type Page } from '@playwright/test';

async function artboardBox(page: Page) {
  const box = await page.locator('.render-artboard canvas').boundingBox();
  if (!box) throw new Error('Canvas is not laid out');
  return box;
}

async function viewportState(page: Page) {
  return page.evaluate(() => {
    const wrap = document.querySelector('.artboard-wrap');
    const zoom = document.querySelector('.zoom-strip output');
    if (!wrap || !zoom) throw new Error('Canvas chrome is missing');
    const rect = wrap.getBoundingClientRect();
    return {
      zoom: zoom.textContent?.trim() ?? '',
      left: rect.left,
      top: rect.top,
      width: rect.width,
      height: rect.height,
    };
  });
}

test.describe('canvas viewport gestures', () => {
  test('zooms around the pointer with Ctrl+wheel and pans with the wheel', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium');
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('./');
    await expect(page.locator('.render-artboard canvas')).toBeVisible();

    const box = await artboardBox(page);
    const pointerX = box.x + box.width * 0.3;
    const pointerY = box.y + box.height * 0.4;
    const pointUnderPointer = async () => {
      const rect = await artboardBox(page);
      return { x: (pointerX - rect.x) / rect.width, y: (pointerY - rect.y) / rect.height };
    };
    const before = await pointUnderPointer();

    await page.mouse.move(pointerX, pointerY);
    await page.keyboard.down('Control');
    await page.mouse.wheel(0, -120);
    await page.keyboard.up('Control');

    await expect.poll(async () => (await viewportState(page)).zoom).not.toBe('100%');
    const zoomed = await viewportState(page);
    expect(zoomed.zoom).toBe('127%');
    // The document point under the cursor stays under the cursor while zooming.
    const after = await pointUnderPointer();
    expect(Math.abs(after.x - before.x)).toBeLessThan(0.01);
    expect(Math.abs(after.y - before.y)).toBeLessThan(0.01);

    // Plain wheel scrolls the viewport (pan), leaving zoom alone.
    await page.mouse.wheel(0, 150);
    await expect.poll(async () => (await viewportState(page)).top).toBeLessThan(zoomed.top - 100);
    const panned = await viewportState(page);
    expect(panned.zoom).toBe(zoomed.zoom);
    expect(panned.left).toBeCloseTo(zoomed.left, 3);

    await page.getByRole('button', { name: 'Fit', exact: true }).click();
    await expect.poll(async () => (await viewportState(page)).zoom).not.toBe('127%');
  });

  test('pinches to zoom and pans with two fingers without stranding a drag', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium');
    await page.setViewportSize({ width: 1440, height: 900 });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 2 });
    await page.goto('./');
    await expect(page.locator('.render-artboard canvas')).toBeVisible();

    const sendTouch = (type: 'touchStart' | 'touchMove' | 'touchEnd', points: Array<[number, number, number]>) => cdp.send(
      'Input.dispatchTouchEvent',
      {
        type,
        touchPoints: points.map(([id, x, y]) => ({ id, x, y, radiusX: 2, radiusY: 2, force: 1 })),
      },
    );

    const outline = () => page.locator('.selection-outline').getAttribute('points');
    const before = await outline();
    const box = await artboardBox(page);
    const centerX = box.x + box.width / 2;
    const centerY = box.y + box.height / 2;

    // One finger drags the element, opening a transform transaction, then a second finger lands.
    // The drag must roll back rather than stay open and block undo.
    await sendTouch('touchStart', [[1, centerX, centerY]]);
    await sendTouch('touchMove', [[1, centerX + 24, centerY + 10]]);
    await expect.poll(outline).not.toEqual(before);

    await sendTouch('touchStart', [[1, centerX + 24, centerY + 10], [2, centerX + 64, centerY + 10]]);
    await expect.poll(outline).toEqual(before);
    await sendTouch('touchMove', [[1, centerX - 16, centerY + 10], [2, centerX + 104, centerY + 10]]);
    await sendTouch('touchEnd', []);
    await expect(page.locator('.zoom-strip output')).toHaveText('300%');

    // Undo is not blocked by a stranded transaction; the drag was cancelled, so it is still empty.
    await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled();

    // Two stationary fingers moved together pan the artboard without changing zoom.
    const zoomed = await viewportState(page);
    const zoomedBox = await artboardBox(page);
    const startX = zoomedBox.x + zoomedBox.width / 2;
    const startY = zoomedBox.y + zoomedBox.height / 2;
    await sendTouch('touchStart', [[1, startX - 30, startY], [2, startX + 30, startY]]);
    await sendTouch('touchMove', [[1, startX + 20, startY + 20], [2, startX + 80, startY + 20]]);
    await sendTouch('touchEnd', []);
    await expect.poll(async () => (await viewportState(page)).left).toBeCloseTo(zoomed.left + 50, 1);
    const panned = await viewportState(page);
    expect(panned.zoom).toBe(zoomed.zoom);
    expect(panned.top).toBeCloseTo(zoomed.top + 20, 1);
  });
});
