import { test, expect } from '@playwright/test';
import { writeFile } from 'node:fs/promises';

test('real Chromium gameplay: render, accelerate, steer, brake and mobile gesture guards', async ({ page }, testInfo) => {
  const pageErrors = [];
  const consoleErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') consoleErrors.push(message.text()); });

  await page.goto('/');
  const viewport = page.locator('#viewport');
  await expect(viewport).toBeVisible();
  await viewport.focus();
  await page.waitForFunction(() => Boolean(window.__SHINKAI_DIAGNOSTICS__));
  await page.waitForTimeout(1200);

  const read = () => page.evaluate(() => window.__SHINKAI_DIAGNOSTICS__.snapshot());
  const initial = await read();

  await page.keyboard.down('w');
  await expect.poll(async () => (await read()).input.throttle, { timeout: 3000 }).toBe(1);
  await page.waitForTimeout(4000);
  const throttleHeld = await read();
  await page.keyboard.up('w');

  await page.keyboard.down('d');
  await expect.poll(async () => (await read()).input.steer, { timeout: 3000 }).toBe(1);
  await page.waitForTimeout(900);
  const steeringHeld = await read();
  await page.keyboard.up('d');

  await page.keyboard.down('ArrowDown');
  await expect.poll(async () => (await read()).input.brake, { timeout: 3000 }).toBe(1);
  await page.waitForTimeout(1300);
  const brakeHeld = await read();
  await page.keyboard.up('ArrowDown');

  const cameraButton = page.locator('.camera-toggle');
  await cameraButton.click();
  await expect.poll(async () => (await read()).cameraMode).toBe('hood');
  await cameraButton.click();
  await expect.poll(async () => (await read()).cameraMode).toBe('chase');

  const gestureChecks = await page.evaluate(() => {
    const canvas = document.querySelector('#viewport');
    const button = document.querySelector('[data-control="throttle"]');
    const selection = getComputedStyle(document.body).userSelect;
    const touchAction = getComputedStyle(canvas).touchAction;
    const event = new MouseEvent('dblclick', { bubbles: true, cancelable: true });
    document.dispatchEvent(event);
    return { selection, touchAction, doubleClickPrevented: event.defaultPrevented, buttonTouchAction: getComputedStyle(button).touchAction };
  });

  await page.screenshot({ path: testInfo.outputPath('final-gameplay.png'), fullPage: true });
  await writeFile(testInfo.outputPath('telemetry.json'), JSON.stringify({
    browser: await page.evaluate(() => navigator.userAgent),
    initial, throttleHeld, steeringHeld, brakeHeld, gestureChecks, pageErrors, consoleErrors
  }, null, 2));

  expect(initial.canvas.width).toBeGreaterThan(0);
  expect(initial.canvas.height).toBeGreaterThan(0);
  expect(throttleHeld.input.throttle).toBe(1);
  expect(throttleHeld.engineLoad).toBe(1);
  expect(throttleHeld.position.z).toBeLessThan(initial.position.z - 1);
  expect(throttleHeld.speedKmh).toBeGreaterThan(5);
  expect(steeringHeld.steerInput).toBeLessThan(0);
  await page.keyboard.down('a');
  await expect.poll(async () => (await read()).input.steer, { timeout: 3000 }).toBe(1);
  await expect.poll(async () => (await read()).steerInput, { timeout: 3000 }).toBeGreaterThan(0);
  await page.keyboard.up('a');
  expect(brakeHeld.speedKmh).toBeLessThan(steeringHeld.speedKmh);
  expect(gestureChecks.selection).toBe('none');
  expect(gestureChecks.touchAction).toBe('none');
  expect(gestureChecks.doubleClickPrevented).toBe(true);
  expect(gestureChecks.buttonTouchAction).toBe('none');
  expect(pageErrors, 'uncaught browser exceptions').toEqual([]);
  expect(consoleErrors, 'browser console errors').toEqual([]);
});
