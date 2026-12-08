import { test, expect } from '@playwright/test';
import { ready, mode, errorsOn, clickWorld } from '../helpers/room.js';

test('settings, pose and local MP3 survive reload', async ({ page }) => {
  const errors = errorsOn(page);
  await ready(page, '/minive-room/');
  await page.evaluate(async () => {
    await roomFeaturesAPI.setEnvironment('rain');
    roomFeaturesAPI.setColorAdjustments({
      brightness: 1.12,
      warmth: 0.22,
      tint: '#c7a2de',
      strength: 0.26,
    });
    await roomFeaturesAPI.setExpression('happy');
    roomGameAPI.music.open();
  });
  await page
    .locator('#music-files')
    .setInputFiles('public/assets/audio/music/window-melody-demo.mp3');
  await page.waitForFunction(() => roomGameAPI.music.getState().tracks.length === 2);
  await page.waitForFunction(async () => {
    const db = await new Promise((resolve, reject) => {
      const r = indexedDB.open('little-room-music-v22', 1);
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    const count = await new Promise((resolve) => {
      const tx = db.transaction('tracks'),
        r = tx.objectStore('tracks').count();
      tx.oncomplete = () => resolve(r.result);
    });
    db.close();
    return count === 1;
  });
  await page.locator('#music-tracks').selectOption('1');
  await page.locator('#music-close').click();
  await mode(page, 'reading');
  const before = await page.evaluate(() => {
    roomViewerAPI.saveLocalState();
    return { v: roomViewerAPI.getState(), f: roomFeaturesAPI.getState() };
  });
  await page.reload();
  await page.waitForFunction(() => window.roomGameReady);
  await page.locator('#loading-status').waitFor({ state: 'hidden' });
  const after = await page.evaluate(() => ({
    v: roomViewerAPI.getState(),
    f: roomFeaturesAPI.getState(),
    m: roomGameAPI.music.getState(),
  }));
  expect(after.v.mode).toBe('reading');
  expect(after.v.camera).toEqual(before.v.camera);
  expect(after.f.environment.current).toBe('rain');
  expect(after.f.environment.colors).toEqual(before.f.environment.colors);
  expect(after.f.expressionBehavior.manualId).toBe('happy');
  expect(after.m.tracks).toHaveLength(2);
  expect(after.m.index).toBe(1);
  expect(errors).toEqual([]);
});

test('poster upload, adaptive frame and reload persistence', async ({ page }) => {
  const errors = errorsOn(page);
  await ready(page);
  const spec = await page.evaluate(() => roomGameAPI.getState().posters);
  expect(spec.ready).toBe(true);
  const point = await page.evaluate(() => roomViewerAPI.getState().meta.posters[0].center);
  const id = spec.items[0].id;
  await clickWorld(page, point);
  await expect(page.locator('#poster-dialog')).toBeVisible();
  await page.locator('#poster-file').setInputFiles('public/assets/textures/environments/day.webp');
  await page.waitForFunction(() => !document.querySelector('#poster-apply').disabled);
  await page.locator('#poster-apply').click();
  await page.waitForFunction(() => roomGameAPI.getState().posters.customPosterIds.length === 1);
  await page.reload();
  await page.waitForFunction(() => window.roomGameReady && roomGameAPI.getState().posters.ready);
  expect(await page.evaluate(() => roomGameAPI.getState().posters.customPosterIds)).toContain(id);
  expect(errors).toEqual([]);
});
