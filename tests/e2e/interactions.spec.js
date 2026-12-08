import { test, expect } from '@playwright/test';
import { ready, mode, errorsOn, clickWorld } from '../helpers/room.js';

test('keyboard and mouse movement use the approved walking clip', async ({ page }) => {
  const errors = errorsOn(page);
  await ready(page);
  const before = await page.evaluate(() => roomViewerAPI.getState());
  await page.keyboard.down('s');
  await page.waitForFunction(() => roomViewerAPI.getState().locomotion.clip === 'Walk_Test');
  await page.waitForTimeout(400);
  await page.keyboard.up('s');
  await page.waitForFunction(() => roomViewerAPI.getState().locomotion.clip === 'Stand_Reference');
  const after = await page.evaluate(() => roomViewerAPI.getState());
  expect(Math.hypot(after.x - before.x, after.z - before.z)).toBeGreaterThan(0.01);
  const target = await page.evaluate(() => {
    const m = roomViewerAPI.getState().meta;
    return [m.width * 0.68, 0.04, -m.depth * 0.22];
  });
  await clickWorld(page, target);
  await page.waitForFunction(() => roomGameAPI.getState().navigation.active);
  await page.waitForFunction(() => roomViewerAPI.getState().locomotion.clip === 'Walk_Test');
  await page.waitForFunction(() => !roomGameAPI.getState().navigation.active);
  const final = await page.evaluate(() => roomViewerAPI.getState());
  expect(Math.hypot(final.x - target[0], final.z - target[2])).toBeLessThan(0.3);
  expect(errors).toEqual([]);
});

test('desk and bed interactions preserve camera and wake expression', async ({ page }) => {
  const errors = errorsOn(page);
  await ready(page);
  const camera = await page.evaluate(() => roomViewerAPI.getState().camera);
  const book = await page.evaluate(() => roomViewerAPI.getState().meta.reading.book_target);
  await clickWorld(page, book);
  await page.waitForFunction(() => roomViewerAPI.getState().mode === 'reading');
  expect(await page.evaluate(() => roomViewerAPI.getState().standingTail)).toBe(true);
  expect(await page.evaluate(() => roomViewerAPI.getState().camera)).toEqual(camera);
  await page.locator('#leave-furniture').click();
  await page.waitForFunction(() => roomViewerAPI.getState().mode === 'walk');
  const bed = await page.evaluate(() => {
    const b = roomViewerAPI.getState().meta.bed;
    return [b.center[0], b.surface + 0.1, b.center[2]];
  });
  await clickWorld(page, bed);
  await page.waitForFunction(() => roomViewerAPI.getState().mode === 'supine');
  await page.waitForFunction(() => roomFeaturesAPI.getState().expressions.current === 'sleepy');
  await expect(page.locator('#sleep-zzz')).toBeVisible();
  expect(await page.evaluate(() => roomViewerAPI.getState().camera)).toEqual(camera);
  await page.locator('#leave-furniture').click();
  await page.waitForFunction(() => roomViewerAPI.getState().mode === 'walk');
  expect(await page.evaluate(() => roomFeaturesAPI.getState().expressions.current)).toBe('default');
  expect(errors).toEqual([]);
});

test('weather, expression wheel, ambient sound and music', async ({ page }) => {
  const errors = errorsOn(page);
  await ready(page, '/minive-room/');
  for (const id of ['day', 'dusk', 'night', 'rain', 'snow']) {
    await page.evaluate(async (id) => await roomFeaturesAPI.setEnvironment(id), id);
    expect(await page.evaluate(() => roomFeaturesAPI.getState().environment.current)).toBe(id);
  }
  await page.evaluate(() => roomGameAPI.openExpressions());
  await expect(page.locator('#expression-wheel [data-expression="happy"]')).toBeVisible();
  await page.locator('#expression-wheel [data-expression="happy"]').click();
  await page.waitForFunction(() => roomFeaturesAPI.getState().expressions.current === 'happy');
  for (const id of ['wink', 'sleepy', 'surprised', 'default'])
    await page.evaluate(async (id) => await roomFeaturesAPI.setExpression(id), id);
  await page.evaluate(async () => await roomFeaturesAPI.setEnvironment('rain'));
  await page.locator('#open-settings').click();
  await page.locator('[data-settings-tab="sound"]').click();
  await page.locator('#audio-preview').click();
  await page.waitForFunction(
    () =>
      roomFeaturesAPI.getState().audio.contextState === 'running' &&
      roomFeaturesAPI.getState().audio.playing === 'rain',
  );
  await page.locator('#close-settings').click();
  await page.evaluate(() => roomGameAPI.music.open());
  await page.waitForFunction(() => roomGameAPI.music.getState().duration > 1);
  await page.locator('#music-play').click();
  await page.waitForFunction(() => roomGameAPI.music.getState().playing);
  await page.locator('#music-play').click();
  expect(errors).toEqual([]);
});

test('autonomous routine starts after idle and yields to keyboard', async ({ page }) => {
  const errors = errorsOn(page);
  await ready(page);
  await mode(page, 'walk');
  await page.evaluate(() => {
    const life = roomGameAPI.autonomy;
    life.setEnabled(true);
    life.quietSeconds = life.idleDelay - 0.05;
  });
  await page.waitForFunction(() => roomGameAPI.getState().autonomy.active);
  await page.keyboard.press('s');
  await page.waitForFunction(() => !roomGameAPI.getState().autonomy.active);
  expect(errors).toEqual([]);
});
