import { expect, test, type Page } from '@playwright/test';

/** Put a raw record into the app's IndexedDB and point the active-document setting at it. */
async function seedActiveRecord(page: Page, record: unknown): Promise<void> {
  await page.evaluate(async (value) => {
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.open('wordwarp', 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains('documents')) {
          const documents = db.createObjectStore('documents', { keyPath: 'id' });
          documents.createIndex('by-modified', 'meta.modified');
          db.createObjectStore('settings');
        }
      };
      request.onerror = () => reject(request.error ?? new Error('Could not open test database'));
      request.onsuccess = () => {
        const db = request.result;
        const transaction = db.transaction(['documents', 'settings'], 'readwrite');
        transaction.objectStore('documents').put(value);
        transaction.objectStore('settings').put('broken-document', 'active-document');
        transaction.oncomplete = () => {
          db.close();
          resolve();
        };
        transaction.onerror = () => reject(transaction.error ?? new Error('Could not seed test document'));
      };
    });
  }, record);
}

test.describe('saved document recovery', () => {
  test('starting a new document after a damaged save survives a reload', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium');

    await page.goto('./');
    await seedActiveRecord(page, { id: 'broken-document', version: 3, name: '' });
    await page.reload();

    await expect(page.locator('.recovery-screen')).toBeVisible();
    await expect(page.getByText('Could not restore your saved document')).toBeVisible();
    await page.getByRole('button', { name: 'Start a new document' }).click();

    await expect(page.locator('.recovery-screen')).toHaveCount(0);
    await expect(page.getByLabel('Content')).toHaveValue('WordWarp');

    // Reload before touching anything: the fresh document must already be the active saved one.
    await page.reload();
    await expect(page.locator('.recovery-screen')).toHaveCount(0);
    await expect(page.getByLabel('Content')).toHaveValue('WordWarp');

    await page.getByLabel('Content').fill('Fresh start');
    await page.waitForTimeout(2200);
    await page.reload();
    await expect(page.getByLabel('Content')).toHaveValue('Fresh start');
  });
});
