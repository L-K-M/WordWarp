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

  test('re-bases a pinch when a third finger replaces one of the pair', async ({ page }, testInfo) => {
    const supported = testInfo.project.name === 'chromium' || testInfo.project.name === 'mobile-chromium';
    test.skip(!supported);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 3 });
    await page.goto('./');
    await expect(page.locator('.render-artboard canvas')).toBeVisible();

    const sendTouch = (type: 'touchStart' | 'touchMove' | 'touchEnd', points: Array<[number, number, number]>) => cdp.send(
      'Input.dispatchTouchEvent',
      {
        type,
        touchPoints: points.map(([id, x, y]) => ({ id, x, y, radiusX: 2, radiusY: 2, force: 1 })),
      },
    );

    const box = await artboardBox(page);
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    const initial = await viewportState(page);

    await sendTouch('touchStart', [[1, cx - 40, cy], [2, cx + 40, cy]]);
    await sendTouch('touchMove', [[1, cx - 80, cy], [2, cx + 80, cy]]);
    await expect.poll(async () => Number.parseFloat((await viewportState(page)).zoom))
      .toBeGreaterThan(Number.parseFloat(initial.zoom) * 1.5);
    const zoomed = await viewportState(page);

    // A third finger lands near the second, then the first lifts. The remaining pair is only 25 px
    // apart, so continuing with the old 80 px baseline would collapse the zoom.
    await sendTouch('touchStart', [[1, cx - 80, cy], [2, cx + 80, cy], [3, cx + 55, cy]]);
    await sendTouch('touchEnd', [[1, cx - 80, cy]]);
    await sendTouch('touchMove', [[2, cx + 100, cy], [3, cx + 75, cy]]);
    await expect.poll(async () => (await viewportState(page)).left).toBeCloseTo(zoomed.left + 20, 1);
    const after = await viewportState(page);
    expect(after.zoom).toBe(zoomed.zoom);
    expect(after.top).toBeCloseTo(zoomed.top, 1);
    await sendTouch('touchEnd', []);
  });

  test('handles Safari trackpad gesture events without zooming the page', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium');
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('./');
    await expect(page.locator('.render-artboard canvas')).toBeVisible();

    const box = await artboardBox(page);
    const pointerX = box.x + box.width * 0.25;
    const pointerY = box.y + box.height * 0.3;
    const pointUnderPointer = async () => {
      const rect = await artboardBox(page);
      return { x: (pointerX - rect.x) / rect.width, y: (pointerY - rect.y) / rect.height };
    };
    const before = await pointUnderPointer();
    const dispatchGesture = (type: string, scale: number) => page.evaluate(({ type, scale, pointerX, pointerY }) => {
      const viewport = document.querySelector('.canvas-viewport');
      if (!viewport) throw new Error('Viewport is missing');
      const event = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperties(event, {
        scale: { value: scale },
        clientX: { value: pointerX },
        clientY: { value: pointerY },
      });
      return !viewport.dispatchEvent(event);
    }, { type, scale, pointerX, pointerY });

    expect(await dispatchGesture('gesturestart', 1)).toBe(true);
    expect(await dispatchGesture('gesturechange', 1.5)).toBe(true);
    await expect.poll(async () => (await viewportState(page)).zoom).toBe('150%');
    const at150 = await pointUnderPointer();
    expect(Math.abs(at150.x - before.x)).toBeLessThan(0.01);
    expect(Math.abs(at150.y - before.y)).toBeLessThan(0.01);

    expect(await dispatchGesture('gesturechange', 2)).toBe(true);
    await expect.poll(async () => (await viewportState(page)).zoom).toBe('200%');
    const at200 = await pointUnderPointer();
    expect(Math.abs(at200.x - before.x)).toBeLessThan(0.01);
    expect(Math.abs(at200.y - before.y)).toBeLessThan(0.01);
    expect(await dispatchGesture('gestureend', 2)).toBe(true);

    // A new gesture starts from the current zoom rather than the previous gesture's baseline.
    expect(await dispatchGesture('gesturestart', 1)).toBe(true);
    expect(await dispatchGesture('gesturechange', 0.5)).toBe(true);
    await expect.poll(async () => (await viewportState(page)).zoom).toBe('100%');
    expect(await dispatchGesture('gestureend', 0.5)).toBe(true);
  });

  test('ignores concurrent Safari gesture events during a two-finger touch', async ({ page }, testInfo) => {
    const supported = testInfo.project.name === 'chromium' || testInfo.project.name === 'mobile-chromium';
    test.skip(!supported);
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
    const dispatchGesture = (type: string, scale: number, clientX: number, clientY: number) => page.evaluate(
      ({ type, scale, clientX, clientY }) => {
        const viewport = document.querySelector('.canvas-viewport');
        if (!viewport) throw new Error('Viewport is missing');
        const event = new Event(type, { bubbles: true, cancelable: true });
        Object.defineProperties(event, {
          scale: { value: scale },
          clientX: { value: clientX },
          clientY: { value: clientY },
        });
        return !viewport.dispatchEvent(event);
      },
      { type, scale, clientX, clientY },
    );

    const runPinch = async (withGestures: boolean) => {
      await page.getByRole('button', { name: 'Reset', exact: true }).click();
      await expect.poll(async () => (await viewportState(page)).zoom).toBe('100%');
      const box = await artboardBox(page);
      const cx = box.x + box.width / 2;
      const cy = box.y + box.height / 2;
      const settle = () => page.evaluate(() => new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }));
      await sendTouch('touchStart', [[1, cx - 30, cy], [2, cx + 30, cy]]);
      if (withGestures) expect(await dispatchGesture('gesturestart', 1, cx, cy)).toBe(true);
      await settle();
      await sendTouch('touchMove', [[1, cx - 50, cy - 20], [2, cx + 50, cy + 20]]);
      await settle();
      if (withGestures) expect(await dispatchGesture('gesturechange', 1.8, cx + 40, cy + 30)).toBe(true);
      await settle();
      await sendTouch('touchMove', [[1, cx - 20, cy - 5], [2, cx + 80, cy + 35]]);
      await settle();
      if (withGestures) expect(await dispatchGesture('gesturechange', 0.5, cx - 80, cy + 60)).toBe(true);
      await settle();
      await sendTouch('touchEnd', []);
      if (withGestures) expect(await dispatchGesture('gestureend', 0.5, cx, cy)).toBe(true);
      await settle();
      return viewportState(page);
    };

    const plain = await runPinch(false);
    const withGestures = await runPinch(true);
    expect(withGestures.zoom).toBe(plain.zoom);
    expect(withGestures.left).toBeCloseTo(plain.left, 1);
    expect(withGestures.top).toBeCloseTo(plain.top, 1);

    // Safari can send one more gesturechange after a finger lifts without a new gesturestart;
    // its cumulative scale must not zoom a second time.
    await page.getByRole('button', { name: 'Reset', exact: true }).click();
    await expect.poll(async () => (await viewportState(page)).zoom).toBe('100%');
    const box = await artboardBox(page);
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    await sendTouch('touchStart', [[1, cx - 30, cy], [2, cx + 30, cy]]);
    expect(await dispatchGesture('gesturechange', 1.8, cx, cy)).toBe(true);
    await sendTouch('touchEnd', [[1, cx - 30, cy]]);
    expect(await dispatchGesture('gesturechange', 1.8, cx, cy)).toBe(true);
    expect(await dispatchGesture('gestureend', 1.8, cx, cy)).toBe(true);
    await page.evaluate(() => new Promise<void>((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
    }));
    await expect.poll(async () => (await viewportState(page)).zoom).toBe('100%');
    await sendTouch('touchEnd', []);
  });
});
