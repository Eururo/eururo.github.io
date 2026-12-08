import { test, expect } from '@playwright/test';
import { ready, errorsOn } from '../helpers/room.js';

for (const mount of ['/', '/minive-room/']) {
  test(`static deployment at ${mount}`, async ({ page }) => {
    const errors = errorsOn(page),
      external = [];
    page.on('request', (request) => {
      if (/^https?:/.test(request.url()) && new URL(request.url()).hostname !== '127.0.0.1')
        external.push(request.url());
    });
    await ready(page, mount);
    expect(await page.evaluate(() => roomViewerAPI.getState().mode)).toBe('walk');
    expect(await page.evaluate(() => document.documentElement.dataset.gameVersion)).toBe('v1');
    const resources = await page.evaluate(() =>
      performance
        .getEntriesByType('resource')
        .map((entry) => new URL(entry.name, location.href).pathname),
    );
    expect(resources.some((url) => url.includes('/assets/css/'))).toBe(true);
    expect(resources.some((url) => url.includes('/assets/js/'))).toBe(true);
    expect(resources.some((url) => url.includes('/decoders/basis/') && url.endsWith('.wasm'))).toBe(
      true,
    );
    expect(errors).toEqual([]);
    expect(external).toEqual([]);
  });
}

test('mobile settings remain visible and fit the screen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const errors = errorsOn(page);
  await ready(page, '/minive-room/');
  await page.locator('#open-settings').click();
  await expect(page.locator('#settings-dialog')).toBeVisible();
  await page.waitForFunction(
    () => Number(getComputedStyle(document.getElementById('settings-dialog')).opacity) > 0.99,
  );
  const box = await page.locator('#settings-dialog').boundingBox();
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(391);
  for (const tab of ['sound', 'controls', 'atmosphere']) {
    const button = page.locator(`[data-settings-tab="${tab}"]`);
    if (await button.count()) await button.click();
  }
  await page.screenshot({ path: 'artifacts/mobile-settings.png', animations: 'disabled' });
  expect(errors).toEqual([]);
});
