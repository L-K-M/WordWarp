import { expect, test } from '@playwright/test';

test.describe('autosave failures', () => {
  test('explains a full browser store and keeps the edit on the canvas', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium');
    await page.addInitScript(() => {
      const originalPut = Object.getOwnPropertyDescriptor(IDBObjectStore.prototype, 'put')
        ?.value as (this: IDBObjectStore, value: unknown, key?: IDBValidKey) => IDBRequest;
      IDBObjectStore.prototype.put = function put(value: unknown, key?: IDBValidKey) {
        if (this.name === 'documents') {
          throw new DOMException('Quota exceeded', 'QuotaExceededError');
        }
        return Reflect.apply(originalPut, this, key === undefined ? [value] : [value, key]) as IDBRequest<IDBValidKey>;
      };
    });
    await page.goto('./');
    await page.getByLabel('Content').fill('Still editable');

    await expect(page.getByRole('button', { name: /Browser storage is full/ })).toBeVisible();
    await expect(page.getByLabel('Content')).toHaveValue('Still editable');
  });

  test('explains a save conflict with another tab', async ({ context }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium');
    const first = await context.newPage();
    await first.goto('./');
    await first.getByLabel('Content').fill('Shared start');
    await first.waitForTimeout(2200);

    const second = await context.newPage();
    await second.goto('./');
    await expect(second.getByLabel('Content')).toHaveValue('Shared start');
    await second.getByLabel('Content').fill('Second tab edit');
    await second.waitForTimeout(2200);

    await first.getByLabel('Content').fill('First tab edit');
    await expect(first.getByRole('button', { name: /changed in another tab/ })).toBeVisible();
    await expect(first.getByLabel('Content')).toHaveValue('First tab edit');
    await second.close();
    await first.close();
  });
});
