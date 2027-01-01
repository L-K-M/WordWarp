import { expect, test } from '@playwright/test';

import { createDefaultDocument } from '../src/model/defaults';
import type { AnimationTrack, TextElement } from '../src/model/types';
import { decodeShareFragment, encodeShareFragment } from '../src/share/url';

test('a sideways drag on a scrubbed bounce keeps the document height', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium');
  Object.assign(globalThis, { __APP_VERSION__: 'test' });
  const document = createDefaultDocument({
    documentId: 'd', elementId: 'e', fillId: 'f', now: '2026-01-02T03:04:05.000Z',
  });
  const element = document.elements[0];
  if (element.type !== 'text') throw new Error('Expected a text element');
  const textElement: TextElement = element;
  textElement.transform.rotation = 0;
  const bounce: AnimationTrack = {
    id: 'bounce', kind: 'bounce', enabled: true, duration: 2, params: { height: 120 }, seed: 1,
  };
  textElement.animations.push(bounce);
  const before = structuredClone(textElement.transform);

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`./#${encodeShareFragment(document)}`);
  await page.getByRole('button', { name: 'WordWarp Your Gooey Type Lab' }).waitFor();
  await page.waitForTimeout(800);

  const canvas = page.locator('.render-artboard canvas').first();
  const slider = page.getByRole('slider', { name: 'Animation time' });
  await slider.fill('0.25');
  await page.waitForTimeout(400);

  const box = (await canvas.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height * ((before.y - 120) / 630);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 20, y, { steps: 4 });
  await page.mouse.up();
  await page.waitForTimeout(300);

  const link = await page.evaluate(async () => {
    Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: (text: string) => Promise.resolve(text) },
    });
    return new Promise<string>((resolve) => {
      Object.defineProperty(navigator.clipboard, 'writeText', {
        configurable: true,
        value: (text: string) => { resolve(text); return Promise.resolve(); },
      });
      const share = [...window.document.querySelectorAll('button')]
        .find((node) => node.textContent?.trim() === 'Share');
      share?.click();
    });
  });
  const afterDocument = decodeShareFragment(link.split('#')[1] ?? '');
  const after = afterDocument?.elements[0]?.transform;
  expect(after).toBeDefined();
  expect(after!.y).toBeCloseTo(before.y, 1);
  expect(after!.scaleY).toBeCloseTo(before.scaleY, 3);
  expect(after!.rotation).toBeCloseTo(before.rotation, 3);
  expect(after!.skewX).toBeCloseTo(before.skewX, 3);
  expect(after!.x).toBeGreaterThan(before.x);
});
