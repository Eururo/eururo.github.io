import { expect } from '@playwright/test';

export async function ready(page, url = '/') {
  await page.goto(url);
  await page.waitForFunction(() => window.roomGameReady);
  await page.locator('#loading-status').waitFor({ state: 'hidden' });
  await page.evaluate(() => roomGameAPI.autonomy.setEnabled(false));
}
export async function mode(page, value) {
  await page.evaluate(async (value) => await roomViewerAPI.setMode(value), value);
  await page.waitForFunction((value) => roomViewerAPI.getState().mode === value, value);
}
export function errorsOn(page) {
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  page.on('response', (response) => {
    if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`);
  });
  return errors;
}
export async function settled(page) {
  await page.waitForTimeout(450);
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );
}
export async function clickWorld(page, point) {
  const position = await page.evaluate((point) => roomGameAPI.projectPoint(point), point);
  expect(position.visible).not.toBe(false);
  await page.mouse.click(position.x, position.y);
}
