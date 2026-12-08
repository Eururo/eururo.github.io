import { test, expect } from '@playwright/test';
import fs from 'node:fs/promises';
import { ready, mode, settled, errorsOn } from '../helpers/room.js';

// The immutable pre-refactor site is optional; normal CI runs without local backups.
test.skip(
  !process.env.MINIVE_BASELINE_DIR,
  'Set MINIVE_BASELINE_DIR to compare the approved backup',
);

test('standing, reading, sleeping and settings match the approved backup', async ({
  browser,
  baseURL,
}) => {
  const captures = [];
  for (const [name, url] of [
    ['before', '/baseline/'],
    ['after', '/minive-room/'],
  ]) {
    const context = await browser.newContext({ baseURL, viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();
    const errors = errorsOn(page);
    await ready(page, url);
    await page.addStyleTag({ content: '#welcome-hint { visibility: hidden !important }' });
    const frames = {};
    for (const pose of ['walk', 'reading', 'supine']) {
      await mode(page, pose);
      await page.waitForFunction(() => !roomViewerAPI.getState().tailBusy);
      await settled(page);
      frames[pose] = {
        png: await page.screenshot({
          path: `artifacts/${name}-${pose}.png`,
          animations: 'disabled',
        }),
        camera: await page.evaluate(() => roomViewerAPI.getState().camera),
        bounds: await page.evaluate(() => roomViewerAPI.samplePoseBounds()),
      };
    }
    await mode(page, 'walk');
    await page.locator('#open-settings').click();
    await settled(page);
    frames.settings = {
      png: await page.screenshot({
        path: `artifacts/${name}-settings.png`,
        animations: 'disabled',
      }),
    };
    expect(errors).toEqual([]);
    captures.push(frames);
    await context.close();
  }
  const context = await browser.newContext();
  const page = await context.newPage();
  const differences = {};
  for (const pose of ['walk', 'reading', 'supine', 'settings']) {
    const a = captures[0][pose],
      b = captures[1][pose];
    expect(b.camera).toEqual(a.camera);
    expect(b.bounds).toEqual(a.bounds);
    differences[pose] = await page.evaluate(
      async ([before, after]) => {
        async function pixels(png) {
          const blob = await (await fetch('data:image/png;base64,' + png)).blob();
          const bitmap = await createImageBitmap(blob);
          const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
          const ctx = canvas.getContext('2d');
          ctx.drawImage(bitmap, 0, 0);
          return ctx.getImageData(0, 0, bitmap.width, bitmap.height).data;
        }
        const [a, b] = await Promise.all([pixels(before), pixels(after)]);
        let different = 0,
          totalDifference = 0;
        for (let i = 0; i < a.length; i += 4) {
          const delta = Math.max(
            Math.abs(a[i] - b[i]),
            Math.abs(a[i + 1] - b[i + 1]),
            Math.abs(a[i + 2] - b[i + 2]),
          );
          if (delta > 5) different++;
          totalDifference += delta;
        }
        return { fraction: different / (a.length / 4), mean: totalDifference / (a.length / 4) };
      },
      [a.png.toString('base64'), b.png.toString('base64')],
    );
    expect(differences[pose].fraction, pose).toBeLessThan(0.004);
  }
  await fs.writeFile('artifacts/visual-comparison.json', JSON.stringify(differences, null, 2));
  await context.close();
});

test('existing browser save is restored by the reorganized game', async ({ page }) => {
  await ready(page, '/baseline/');
  await page.evaluate(async () => {
    await roomFeaturesAPI.setEnvironment('night');
    await roomFeaturesAPI.setExpression('wink');
    roomFeaturesAPI.setColorAdjustments({ brightness: 1.08, warmth: 0.2 });
  });
  await mode(page, 'reading');
  const old = await page.evaluate(() => {
    roomViewerAPI.saveLocalState();
    return { viewer: roomViewerAPI.getState(), features: roomFeaturesAPI.getState() };
  });
  await ready(page, '/minive-room/');
  const current = await page.evaluate(() => ({
    viewer: roomViewerAPI.getState(),
    features: roomFeaturesAPI.getState(),
  }));
  expect(current.viewer.mode).toBe('reading');
  expect(current.viewer.camera).toEqual(old.viewer.camera);
  expect(current.features.environment.current).toBe('night');
  expect(current.features.environment.colors).toEqual(old.features.environment.colors);
  expect(current.features.expressionBehavior.manualId).toBe('wink');
});
