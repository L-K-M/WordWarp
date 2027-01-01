import { expect, test } from '@playwright/test';

test.describe('canvas hand', () => {
  test('renders the preview at displayed resolution and follows zoom', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium');
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('./');
    await expect(page.locator('.render-artboard canvas')).toBeVisible();

    const measure = () => page.locator('.render-artboard canvas').evaluate((node) => {
      if (!(node instanceof HTMLCanvasElement)) throw new Error('Expected a canvas');
      const rect = node.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      return { backingWidth: node.width, cssWidth: rect.width, dpr };
    });

    // The document is 1200 wide but the artboard is displayed much smaller at this viewport. The
    // preview should spend pixels on what is displayed, not on the full document resolution.
    const initial = await measure();
    expect(initial.backingWidth).toBeLessThan(600);
    expect(Math.abs(initial.backingWidth - initial.cssWidth * initial.dpr)).toBeLessThanOrEqual(3);

    await page.getByRole('button', { name: 'Zoom in' }).click();
    await page.getByRole('button', { name: 'Zoom in' }).click();
    await expect.poll(async () => (await measure()).backingWidth).toBeGreaterThan(initial.backingWidth * 1.15);
    // The artboard animates its CSS scale over 120 ms while the canvas redraws at the committed
    // zoom immediately, so wait for the displayed width to catch up before comparing the two.
    await expect.poll(async () => {
      const zoomed = await measure();
      return Math.abs(zoomed.backingWidth - zoomed.cssWidth * zoomed.dpr);
    }).toBeLessThanOrEqual(3);
  });
});


test('maps a drag through the artboard rectangle after the layout changes', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('./');
  await expect(page.locator('.selection-outline')).toBeVisible();

  const canvas = page.locator('.render-artboard canvas');
  const first = (await canvas.boundingBox())!;
  const outline = page.locator('.selection-outline');
  const topLeft = async () => {
    const points = (await outline.getAttribute('points'))!;
    return points.split(' ')[0].split(',').map(Number) as [number, number];
  };
  const before = await topLeft();

  const startX = first.x + first.width / 2;
  const startY = first.y + first.height / 2;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX + 12, startY, { steps: 2 });
  await page.waitForTimeout(40);

  await page.setViewportSize({ width: 1024, height: 768 });
  const second = (await canvas.boundingBox())!;
  expect(Math.abs(second.x - first.x)).toBeGreaterThan(5);
  const endX = second.x + second.width / 2 + 34;
  const endY = second.y + second.height / 2;
  await page.mouse.move(endX, endY, { steps: 3 });
  await page.mouse.up();

  const toCanvas = (box: { x: number; y: number; width: number; height: number }, x: number, y: number) => [
    ((x - box.x) / box.width) * 1200,
    ((y - box.y) / box.height) * 630,
  ];
  const start = toCanvas(first, startX, startY);
  const end = toCanvas(second, endX, endY);
  const expectedX = before[0] + end[0] - start[0];
  const expectedY = before[1] + end[1] - start[1];
  await expect.poll(async () => Math.abs((await topLeft())[0] - expectedX)).toBeLessThan(2);
  await expect.poll(async () => Math.abs((await topLeft())[1] - expectedY)).toBeLessThan(2);
});

test('commits the queued move when pointer capture is lost', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('./');
  await expect(page.locator('.selection-outline')).toBeVisible();
  await page.evaluate(() => {
    const testWindow = window as unknown as { __dragPointerId: number };
    testWindow.__dragPointerId = 0;
    document.querySelector('.render-artboard canvas')!.addEventListener('pointerdown', (event) => {
      testWindow.__dragPointerId = (event as PointerEvent).pointerId;
    }, true);
  });

  const canvas = page.locator('.render-artboard canvas');
  const box = (await canvas.boundingBox())!;
  const outline = page.locator('.selection-outline');
  const topLeft = async () => {
    const points = (await outline.getAttribute('points'))!;
    return points.split(' ')[0].split(',').map(Number) as [number, number];
  };
  const before = await topLeft();
  const centreX = box.x + box.width / 2;
  const centreY = box.y + box.height / 2;
  await page.mouse.move(centreX, centreY);
  await page.mouse.down();

  await page.evaluate(({ x, y }) => {
    const testWindow = window as unknown as { __dragPointerId: number };
    const target = document.querySelector('.render-artboard canvas')!;
    const pointerId = testWindow.__dragPointerId;
    target.dispatchEvent(new PointerEvent('pointermove', {
      bubbles: true, pointerId, pointerType: 'mouse', isPrimary: true, buttons: 1,
      clientX: x, clientY: y, altKey: true,
    }));
    target.dispatchEvent(new PointerEvent('lostpointercapture', { bubbles: true, pointerId }));
  }, { x: centreX + 60, y: centreY });
  await page.mouse.up();

  const expectedX = before[0] + (60 / box.width) * 1200;
  await expect.poll(async () => (await topLeft())[0]).toBeCloseTo(expectedX, 0);
  expect(Math.abs((await topLeft())[0] - expectedX)).toBeLessThan(2);
});

test('redraws the preview when the device pixel ratio changes', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium');
  await page.addInitScript(() => {
    const resolutionLists = new Set<Set<EventListenerOrEventListenerObject>>();
    let dpr = window.devicePixelRatio || 1;
    Object.defineProperty(window, 'devicePixelRatio', { configurable: true, get: () => dpr });
    const original = window.matchMedia.bind(window);
    window.matchMedia = ((query: string) => {
      if (!query.includes('resolution:')) return original(query);
      const listeners = new Set<EventListenerOrEventListenerObject>();
      resolutionLists.add(listeners);
      const list = {
        matches: true,
        media: query,
        onchange: null,
        addEventListener: (_type: string, listener: EventListenerOrEventListenerObject) => { listeners.add(listener); },
        removeEventListener: (_type: string, listener: EventListenerOrEventListenerObject) => { listeners.delete(listener); },
        addListener: (listener: EventListenerOrEventListenerObject) => { listeners.add(listener); },
        removeListener: (listener: EventListenerOrEventListenerObject) => { listeners.delete(listener); },
        dispatchEvent: () => true,
      };
      return list as unknown as MediaQueryList;
    });
    const testWindow = window as unknown as { __setPreviewDpr: (next: number) => void };
    testWindow.__setPreviewDpr = (next: number) => {
      dpr = next;
      for (const listeners of [...resolutionLists]) {
        for (const listener of [...listeners]) {
          const event = new Event('change');
          if (typeof listener === 'function') listener(event);
          else listener.handleEvent(event);
        }
      }
    };
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('./');
  const canvas = page.locator('.render-artboard canvas');
  await expect(canvas).toBeVisible();
  const backingWidth = () => canvas.evaluate((node) => (node as HTMLCanvasElement).width);
  await expect.poll(backingWidth).toBeGreaterThan(100);
  const initial = await backingWidth();

  await page.evaluate(() => {
    (window as unknown as { __setPreviewDpr: (next: number) => void }).__setPreviewDpr(1.5);
  });
  await expect.poll(backingWidth).toBeGreaterThan(initial * 1.35);
  const firstChange = await backingWidth();

  // The listener registers for the new ratio after each change, so a second change still lands.
  await page.evaluate(() => {
    (window as unknown as { __setPreviewDpr: (next: number) => void }).__setPreviewDpr(3);
  });
  await expect.poll(backingWidth).toBeGreaterThan(firstChange * 1.2);
  expect(await backingWidth()).toBeLessThanOrEqual(initial * 2 + 4);
});
