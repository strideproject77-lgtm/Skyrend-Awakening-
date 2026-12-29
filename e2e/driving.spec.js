import { test, expect } from '@playwright/test';
import { writeFile } from 'node:fs/promises';

test('real Chromium gameplay: render, accelerate, steer and brake', async ({ page }, testInfo) => {
  const pageErrors = [];
  const consoleErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  page.on('console', message => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });

  await page.goto('/');
  await expect(page.locator('#viewport')).toBeVisible();
  await page.waitForFunction(() => Boolean(window.__SHINKAI_DIAGNOSTICS__));
  await page.waitForTimeout(1200);

  const read = () => page.evaluate(() => window.__SHINKAI_DIAGNOSTICS__.snapshot());
  const initial = await read();

  await page.keyboard.down('w');
  await page.waitForTimeout(4000);
  await page.keyboard.up('w');
  const afterThrottle = await read();

  await page.keyboard.down('d');
  await page.waitForTimeout(900);
  await page.keyboard.up('d');
  const afterSteering = await read();

  await page.keyboard.down('ArrowDown');
  await page.waitForTimeout(1300);
  await page.keyboard.up('ArrowDown');
  const afterBrake = await read();

  await page.screenshot({ path: testInfo.outputPath('final-gameplay.png'), fullPage: true });
  await writeFile(testInfo.outputPath('telemetry.json'), JSON.stringify({
    browser: await page.evaluate(() => navigator.userAgent),
    initial,
    afterThrottle,
    afterSteering,
    afterBrake,
    pageErrors,
    consoleErrors
  }, null, 2));

  expect(initial.canvas.width).toBeGreaterThan(0);
  expect(initial.canvas.height).toBeGreaterThan(0);
  expect(afterThrottle.position.z).toBeLessThan(initial.position.z - 1);
  expect(afterThrottle.speedKmh).toBeGreaterThan(5);
  expect(afterSteering.steerInput).toBeGreaterThan(0);
  expect(afterBrake.speedKmh).toBeLessThan(afterSteering.speedKmh);
  expect(pageErrors, 'uncaught browser exceptions').toEqual([]);
});
